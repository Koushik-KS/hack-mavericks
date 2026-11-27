import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_knowora_jwt_secret_at_least_32_chars';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/knowora_test';
process.env.FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
process.env.GEMINI_API_KEY = '';

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { createApp } = await import('../app.js');
const { generateUserQuiz, submitUserQuizAttempt } = await import('../services/quizService.js');
const {
  evaluateAnswerPaperSession,
  recoverInterruptedAnswerPapers,
  validateAndComputeAnswerPaperEvaluation,
  validateExtractedQuestions,
} = await import('../services/answerPaperService.js');
const { resolveAnswerPaperFilePath } = await import('../services/storageService.js');

const User = (await import('../models/User.js')).default;
const Document = (await import('../models/Document.js')).default;
const DocumentContent = (await import('../models/DocumentContent.js')).default;
const Quiz = (await import('../models/Quiz.js')).default;
const QuizAttempt = (await import('../models/QuizAttempt.js')).default;
const AnswerPaperSession = (await import('../models/AnswerPaperSession.js')).default;
const ActivityLog = (await import('../models/ActivityLog.js')).default;

let server;
let baseUrl;
let userA;
let userB;
let cookieA = '';
let cookieB = '';
let docA;
let docAPending;
let docB;

function buildTextPdfBuffer(lines = ['Sample PDF text']) {
  const escaped = lines
    .map((line, i) => `${i === 0 ? '' : '0 -18 Td '}(${String(line).replace(/[()\\]/g, '\\$&')}) Tj`)
    .join('\n');
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n${escaped}\nET\n`;

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function buildValidPngBuffer() {
  // Valid 1x1 transparent PNG
  return Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
    'hex'
  );
}

async function registerUser(name, email) {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      email,
      password: 'Password123',
      confirmPassword: 'Password123',
    }),
  });
  const body = await res.json();
  const cookie = res.headers.get('set-cookie')?.split(';')[0] || '';
  return { user: body.data.user, cookie };
}

describe('KNOWORA Phase 4 Quiz & Practice + Answer Paper Analyzer', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-p4-test\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const a = await registerUser('P4 User A', `p4_a_${Date.now()}@knowora-p4-test.local`);
    const b = await registerUser('P4 User B', `p4_b_${Date.now()}@knowora-p4-test.local`);
    userA = a.user;
    userB = b.user;
    cookieA = a.cookie;
    cookieB = b.cookie;

    docA = await Document.create({
      userId: userA.id,
      originalFilename: 'classical-mechanics.pdf',
      title: 'Classical Mechanics Notes',
      mimeType: 'application/pdf',
      fileSize: 2048,
      storageType: 'local',
      storageKey: `${userA.id}/mechanics.pdf`,
      pageCount: 2,
      status: 'completed',
      extractionMeta: {
        method: 'pdfjs',
        hasExtractableText: true,
        extractedPagesCount: 2,
        extractedCharCount: 240,
      },
      analysis: {
        overview: 'Covers Newton laws and momentum conservation.',
        summary: 'Force equals mass times acceleration; momentum is conserved in isolated systems.',
        keyConcepts: [
          {
            name: 'Newtons Second Law',
            definition: 'Net force equals mass times acceleration (F = ma).',
            importance: 'Relates force and motion.',
            sourcePages: [1],
          },
        ],
        topics: [
          {
            name: 'Dynamics',
            description: 'Forces and acceleration.',
            subtopics: ['F=ma'],
            sourcePages: [1],
          },
        ],
        aiGenerated: true,
        modelUsed: 'test-model',
      },
      analyzedAt: new Date(),
    });

    await DocumentContent.create({
      documentId: docA._id,
      userId: userA.id,
      pages: [
        {
          pageNumber: 1,
          text: 'Newton second law states that net force equals mass times acceleration: F = ma.',
        },
        {
          pageNumber: 2,
          text: 'Conservation of linear momentum states total momentum stays constant when net external force is zero.',
        },
      ],
      totalCharacters: 185,
    });

    docAPending = await Document.create({
      userId: userA.id,
      originalFilename: 'pending-p4.pdf',
      title: 'Pending P4 PDF',
      mimeType: 'application/pdf',
      fileSize: 512,
      storageType: 'local',
      storageKey: `${userA.id}/pending-p4.pdf`,
      pageCount: 0,
      status: 'analyzing',
    });

    docB = await Document.create({
      userId: userB.id,
      originalFilename: 'private-b.pdf',
      title: 'Private B PDF',
      mimeType: 'application/pdf',
      fileSize: 512,
      storageType: 'local',
      storageKey: `${userB.id}/private-b.pdf`,
      pageCount: 1,
      status: 'completed',
    });
  });

  after(async () => {
    const uids = [userA?.id, userB?.id].filter(Boolean);
    const sessions = await AnswerPaperSession.find({ userId: { $in: uids } }).lean();
    for (const s of sessions) {
      await fs
        .rm(path.dirname(resolveAnswerPaperFilePath(`${String(s.userId)}/${String(s._id)}/x`)), {
          recursive: true,
          force: true,
        })
        .catch(() => {});
    }
    await QuizAttempt.deleteMany({ userId: { $in: uids } });
    await Quiz.deleteMany({ userId: { $in: uids } });
    await AnswerPaperSession.deleteMany({ userId: { $in: uids } });
    await ActivityLog.deleteMany({ userId: { $in: uids } });
    await DocumentContent.deleteMany({ userId: { $in: uids } });
    await Document.deleteMany({ userId: { $in: uids } });
    await User.deleteMany({ email: /@knowora-p4-test\.local$/ });

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Enforces JWT authentication on all Phase 4 Quiz and Answer Paper endpoints', async () => {
    for (const [method, url] of [
      ['GET', '/api/quizzes'],
      ['POST', '/api/quizzes/generate'],
      ['GET', '/api/quizzes/attempts/history'],
      ['GET', '/api/answer-papers'],
      ['POST', '/api/answer-papers/analyze'],
    ]) {
      const res = await fetch(`${baseUrl}${url}`, { method });
      assert.equal(res.status, 401, `${method} ${url} must require auth`);
    }
  });

  it('Validates quiz generation inputs, document ownership, readiness, and missing AI key', async () => {
    const badDiff = await fetch(`${baseUrl}/api/quizzes/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docA._id)], difficulty: 'extreme' }),
    });
    assert.equal(badDiff.status, 400);

    const badCount = await fetch(`${baseUrl}/api/quizzes/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docA._id)], questionCount: 50 }),
    });
    assert.equal(badCount.status, 400);

    const crossDoc = await fetch(`${baseUrl}/api/quizzes/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docB._id)], difficulty: 'easy', questionCount: 3 }),
    });
    assert.equal(crossDoc.status, 404);

    const pendingDoc = await fetch(`${baseUrl}/api/quizzes/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        documentIds: [String(docAPending._id)],
        difficulty: 'easy',
        questionCount: 3,
      }),
    });
    assert.equal(pendingDoc.status, 400);

    // GEMINI_API_KEY is empty in test env -> returns clean 503
    const noKeyRes = await fetch(`${baseUrl}/api/quizzes/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docA._id)], difficulty: 'medium', questionCount: 4 }),
    });
    assert.equal(noKeyRes.status, 503);
  });

  it('Generates quiz, hides answers while taking, scores MCQ & short answers with clamping, tracks weak topics, supports retries, and deletes cleanly', async () => {
    const mockQuizClient = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              title: 'Mechanics Practice Quiz',
              questions: [
                {
                  questionId: 'q_1',
                  type: 'mcq',
                  topic: 'Dynamics',
                  question: 'Which equation expresses Newtons second law?',
                  options: ['F = ma', 'E = mc^2', 'p = mv^2', 'V = IR'],
                  correctOptionIndex: 0,
                  explanation: 'Net force equals mass times acceleration.',
                  sourceReferences: [{ documentId: String(docA._id), pageNumbers: [1] }],
                },
                {
                  questionId: 'q_2',
                  type: 'mcq',
                  topic: 'Momentum',
                  question: 'When is linear momentum conserved?',
                  options: [
                    'When net external force is zero',
                    'Only in free fall',
                    'Whenever velocity doubles',
                    'Never',
                  ],
                  correctOptionIndex: 0,
                  explanation: 'Zero net external force preserves total momentum.',
                  sourceReferences: [{ documentId: String(docA._id), pageNumbers: [2] }],
                },
                {
                  questionId: 'q_3',
                  type: 'short_answer',
                  topic: 'Momentum',
                  question: 'Explain conservation of linear momentum in your own words.',
                  correctAnswerText:
                    'Total momentum of a system stays constant when no net external force acts on it.',
                  keyPoints: ['Total momentum stays constant', 'Zero net external force'],
                  maxMarks: 2,
                  explanation: 'Follows directly from Newtons second and third laws.',
                  sourceReferences: [{ documentId: String(docA._id), pageNumbers: [2] }],
                },
              ],
            }),
          };
        },
      },
    };

    const generated = await generateUserQuiz(
      userA.id,
      { documentIds: [String(docA._id)], difficulty: 'hard', questionCount: 3, questionTypes: 'mixed' },
      mockQuizClient
    );

    assert.equal(generated.difficulty, 'hard');
    assert.equal(generated.questions.length, 3);
    assert.equal(generated.totalMarks, 4); // 1 + 1 + 2
    // Answers must not leak while taking
    assert.equal(generated.questions[0].correctOptionIndex, undefined);
    assert.equal(generated.questions[2].correctAnswerText, undefined);

    // GET /api/quizzes/:quizId also strips answers
    const fetchQuizRes = await fetch(`${baseUrl}/api/quizzes/${generated.id}`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(fetchQuizRes.status, 200);
    const fetchedQuizBody = await fetchQuizRes.json();
    assert.equal(fetchedQuizBody.data.quiz.questions[0].correctOptionIndex, undefined);

    // User B cannot access User A's quiz
    const bGetQuiz = await fetch(`${baseUrl}/api/quizzes/${generated.id}`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(bGetQuiz.status, 404);

    // Submit Attempt #1: q_1 correct (1/1 Dynamics = 100%), q_2 wrong (0/1 Momentum), q_3 short answer with AI over-awarding marks (5 -> clamped to maxMarks=2? Let's return 0.5 so Momentum = 0.5/3 = 17% -> Weak topic!)
    const mockShortGraderWeak = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              evaluations: [
                {
                  questionId: 'q_3',
                  marksAwarded: 0.5,
                  isCorrect: false,
                  feedback: 'Mentioned momentum but omitted zero net external force.',
                },
              ],
            }),
          };
        },
      },
    };

    const attempt1 = await submitUserQuizAttempt(
      userA.id,
      generated.id,
      {
        answers: [
          { questionId: 'q_1', selectedOptionIndex: 0 },
          { questionId: 'q_2', selectedOptionIndex: 2 },
          { questionId: 'q_3', answerText: 'Momentum relates to motion.' },
        ],
      },
      mockShortGraderWeak
    );

    assert.equal(attempt1.attemptNumber, 1);
    assert.equal(attempt1.score, 1.5);
    assert.equal(attempt1.totalMarks, 4);
    assert.equal(attempt1.percentage, 38);
    assert.deepEqual(attempt1.weakTopics, ['Momentum']);
    assert.ok(attempt1.answers[0].explanation);

    // Retry Quiz (Attempt #2): test AI short-answer marks clamping (AI returns 99 marks on a 2-mark question -> clamped to 2)
    const mockShortGraderClamp = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              evaluations: [
                {
                  questionId: 'q_3',
                  marksAwarded: 99,
                  isCorrect: true,
                  feedback: 'Complete explanation.',
                },
              ],
            }),
          };
        },
      },
    };

    const attempt2 = await submitUserQuizAttempt(
      userA.id,
      generated.id,
      {
        answers: [
          { questionId: 'q_1', selectedOptionIndex: 0 },
          { questionId: 'q_2', selectedOptionIndex: 0 },
          {
            questionId: 'q_3',
            answerText: 'Total momentum stays constant if net external force is zero.',
          },
        ],
      },
      mockShortGraderClamp
    );

    assert.equal(attempt2.attemptNumber, 2);
    assert.equal(attempt2.answers[2].marksAwarded, 2); // Strictly clamped!
    assert.equal(attempt2.score, 4);
    assert.equal(attempt2.percentage, 100);
    assert.deepEqual(attempt2.weakTopics, []);

    // Verify persistence & history endpoints + User B isolation
    const histRes = await fetch(`${baseUrl}/api/quizzes/attempts/history`, {
      headers: { Cookie: cookieA },
    });
    const histBody = await histRes.json();
    assert.equal(histRes.status, 200);
    assert.equal(histBody.data.attempts.length, 2);

    const bAttemptRes = await fetch(`${baseUrl}/api/quizzes/attempts/${attempt1.id}`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(bAttemptRes.status, 404);

    // Dashboard metrics reflect 2 completed attempts
    const dashRes = await fetch(`${baseUrl}/api/dashboard`, { headers: { Cookie: cookieA } });
    const dashBody = await dashRes.json();
    assert.equal(dashBody.data.stats.quizzesCompleted, 2);
    assert.equal(dashBody.data.featureAvailability.quizPractice, true);

    // Delete quiz removes quiz & attempt history
    const delRes = await fetch(`${baseUrl}/api/quizzes/${generated.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delRes.status, 200);
    assert.equal(await QuizAttempt.countDocuments({ quizId: generated.id }), 0);
  });

  it('Validates Answer Paper uploads strictly (missing files, invalid PDF signature, invalid sheet type)', async () => {
    // Missing questionPaper
    const missingQp = new FormData();
    missingQp.append('answerSheets', new Blob([buildValidPngBuffer()], { type: 'image/png' }), 'sheet1.png');
    const res1 = await fetch(`${baseUrl}/api/answer-papers/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: missingQp,
    });
    assert.equal(res1.status, 400);

    // Spoofed PDF (plain text renamed .pdf)
    const spoofedQp = new FormData();
    spoofedQp.append('questionPaper', new Blob(['NOT A PDF FILE'], { type: 'application/pdf' }), 'fake.pdf');
    spoofedQp.append('answerSheets', new Blob([buildValidPngBuffer()], { type: 'image/png' }), 'sheet1.png');
    const res2 = await fetch(`${baseUrl}/api/answer-papers/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: spoofedQp,
    });
    assert.equal(res2.status, 400);
    const body2 = await res2.json();
    assert.equal(body2.error.code, 'INVALID_PDF_SIGNATURE');

    // Spoofed image sheet (text renamed .png)
    const badSheet = new FormData();
    badSheet.append(
      'questionPaper',
      new Blob([buildTextPdfBuffer(['Q1. Define gravity (5 marks)'])], { type: 'application/pdf' }),
      'qp.pdf'
    );
    badSheet.append('answerSheets', new Blob(['plaintext pretending png'], { type: 'image/png' }), 'bad.png');
    const res3 = await fetch(`${baseUrl}/api/answer-papers/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: badSheet,
    });
    assert.equal(res3.status, 400);
    const body3 = await res3.json();
    assert.equal(body3.error.code, 'UNSUPPORTED_SHEET_TYPE');
  });

  it('Enforces strict backend maxMarks clamping and handles missing/unreadable answers cleanly', () => {
    const { questions, warnings } = validateExtractedQuestions({
      questions: [
        { questionNumber: '1', questionText: 'Explain inertia', maxMarks: 5 },
        { questionNumber: '2', questionText: 'Derive F=ma', maxMarks: null },
        { questionNumber: '3', questionText: 'Define impulse', maxMarks: 4 },
      ],
    });
    assert.equal(questions[1].maxMarks, 5); // defaulted when omitted
    assert.ok(warnings.length > 0);

    const evaluation = validateAndComputeAnswerPaperEvaluation(
      {
        questionEvaluations: [
          {
            questionNumber: '1',
            marksAwarded: 99, // Attempted overflow beyond maxMarks=5
            status: 'answered',
            transcribedAnswer: 'Inertia resists changes in velocity.',
            feedback: 'Accurate.',
            modelAnswer: 'Inertia is resistance to acceleration.',
            confidence: 'high',
          },
          {
            questionNumber: '2',
            marksAwarded: 2.5,
            status: 'unreadable', // Unreadable should clamp to 0
            transcribedAnswer: '',
            feedback: 'Illegible handwriting.',
            confidence: 'low',
          },
          {
            questionNumber: '3',
            marksAwarded: 2.5, // Partial marks
            status: 'partial',
            transcribedAnswer: 'Impulse is change in momentum.',
            rubricSummary: '2.5/4 for definition; formula omitted',
            strengths: ['Correct conceptual definition'],
            missingPoints: ['Formula J = F*dt'],
            corrections: ['Include mathematical equation'],
            feedback: 'Good definition, add formula.',
            modelAnswer: 'Impulse J = F * dt = delta p.',
            confidence: 'medium',
          },
        ],
        overallSummary: 'Partial mastery; improve legibility on Q2.',
        unreadableNotes: ['Q2 lines 3-5 smudged and unreadable.'],
      },
      questions,
      'gemini-3.1-flash-lite',
      warnings
    );

    // 5 (clamped from 99) + 0 (unreadable) + 2.5 (partial) = 7.5 / 14 = 53.57%
    assert.equal(evaluation.questionEvaluations[0].marksAwarded, 5);
    assert.equal(evaluation.questionEvaluations[1].marksAwarded, 0);
    assert.equal(evaluation.questionEvaluations[2].marksAwarded, 2.5);
    assert.equal(evaluation.totalMarksAwarded, 7.5);
    assert.equal(evaluation.totalMaxMarks, 14);
    assert.equal(evaluation.percentage, 53.57);
  });

  it('Evaluates uploaded Question Paper + Handwritten Sheet end-to-end, enforces user isolation, exports MD/JSON, and deletes files', async () => {
    const qpPdf = buildTextPdfBuffer([
      'Q1. State Newtons first law. (4 marks)',
      'Q2. Explain conservation of momentum. (6 marks)',
    ]);
    const sheetPng = buildValidPngBuffer();

    const form = new FormData();
    form.append('title', 'Mechanics Midterm Paper');
    form.append('questionPaper', new Blob([qpPdf], { type: 'application/pdf' }), 'midterm_qp.pdf');
    form.append('answerSheets', new Blob([sheetPng], { type: 'image/png' }), 'handwritten_page1.png');

    const uploadRes = await fetch(`${baseUrl}/api/answer-papers/analyze`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: form,
    });
    const uploadBody = await uploadRes.json();
    assert.equal(uploadRes.status, 201);
    const sessionId = uploadBody.data.session.id;
    assert.equal(uploadBody.data.session.status, 'processing');
    // Internal storageKey must never leak in API JSON
    assert.equal(uploadBody.data.session.questionPaper.storageKey, undefined);
    assert.equal(uploadBody.data.session.answerSheets[0].storageKey, undefined);

    // Wait briefly for unmocked background attempt (fails cleanly due to missing GEMINI_API_KEY in test env)
    for (let i = 0; i < 20; i += 1) {
      const check = await AnswerPaperSession.findById(sessionId);
      if (check?.status !== 'processing') break;
      await new Promise((r) => setTimeout(r, 100));
    }

    const failedCheck = await AnswerPaperSession.findById(sessionId);
    assert.equal(failedCheck.status, 'failed');

    // Run deterministic multimodal evaluation with injected test double (Stage 1: QP extraction, Stage 2: Sheet grading)
    let callIdx = 0;
    const mockExamClient = {
      models: {
        async generateContent({ contents }) {
          callIdx += 1;
          if (callIdx === 1) {
            return {
              text: JSON.stringify({
                questions: [
                  {
                    questionNumber: '1',
                    questionText: 'State Newtons first law.',
                    maxMarks: 4,
                    rubricHints: ['Object at rest or uniform motion unless acted on by net force'],
                  },
                  {
                    questionNumber: '2',
                    questionText: 'Explain conservation of momentum.',
                    maxMarks: 6,
                    rubricHints: ['Total momentum constant', 'Zero net external force'],
                  },
                ],
              }),
            };
          }
          // Stage 2 receives inlineData image part
          assert.ok(Array.isArray(contents));
          assert.ok(contents.some((part) => part.inlineData?.mimeType === 'image/png'));
          return {
            text: JSON.stringify({
              questionEvaluations: [
                {
                  questionNumber: '1',
                  marksAwarded: 4,
                  status: 'answered',
                  transcribedAnswer: 'A body remains at rest or uniform motion unless acted upon by net force.',
                  rubricSummary: '4/4 full statement',
                  strengths: ['Exact law statement'],
                  missingPoints: [],
                  corrections: [],
                  feedback: 'Full marks awarded.',
                  modelAnswer: 'An object remains at rest or in uniform straight-line motion unless acted upon by an external net force.',
                  confidence: 'high',
                },
                {
                  questionNumber: '2',
                  marksAwarded: 3.5,
                  status: 'partial',
                  transcribedAnswer: 'Momentum stays equal before and after collision.',
                  rubricSummary: '3.5/6 partial credit',
                  strengths: ['Identifies collision invariance'],
                  missingPoints: ['Condition of zero net external force'],
                  corrections: ['Specify closed/isolated system condition'],
                  feedback: 'Good core idea; specify isolated system condition for full marks.',
                  modelAnswer: 'In an isolated system with zero net external force, total momentum remains constant.',
                  confidence: 'medium',
                },
              ],
              overallSummary: 'Strong grasp of inertia; include system isolation condition for momentum.',
              unreadableNotes: [],
            }),
          };
        },
      },
    };

    const evaluated = await evaluateAnswerPaperSession(sessionId, mockExamClient);
    assert.equal(evaluated.status, 'completed');
    assert.equal(evaluated.evaluation.totalMarksAwarded, 7.5);
    assert.equal(evaluated.evaluation.totalMaxMarks, 10);
    assert.equal(evaluated.evaluation.percentage, 75);

    // Dashboard now shows answerPapersEvaluated: 1
    const dashRes = await fetch(`${baseUrl}/api/dashboard`, { headers: { Cookie: cookieA } });
    const dashBody = await dashRes.json();
    assert.equal(dashBody.data.stats.answerPapersEvaluated, 1);
    assert.equal(dashBody.data.featureAvailability.answerPaperAnalyzer, true);

    // Export Markdown & JSON reports
    const mdRes = await fetch(`${baseUrl}/api/answer-papers/${sessionId}/export?format=markdown`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(mdRes.status, 200);
    const mdText = await mdRes.text();
    assert.ok(mdText.includes('7.5 / 10 (75%)'));

    const jsonRes = await fetch(`${baseUrl}/api/answer-papers/${sessionId}/export?format=json`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(jsonRes.status, 200);

    // User B cannot access, export, re-evaluate, or delete User A's session
    assert.equal(
      (await fetch(`${baseUrl}/api/answer-papers/${sessionId}`, { headers: { Cookie: cookieB } })).status,
      404
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/answer-papers/${sessionId}/export`, { headers: { Cookie: cookieB } })).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/answer-papers/${sessionId}/re-evaluate`, {
          method: 'POST',
          headers: { Cookie: cookieB },
        })
      ).status,
      404
    );

    // Recovery check on an interrupted session
    await AnswerPaperSession.updateOne({ _id: sessionId }, { $set: { status: 'processing' } });
    await recoverInterruptedAnswerPapers();
    const recovered = await AnswerPaperSession.findById(sessionId);
    assert.equal(recovered.status, 'failed');
    assert.equal(recovered.error.code, 'EVALUATION_INTERRUPTED');

    // Delete removes DB doc and physical files on disk
    const sessionDir = path.dirname(
      resolveAnswerPaperFilePath(`${userA.id}/${sessionId}/question_paper.pdf`)
    );
    const delRes = await fetch(`${baseUrl}/api/answer-papers/${sessionId}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delRes.status, 200);
    assert.equal(await AnswerPaperSession.findById(sessionId), null);
    await assert.rejects(() => fs.access(sessionDir));
  });
});
