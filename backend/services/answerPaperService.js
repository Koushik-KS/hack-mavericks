import crypto from 'node:crypto';
import path from 'node:path';
import mongoose from 'mongoose';
import AnswerPaperSession from '../models/AnswerPaperSession.js';
import ActivityLog from '../models/ActivityLog.js';
import { getEnv } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import {
  deriveDocumentTitle,
  sanitizeDisplayFilename,
} from '../middleware/uploadMiddleware.js';
import {
  buildAnswerPaperStorageKey,
  cleanupTempFile,
  deleteAnswerPaperSessionFiles,
  detectUploadedFileType,
  moveTempFileToAnswerPaperStorage,
  readAnswerPaperBuffer,
} from './storageService.js';
import { extractPdfContent } from './pdfExtractionService.js';
import { requestGeminiJson } from './aiService.js';

const MAX_COMBINED_SHEET_BYTES = 35 * 1024 * 1024;
const activeEvaluations = new Set();

const MIME_TO_EXT = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

const VALID_EVAL_STATUSES = new Set(['answered', 'partial', 'incorrect', 'missing', 'unreadable']);

function normalizeQuestionNum(value = '') {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/^q(uestion)?[\s.:_-]*/i, '')
    .replace(/\s+/g, '');
}

export function validateExtractedQuestions(rawData) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError('Failed to extract structured questions from question paper.', 502, 'AI_INVALID_SCHEMA');
  }

  const rawQuestions = Array.isArray(rawData.questions) ? rawData.questions : [];
  const questions = [];
  const warnings = [];
  let inferredDefaultMarks = false;

  for (let i = 0; i < rawQuestions.length && questions.length < 50; i += 1) {
    const item = rawQuestions[i];
    if (!item || typeof item !== 'object') continue;

    const questionText = typeof item.questionText === 'string' ? item.questionText.trim() : '';
    if (!questionText) continue;

    const questionNumber =
      typeof item.questionNumber === 'string' || typeof item.questionNumber === 'number'
        ? String(item.questionNumber).trim()
        : String(questions.length + 1);

    const parsedMarks = Number(item.maxMarks);
    let maxMarks = 5;
    if (Number.isFinite(parsedMarks) && parsedMarks >= 0.5 && parsedMarks <= 200) {
      maxMarks = Math.round(parsedMarks * 100) / 100;
    } else {
      inferredDefaultMarks = true;
    }

    const rubricHints = Array.isArray(item.rubricHints)
      ? item.rubricHints
          .map((h) => (typeof h === 'string' ? h.trim() : ''))
          .filter(Boolean)
          .slice(0, 6)
      : [];

    questions.push({
      questionNumber: questionNumber.slice(0, 30),
      questionText: questionText.slice(0, 2000),
      maxMarks,
      rubricHints,
    });
  }

  if (questions.length === 0) {
    throw new AppError(
      'No readable questions could be extracted from the uploaded question paper.',
      422,
      'NO_QUESTIONS_FOUND'
    );
  }

  if (inferredDefaultMarks) {
    warnings.push(
      'One or more questions did not specify printed marks on the question paper; defaulted to 5 marks per question.'
    );
  }

  return { questions, warnings };
}

/**
 * Strictly validates AI question-wise evaluation against authoritative question maximums
 * and computes final totals and percentage in backend JavaScript.
 */
export function validateAndComputeAnswerPaperEvaluation(
  rawData,
  questions,
  modelUsed,
  extraWarnings = []
) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError('AI returned an invalid answer evaluation structure.', 502, 'AI_INVALID_SCHEMA');
  }

  const rawEvals = Array.isArray(rawData.questionEvaluations) ? rawData.questionEvaluations : [];
  const evalByNormNumber = new Map();

  for (const item of rawEvals) {
    if (!item || typeof item !== 'object') continue;
    const key = normalizeQuestionNum(item.questionNumber);
    if (key && !evalByNormNumber.has(key)) {
      evalByNormNumber.set(key, item);
    }
  }

  const questionEvaluations = questions.map((q, idx) => {
    const normKey = normalizeQuestionNum(q.questionNumber);
    const matched = evalByNormNumber.get(normKey) || rawEvals[idx] || {};

    const rawStatus =
      typeof matched.status === 'string' ? matched.status.trim().toLowerCase() : 'missing';
    const status = VALID_EVAL_STATUSES.has(rawStatus) ? rawStatus : 'partial';

    let rawMarks = Number(matched.marksAwarded);
    if (!Number.isFinite(rawMarks) || rawMarks < 0) {
      rawMarks = 0;
    }

    // Never allow AI-generated marks to exceed question maximums
    let marksAwarded = Math.min(rawMarks, q.maxMarks);
    marksAwarded = Math.round(marksAwarded * 100) / 100;

    if ((status === 'missing' || status === 'unreadable' || status === 'incorrect') && marksAwarded > q.maxMarks * 0.25) {
      if (status === 'missing' || status === 'unreadable') {
        marksAwarded = 0;
      }
    }

    const toList = (arr) =>
      Array.isArray(arr)
        ? arr.map((s) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean).slice(0, 6)
        : [];

    const rawConf =
      typeof matched.confidence === 'string' ? matched.confidence.trim().toLowerCase() : 'medium';
    const confidence = ['high', 'medium', 'low'].includes(rawConf) ? rawConf : 'medium';

    return {
      questionNumber: q.questionNumber,
      questionText: q.questionText,
      maxMarks: q.maxMarks,
      marksAwarded,
      status,
      transcribedAnswer:
        typeof matched.transcribedAnswer === 'string'
          ? matched.transcribedAnswer.trim().slice(0, 3000)
          : '',
      rubricSummary:
        typeof matched.rubricSummary === 'string'
          ? matched.rubricSummary.trim().slice(0, 600)
          : '',
      strengths: toList(matched.strengths),
      missingPoints: toList(matched.missingPoints),
      corrections: toList(matched.corrections),
      feedback:
        typeof matched.feedback === 'string' && matched.feedback.trim()
          ? matched.feedback.trim().slice(0, 1200)
          : status === 'missing'
            ? 'No answer found for this question in the uploaded answer sheets.'
            : status === 'unreadable'
              ? 'Handwriting for this response could not be reliably read.'
              : 'Evaluated against rubric criteria.',
      modelAnswer:
        typeof matched.modelAnswer === 'string'
          ? matched.modelAnswer.trim().slice(0, 2000)
          : '',
      confidence,
    };
  });

  // Authoritative mathematical totals calculated in backend JS
  const totalMaxMarks =
    Math.round(questionEvaluations.reduce((sum, q) => sum + q.maxMarks, 0) * 100) / 100;
  const totalMarksAwarded =
    Math.round(questionEvaluations.reduce((sum, q) => sum + q.marksAwarded, 0) * 100) / 100;
  const percentage =
    totalMaxMarks > 0 ? Math.round((totalMarksAwarded / totalMaxMarks) * 10000) / 100 : 0;

  const unreadableNotes = Array.isArray(rawData.unreadableNotes)
    ? rawData.unreadableNotes
        .map((n) => (typeof n === 'string' ? n.trim() : ''))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  return {
    questionEvaluations,
    totalMarksAwarded,
    totalMaxMarks,
    percentage,
    overallSummary:
      typeof rawData.overallSummary === 'string' ? rawData.overallSummary.trim().slice(0, 1500) : '',
    unreadableNotes,
    warnings: [...new Set(extraWarnings)],
    aiGenerated: true,
    modelUsed,
  };
}

function buildQuestionExtractionPrompt(extractedText = '') {
  return `You are KNOWORA's Question Paper Parser.
Extract EVERY question, its question number, its maximum marks, and brief grading rubric hints from the uploaded question paper.

Rules:
- Preserve exact question numbers (e.g. "1", "2a", "Q3").
- Extract exact maximum marks printed for each question. If marks are not printed for a question, set maxMarks to null.
- Do NOT invent questions that are not on the paper.

${extractedText ? `Question paper extracted text:\n${extractedText}` : 'Read the attached question paper PDF directly.'}

Return ONE valid JSON object matching this exact schema:
{
  "questions": [
    {
      "questionNumber": "1",
      "questionText": "Full question prompt",
      "maxMarks": 5,
      "rubricHints": ["Expected key concept 1", "Expected key concept 2"]
    }
  ]
}`;
}

function buildAnswerEvaluationPrompt(questions) {
  return `You are KNOWORA's Strict Academic Examiner.
Read the attached handwritten student answer sheet(s) (PDFs and/or images) carefully using multimodal vision, match each written response to the corresponding question below, and evaluate it fairly with partial marks.

Authoritative Question Paper Questions:
${JSON.stringify(questions, null, 2)}

Evaluation Rules:
1. Transcribe the student's handwritten response for each question as faithfully as possible in "transcribedAnswer".
2. Match answers by question number or clear topical correspondence.
3. If a student did not attempt a question, set "status": "missing", "marksAwarded": 0, and note that it was missing.
4. If handwriting is illegible/unreadable for a question, set "status": "unreadable", "marksAwarded": 0, "confidence": "low", and record details in "unreadableNotes". Do NOT guess unreadable words as correct.
5. Award partial marks fairly when an answer shows partial understanding ("status": "partial").
6. NEVER award marksAwarded > maxMarks for any question.
7. Provide clear "rubricSummary", "strengths", "missingPoints", "corrections", constructive "feedback", and a concise "modelAnswer" for every question.

Return ONE valid JSON object matching this exact schema:
{
  "questionEvaluations": [
    {
      "questionNumber": "exact questionNumber from the list",
      "marksAwarded": 3.5,
      "status": "answered | partial | incorrect | missing | unreadable",
      "transcribedAnswer": "Transcribed student writing",
      "rubricSummary": "How marks were split against criteria",
      "strengths": ["What the student got right"],
      "missingPoints": ["Key points omitted"],
      "corrections": ["Specific corrections needed"],
      "feedback": "Constructive evaluation feedback",
      "modelAnswer": "Clear ideal answer worth full marks",
      "confidence": "high | medium | low"
    }
  ],
  "overallSummary": "2-3 sentence summary of overall student performance and priority areas to revise",
  "unreadableNotes": []
}`;
}

export async function recoverInterruptedAnswerPapers() {
  const result = await AnswerPaperSession.updateMany(
    { status: 'processing' },
    {
      $set: {
        status: 'failed',
        error: {
          code: 'EVALUATION_INTERRUPTED',
          message: 'Answer paper evaluation was interrupted by a server restart. Click Re-evaluate to retry.',
          stage: 'interrupted',
        },
      },
    }
  );
  if (result.modifiedCount > 0) {
    console.log(`[AnswerPaper] Recovered ${result.modifiedCount} interrupted session(s).`);
  }
}

export async function evaluateAnswerPaperSession(sessionId, aiClientOverride = null) {
  const key = String(sessionId);
  if (activeEvaluations.has(key)) {
    return null;
  }

  const session = await AnswerPaperSession.findById(sessionId).select(
    '+questionPaper.storageKey +answerSheets.storageKey'
  );
  if (!session) return null;

  activeEvaluations.add(key);
  let stage = 'question_extraction';

  try {
    session.status = 'processing';
    session.error = { code: '', message: '', stage: '' };
    await session.save();

    // Stage 1: Question paper extraction
    const qpBuffer = await readAnswerPaperBuffer(session.questionPaper.storageKey);
    let qpContents;
    let extractionSource = 'pdfjs';
    let pageCount = 0;

    try {
      const extracted = await extractPdfContent(qpBuffer);
      pageCount = extracted.pageCount;
      const combinedText = extracted.pages
        .map((p) => `[Page ${p.pageNumber}]\n${p.text}`)
        .join('\n\n')
        .slice(0, 90000);
      qpContents = buildQuestionExtractionPrompt(combinedText);
    } catch (err) {
      if (err instanceof AppError && err.code === 'NO_EXTRACTABLE_TEXT') {
        extractionSource = 'multimodal';
        qpContents = [
          { text: buildQuestionExtractionPrompt('') },
          { inlineData: { mimeType: 'application/pdf', data: qpBuffer.toString('base64') } },
        ];
      } else {
        throw err;
      }
    }

    const qpAiRes = await requestGeminiJson({
      contents: qpContents,
      temperature: 0.1,
      userId: session.userId,
      aiClientOverride,
    });

    const { questions, warnings: qpWarnings } = validateExtractedQuestions(qpAiRes.data);
    session.questionPaper.pageCount = pageCount;
    session.questionPaper.extractionSource = extractionSource;
    session.questionPaper.questions = questions;
    await session.save();

    // Stage 2: Multimodal handwritten answer sheet evaluation
    stage = 'handwriting_evaluation';
    const sheetParts = [];
    for (let i = 0; i < session.answerSheets.length; i += 1) {
      const sheet = session.answerSheets[i];
      const buf = await readAnswerPaperBuffer(sheet.storageKey);
      sheetParts.push({
        text: `Answer Sheet ${i + 1}: ${sheet.originalFilename} (${sheet.mimeType})`,
      });
      sheetParts.push({
        inlineData: {
          mimeType: sheet.mimeType,
          data: buf.toString('base64'),
        },
      });
    }

    const evalAiRes = await requestGeminiJson({
      contents: [{ text: buildAnswerEvaluationPrompt(questions) }, ...sheetParts],
      temperature: 0.15,
      userId: session.userId,
      aiClientOverride,
    });

    const evaluation = validateAndComputeAnswerPaperEvaluation(
      evalAiRes.data,
      questions,
      evalAiRes.modelUsed,
      qpWarnings
    );

    session.evaluation = evaluation;
    session.status = 'completed';
    session.error = { code: '', message: '', stage: '' };
    session.evaluatedAt = new Date();
    await session.save();

    await ActivityLog.create({
      userId: session.userId,
      type: 'answer_paper_evaluated',
      resourceId: session._id,
      resourceType: 'answer_paper',
      documentTitle: session.title,
      message: `Evaluated "${session.title}": ${evaluation.totalMarksAwarded}/${evaluation.totalMaxMarks} (${evaluation.percentage}%).`,
    }).catch(() => {});

    return session.toJSON();
  } catch (error) {
    const safeMessage =
      error instanceof AppError
        ? error.message
        : 'Answer paper evaluation failed. Please check your files and retry.';
    const safeCode = error instanceof AppError ? error.code : 'EVALUATION_FAILED';

    console.error(`[AnswerPaper] Session ${sessionId} failed at ${stage}: ${safeCode} - ${safeMessage}`);

    session.status = 'failed';
    session.error = {
      code: safeCode,
      message: safeMessage,
      stage,
    };
    await session.save();

    await ActivityLog.create({
      userId: session.userId,
      type: 'answer_paper_failed',
      resourceId: session._id,
      resourceType: 'answer_paper',
      documentTitle: session.title,
      message: `Evaluation failed for "${session.title}": ${safeMessage}`,
    }).catch(() => {});

    return session.toJSON();
  } finally {
    activeEvaluations.delete(key);
  }
}

export async function createAnswerPaperSession(
  userId,
  { title = '', questionPaperFile, answerSheetFiles = [], triggerBackground = true }
) {
  const { maxPdfSizeBytes, maxPdfSizeMb } = getEnv();
  const allUploaded = [
    ...(questionPaperFile ? [questionPaperFile] : []),
    ...(Array.isArray(answerSheetFiles) ? answerSheetFiles : []),
  ];

  const cleanupAll = () => Promise.all(allUploaded.map((f) => cleanupTempFile(f.path)));

  try {
    if (!questionPaperFile) {
      throw new AppError('Please upload a question paper PDF.', 400, 'MISSING_QUESTION_PAPER');
    }

    if (!Array.isArray(answerSheetFiles) || answerSheetFiles.length === 0) {
      throw new AppError(
        'Please upload at least one handwritten answer sheet (PDF or image).',
        400,
        'MISSING_ANSWER_SHEETS'
      );
    }

    if (answerSheetFiles.length > 10) {
      throw new AppError(
        'You can upload at most 10 answer sheet files per evaluation.',
        400,
        'TOO_MANY_SHEETS'
      );
    }

    // Validate Question Paper PDF strictly
    const qpName = sanitizeDisplayFilename(questionPaperFile.originalname);
    if (!qpName.toLowerCase().endsWith('.pdf')) {
      throw new AppError('Question paper must be a PDF file (.pdf).', 400, 'INVALID_QUESTION_PAPER_TYPE');
    }
    if (!questionPaperFile.size || questionPaperFile.size <= 0) {
      throw new AppError('Uploaded question paper PDF is empty.', 400, 'EMPTY_QUESTION_PAPER');
    }
    if (questionPaperFile.size > maxPdfSizeBytes) {
      throw new AppError(
        `Question paper exceeds maximum size of ${maxPdfSizeMb} MB.`,
        413,
        'FILE_TOO_LARGE'
      );
    }
    const qpDetected = await detectUploadedFileType(questionPaperFile.path);
    if (qpDetected !== 'application/pdf') {
      throw new AppError(
        'Question paper file content is not a valid PDF (missing %PDF signature).',
        400,
        'INVALID_PDF_SIGNATURE'
      );
    }

    // Validate Answer Sheets (PDF or PNG/JPEG/WEBP)
    const validatedSheets = [];
    let combinedSheetBytes = 0;

    for (let i = 0; i < answerSheetFiles.length; i += 1) {
      const sheetFile = answerSheetFiles[i];
      const sheetName = sanitizeDisplayFilename(sheetFile.originalname);
      if (!sheetFile.size || sheetFile.size <= 0) {
        throw new AppError(`Answer sheet "${sheetName}" is empty.`, 400, 'EMPTY_ANSWER_SHEET');
      }
      if (sheetFile.size > maxPdfSizeBytes) {
        throw new AppError(
          `Answer sheet "${sheetName}" exceeds ${maxPdfSizeMb} MB limit.`,
          413,
          'FILE_TOO_LARGE'
        );
      }

      combinedSheetBytes += sheetFile.size;
      if (combinedSheetBytes > MAX_COMBINED_SHEET_BYTES) {
        throw new AppError(
          'Combined answer sheets exceed the 35 MB multimodal processing limit.',
          413,
          'PAYLOAD_TOO_LARGE'
        );
      }

      const detectedMime = await detectUploadedFileType(sheetFile.path);
      if (!detectedMime) {
        throw new AppError(
          `Answer sheet "${sheetName}" must be a valid PDF, PNG, JPEG, or WEBP file.`,
          400,
          'UNSUPPORTED_SHEET_TYPE'
        );
      }

      validatedSheets.push({
        file: sheetFile,
        originalFilename: sheetName,
        detectedMime,
        ext: MIME_TO_EXT[detectedMime] || '.bin',
      });
    }

    const sessionId = new mongoose.Types.ObjectId();
    const qpStorageKey = buildAnswerPaperStorageKey(userId, sessionId, 'question_paper.pdf');
    await moveTempFileToAnswerPaperStorage(questionPaperFile.path, qpStorageKey);

    const storedSheets = [];
    for (let i = 0; i < validatedSheets.length; i += 1) {
      const item = validatedSheets[i];
      const sheetId = crypto.randomUUID();
      const key = buildAnswerPaperStorageKey(userId, sessionId, `sheet_${i + 1}${item.ext}`);
      await moveTempFileToAnswerPaperStorage(item.file.path, key);

      storedSheets.push({
        sheetId,
        originalFilename: item.originalFilename,
        mimeType: item.detectedMime,
        fileSize: item.file.size,
        storageKey: key,
      });
    }

    const derivedTitle =
      typeof title === 'string' && title.trim()
        ? title.trim().slice(0, 200)
        : deriveDocumentTitle(qpName);

    const session = await AnswerPaperSession.create({
      _id: sessionId,
      userId,
      title: derivedTitle,
      status: 'processing',
      questionPaper: {
        originalFilename: qpName,
        mimeType: 'application/pdf',
        fileSize: questionPaperFile.size,
        storageKey: qpStorageKey,
      },
      answerSheets: storedSheets,
    });

    if (triggerBackground) {
      setImmediate(() => {
        evaluateAnswerPaperSession(session._id).catch((err) => {
          console.error('[AnswerPaper] Background evaluation error:', err.message);
        });
      });
    }

    return session.toJSON();
  } catch (error) {
    await cleanupAll();
    throw error;
  }
}

export async function listAnswerPaperSessions(userId) {
  const sessions = await AnswerPaperSession.find({ userId })
    .select('-evaluation.questionEvaluations -questionPaper.questions')
    .sort({ createdAt: -1 })
    .limit(50);

  return sessions.map((s) => s.toJSON());
}

export async function getOwnedAnswerPaperSession(userId, sessionId) {
  if (!mongoose.isValidObjectId(sessionId)) {
    throw new AppError('Invalid answer paper session identifier.', 400, 'INVALID_SESSION_ID');
  }
  const session = await AnswerPaperSession.findOne({ _id: sessionId, userId });
  if (!session) {
    throw new AppError('Answer paper evaluation report not found.', 404, 'REPORT_NOT_FOUND');
  }
  return session.toJSON();
}

export async function reevaluateAnswerPaperSession(userId, sessionId) {
  if (!mongoose.isValidObjectId(sessionId)) {
    throw new AppError('Invalid answer paper session identifier.', 400, 'INVALID_SESSION_ID');
  }
  const existing = await AnswerPaperSession.findOne({ _id: sessionId, userId });
  if (!existing) {
    throw new AppError('Answer paper evaluation report not found.', 404, 'REPORT_NOT_FOUND');
  }

  if (activeEvaluations.has(String(existing._id)) || existing.status === 'processing') {
    throw new AppError(
      'This answer paper is already being evaluated.',
      409,
      'EVALUATION_IN_PROGRESS'
    );
  }

  existing.status = 'processing';
  existing.error = { code: '', message: '', stage: '' };
  await existing.save();

  setImmediate(() => {
    evaluateAnswerPaperSession(existing._id).catch((err) => {
      console.error('[AnswerPaper] Background re-evaluation error:', err.message);
    });
  });

  return existing.toJSON();
}

export function formatAnswerPaperMarkdownReport(session) {
  const ev = session.evaluation || {};
  const lines = [
    `# KNOWORA Answer Paper Evaluation Report`,
    ``,
    `- **Title:** ${session.title}`,
    `- **Question Paper:** ${session.questionPaper?.originalFilename || '—'}`,
    `- **Answer Sheets:** ${(session.answerSheets || []).map((s) => s.originalFilename).join(', ')}`,
    `- **Final Score:** ${ev.totalMarksAwarded ?? 0} / ${ev.totalMaxMarks ?? 0} (${ev.percentage ?? 0}%)`,
    `- **Evaluated At:** ${session.evaluatedAt ? new Date(session.evaluatedAt).toISOString() : '—'}`,
    `- **AI Model:** ${ev.modelUsed || 'Gemini'}`,
    ``,
    `## Overall Summary`,
    ev.overallSummary || 'No summary provided.',
    ``,
    `## Question-Wise Breakdown`,
  ];

  for (const q of ev.questionEvaluations || []) {
    lines.push(
      `### Question ${q.questionNumber} (${q.marksAwarded} / ${q.maxMarks} marks • ${q.status.toUpperCase()})`,
      `**Prompt:** ${q.questionText}`,
      ``,
      `**Transcribed Student Answer:** ${q.transcribedAnswer || '[None / Unreadable]'}`,
      ``,
      `**Feedback:** ${q.feedback}`,
      q.missingPoints?.length ? `**Missing Points:** ${q.missingPoints.join('; ')}` : '',
      q.corrections?.length ? `**Corrections:** ${q.corrections.join('; ')}` : '',
      q.modelAnswer ? `**Model Answer:** ${q.modelAnswer}` : '',
      ``
    );
  }

  return lines.filter((line) => line !== undefined).join('\n');
}

export async function deleteOwnedAnswerPaperSession(userId, sessionId) {
  if (!mongoose.isValidObjectId(sessionId)) {
    throw new AppError('Invalid answer paper session identifier.', 400, 'INVALID_SESSION_ID');
  }
  const session = await AnswerPaperSession.findOne({ _id: sessionId, userId });
  if (!session) {
    throw new AppError('Answer paper evaluation report not found.', 404, 'REPORT_NOT_FOUND');
  }

  if (activeEvaluations.has(String(session._id))) {
    throw new AppError(
      'Cannot delete an evaluation while it is actively processing.',
      409,
      'EVALUATION_IN_PROGRESS'
    );
  }

  await Promise.all([
    AnswerPaperSession.deleteOne({ _id: session._id, userId }),
    ActivityLog.deleteMany({ resourceId: session._id, resourceType: 'answer_paper', userId }),
    deleteAnswerPaperSessionFiles(userId, session._id),
  ]);

  return { deletedId: String(session._id) };
}
