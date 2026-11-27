import Document from '../models/Document.js';
import Quiz from '../models/Quiz.js';
import QuizAttempt from '../models/QuizAttempt.js';
import AnswerPaperSession from '../models/AnswerPaperSession.js';
import LearningPath from '../models/LearningPath.js';
import ActivityLog from '../models/ActivityLog.js';
import { AppError } from '../utils/AppError.js';
import { requestGeminiJson } from './aiService.js';

export const EVALUATION_THRESHOLDS = {
  minQuestionsForClassification: 2,
  strongMinPercentage: 75,
  masteredMinPercentage: 85,
  masteredMinAttempts: 2,
  improvingMinPercentage: 50,
  trendMinAttempts: 2,
  trendDeltaThreshold: 8,
};

function classifyTopicPerformance({ questionsAttempted, attemptsCount, percentage, trend }) {
  const {
    minQuestionsForClassification,
    strongMinPercentage,
    masteredMinPercentage,
    masteredMinAttempts,
    improvingMinPercentage,
  } = EVALUATION_THRESHOLDS;

  if (questionsAttempted < minQuestionsForClassification || percentage === null) {
    return {
      classification: 'Insufficient data',
      masteryStatus: 'Not enough attempts',
    };
  }

  if (percentage >= strongMinPercentage && trend !== 'declining') {
    const mastered =
      percentage >= masteredMinPercentage && attemptsCount >= masteredMinAttempts;
    return {
      classification: 'Strong',
      masteryStatus: mastered ? 'Mastered' : 'Proficient',
    };
  }

  if (percentage >= improvingMinPercentage && trend === 'improving') {
    return {
      classification: 'Improving',
      masteryStatus: 'Progressing',
    };
  }

  return {
    classification: 'Needs practice',
    masteryStatus: percentage < 50 ? 'Critical gap' : 'Needs revision',
  };
}

function computeTrendFromHistory(history) {
  if (!Array.isArray(history) || history.length < EVALUATION_THRESHOLDS.trendMinAttempts) {
    return { trend: 'insufficient_history', trendDelta: null };
  }

  const earlier = history.slice(0, -1);
  const earlierAvg = earlier.reduce((s, pt) => s + pt.percentage, 0) / earlier.length;
  const latestPct = history[history.length - 1].percentage;
  const delta = Math.round(latestPct - earlierAvg);

  if (delta >= EVALUATION_THRESHOLDS.trendDeltaThreshold) {
    return { trend: 'improving', trendDelta: delta };
  }
  if (delta <= -EVALUATION_THRESHOLDS.trendDeltaThreshold) {
    return { trend: 'declining', trendDelta: delta };
  }
  return { trend: 'stable', trendDelta: delta };
}

function formatTrendLabel(trend, delta) {
  if (trend === 'insufficient_history' || delta === null) {
    return 'Single data point';
  }
  if (trend === 'improving') return `Improving (+${delta}%)`;
  if (trend === 'declining') return `Declining (${delta}%)`;
  return `Stable (${delta >= 0 ? `+${delta}` : delta}%)`;
}

export async function computeUserEvaluation(userId) {
  const [attempts, quizzes, answerPaperSessions, learningPaths, completedDocs, recentLogs] =
    await Promise.all([
      QuizAttempt.find({ userId }).sort({ submittedAt: 1 }).lean(),
      Quiz.find({ userId })
        .select('_id title difficulty totalMarks documentIds documentSnapshots')
        .lean(),
      AnswerPaperSession.find({ userId }).sort({ createdAt: 1 }).lean(),
      LearningPath.find({ userId })
        .select('_id title progress documentIds updatedAt')
        .lean(),
      Document.find({ userId, status: 'completed' }).select('_id title analyzedAt').lean(),
      ActivityLog.find({ userId }).sort({ createdAt: -1 }).limit(15).lean(),
    ]);

  const existingDocIds = new Set(completedDocs.map((d) => String(d._id)));
  const docsById = new Map(completedDocs.map((d) => [String(d._id), d]));
  const quizzesById = new Map(quizzes.map((q) => [String(q._id), q]));

  // 1. Aggregate Quiz Metrics & Topic Analysis without double-counting attempts
  let totalQuestionsAttempted = 0;
  let mcqAttempted = 0;
  let mcqCorrect = 0;
  let shortAttempted = 0;
  let shortMarksAwarded = 0;
  let shortMaxMarks = 0;

  const uniqueQuizIds = new Set();
  const topicMap = new Map();
  const mistakeBuckets = new Map();

  for (const attempt of attempts) {
    const attemptQuizId = String(attempt.quizId);
    uniqueQuizIds.add(attemptQuizId);
    const quizMeta = quizzesById.get(attemptQuizId) || null;
    const attemptTopicSlice = new Map();

    for (const ans of attempt.answers || []) {
      totalQuestionsAttempted += 1;
      const maxMarks = Number(ans.maxMarks) || 1;
      const marksAwarded = Math.min(Math.max(0, Number(ans.marksAwarded) || 0), maxMarks);

      if (ans.type === 'mcq') {
        mcqAttempted += 1;
        if (ans.isCorrect) mcqCorrect += 1;
      } else {
        shortAttempted += 1;
        shortMarksAwarded += marksAwarded;
        shortMaxMarks += maxMarks;
      }

      const rawTopic = typeof ans.topic === 'string' && ans.topic.trim() ? ans.topic.trim() : 'General';
      const topicKey = rawTopic.toLowerCase();

      const slice = attemptTopicSlice.get(topicKey) || {
        displayName: rawTopic,
        marksAwarded: 0,
        maxMarks: 0,
        correctCount: 0,
        questionsCount: 0,
      };
      slice.marksAwarded += marksAwarded;
      slice.maxMarks += maxMarks;
      slice.correctCount += ans.isCorrect ? 1 : 0;
      slice.questionsCount += 1;
      attemptTopicSlice.set(topicKey, slice);

      // Track repeated mistakes on failed/low-scoring questions
      if (!ans.isCorrect || marksAwarded < maxMarks * 0.6) {
        const refDocId =
          ans.sourceReferences?.[0]?.documentId &&
          existingDocIds.has(String(ans.sourceReferences[0].documentId))
            ? String(ans.sourceReferences[0].documentId)
            : quizMeta?.documentIds?.find((id) => existingDocIds.has(String(id)))
              ? String(quizMeta.documentIds.find((id) => existingDocIds.has(String(id))))
              : null;

        const mBucket = mistakeBuckets.get(topicKey) || {
          topic: rawTopic,
          missCount: 0,
          attemptIds: new Set(),
          sampleQuestions: [],
          relatedQuizIds: new Set(),
          relatedDocIds: new Set(),
        };
        mBucket.missCount += 1;
        mBucket.attemptIds.add(String(attempt._id));
        if (quizMeta) mBucket.relatedQuizIds.add(String(quizMeta._id));
        if (refDocId) mBucket.relatedDocIds.add(refDocId);
        if (ans.question && mBucket.sampleQuestions.length < 3) {
          mBucket.sampleQuestions.push(ans.question.slice(0, 140));
        }
        mistakeBuckets.set(topicKey, mBucket);
      }
    }

    // Roll attempt-level topic slices into cumulative topicMap
    for (const [topicKey, slice] of attemptTopicSlice.entries()) {
      const existing = topicMap.get(topicKey) || {
        topic: slice.displayName,
        attemptsCount: 0,
        questionsAttempted: 0,
        correctCount: 0,
        marksAwarded: 0,
        maxMarks: 0,
        history: [],
        relatedQuizIds: new Set(),
        relatedDocIds: new Set(),
      };

      existing.attemptsCount += 1;
      existing.questionsAttempted += slice.questionsCount;
      existing.correctCount += slice.correctCount;
      existing.marksAwarded += slice.marksAwarded;
      existing.maxMarks += slice.maxMarks;

      const slicePct = slice.maxMarks > 0 ? Math.round((slice.marksAwarded / slice.maxMarks) * 100) : 0;
      existing.history.push({
        attemptId: String(attempt._id),
        percentage: slicePct,
        submittedAt: attempt.submittedAt,
      });

      if (quizMeta) {
        existing.relatedQuizIds.add(String(quizMeta._id));
        for (const dId of quizMeta.documentIds || []) {
          if (existingDocIds.has(String(dId))) {
            existing.relatedDocIds.add(String(dId));
          }
        }
      }

      topicMap.set(topicKey, existing);
    }
  }

  const completedPapers = answerPaperSessions.filter((s) => s.status === 'completed');
  const failedPapersCount = answerPaperSessions.filter((s) => s.status === 'failed').length;
  const processingPapersCount = answerPaperSessions.filter((s) => s.status === 'processing').length;

  let totalPaperMarksAwarded = 0;
  let totalPaperMaxMarks = 0;
  const paperWeakFindings = [];
  const paperStrongFindings = [];
  const paperMistakeCounts = new Map();

  for (const paper of completedPapers) {
    const ev = paper.evaluation || {};
    totalPaperMarksAwarded += Number(ev.totalMarksAwarded) || 0;
    totalPaperMaxMarks += Number(ev.totalMaxMarks) || 0;

    for (const q of ev.questionEvaluations || []) {
      const maxM = Number(q.maxMarks) || 1;
      const awardedM = Math.min(Math.max(0, Number(q.marksAwarded) || 0), maxM);
      const qPct = Math.round((awardedM / maxM) * 100);

      if (qPct >= 75) {
        paperStrongFindings.push({
          source: 'answer_paper',
          sessionId: String(paper._id),
          sessionTitle: paper.title,
          label: `${paper.title} • Q${q.questionNumber}`,
          detail: `Scored ${awardedM}/${maxM} marks (${qPct}%) on "${q.questionText.slice(0, 90)}"`,
          percentage: qPct,
        });
      } else if (
        q.status === 'incorrect' ||
        q.status === 'missing' ||
        q.status === 'unreadable' ||
        qPct < 60
      ) {
        paperWeakFindings.push({
          source: 'answer_paper',
          sessionId: String(paper._id),
          sessionTitle: paper.title,
          label: `${paper.title} • Q${q.questionNumber}`,
          status: q.status,
          detail: `Scored ${awardedM}/${maxM} marks (${qPct}%, status: ${q.status}). ${
            q.missingPoints?.length ? `Missing: ${q.missingPoints.slice(0, 2).join('; ')}` : q.feedback || ''
          }`.trim(),
          percentage: qPct,
        });
      }

      for (const pt of [...(q.missingPoints || []), ...(q.corrections || [])]) {
        const cleanPt = String(pt || '').trim();
        if (!cleanPt) continue;
        const key = cleanPt.toLowerCase();
        const entry = paperMistakeCounts.get(key) || { text: cleanPt, count: 0, sessions: new Set() };
        entry.count += 1;
        entry.sessions.add(paper.title);
        paperMistakeCounts.set(key, entry);
      }
    }
  }

  // Build final Topic-wise Analysis array
  const topicAnalysis = [...topicMap.values()]
    .map((t) => {
      const percentage =
        t.maxMarks > 0 ? Math.round((t.marksAwarded / t.maxMarks) * 100) : null;
      const { trend, trendDelta } = computeTrendFromHistory(t.history);
      const { classification, masteryStatus } = classifyTopicPerformance({
        questionsAttempted: t.questionsAttempted,
        attemptsCount: t.attemptsCount,
        percentage,
        trend,
      });

      return {
        topic: t.topic,
        attemptsCount: t.attemptsCount,
        questionsAttempted: t.questionsAttempted,
        correctCount: t.correctCount,
        marksAwarded: Math.round(t.marksAwarded * 100) / 100,
        maxMarks: t.maxMarks,
        percentage,
        classification,
        masteryStatus,
        trend,
        trendDelta,
        trendLabel: formatTrendLabel(trend, trendDelta),
        history: t.history.slice(-10),
        relatedQuizIds: [...t.relatedQuizIds],
        relatedDocIds: [...t.relatedDocIds],
      };
    })
    .sort((a, b) => (a.percentage ?? 0) - (b.percentage ?? 0));

  const strongTopics = topicAnalysis.filter((t) => t.classification === 'Strong');
  const needsPracticeTopics = topicAnalysis.filter((t) => t.classification === 'Needs practice');
  const improvingTopics = topicAnalysis.filter((t) => t.classification === 'Improving');
  const insufficientDataTopics = topicAnalysis.filter(
    (t) => t.classification === 'Insufficient data'
  );

  // Quiz summary (null when no attempts)
  const averageQuizScore =
    attempts.length > 0
      ? Math.round(attempts.reduce((s, a) => s + (Number(a.percentage) || 0), 0) / attempts.length)
      : null;
  const bestQuizScore =
    attempts.length > 0
      ? Math.max(...attempts.map((a) => Number(a.percentage) || 0))
      : null;
  const latestQuizScore =
    attempts.length > 0 ? Number(attempts[attempts.length - 1].percentage) : null;
  const mcqAccuracy =
    mcqAttempted > 0 ? Math.round((mcqCorrect / mcqAttempted) * 100) : null;
  const shortAnswerPercentage =
    shortMaxMarks > 0 ? Math.round((shortMarksAwarded / shortMaxMarks) * 100) : null;

  // Answer Paper summary (null when no completed sessions)
  const answerPaperAverage =
    completedPapers.length > 0
      ? Math.round(
          completedPapers.reduce((s, p) => s + (Number(p.evaluation?.percentage) || 0), 0) /
            completedPapers.length
        )
      : null;
  const answerPaperLatest =
    completedPapers.length > 0
      ? Math.round(Number(completedPapers[completedPapers.length - 1].evaluation?.percentage) || 0)
      : null;

  // Combined overall performance (equal per-assessment percentage weighting)
  const assessmentPercentages = [
    ...attempts.map((a) => Number(a.percentage) || 0),
    ...completedPapers.map((p) => Number(p.evaluation?.percentage) || 0),
  ];
  const overallPct =
    assessmentPercentages.length > 0
      ? Math.round(
          assessmentPercentages.reduce((sum, val) => sum + val, 0) / assessmentPercentages.length
        )
      : null;

  let overallStatusLabel = 'Insufficient data';
  if (overallPct !== null) {
    if (overallPct >= 75) overallStatusLabel = 'Strong';
    else if (overallPct >= 55) overallStatusLabel = 'Developing';
    else overallStatusLabel = 'Needs improvement';
  }

  const basisParts = [];
  if (attempts.length > 0) {
    basisParts.push(`${attempts.length} quiz attempt${attempts.length === 1 ? '' : 's'}`);
  }
  if (completedPapers.length > 0) {
    basisParts.push(
      `${completedPapers.length} evaluated answer paper${completedPapers.length === 1 ? '' : 's'}`
    );
  }

  // Learning Path progress
  let totalPathLessons = 0;
  let completedPathLessons = 0;
  let inProgressPathLessons = 0;
  const pathSummaries = learningPaths.map((p) => {
    const prog = p.progress || {};
    totalPathLessons += prog.totalLessons || 0;
    completedPathLessons += prog.completedLessons || 0;
    inProgressPathLessons += prog.inProgressLessons || 0;
    return {
      id: String(p._id),
      title: p.title,
      percentage: prog.percentage || 0,
      completedLessons: prog.completedLessons || 0,
      totalLessons: prog.totalLessons || 0,
      updatedAt: p.updatedAt,
    };
  });

  const learningPathPercentage =
    totalPathLessons > 0 ? Math.round((completedPathLessons / totalPathLessons) * 100) : null;

  // Score Progression timeline across quizzes & answer papers
  const scoreProgression = [
    ...attempts.map((a) => ({
      id: String(a._id),
      kind: 'quiz',
      resourceId: String(a.quizId),
      title: a.quizTitle,
      percentage: Number(a.percentage) || 0,
      scoreLabel: `${a.score}/${a.totalMarks} marks`,
      attemptNumber: a.attemptNumber,
      timestamp: a.submittedAt || a.createdAt,
    })),
    ...completedPapers.map((p) => ({
      id: String(p._id),
      kind: 'answer_paper',
      resourceId: String(p._id),
      title: p.title,
      percentage: Math.round(Number(p.evaluation?.percentage) || 0),
      scoreLabel: `${p.evaluation?.totalMarksAwarded ?? 0}/${p.evaluation?.totalMaxMarks ?? 0} marks`,
      attemptNumber: null,
      timestamp: p.evaluatedAt || p.updatedAt || p.createdAt,
    })),
  ]
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    .slice(-25);

  let progressionDelta = null;
  if (scoreProgression.length >= 2) {
    const first = scoreProgression[0].percentage;
    const last = scoreProgression[scoreProgression.length - 1].percentage;
    progressionDelta = last - first;
  }

  // Strengths, Weaknesses, Repeated Mistakes
  const strengths = [
    ...strongTopics.map((t) => ({
      type: 'topic',
      title: t.topic,
      detail: `${t.percentage}% across ${t.questionsAttempted} question(s) in ${t.attemptsCount} quiz attempt(s) (${t.masteryStatus}).`,
      percentage: t.percentage,
    })),
    ...paperStrongFindings.slice(0, 4).map((f) => ({
      type: 'answer_paper',
      title: f.label,
      detail: f.detail,
      percentage: f.percentage,
    })),
  ];

  const weaknesses = [
    ...needsPracticeTopics.map((t) => ({
      type: 'topic',
      title: t.topic,
      detail: `${t.percentage}% across ${t.questionsAttempted} question(s) (${t.correctCount}/${t.questionsAttempted} passed). Needs targeted revision.`,
      percentage: t.percentage,
    })),
    ...paperWeakFindings.slice(0, 5).map((f) => ({
      type: 'answer_paper',
      title: f.label,
      detail: f.detail,
      percentage: f.percentage,
    })),
  ];

  const repeatedMistakes = [
    ...[...mistakeBuckets.values()]
      .filter((b) => b.missCount >= 2)
      .sort((a, b) => b.missCount - a.missCount)
      .map((b) => ({
        type: 'quiz_topic',
        topic: b.topic,
        occurrences: b.missCount,
        attemptsAffected: b.attemptIds.size,
        detail: `Missed ${b.missCount} questions in "${b.topic}" across ${b.attemptIds.size} quiz attempt(s).`,
        sampleQuestions: b.sampleQuestions,
      })),
    ...[...paperMistakeCounts.values()]
      .filter((entry) => entry.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 4)
      .map((entry) => ({
        type: 'answer_paper_gap',
        topic: 'Written Exam Gaps',
        occurrences: entry.count,
        attemptsAffected: entry.sessions.size,
        detail: `Repeated gap noted ${entry.count} times: "${entry.text}"`,
        sampleQuestions: [...entry.sessions],
      })),
  ];

  // Grounded Personalized Recommendations linking only to valid surviving resources
  const recommendations = [];

  for (const weakTopic of needsPracticeTopics.slice(0, 2)) {
    const survivingQuizId = weakTopic.relatedQuizIds.find((id) => quizzesById.has(id));
    const survivingDocId = weakTopic.relatedDocIds.find((id) => existingDocIds.has(id));

    recommendations.push({
      id: `rec_weak_${weakTopic.topic.toLowerCase().replace(/\s+/g, '_')}`,
      priority: 'high',
      category: 'weak_topic',
      title: `Practice weak topic: ${weakTopic.topic}`,
      reason: `Current accuracy on "${weakTopic.topic}" is ${weakTopic.percentage}% across ${weakTopic.questionsAttempted} question(s).`,
      actionLabel: survivingQuizId ? 'Retry Source Quiz' : 'Generate Targeted Quiz',
      actionPath: survivingQuizId ? `/quiz-practice?quiz=${survivingQuizId}` : '/quiz-practice',
      secondaryActionLabel: survivingDocId
        ? `Review "${docsById.get(survivingDocId)?.title}"`
        : null,
      secondaryActionPath: survivingDocId ? `/document-analysis?doc=${survivingDocId}` : null,
    });
  }

  if (paperWeakFindings.length > 0) {
    const firstPaperWeak = paperWeakFindings[0];
    recommendations.push({
      id: `rec_paper_${firstPaperWeak.sessionId}`,
      priority: 'high',
      category: 'answer_paper_revision',
      title: `Revise written response gaps in "${firstPaperWeak.sessionTitle}"`,
      reason: firstPaperWeak.detail,
      actionLabel: 'Inspect Answer Paper Report',
      actionPath: `/answer-paper-analyzer?session=${firstPaperWeak.sessionId}`,
    });
  }

  const incompletePath = pathSummaries.find((p) => p.percentage < 100);
  if (incompletePath) {
    recommendations.push({
      id: `rec_path_${incompletePath.id}`,
      priority: 'medium',
      category: 'learning_path',
      title: `Continue Learning Path: ${incompletePath.title}`,
      reason: `Currently at ${incompletePath.percentage}% (${incompletePath.completedLessons}/${incompletePath.totalLessons} lessons completed).`,
      actionLabel: 'Continue Lessons',
      actionPath: `/learning-path?id=${incompletePath.id}`,
    });
  }

  if (attempts.length === 0 && completedDocs.length > 0) {
    recommendations.push({
      id: 'rec_first_quiz',
      priority: 'high',
      category: 'start_assessment',
      title: 'Take your first source-based quiz',
      reason: `You have ${completedDocs.length} analyzed document(s), but no quiz attempts recorded yet.`,
      actionLabel: 'Create Practice Quiz',
      actionPath: '/quiz-practice',
    });
  } else if (completedDocs.length === 0 && completedPapers.length === 0) {
    recommendations.push({
      id: 'rec_upload_first_doc',
      priority: 'high',
      category: 'onboarding',
      title: 'Upload study material or an exam paper to begin',
      reason: 'No analyzed documents, quizzes, or evaluated answer papers are recorded yet.',
      actionLabel: 'Upload Document',
      actionPath: '/document-analysis',
    });
  } else if (
    recommendations.length === 0 &&
    overallPct !== null &&
    overallPct >= 75 &&
    completedDocs.length > 0
  ) {
    recommendations.push({
      id: 'rec_challenge_hard_quiz',
      priority: 'low',
      category: 'stretch_goal',
      title: 'Challenge yourself with a Hard quiz or Key Insights synthesis',
      reason: `Your overall performance is ${overallPct}%. Reinforce retention with cross-document Key Insights.`,
      actionLabel: 'Explore Key Insights',
      actionPath: '/key-insights',
    });
  }

  const hasSufficientData = attempts.length > 0 || completedPapers.length > 0;

  return {
    hasSufficientData,
    thresholds: EVALUATION_THRESHOLDS,
    overview: {
      overallPerformance: overallPct,
      overallStatusLabel,
      basisCount: assessmentPercentages.length,
      basisDescription:
        basisParts.length > 0
          ? `Calculated from ${basisParts.join(' and ')}.`
          : 'No completed quizzes or evaluated answer papers yet.',
      totalQuizzesCompleted: attempts.length,
      uniqueQuizzesAttempted: uniqueQuizIds.size,
      totalQuizzesCreated: quizzes.length,
      questionsAttempted: totalQuestionsAttempted,
      averageQuizScore,
      bestQuizScore,
      latestQuizScore,
      mcqAttempted,
      mcqCorrect,
      mcqAccuracy,
      shortAttempted,
      shortAnswerPercentage,
      answerPapersEvaluated: completedPapers.length,
      answerPaperAveragePercentage: answerPaperAverage,
      answerPaperLatestPercentage: answerPaperLatest,
      strongTopicsCount: strongTopics.length,
      topicsNeedingImprovementCount: needsPracticeTopics.length,
      improvingTopicsCount: improvingTopics.length,
      insufficientDataTopicsCount: insufficientDataTopics.length,
      analyzedDocumentsCount: completedDocs.length,
    },
    topicAnalysis,
    strengths,
    weaknesses,
    repeatedMistakes,
    learningProgress: {
      scoreProgression,
      progressionDelta,
      learningPathSummary: {
        totalPaths: pathSummaries.length,
        totalLessons: totalPathLessons,
        completedLessons: completedPathLessons,
        inProgressLessons: inProgressPathLessons,
        overallPercentage: learningPathPercentage,
        paths: pathSummaries,
      },
      recentQuizAttempts: [...attempts]
        .reverse()
        .slice(0, 8)
        .map((a) => ({
          id: String(a._id),
          quizId: String(a.quizId),
          quizExists: quizzesById.has(String(a.quizId)),
          quizTitle: a.quizTitle,
          difficulty: a.difficulty,
          attemptNumber: a.attemptNumber,
          score: a.score,
          totalMarks: a.totalMarks,
          percentage: a.percentage,
          weakTopics: a.weakTopics || [],
          submittedAt: a.submittedAt || a.createdAt,
        })),
      recentAnswerPapers: [...completedPapers]
        .reverse()
        .slice(0, 6)
        .map((p) => ({
          id: String(p._id),
          title: p.title,
          totalMarksAwarded: p.evaluation?.totalMarksAwarded ?? 0,
          totalMaxMarks: p.evaluation?.totalMaxMarks ?? 0,
          percentage: p.evaluation?.percentage ?? 0,
          evaluatedAt: p.evaluatedAt || p.updatedAt,
        })),
      answerPaperQueueCounts: {
        completed: completedPapers.length,
        failed: failedPapersCount,
        processing: processingPapersCount,
      },
      recentActivity: recentLogs.map((log) => ({
        id: String(log._id),
        type: log.type,
        resourceId: log.resourceId ? String(log.resourceId) : null,
        resourceType: log.resourceType,
        documentId: log.documentId ? String(log.documentId) : null,
        documentTitle: log.documentTitle || '',
        message: log.message,
        createdAt: log.createdAt,
      })),
    },
    recommendations,
    computedAt: new Date(),
  };
}

export function validateEvaluationAiBrief(rawData, modelUsed) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError(
      'AI returned an invalid evaluation summary structure.',
      502,
      'AI_INVALID_SCHEMA'
    );
  }

  const executiveSummary =
    typeof rawData.executiveSummary === 'string' ? rawData.executiveSummary.trim() : '';
  if (!executiveSummary) {
    throw new AppError(
      'AI returned an empty evaluation narrative.',
      502,
      'AI_INCOMPLETE_OUTPUT'
    );
  }

  const toCleanList = (arr, max = 5) =>
    Array.isArray(arr)
      ? arr.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean).slice(0, max)
      : [];

  return {
    headline:
      typeof rawData.headline === 'string' && rawData.headline.trim()
        ? rawData.headline.trim().slice(0, 160)
        : 'Performance Pattern Analysis',
    executiveSummary: executiveSummary.slice(0, 1200),
    patternObservations: toCleanList(rawData.patternObservations, 5),
    priorityRevisionPlan: toCleanList(rawData.priorityRevisionPlan, 5),
    studyAdvice:
      typeof rawData.studyAdvice === 'string' ? rawData.studyAdvice.trim().slice(0, 600) : '',
    modelUsed,
    numericMetricsSource: 'backend_verified',
    generatedAt: new Date(),
  };
}

export async function generateEvaluationAiBrief(userId, aiClientOverride = null) {
  const evaluation = await computeUserEvaluation(userId);

  if (!evaluation.hasSufficientData) {
    throw new AppError(
      'Complete at least one quiz attempt or answer paper evaluation before generating an AI evaluation summary.',
      400,
      'INSUFFICIENT_EVALUATION_DATA'
    );
  }

  const compactMetrics = {
    overview: evaluation.overview,
    topicAnalysis: evaluation.topicAnalysis.slice(0, 15).map((t) => ({
      topic: t.topic,
      attemptsCount: t.attemptsCount,
      questionsAttempted: t.questionsAttempted,
      percentage: t.percentage,
      classification: t.classification,
      trend: t.trend,
      trendDelta: t.trendDelta,
    })),
    strengths: evaluation.strengths.slice(0, 5),
    weaknesses: evaluation.weaknesses.slice(0, 6),
    repeatedMistakes: evaluation.repeatedMistakes.slice(0, 5),
    progressionDelta: evaluation.learningProgress.progressionDelta,
    learningPathOverallPercentage:
      evaluation.learningProgress.learningPathSummary.overallPercentage,
  };

  const prompt = `You are KNOWORA's Academic Learning Evaluator.
Analyze the verified student performance metrics below and explain genuine learning patterns and concrete next study steps.

Strict Rules:
- Do NOT invent new scores, percentages, topics, or claims not supported by the metrics below.
- Do NOT override any calculated percentages or classifications.
- Avoid generic empty praise. Cite exact topics and verified numbers from the data provided.
- If data is limited (e.g., single attempt), explicitly acknowledge that limitation.

Verified Performance Data:
${JSON.stringify(compactMetrics, null, 2)}

Return ONE valid JSON object matching this exact schema:
{
  "headline": "Short concise assessment headline",
  "executiveSummary": "2-3 sentence honest synthesis of performance grounded in the exact numbers above",
  "patternObservations": [
    "Observed pattern grounded in topic percentages, MCQ vs short-answer split, or historical trend"
  ],
  "priorityRevisionPlan": [
    "Specific actionable revision step referencing weak topics or repeated mistakes"
  ],
  "studyAdvice": "1-2 sentences of focused study advice"
}`;

  const { data: rawAiData, modelUsed } = await requestGeminiJson({
    prompt,
    temperature: 0.2,
    userId,
    aiClientOverride,
  });

  return validateEvaluationAiBrief(rawAiData, modelUsed);
}
