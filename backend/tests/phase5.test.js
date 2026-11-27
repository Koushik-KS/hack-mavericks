import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_knowora_jwt_secret_at_least_32_chars';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/knowora_test';
process.env.FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
process.env.GEMINI_API_KEY = '';

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { createApp } = await import('../app.js');
const {
  generateOrFetchInsights,
  regenerateOwnedInsight,
  validateInsightPayload,
} = await import('../services/insightService.js');
const {
  computeUserEvaluation,
  generateEvaluationAiBrief,
} = await import('../services/evaluationService.js');

const User = (await import('../models/User.js')).default;
const Document = (await import('../models/Document.js')).default;
const DocumentContent = (await import('../models/DocumentContent.js')).default;
const Insight = (await import('../models/Insight.js')).default;
const Quiz = (await import('../models/Quiz.js')).default;
const QuizAttempt = (await import('../models/QuizAttempt.js')).default;
const AnswerPaperSession = (await import('../models/AnswerPaperSession.js')).default;
const LearningPath = (await import('../models/LearningPath.js')).default;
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

describe('KNOWORA Phase 5 Key Insights & Learning Evaluation', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-p5-test\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const a = await registerUser('P5 User A', `p5_a_${Date.now()}@knowora-p5-test.local`);
    const b = await registerUser('P5 User B', `p5_b_${Date.now()}@knowora-p5-test.local`);
    userA = a.user;
    userB = b.user;
    cookieA = a.cookie;
    cookieB = b.cookie;

    docA = await Document.create({
      userId: userA.id,
      originalFilename: 'statistical-thermo.pdf',
      title: 'Statistical Thermodynamics',
      mimeType: 'application/pdf',
      fileSize: 2048,
      storageType: 'local',
      storageKey: `${userA.id}/thermo.pdf`,
      pageCount: 3,
      status: 'completed',
      extractionMeta: {
        method: 'pdfjs',
        hasExtractableText: true,
        extractedPagesCount: 3,
        extractedCharCount: 310,
      },
      analysis: {
        overview: 'Covers entropy, Boltzmann distribution, and partition functions.',
        summary: 'Microstates govern thermodynamic entropy and equilibrium.',
        keyConcepts: [
          {
            name: 'Boltzmann Entropy',
            definition: 'S = k_B ln(W)',
            sourcePages: [1],
          },
        ],
        topics: [{ name: 'Thermodynamics', subtopics: ['Entropy'], sourcePages: [1, 2] }],
        aiGenerated: true,
        modelUsed: 'test-model',
      },
      analyzedAt: new Date(),
    });

    await DocumentContent.create({
      documentId: docA._id,
      userId: userA.id,
      pages: [
        { pageNumber: 1, text: 'Entropy quantifies the number of accessible microstates via S = k_B ln W.' },
        { pageNumber: 2, text: 'The Boltzmann distribution weights state probability exponentially by energy over k_B T.' },
        { pageNumber: 3, text: 'The partition function Z normalizes probabilities across energy states.' },
      ],
      totalCharacters: 255,
    });

    docAPending = await Document.create({
      userId: userA.id,
      originalFilename: 'pending-p5.pdf',
      title: 'Pending P5 PDF',
      mimeType: 'application/pdf',
      fileSize: 512,
      storageType: 'local',
      storageKey: `${userA.id}/pending-p5.pdf`,
      pageCount: 0,
      status: 'analyzing',
    });

    docB = await Document.create({
      userId: userB.id,
      originalFilename: 'private-b-p5.pdf',
      title: 'User B Private PDF',
      mimeType: 'application/pdf',
      fileSize: 512,
      storageType: 'local',
      storageKey: `${userB.id}/private-b-p5.pdf`,
      pageCount: 1,
      status: 'completed',
    });
  });

  after(async () => {
    const uids = [userA?.id, userB?.id].filter(Boolean);
    await Insight.deleteMany({ userId: { $in: uids } });
    await QuizAttempt.deleteMany({ userId: { $in: uids } });
    await Quiz.deleteMany({ userId: { $in: uids } });
    await AnswerPaperSession.deleteMany({ userId: { $in: uids } });
    await LearningPath.deleteMany({ userId: { $in: uids } });
    await ActivityLog.deleteMany({ userId: { $in: uids } });
    await DocumentContent.deleteMany({ userId: { $in: uids } });
    await Document.deleteMany({ userId: { $in: uids } });
    await User.deleteMany({ email: /@knowora-p5-test\.local$/ });

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Enforces JWT authentication on all Phase 5 Insights and Evaluation endpoints', async () => {
    for (const [method, url] of [
      ['GET', '/api/insights'],
      ['POST', '/api/insights/generate'],
      ['GET', '/api/evaluation'],
      ['POST', '/api/evaluation/ai-summary'],
    ]) {
      const res = await fetch(`${baseUrl}${url}`, { method });
      assert.equal(res.status, 401, `${method} ${url} must require authentication`);
    }
  });

  it('Validates Key Insights document ownership, readiness, invalid IDs, and missing AI key', async () => {
    const emptyRes = await fetch(`${baseUrl}/api/insights/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [] }),
    });
    assert.equal(emptyRes.status, 400);

    const badIdRes = await fetch(`${baseUrl}/api/insights/not-a-valid-id`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(badIdRes.status, 400);

    const crossDocRes = await fetch(`${baseUrl}/api/insights/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docB._id)] }),
    });
    assert.equal(crossDocRes.status, 404);

    const pendingRes = await fetch(`${baseUrl}/api/insights/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docAPending._id)] }),
    });
    assert.equal(pendingRes.status, 400);
    const pendingBody = await pendingRes.json();
    assert.equal(pendingBody.error.code, 'DOCUMENT_NOT_READY');

    // Missing GEMINI_API_KEY fails cleanly with 503
    const noKeyRes = await fetch(`${baseUrl}/api/insights/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docA._id)] }),
    });
    assert.equal(noKeyRes.status, 503);
  });

  it('Validates Key Insights AI schema, clamps out-of-range page refs, notes missing pages, and omits unsupported categories', () => {
    const docsById = new Map([[String(docA._id), docA]]);
    const validated = validateInsightPayload(
      {
        title: 'Thermo Insights',
        overviewNote: 'Core principles of statistical thermodynamics.',
        categories: {
          coreTakeaways: [
            {
              title: 'Microstate Entropy',
              detail: 'Entropy grows logarithmically with accessible microstates.',
              grounding: 'source_supported',
              sourceReferences: [
                { documentId: String(docA._id), pageNumbers: [1, 999] },
                { documentId: String(docB._id), pageNumbers: [1] },
              ],
            },
          ],
          conceptConnections: [
            {
              title: 'Partition Function & Boltzmann Weights',
              detail: 'Z normalizes the exponential Boltzmann probability weights.',
              grounding: 'ai_synthesized',
              sourceReferences: [{ documentId: String(docA._id), pageNumbers: [] }],
            },
          ],
          practicalApplications: [], // unsupported in source -> kept empty
        },
      },
      docsById,
      'gemini-3.1-flash-lite'
    );

    assert.equal(validated.summary.activeCategoriesCount, 2);
    assert.equal(validated.summary.totalInsightsCount, 2);
    assert.equal(validated.categories.practicalApplications.length, 0);
    assert.deepEqual(validated.categories.coreTakeaways[0].sourceReferences[0].pageNumbers, [1]);
    assert.equal(validated.categories.coreTakeaways[0].sourceReferences.length, 1);
    assert.ok(validated.categories.conceptConnections[0].pagePrecisionNote.includes('Exact page reference'));
  });

  it('Persists Key Insights, prevents duplicate sessions, regenerates, enforces user isolation, and deletes cleanly', async () => {
    let aiCallCount = 0;
    const mockInsightClient = {
      models: {
        async generateContent() {
          aiCallCount += 1;
          return {
            text: JSON.stringify({
              title: `Statistical Thermo Insights v${aiCallCount}`,
              overviewNote: 'Synthesizes entropy, Boltzmann weighting, and partition functions.',
              categories: {
                coreTakeaways: [
                  {
                    title: 'Entropy Formula',
                    detail: 'S = k_B ln W links macro entropy to microstate multiplicity.',
                    supportingEvidence: 'S = k_B ln W',
                    grounding: 'source_supported',
                    sourceReferences: [{ documentId: String(docA._id), pageNumbers: [1] }],
                  },
                ],
                importantConcepts: [
                  {
                    title: 'Partition Function Z',
                    detail: 'Normalizes Boltzmann state probabilities across energy levels.',
                    grounding: 'source_supported',
                    sourceReferences: [{ documentId: String(docA._id), pageNumbers: [2, 3] }],
                  },
                ],
                examAndResearchPoints: [
                  {
                    title: 'Temperature Dependence of Probabilities',
                    detail: 'Higher k_B T flattens state occupancy probabilities.',
                    grounding: 'ai_synthesized',
                    sourceReferences: [{ documentId: String(docA._id), pageNumbers: [] }],
                  },
                ],
              },
            }),
          };
        },
      },
    };

    const first = await generateOrFetchInsights(
      userA.id,
      { documentIds: [String(docA._id)] },
      mockInsightClient
    );
    assert.equal(first.cached, false);
    assert.equal(first.duplicatePrevented, false);
    assert.equal(first.insight.summary.totalInsightsCount, 3);
    const insightId = first.insight.id;

    // Duplicate prevention: calling again for same docs returns saved session without calling Gemini
    const second = await generateOrFetchInsights(userA.id, { documentIds: [String(docA._id)] });
    assert.equal(second.cached, true);
    assert.equal(second.duplicatePrevented, true);
    assert.equal(second.insight.id, insightId);
    assert.equal(aiCallCount, 1);

    // Regenerate updates the session in place
    const regen = await regenerateOwnedInsight(userA.id, insightId, mockInsightClient);
    assert.equal(regen.id, insightId);
    assert.equal(aiCallCount, 2);

    // User A lists & fetches; User B receives 404 on get, regenerate, delete
    const listA = await (await fetch(`${baseUrl}/api/insights`, { headers: { Cookie: cookieA } })).json();
    assert.equal(listA.data.insights.length, 1);

    assert.equal(
      (await fetch(`${baseUrl}/api/insights/${insightId}`, { headers: { Cookie: cookieB } })).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/insights/${insightId}/regenerate`, {
          method: 'POST',
          headers: { Cookie: cookieB },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/insights/${insightId}`, {
          method: 'DELETE',
          headers: { Cookie: cookieB },
        })
      ).status,
      404
    );

    // User A deletes cleanly
    const delA = await fetch(`${baseUrl}/api/insights/${insightId}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delA.status, 200);
    assert.equal(await Insight.findById(insightId), null);
  });

  it('Handles empty / insufficient Evaluation data honestly without fabricating numeric scores', async () => {
    const resB = await fetch(`${baseUrl}/api/evaluation`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(resB.status, 200);
    const bodyB = await resB.json();
    const ev = bodyB.data.evaluation;

    assert.equal(ev.hasSufficientData, false);
    assert.equal(ev.overview.overallPerformance, null);
    assert.equal(ev.overview.averageQuizScore, null);
    assert.equal(ev.overview.answerPaperAveragePercentage, null);
    assert.equal(ev.overview.totalQuizzesCompleted, 0);
    assert.deepEqual(ev.topicAnalysis, []);
    assert.deepEqual(ev.strengths, []);
    assert.ok(ev.recommendations.length >= 1);

    // AI summary rejects empty evaluation dataset cleanly
    const aiEmptyRes = await fetch(`${baseUrl}/api/evaluation/ai-summary`, {
      method: 'POST',
      headers: { Cookie: cookieB },
    });
    assert.equal(aiEmptyRes.status, 400);
    const aiEmptyBody = await aiEmptyRes.json();
    assert.equal(aiEmptyBody.error.code, 'INSUFFICIENT_EVALUATION_DATA');
  });

  it('Accurately calculates Evaluation metrics, topic classifications, historical trends, repeated mistakes, deleted-doc safety, and AI failure resilience', async () => {
    const deletedDocId = new mongoose.Types.ObjectId();

    const quiz1 = await Quiz.create({
      userId: userA.id,
      title: 'Thermo & Optics Quiz',
      difficulty: 'medium',
      documentIds: [docA._id],
      totalMarks: 5,
      questions: [
        {
          questionId: 'q1',
          type: 'mcq',
          topic: 'Thermodynamics',
          question: 'Entropy definition?',
          options: ['S = k ln W', 'F = ma'],
          correctOptionIndex: 0,
          correctAnswerText: 'S = k ln W',
          maxMarks: 1,
        },
      ],
    });

    const quizDeletedDoc = await Quiz.create({
      userId: userA.id,
      title: 'Deleted Source Quiz',
      difficulty: 'easy',
      documentIds: [deletedDocId],
      totalMarks: 2,
      questions: [
        {
          questionId: 'qd1',
          type: 'mcq',
          topic: 'Optics',
          question: 'Snells law?',
          options: ['n1 sin1 = n2 sin2', 'E = hf'],
          correctOptionIndex: 0,
          correctAnswerText: 'n1 sin1 = n2 sin2',
          maxMarks: 1,
        },
      ],
    });

    const t1 = new Date('2026-11-20T10:00:00Z');
    const t2 = new Date('2026-11-22T10:00:00Z');
    const t3 = new Date('2026-11-24T10:00:00Z');

    // Attempt 1: Thermodynamics 50% (1/2), Mechanics 100% (2/2), Optics 0% (0/1) -> score 3/5 = 60%
    await QuizAttempt.create({
      userId: userA.id,
      quizId: quiz1._id,
      quizTitle: quiz1.title,
      difficulty: 'medium',
      attemptNumber: 1,
      score: 3,
      totalMarks: 5,
      percentage: 60,
      correctCount: 3,
      totalQuestions: 4,
      answers: [
        {
          questionId: 'a1',
          type: 'mcq',
          topic: 'Thermodynamics',
          question: 'Q Thermo 1',
          isCorrect: true,
          marksAwarded: 1,
          maxMarks: 1,
          sourceReferences: [{ documentId: docA._id, documentTitle: docA.title, pageNumbers: [1] }],
        },
        {
          questionId: 'a2',
          type: 'mcq',
          topic: 'Thermodynamics',
          question: 'Q Thermo 2',
          isCorrect: false,
          marksAwarded: 0,
          maxMarks: 1,
        },
        {
          questionId: 'a3',
          type: 'short_answer',
          topic: 'Mechanics',
          question: 'Explain conservation of momentum.',
          isCorrect: true,
          marksAwarded: 2,
          maxMarks: 2,
        },
        {
          questionId: 'a4',
          type: 'mcq',
          topic: 'Kinematics',
          question: 'Q Kinematics 1',
          isCorrect: false,
          marksAwarded: 0,
          maxMarks: 1,
        },
      ],
      weakTopics: ['Thermodynamics', 'Kinematics'],
      submittedAt: t1,
    });

    // Attempt 2: Thermodynamics improves to 100% (2/2) -> overall Thermo = 3/4 = 75%? Wait: let's make Attempt 2 Thermo 1.5/2 (75%) -> overall Thermo = 2.5/4 = 63%, delta = +25% => Improving!
    // Also Mechanics 2/2 (100% -> 4/4 = 100%, Strong/Mastered, Stable), Relativity 1 question (1/1 -> Insufficient data < 2 questions)
    await QuizAttempt.create({
      userId: userA.id,
      quizId: quiz1._id,
      quizTitle: quiz1.title,
      difficulty: 'medium',
      attemptNumber: 2,
      score: 4.5,
      totalMarks: 5,
      percentage: 90,
      correctCount: 4,
      totalQuestions: 4,
      answers: [
        {
          questionId: 'b1',
          type: 'short_answer',
          topic: 'Thermodynamics',
          question: 'Explain Boltzmann weights.',
          isCorrect: true,
          marksAwarded: 1.5,
          maxMarks: 2,
        },
        {
          questionId: 'b2',
          type: 'short_answer',
          topic: 'Mechanics',
          question: 'State Newtons 2nd law.',
          isCorrect: true,
          marksAwarded: 2,
          maxMarks: 2,
        },
        {
          questionId: 'b3',
          type: 'mcq',
          topic: 'Relativity',
          question: 'Speed of light invariance?',
          isCorrect: true,
          marksAwarded: 1,
          maxMarks: 1,
        },
      ],
      weakTopics: [],
      submittedAt: t2,
    });

    // Attempt 3 on quiz with deleted document: Optics 0/2 -> repeated mistake on Optics (2 misses), overall Optics 0/2 = 0% (Needs practice), zero surviving source docs
    await QuizAttempt.create({
      userId: userA.id,
      quizId: quizDeletedDoc._id,
      quizTitle: quizDeletedDoc.title,
      difficulty: 'easy',
      attemptNumber: 1,
      score: 0,
      totalMarks: 2,
      percentage: 0,
      correctCount: 0,
      totalQuestions: 2,
      answers: [
        {
          questionId: 'c1',
          type: 'mcq',
          topic: 'Optics',
          question: 'Snells law refraction angle?',
          isCorrect: false,
          marksAwarded: 0,
          maxMarks: 1,
          sourceReferences: [{ documentId: deletedDocId, documentTitle: 'Deleted Doc', pageNumbers: [1] }],
        },
        {
          questionId: 'c2',
          type: 'mcq',
          topic: 'Optics',
          question: 'Total internal reflection critical angle?',
          isCorrect: false,
          marksAwarded: 0,
          maxMarks: 1,
          sourceReferences: [{ documentId: deletedDocId, documentTitle: 'Deleted Doc', pageNumbers: [1] }],
        },
      ],
      weakTopics: ['Optics'],
      submittedAt: t3,
    });

    // Completed Answer Paper Session: 8 / 10 (80%)
    await AnswerPaperSession.create({
      userId: userA.id,
      title: 'Midterm Thermo Exam',
      status: 'completed',
      questionPaper: {
        originalFilename: 'midterm.pdf',
        fileSize: 1024,
        storageKey: `${userA.id}/dummy/qp.pdf`,
      },
      answerSheets: [],
      evaluation: {
        totalMarksAwarded: 8,
        totalMaxMarks: 10,
        percentage: 80,
        overallSummary: 'Good thermodynamic reasoning; add boundary conditions.',
        questionEvaluations: [
          {
            questionNumber: '1',
            questionText: 'Derive entropy relation.',
            maxMarks: 5,
            marksAwarded: 5,
            status: 'answered',
          },
          {
            questionNumber: '2',
            questionText: 'Explain canonical ensemble.',
            maxMarks: 5,
            marksAwarded: 3,
            status: 'partial',
            missingPoints: ['Specify thermal bath temperature equilibrium'],
          },
        ],
      },
      evaluatedAt: t3,
    });

    const evalRes = await fetch(`${baseUrl}/api/evaluation`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(evalRes.status, 200);
    const ev = (await evalRes.json()).data.evaluation;

    assert.equal(ev.hasSufficientData, true);
    assert.equal(ev.overview.totalQuizzesCompleted, 3);
    assert.equal(ev.overview.uniqueQuizzesAttempted, 2);
    assert.equal(ev.overview.questionsAttempted, 9);
    // Average quiz score: (60 + 90 + 0) / 3 = 50%
    assert.equal(ev.overview.averageQuizScore, 50);
    assert.equal(ev.overview.answerPapersEvaluated, 1);
    assert.equal(ev.overview.answerPaperAveragePercentage, 80);
    // Overall performance across 4 assessments: (60 + 90 + 0 + 80) / 4 = 58%
    assert.equal(ev.overview.overallPerformance, 58);

    const topicsByName = new Map(ev.topicAnalysis.map((t) => [t.topic, t]));
    assert.equal(topicsByName.get('Mechanics').classification, 'Strong');
    assert.equal(topicsByName.get('Mechanics').masteryStatus, 'Mastered');
    assert.equal(topicsByName.get('Thermodynamics').classification, 'Improving');
    assert.equal(topicsByName.get('Thermodynamics').trend, 'improving');
    assert.equal(topicsByName.get('Optics').classification, 'Needs practice');
    assert.equal(topicsByName.get('Relativity').classification, 'Insufficient data');
    assert.equal(topicsByName.get('Relativity').trend, 'insufficient_history');

    // Repeated mistakes includes Optics (missed twice across 2 attempts)
    assert.ok(ev.repeatedMistakes.some((m) => m.topic === 'Optics' && m.occurrences === 2));

    // Recommendation for Optics safely omits broken deleted document link
    const opticsRec = ev.recommendations.find((r) => r.title.includes('Optics'));
    assert.ok(opticsRec);
    assert.equal(opticsRec.secondaryActionPath, null);

    // User B evaluation remains isolated
    const bEval = await computeUserEvaluation(userB.id);
    assert.equal(bEval.overview.totalQuizzesCompleted, 0);

    // AI summary fails gracefully (503) when GEMINI_API_KEY missing, without impacting GET /api/evaluation
    const noKeyBriefRes = await fetch(`${baseUrl}/api/evaluation/ai-summary`, {
      method: 'POST',
      headers: { Cookie: cookieA },
    });
    assert.equal(noKeyBriefRes.status, 503);

    // AI summary works cleanly with injected Gemini double & never alters computed metrics
    const brief = await generateEvaluationAiBrief(userA.id, {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              headline: 'Strong Mechanics Foundation; Optics Revision Needed',
              executiveSummary:
                'Mechanics stands at 100% mastery and Thermodynamics improved from 50% to 75%, while Optics requires focused practice.',
              patternObservations: [
                'Optics questions were missed in both quiz attempts (0%).',
                'Thermodynamics showed +25% improvement across consecutive attempts.',
              ],
              priorityRevisionPlan: ['Review Snell refraction formulas and retry Optics quiz.'],
              studyAdvice: 'Focus revision time on Optics before advancing.',
            }),
          };
        },
      },
    });
    assert.equal(brief.numericMetricsSource, 'backend_verified');
    assert.equal(brief.patternObservations.length, 2);
  });
});
