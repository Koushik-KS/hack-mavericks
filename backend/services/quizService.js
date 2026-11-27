import mongoose from 'mongoose';
import Quiz from '../models/Quiz.js';
import QuizAttempt from '../models/QuizAttempt.js';
import ActivityLog from '../models/ActivityLog.js';
import { AppError } from '../utils/AppError.js';
import { requestGeminiJson } from './aiService.js';
import {
  buildStructuredLearningContext,
  validateAndLoadSelectedDocuments,
  validateSourceReferences,
} from './documentContextService.js';

const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const VALID_QUESTION_TYPES = new Set(['mixed', 'mcq', 'short_answer']);

export function validateQuizPayload(rawData, docsById, difficulty, modelUsed, extraWarnings = []) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError('AI returned invalid quiz structure.', 502, 'AI_INVALID_SCHEMA');
  }

  const rawQuestions = Array.isArray(rawData.questions) ? rawData.questions : [];
  const questions = [];
  const usedIds = new Set();

  for (let i = 0; i < rawQuestions.length && questions.length < 20; i += 1) {
    const item = rawQuestions[i];
    if (!item || typeof item !== 'object') continue;

    const questionText = typeof item.question === 'string' ? item.question.trim() : '';
    if (!questionText) continue;

    const rawType = typeof item.type === 'string' ? item.type.trim().toLowerCase() : 'mcq';
    const type = rawType === 'short_answer' ? 'short_answer' : 'mcq';

    let questionId =
      typeof item.questionId === 'string' && item.questionId.trim()
        ? item.questionId.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
        : `q_${questions.length + 1}`;
    if (usedIds.has(questionId)) {
      questionId = `${questionId}_${questions.length + 1}`;
    }
    usedIds.add(questionId);

    const topic =
      typeof item.topic === 'string' && item.topic.trim()
        ? item.topic.trim().slice(0, 100)
        : 'General';
    const explanation =
      typeof item.explanation === 'string' ? item.explanation.trim().slice(0, 1200) : '';
    const sourceReferences = validateSourceReferences(item.sourceReferences, docsById);

    if (type === 'mcq') {
      const rawOptions = Array.isArray(item.options) ? item.options : [];
      const options = rawOptions
        .map((opt) => (typeof opt === 'string' ? opt.trim() : ''))
        .filter(Boolean)
        .slice(0, 4);

      if (options.length < 2) continue;

      const idx = Number(item.correctOptionIndex);
      const validIndex = Number.isInteger(idx) && idx >= 0 && idx < options.length ? idx : 0;

      questions.push({
        questionId,
        type: 'mcq',
        topic,
        question: questionText.slice(0, 800),
        options,
        correctOptionIndex: validIndex,
        correctAnswerText: options[validIndex],
        keyPoints: [],
        explanation: explanation || `Correct option: ${options[validIndex]}`,
        maxMarks: 1,
        sourceReferences,
      });
    } else {
      const correctAnswerText =
        typeof item.correctAnswerText === 'string' ? item.correctAnswerText.trim() : '';
      if (!correctAnswerText) continue;

      const keyPoints = Array.isArray(item.keyPoints)
        ? item.keyPoints
            .map((p) => (typeof p === 'string' ? p.trim() : ''))
            .filter(Boolean)
            .slice(0, 6)
        : [];

      const rawMarks = Number(item.maxMarks);
      const maxMarks =
        Number.isFinite(rawMarks) && rawMarks >= 1 && rawMarks <= 5 ? Math.round(rawMarks) : 2;

      questions.push({
        questionId,
        type: 'short_answer',
        topic,
        question: questionText.slice(0, 800),
        options: [],
        correctOptionIndex: null,
        correctAnswerText: correctAnswerText.slice(0, 1500),
        keyPoints,
        explanation: explanation || correctAnswerText.slice(0, 1200),
        maxMarks,
        sourceReferences,
      });
    }
  }

  if (questions.length === 0) {
    throw new AppError(
      'AI could not generate valid quiz questions from the selected documents. Please retry.',
      502,
      'AI_INCOMPLETE_OUTPUT'
    );
  }

  const totalMarks = questions.reduce((sum, q) => sum + q.maxMarks, 0);
  const mcqCount = questions.filter((q) => q.type === 'mcq').length;
  const shortAnswerCount = questions.filter((q) => q.type === 'short_answer').length;

  return {
    title: typeof rawData.title === 'string' ? rawData.title.trim().slice(0, 200) : '',
    difficulty,
    questions,
    totalMarks,
    generationMeta: {
      modelUsed,
      aiGenerated: true,
      questionCount: questions.length,
      mcqCount,
      shortAnswerCount,
      warnings: [...new Set(extraWarnings)],
      generatedAt: new Date(),
    },
  };
}

function buildQuizPrompt({ documents, contextText, difficulty, questionCount, questionTypes }) {
  const docList = documents
    .map((d) => `- documentId="${String(d._id)}", title="${d.title}", pages=${d.pageCount || 1}`)
    .join('\n');

  const typeInstruction =
    questionTypes === 'mcq'
      ? 'Generate ONLY multiple-choice questions ("mcq") with 4 distinct options each.'
      : questionTypes === 'short_answer'
        ? 'Generate ONLY short-answer conceptual questions ("short_answer").'
        : `Generate a balanced mix of multiple-choice ("mcq", ~65%) and short-answer ("short_answer", ~35%) questions.`;

  return `You are KNOWORA's Academic Assessment Designer.
Create a ${difficulty.toUpperCase()} difficulty practice quiz strictly grounded in the selected documents below.

Selected Documents:
${docList}

Quiz Specifications:
- Total questions: ${questionCount}
- Difficulty: ${difficulty} (${
    difficulty === 'easy'
      ? 'definitions, direct recall, foundational understanding'
      : difficulty === 'hard'
        ? 'multi-concept synthesis, edge cases, deep reasoning, application'
        : 'conceptual comprehension, relationships, and applied reasoning'
  })
- Question format: ${typeInstruction}
- Assign each question a concise "topic" label from the document.
- Every MCQ must have 4 plausible options and an exact 0-based "correctOptionIndex" (0, 1, 2, or 3).
- Every short_answer question must include a concise "correctAnswerText" (2-4 sentences) and 2-4 rubric "keyPoints", with "maxMarks": 2.
- Every question must include a clear "explanation" and accurate "sourceReferences" using exact "documentId" and valid integer "pageNumbers".
- Never invent facts not supported by the source material.

Source Material:
${contextText}

Return ONE valid JSON object matching this exact schema:
{
  "title": "Concise quiz title",
  "questions": [
    {
      "questionId": "q_1",
      "type": "mcq",
      "topic": "Topic name",
      "question": "Clear question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctOptionIndex": 0,
      "explanation": "Why Option A is correct and others are not",
      "sourceReferences": [{ "documentId": "<exact documentId>", "pageNumbers": [1] }]
    },
    {
      "questionId": "q_2",
      "type": "short_answer",
      "topic": "Topic name",
      "question": "Short-answer conceptual prompt",
      "correctAnswerText": "Model answer grounded in the source",
      "keyPoints": ["Required concept 1", "Required concept 2"],
      "maxMarks": 2,
      "explanation": "Explanation of expected reasoning",
      "sourceReferences": [{ "documentId": "<exact documentId>", "pageNumbers": [2] }]
    }
  ]
}`;
}

export async function generateUserQuiz(
  userId,
  {
    documentIds,
    difficulty = 'medium',
    questionCount = 6,
    questionTypes = 'mixed',
    title = '',
  },
  aiClientOverride = null
) {
  const cleanDifficulty = String(difficulty || 'medium').trim().toLowerCase();
  if (!VALID_DIFFICULTIES.has(cleanDifficulty)) {
    throw new AppError(
      'Invalid difficulty. Must be easy, medium, or hard.',
      400,
      'INVALID_DIFFICULTY'
    );
  }

  const cleanTypes = String(questionTypes || 'mixed').trim().toLowerCase();
  if (!VALID_QUESTION_TYPES.has(cleanTypes)) {
    throw new AppError(
      'Invalid questionTypes. Must be mixed, mcq, or short_answer.',
      400,
      'INVALID_QUESTION_TYPES'
    );
  }

  const count = Number(questionCount);
  if (!Number.isInteger(count) || count < 3 || count > 15) {
    throw new AppError(
      'Question count must be an integer between 3 and 15.',
      400,
      'INVALID_QUESTION_COUNT'
    );
  }

  const loadedContext = await validateAndLoadSelectedDocuments(userId, documentIds);
  const { contextText, warnings } = buildStructuredLearningContext(
    loadedContext.documents,
    loadedContext.contentsByDocId
  );

  const prompt = buildQuizPrompt({
    documents: loadedContext.documents,
    contextText,
    difficulty: cleanDifficulty,
    questionCount: count,
    questionTypes: cleanTypes,
  });

  const { data: rawAiData, modelUsed } = await requestGeminiJson({
    prompt,
    temperature: 0.25,
    userId,
    aiClientOverride,
  });

  const validated = validateQuizPayload(
    rawAiData,
    loadedContext.docsById,
    cleanDifficulty,
    modelUsed,
    warnings
  );

  const defaultTitle =
    loadedContext.documents.length === 1
      ? `${loadedContext.documents[0].title} (${cleanDifficulty.toUpperCase()})`
      : `${loadedContext.documents[0].title} + ${loadedContext.documents.length - 1} more (${cleanDifficulty.toUpperCase()})`;

  const quiz = await Quiz.create({
    userId,
    title: (typeof title === 'string' && title.trim()) || validated.title || defaultTitle,
    difficulty: cleanDifficulty,
    documentIds: loadedContext.documents.map((d) => d._id),
    documentSnapshots: loadedContext.documentSnapshots.map((s) => ({
      documentId: s.documentId,
      title: s.title,
      originalFilename: s.originalFilename,
      pageCount: s.pageCount,
    })),
    questions: validated.questions,
    totalMarks: validated.totalMarks,
    generationMeta: validated.generationMeta,
  });

  await ActivityLog.create({
    userId,
    type: 'quiz_generated',
    documentId: loadedContext.documents[0]._id,
    resourceId: quiz._id,
    resourceType: 'quiz',
    documentTitle: quiz.title,
    message: `Generated ${cleanDifficulty} quiz "${quiz.title}" (${quiz.questions.length} questions).`,
  }).catch(() => {});

  return quiz.toTakingJSON();
}

export async function listUserQuizzes(userId) {
  const quizzes = await Quiz.find({ userId })
    .select('-questions')
    .sort({ createdAt: -1 })
    .limit(50);

  const quizIds = quizzes.map((q) => q._id);
  const attemptStats = await QuizAttempt.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), quizId: { $in: quizIds } } },
    {
      $group: {
        _id: '$quizId',
        attemptCount: { $sum: 1 },
        bestPercentage: { $max: '$percentage' },
        latestPercentage: { $last: '$percentage' },
      },
    },
  ]);

  const statsMap = new Map(attemptStats.map((s) => [String(s._id), s]));

  return quizzes.map((q) => {
    const json = q.toJSON();
    const stat = statsMap.get(json.id);
    return {
      ...json,
      attemptCount: stat?.attemptCount || 0,
      bestPercentage: stat?.bestPercentage ?? null,
    };
  });
}

export async function getOwnedQuiz(userId, quizId, { forTaking = true } = {}) {
  if (!mongoose.isValidObjectId(quizId)) {
    throw new AppError('Invalid quiz identifier.', 400, 'INVALID_QUIZ_ID');
  }

  const quiz = await Quiz.findOne({ _id: quizId, userId });
  if (!quiz) {
    throw new AppError('Quiz not found.', 404, 'QUIZ_NOT_FOUND');
  }

  return forTaking ? quiz.toTakingJSON() : quiz;
}

function buildShortAnswerGradingPrompt(itemsToGrade) {
  return `You are KNOWORA's fair academic grader.
Evaluate each student short-answer response against the expected model answer and rubric key points.

Rules:
- Award partial credit fairly based on conceptual accuracy and key points covered.
- NEVER award more than maxMarks or less than 0.
- Give concise, helpful feedback identifying what was correct and what was missing.

Items to evaluate:
${JSON.stringify(itemsToGrade, null, 2)}

Return ONE valid JSON object:
{
  "evaluations": [
    {
      "questionId": "exact questionId",
      "marksAwarded": 1.5,
      "isCorrect": true,
      "feedback": "Concise explanation of marks awarded and missing points"
    }
  ]
}`;
}

export async function submitUserQuizAttempt(
  userId,
  quizId,
  { answers },
  aiClientOverride = null
) {
  if (!Array.isArray(answers)) {
    throw new AppError('Answers must be provided as an array.', 400, 'INVALID_ANSWERS_PAYLOAD');
  }

  const quiz = await getOwnedQuiz(userId, quizId, { forTaking: false });
  const submittedByQId = new Map();

  for (const ans of answers) {
    if (!ans || typeof ans !== 'object') continue;
    const qId = typeof ans.questionId === 'string' ? ans.questionId.trim() : '';
    if (qId) {
      submittedByQId.set(qId, ans);
    }
  }

  // Prepare short-answer questions that actually have a student response for AI grading
  const shortAnswersToGrade = [];
  for (const q of quiz.questions) {
    if (q.type === 'short_answer') {
      const sub = submittedByQId.get(q.questionId);
      const answerText = typeof sub?.answerText === 'string' ? sub.answerText.trim() : '';
      if (answerText) {
        shortAnswersToGrade.push({
          questionId: q.questionId,
          question: q.question,
          expectedAnswer: q.correctAnswerText,
          keyPoints: q.keyPoints,
          maxMarks: q.maxMarks,
          studentAnswer: answerText.slice(0, 2000),
        });
      }
    }
  }

  let shortAnswerEvaluations = new Map();
  let evaluationModelUsed = '';

  if (shortAnswersToGrade.length > 0) {
    const { data: aiGradeData, modelUsed } = await requestGeminiJson({
      prompt: buildShortAnswerGradingPrompt(shortAnswersToGrade),
      temperature: 0.1,
      userId,
      aiClientOverride,
    });
    evaluationModelUsed = modelUsed;

    const rawEvals = Array.isArray(aiGradeData?.evaluations) ? aiGradeData.evaluations : [];
    for (const ev of rawEvals) {
      if (ev && typeof ev.questionId === 'string') {
        shortAnswerEvaluations.set(ev.questionId.trim(), ev);
      }
    }
  }

  const evaluatedAnswers = [];
  const topicBuckets = new Map();

  for (const q of quiz.questions) {
    const sub = submittedByQId.get(q.questionId) || {};
    let marksAwarded = 0;
    let isCorrect = false;
    let selectedOptionIndex = null;
    let answerText = '';
    let feedback = '';

    if (q.type === 'mcq') {
      const rawIdx = sub.selectedOptionIndex;
      selectedOptionIndex =
        rawIdx !== null && rawIdx !== undefined && rawIdx !== '' && Number.isInteger(Number(rawIdx))
          ? Number(rawIdx)
          : null;

      if (selectedOptionIndex === q.correctOptionIndex) {
        marksAwarded = q.maxMarks;
        isCorrect = true;
        feedback = 'Correct answer selected.';
      } else if (selectedOptionIndex === null || selectedOptionIndex < 0 || selectedOptionIndex >= q.options.length) {
        marksAwarded = 0;
        isCorrect = false;
        feedback = 'No option selected.';
      } else {
        marksAwarded = 0;
        isCorrect = false;
        feedback = `Selected "${q.options[selectedOptionIndex]}", but the correct answer is "${q.correctAnswerText}".`;
      }
    } else {
      answerText = typeof sub.answerText === 'string' ? sub.answerText.trim().slice(0, 2000) : '';
      if (!answerText) {
        marksAwarded = 0;
        isCorrect = false;
        feedback = 'No answer submitted.';
      } else {
        const aiEv = shortAnswerEvaluations.get(q.questionId);
        const rawScore = Number(aiEv?.marksAwarded);
        const clamped = Number.isFinite(rawScore)
          ? Math.min(Math.max(0, rawScore), q.maxMarks)
          : 0;
        marksAwarded = Math.round(clamped * 100) / 100;
        isCorrect = marksAwarded >= q.maxMarks * 0.6;
        feedback =
          typeof aiEv?.feedback === 'string' && aiEv.feedback.trim()
            ? aiEv.feedback.trim().slice(0, 800)
            : `Awarded ${marksAwarded} of ${q.maxMarks} marks.`;
      }
    }

    evaluatedAnswers.push({
      questionId: q.questionId,
      type: q.type,
      topic: q.topic,
      question: q.question,
      options: q.options,
      selectedOptionIndex,
      answerText,
      isCorrect,
      marksAwarded,
      maxMarks: q.maxMarks,
      feedback,
      correctAnswerText: q.correctAnswerText,
      explanation: q.explanation,
      sourceReferences: q.sourceReferences || [],
    });

    const bucket = topicBuckets.get(q.topic) || {
      topic: q.topic,
      marksAwarded: 0,
      maxMarks: 0,
      correctCount: 0,
      totalQuestions: 0,
    };
    bucket.marksAwarded += marksAwarded;
    bucket.maxMarks += q.maxMarks;
    bucket.correctCount += isCorrect ? 1 : 0;
    bucket.totalQuestions += 1;
    topicBuckets.set(q.topic, bucket);
  }

  const score = Math.round(evaluatedAnswers.reduce((s, a) => s + a.marksAwarded, 0) * 100) / 100;
  const totalMarks = evaluatedAnswers.reduce((s, a) => s + a.maxMarks, 0);
  const percentage = totalMarks > 0 ? Math.round((score / totalMarks) * 100) : 0;
  const correctCount = evaluatedAnswers.filter((a) => a.isCorrect).length;

  const topicPerformance = [...topicBuckets.values()].map((t) => {
    const pct = t.maxMarks > 0 ? Math.round((t.marksAwarded / t.maxMarks) * 100) : 0;
    return {
      topic: t.topic,
      marksAwarded: Math.round(t.marksAwarded * 100) / 100,
      maxMarks: t.maxMarks,
      percentage: pct,
      correctCount: t.correctCount,
      totalQuestions: t.totalQuestions,
      isWeak: pct < 60,
    };
  });

  const weakTopics = topicPerformance.filter((t) => t.isWeak).map((t) => t.topic);
  const priorAttempts = await QuizAttempt.countDocuments({ userId, quizId: quiz._id });

  const attempt = await QuizAttempt.create({
    userId,
    quizId: quiz._id,
    quizTitle: quiz.title,
    difficulty: quiz.difficulty,
    attemptNumber: priorAttempts + 1,
    answers: evaluatedAnswers,
    score,
    totalMarks,
    percentage,
    correctCount,
    totalQuestions: evaluatedAnswers.length,
    topicPerformance,
    weakTopics,
    evaluationModelUsed,
    submittedAt: new Date(),
  });

  await ActivityLog.create({
    userId,
    type: 'quiz_completed',
    documentId: quiz.documentIds[0] || null,
    resourceId: quiz._id,
    resourceType: 'quiz',
    documentTitle: quiz.title,
    message: `Scored ${score}/${totalMarks} (${percentage}%) on "${quiz.title}".`,
  }).catch(() => {});

  return attempt.toJSON();
}

export async function listQuizAttempts(userId, quizId = null) {
  const filter = { userId };
  if (quizId) {
    if (!mongoose.isValidObjectId(quizId)) {
      throw new AppError('Invalid quiz identifier.', 400, 'INVALID_QUIZ_ID');
    }
    filter.quizId = quizId;
  }

  const attempts = await QuizAttempt.find(filter)
    .select('-answers')
    .sort({ submittedAt: -1 })
    .limit(50);

  return attempts.map((a) => a.toJSON());
}

export async function getOwnedQuizAttempt(userId, attemptId) {
  if (!mongoose.isValidObjectId(attemptId)) {
    throw new AppError('Invalid attempt identifier.', 400, 'INVALID_ATTEMPT_ID');
  }

  const attempt = await QuizAttempt.findOne({ _id: attemptId, userId });
  if (!attempt) {
    throw new AppError('Quiz attempt not found.', 404, 'ATTEMPT_NOT_FOUND');
  }

  return attempt.toJSON();
}

export async function deleteOwnedQuiz(userId, quizId) {
  const quiz = await getOwnedQuiz(userId, quizId, { forTaking: false });
  await Promise.all([
    QuizAttempt.deleteMany({ quizId: quiz._id, userId }),
    Quiz.deleteOne({ _id: quiz._id, userId }),
    ActivityLog.deleteMany({ resourceId: quiz._id, resourceType: 'quiz', userId }),
  ]);
  return { deletedId: String(quiz._id) };
}
