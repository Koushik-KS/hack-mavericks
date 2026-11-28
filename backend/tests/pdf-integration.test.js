import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_knowora_jwt_secret_at_least_32_chars';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/knowora_test';
process.env.FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
process.env.UPLOAD_DIR = path.join(os.tmpdir(), `knowora_pdf_int_uploads_${Date.now()}`);
process.env.GEMINI_API_KEY = '';

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { createApp } = await import('../app.js');
const {
  createStudioSessionFromText,
  createStudioSessionFromUpload,
  generateStudioModeContent,
  sendStudioFollowupMessage,
} = await import('../services/cognitiveStudioService.js');
const { getTempUploadDir } = await import('../services/storageService.js');
const { createOrFetchKnowledgeMap } = await import('../services/knowledgeMapService.js');
const {
  createOrFetchLearningPath,
  updateLearningPathProgress,
} = await import('../services/learningPathService.js');
const { createChatSession, sendChatMessage } = await import('../services/chatService.js');
const { generateUserQuiz, submitUserQuizAttempt } = await import('../services/quizService.js');
const { generateOrFetchInsights } = await import('../services/insightService.js');
const { computeUserEvaluation, generateEvaluationAiBrief } = await import(
  '../services/evaluationService.js'
);
const {
  attachSessionSource,
  buildSessionSourceDescriptor,
} = await import('../../frontend/src/components/studio/studioFollowupAttachment.js');

const User = (await import('../models/User.js')).default;
const Document = (await import('../models/Document.js')).default;
const DocumentContent = (await import('../models/DocumentContent.js')).default;
const StudioSession = (await import('../models/StudioSession.js')).default;
const KnowledgeMap = (await import('../models/KnowledgeMap.js')).default;
const LearningPath = (await import('../models/LearningPath.js')).default;
const ChatSession = (await import('../models/ChatSession.js')).default;
const Quiz = (await import('../models/Quiz.js')).default;
const QuizAttempt = (await import('../models/QuizAttempt.js')).default;
const Insight = (await import('../models/Insight.js')).default;
const ActivityLog = (await import('../models/ActivityLog.js')).default;

function buildValidPdfBuffer(pageTexts = ['Default educational PDF content for KNOWORA testing.']) {
  const objects = [];
  const pageObjStart = 4;
  const kidsRefs = [];

  for (let i = 0; i < pageTexts.length; i += 1) {
    const pageObjNum = pageObjStart + i * 2;
    const contentObjNum = pageObjNum + 1;
    kidsRefs.push(`${pageObjNum} 0 R`);

    const safeText = pageTexts[i]
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
    const streamBody = `BT\n/F1 12 Tf\n72 720 Td\n(${safeText}) Tj\nET\n`;

    objects.push({
      num: pageObjNum,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
    });
    objects.push({
      num: contentObjNum,
      body: `<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}endstream`,
    });
  }

  const allObjects = [
    { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    { num: 2, body: `<< /Type /Pages /Kids [${kidsRefs.join(' ')}] /Count ${pageTexts.length} >>` },
    { num: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
    ...objects,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];

  for (const obj of allObjects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${obj.num} 0 obj\n${obj.body}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${allObjects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${allObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}

function buildStoredZipBuffer(entries = []) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content, 'utf8');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);

    localChunks.push(local, nameBuf, dataBuf);
    centralChunks.push(central, nameBuf);
    offset += 30 + nameBuf.length + dataBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

let server;
let baseUrl;
let userA;
let userB;
let cookieA = '';
let cookieB = '';
const tempPaths = [];

async function writeTempFile(name, buffer, mimetype = '') {
  const p = path.join(getTempUploadDir(), `pdfint_${Date.now()}_${Math.random().toString(16).slice(2)}_${name}`);
  await fs.writeFile(p, buffer);
  tempPaths.push(p);
  return { path: p, originalname: name, size: buffer.length, mimetype };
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

function makeDocAnalysisAi(docTitle) {
  return {
    models: {
      async generateContent() {
        return {
          text: JSON.stringify({
            documentTitle: docTitle,
            documentType: 'Lecture Notes',
            overview: `Structured overview of ${docTitle}.`,
            summary: `Detailed summary grounded in ${docTitle}.`,
            purpose: 'Teach core concepts cleanly.',
            mainIdeas: ['Idea 1', 'Idea 2'],
            supportingPoints: ['Supporting detail'],
            conclusion: 'Key conclusion.',
            keyConcepts: [
              {
                name: `${docTitle} Core Concept`,
                definition: 'Grounded definition.',
                importance: 'Essential principle.',
                sourcePages: [1],
              },
            ],
            topics: [
              {
                name: 'Foundations',
                description: 'Core chapter topic.',
                subtopics: ['Subtopic A'],
                sourcePages: [1, 2],
              },
            ],
            outline: [
              {
                heading: 'Introduction',
                description: 'Opens core topic.',
                sourcePages: [1],
              },
            ],
            importantTakeaways: ['Master core equations and proofs.'],
            difficulty: 'Intermediate',
            analysisWarnings: [],
          }),
        };
      },
    },
  };
}

describe('KNOWORA PDF-Only Integration Across All Existing Learning Features', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-pdf-int\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const a = await registerUser('PDF Student A', `pdf_a_${Date.now()}@knowora-pdf-int.local`);
    const b = await registerUser('PDF Student B', `pdf_b_${Date.now()}@knowora-pdf-int.local`);
    userA = a.user;
    userB = b.user;
    cookieA = a.cookie;
    cookieB = b.cookie;
  });

  after(async () => {
    for (const p of tempPaths) {
      await fs.unlink(p).catch(() => {});
    }
    const uids = [userA?.id, userB?.id].filter(Boolean);
    await Promise.all([
      QuizAttempt.deleteMany({ userId: { $in: uids } }),
      Quiz.deleteMany({ userId: { $in: uids } }),
      ChatSession.deleteMany({ userId: { $in: uids } }),
      LearningPath.deleteMany({ userId: { $in: uids } }),
      KnowledgeMap.deleteMany({ userId: { $in: uids } }),
      Insight.deleteMany({ userId: { $in: uids } }),
      StudioSession.deleteMany({ userId: { $in: uids } }),
      DocumentContent.deleteMany({ userId: { $in: uids } }),
      ActivityLog.deleteMany({ userId: { $in: uids } }),
      Document.deleteMany({ userId: { $in: uids } }),
      User.deleteMany({ email: /@knowora-pdf-int\.local$/ }),
    ]);

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
    await fs.rm(process.env.UPLOAD_DIR, { recursive: true, force: true }).catch(() => {});
  });

  it('Persists verified PDF uploads into Document Analysis pipeline & connects all 6 features cleanly', async () => {
    const pdfAlphaBuf = buildValidPdfBuffer([
      'Entropy measures thermodynamic disorder and reversible heat transfer dS equals dQrev over T.',
      'Second Law states total entropy of an isolated system never decreases during spontaneous processes.',
    ]);
    const pdfAlphaFile = await writeTempFile('thermodynamics-entropy.pdf', pdfAlphaBuf, 'application/pdf');

    const sessionA = await createStudioSessionFromUpload(
      userA.id,
      pdfAlphaFile,
      { title: 'Thermodynamics Entropy' },
      makeDocAnalysisAi('Thermodynamics Entropy')
    );

    assert.equal(sessionA.sourceType, 'document');
    assert.equal(sessionA.sourceMeta.fileExt, '.pdf');
    assert.equal(sessionA.sourceMeta.mimeType, 'application/pdf');
    assert.ok(sessionA.sourceMeta.existingDocumentId, 'Verified PDF upload must link to a persisted Document ID');
    await assert.rejects(() => fs.access(pdfAlphaFile.path), 'Temp file should be moved to permanent storage');

    const docAId = String(sessionA.sourceMeta.existingDocumentId);

    // 1. Verify Document, DocumentContent, /api/documents, /api/documents/:id/pdf, and /api/library
    const docRecord = await Document.findById(docAId);
    assert.equal(docRecord.status, 'completed');
    assert.equal(docRecord.pageCount, 2);
    assert.equal(docRecord.extractionMeta.hasExtractableText, true);

    const contentRecord = await DocumentContent.findOne({ documentId: docAId, userId: userA.id });
    assert.equal(contentRecord.pages.length, 2);
    assert.match(contentRecord.pages[0].text, /Entropy measures thermodynamic disorder/);
    assert.match(contentRecord.pages[1].text, /Second Law states total entropy/);

    const listDocsRes = await fetch(`${baseUrl}/api/documents?sort=newest`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(listDocsRes.status, 200);
    const listDocsJson = await listDocsRes.json();
    assert.ok(listDocsJson.data.documents.some((d) => d.id === docAId && d.status === 'completed'));

    const streamRes = await fetch(`${baseUrl}/api/documents/${docAId}/pdf`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(streamRes.status, 200);
    const streamedBytes = Buffer.from(await streamRes.arrayBuffer());
    assert.ok(streamedBytes.subarray(0, 8).toString('latin1').includes('%PDF-'));

    // Ownership check: User B cannot access User A's PDF
    const userBStream = await fetch(`${baseUrl}/api/documents/${docAId}/pdf`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(userBStream.status, 404);

    // 2. Upload a second PDF & confirm strict PDF isolation
    const pdfBetaBuf = buildValidPdfBuffer([
      'Binary search trees maintain left child keys smaller than root and right child keys larger.',
    ]);
    const pdfBetaFile = await writeTempFile('binary-search-trees.pdf', pdfBetaBuf, 'application/pdf');
    const sessionB = await createStudioSessionFromUpload(
      userA.id,
      pdfBetaFile,
      { title: 'Binary Search Trees' },
      makeDocAnalysisAi('Binary Search Trees')
    );
    const docBId = String(sessionB.sourceMeta.existingDocumentId);
    assert.notEqual(docBId, docAId);

    // 3. Connect Feature 1: Knowledge Map (verifies prompt receives PDF A text & returns persisted map)
    const mockMapAi = {
      models: {
        async generateContent({ contents }) {
          const promptText = String(contents?.[0]?.text || contents || '');
          assert.match(promptText, /Thermodynamics Entropy/);
          assert.match(promptText, /Entropy measures thermodynamic disorder/);
          assert.doesNotMatch(promptText, /Binary search trees maintain left child/);
          return {
            text: JSON.stringify({
              title: 'Thermodynamics Entropy — Concept Map',
              nodes: [
                {
                  nodeId: 'entropy',
                  label: 'Entropy',
                  shortDescription: 'Measure of disorder.',
                  explanation: 'Defined via reversible heat transfer.',
                  category: 'Core Concept',
                  importance: 'Central state function.',
                  difficulty: 'Foundation',
                  sourceReferences: [{ documentId: docAId, pageNumbers: [1] }],
                  evidenceSnippets: [
                    { documentId: docAId, pageNumber: 1, quote: 'dS equals dQrev over T' },
                  ],
                },
                {
                  nodeId: 'second_law',
                  label: 'Second Law',
                  shortDescription: 'Entropy never decreases.',
                  explanation: 'Isolated systems trend toward higher entropy.',
                  category: 'Principle',
                  importance: 'Governs spontaneous processes.',
                  difficulty: 'Intermediate',
                  sourceReferences: [{ documentId: docAId, pageNumbers: [2] }],
                },
              ],
              edges: [
                {
                  source: 'entropy',
                  target: 'second_law',
                  relationshipType: 'Prerequisite',
                  label: 'governs',
                  explanation: 'Second Law characterizes entropy changes.',
                  grounding: 'source_supported',
                  sourceReferences: [{ documentId: docAId, pageNumbers: [1, 2] }],
                },
              ],
            }),
          };
        },
      },
    };
    const kmRes = await createOrFetchKnowledgeMap(userA.id, { documentIds: [docAId] }, mockMapAi);
    assert.equal(kmRes.cached, false);
    assert.equal(kmRes.knowledgeMap.nodes.length, 2);
    const kmHttp = await fetch(`${baseUrl}/api/knowledge-map/${kmRes.knowledgeMap.id}`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(kmHttp.status, 200);
    // Ownership enforcement across modules
    const kmOtherUser = await fetch(`${baseUrl}/api/knowledge-map/${kmRes.knowledgeMap.id}`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(kmOtherUser.status, 404);

    // 4. Connect Feature 2: Learning Path
    const mockPathAi = {
      models: {
        async generateContent({ contents }) {
          const promptText = String(contents?.[0]?.text || contents || '');
          assert.match(promptText, /Entropy measures thermodynamic disorder/);
          return {
            text: JSON.stringify({
              title: 'Mastering Entropy',
              description: 'From definitions to the Second Law.',
              stages: [
                {
                  stageKey: 'foundation',
                  lessons: [
                    {
                      lessonId: 'found_1',
                      title: 'What is Entropy?',
                      topic: 'Thermodynamics Entropy',
                      estimatedMinutes: 8,
                      objectives: ['Define entropy'],
                      explanation: 'Entropy quantifies disorder and reversible heat transfer.',
                      importantConcepts: ['Entropy'],
                      examples: ['Reversible cycle'],
                      keyTakeaways: ['dS = dQrev/T'],
                      selfCheckQuestions: [{ question: 'What is dS?', hint: 'Heat over T' }],
                      sourceReferences: [{ documentId: docAId, pageNumbers: [1] }],
                    },
                  ],
                },
                { stageKey: 'intermediate', lessons: [] },
                { stageKey: 'advanced', lessons: [] },
                { stageKey: 'revision', lessons: [] },
              ],
            }),
          };
        },
      },
    };
    const pathRes = await createOrFetchLearningPath(userA.id, { documentIds: [docAId] }, mockPathAi);
    assert.equal(pathRes.learningPath.progress.totalLessons, 1);
    const updatedPath = await updateLearningPathProgress(userA.id, pathRes.learningPath.id, {
      lessonId: 'found_1',
      status: 'completed',
    });
    assert.equal(updatedPath.learningPath.progress.percentage, 100);

    // 5. Connect Feature 3: AI Chat
    const chatSession = await createChatSession(userA.id, { documentIds: [docAId] });
    const mockChatAi = {
      models: {
        async generateContent({ contents }) {
          const promptText = String(contents?.[0]?.text || contents || '');
          assert.match(promptText, /Second Law states total entropy/);
          return {
            text: JSON.stringify({
              answer: 'According to Page 2, the Second Law says isolated entropy never decreases.',
              citations: [
                {
                  documentId: docAId,
                  pageNumbers: [2],
                  excerpt: 'total entropy of an isolated system never decreases',
                },
              ],
              includesExternalKnowledge: false,
              insufficientSourceContext: false,
            }),
          };
        },
      },
    };
    const chatTurn = await sendChatMessage(
      userA.id,
      chatSession.id,
      { content: 'What does the Second Law state?' },
      mockChatAi
    );
    assert.equal(String(chatTurn.assistantMessage.citations[0].documentId), docAId);

    // 6. Connect Feature 4: Quiz & Practice
    const mockQuizAi = {
      models: {
        async generateContent({ contents }) {
          const promptText = String(contents?.[0]?.text || contents || '');
          assert.match(promptText, /Entropy measures thermodynamic disorder/);
          return {
            text: JSON.stringify({
              title: 'Entropy Checkpoint Quiz',
              questions: [
                {
                  questionId: 'q1',
                  type: 'mcq',
                  topic: 'Entropy Definition',
                  question: 'What quantity measures thermodynamic disorder?',
                  options: ['Entropy', 'Voltage', 'Momentum', 'Viscosity'],
                  correctOptionIndex: 0,
                  explanation: 'Page 1 defines entropy as disorder.',
                  sourceReferences: [{ documentId: docAId, pageNumbers: [1] }],
                },
                {
                  questionId: 'q2',
                  type: 'mcq',
                  topic: 'Second Law',
                  question: 'In an isolated system, total entropy during spontaneous processes:',
                  options: ['Vanishes', 'Never decreases', 'Becomes negative', 'Cycles downward'],
                  correctOptionIndex: 1,
                  explanation: 'Page 2 states total entropy never decreases.',
                  sourceReferences: [{ documentId: docAId, pageNumbers: [2] }],
                },
                {
                  questionId: 'q3',
                  type: 'mcq',
                  topic: 'Entropy Definition',
                  question: 'Reversible heat transfer over temperature equals:',
                  options: ['Work', 'Mass', 'dS', 'Pressure'],
                  correctOptionIndex: 2,
                  explanation: 'Page 1 defines dS = dQrev/T.',
                  sourceReferences: [{ documentId: docAId, pageNumbers: [1] }],
                },
              ],
            }),
          };
        },
      },
    };
    const quiz = await generateUserQuiz(
      userA.id,
      { documentIds: [docAId], difficulty: 'medium', questionCount: 3, questionTypes: 'mcq' },
      mockQuizAi
    );
    const attemptResult = await submitUserQuizAttempt(userA.id, quiz.id, {
      answers: [
        { questionId: 'q1', selectedOptionIndex: 0 },
        { questionId: 'q2', selectedOptionIndex: 0 }, // intentional miss on Second Law
        { questionId: 'q3', selectedOptionIndex: 2 },
      ],
    });
    assert.equal(attemptResult.score, 2);
    assert.equal(attemptResult.totalMarks, 3);

    // 7. Connect Feature 5: Key Insights
    const mockInsightsAi = {
      models: {
        async generateContent({ contents }) {
          const promptText = String(contents?.[0]?.text || contents || '');
          assert.match(promptText, /Entropy measures thermodynamic disorder/);
          return {
            text: JSON.stringify({
              title: 'Thermodynamics Key Insights',
              overviewNote: 'Core thermodynamic principles from pages 1-2.',
              unsupportedCategoriesNote: '',
              categories: {
                coreTakeaways: [
                  {
                    title: 'Entropy Increase Law',
                    detail: 'Isolated systems never decrease in total entropy.',
                    supportingEvidence: 'total entropy of an isolated system never decreases',
                    grounding: 'source_supported',
                    sourceReferences: [{ documentId: docAId, pageNumbers: [2] }],
                  },
                ],
                importantConcepts: [],
                keyFactsAndFindings: [],
                conceptConnections: [],
                practicalApplications: [],
                pointsToRemember: [],
                examAndResearchPoints: [],
              },
            }),
          };
        },
      },
    };
    const insightRes = await generateOrFetchInsights(userA.id, { documentIds: [docAId] }, mockInsightsAi);
    assert.equal(insightRes.insight.summary.totalInsightsCount, 1);

    // 8. Connect Feature 6: Evaluation (overview, analyzedDocumentsCount, weak topic doc link, AI brief)
    const evalMetrics = await computeUserEvaluation(userA.id);
    assert.equal(evalMetrics.overview.analyzedDocumentsCount, 2);
    assert.equal(evalMetrics.overview.totalQuizzesCompleted, 1);
    assert.equal(evalMetrics.learningProgress.learningPathSummary.overallPercentage, 100);

    const mockEvalBriefAi = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              headline: 'Strong Entropy Definition Recall',
              executiveSummary: 'Scored 67% overall across 1 quiz attempt on 2 analyzed documents.',
              patternObservations: ['100% on Entropy Definition across 2 questions.'],
              priorityRevisionPlan: ['Review Page 2 of Thermodynamics Entropy.'],
              studyAdvice: 'Revisit spontaneous process examples.',
            }),
          };
        },
      },
    };
    const evalBrief = await generateEvaluationAiBrief(userA.id, mockEvalBriefAi);
    assert.equal(evalBrief.numericMetricsSource, 'backend_verified');

    // Verify HTTP retrieval across Learning Path, AI Chat, Quizzes, Insights, and Evaluation
    for (const ep of [
      `/api/learning-path/${pathRes.learningPath.id}`,
      `/api/chat/sessions/${chatSession.id}`,
      `/api/quizzes/${quiz.id}`,
      `/api/insights/${insightRes.insight.id}`,
      `/api/evaluation`,
    ]) {
      const httpCheck = await fetch(`${baseUrl}${ep}`, { headers: { Cookie: cookieA } });
      assert.equal(httpCheck.status, 200, `Expected 200 for GET ${ep}`);
    }

    // 9. Cognitive Learning Studio modes & follow-up chat continue working seamlessly on same PDF session
    const studioModeRes = await generateStudioModeContent(
      userA.id,
      sessionA.id,
      { mode: 'simple_explanation' },
      {
        aiClientOverride: {
          models: {
            async generateContent() {
              return {
                text: JSON.stringify({
                  overview: 'Simple intuitive summary of entropy.',
                  sections: [
                    {
                      heading: 'What Entropy Means',
                      content: 'It tracks disorder.',
                      technicalTerms: [{ term: 'Entropy', simpleMeaning: 'Measure of disorder' }],
                    },
                  ],
                  keyTakeaway: 'Disorder never decreases in isolation.',
                }),
              };
            },
          },
        },
      }
    );
    assert.equal(studioModeRes.output.overview, 'Simple intuitive summary of entropy.');

    const studioFollowup = await sendStudioFollowupMessage(
      userA.id,
      sessionA.id,
      { content: 'Explain dS gently.' },
      {
        models: {
          async generateContent() {
            return {
              text: JSON.stringify({
                answer: 'dS tracks infinitesimal reversible heat divided by temperature.',
                groundingNote: 'Grounded in Page 1 of Thermodynamics Entropy.',
              }),
            };
          },
        },
      }
    );
    assert.equal(studioFollowup.session.messages.length, 2);

    // 10. My Library shows document references across modules
    const libRes = await fetch(`${baseUrl}/api/library?category=documents`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(libRes.status, 200);
    const libJson = await libRes.json();
    const docLibItem = libJson.data.items.find((item) => item.id === docAId);
    assert.ok(docLibItem, 'Uploaded PDF must appear in My Library documents');
    assert.equal(docLibItem.referencedBy.knowledgeMaps, 1);
    assert.equal(docLibItem.referencedBy.learningPaths, 1);
    assert.equal(docLibItem.referencedBy.chatSessions, 1);
    assert.equal(docLibItem.referencedBy.quizzes, 1);
    assert.equal(docLibItem.referencedBy.keyInsights, 1);
  });

  it('Does NOT activate PDF workflow for DOCX, TXT (even containing %PDF text), Text/Voice, or fake/blank PDFs', async () => {
    const docsBefore = await Document.countDocuments({ userId: userA.id });

    const basicStudioAi = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              topicTitle: 'Non-PDF Source',
              subjectArea: 'Computer Science',
              summary: 'Summary of non-PDF learning material.',
              conceptTags: ['Non-PDF'],
            }),
          };
        },
      },
    };

    // Valid DOCX
    const docxFile = await writeTempFile(
      'lecture.docx',
      buildStoredZipBuffer([
        {
          name: 'word/document.xml',
          content: '<w:document><w:body><w:p><w:r><w:t>Operating systems scheduling overview and threads.</w:t></w:r></w:p></w:body></w:document>',
        },
      ]),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    const docxSession = await createStudioSessionFromUpload(userA.id, docxFile, {}, basicStudioAi);
    assert.equal(docxSession.sourceMeta.fileExt, '.docx');
    assert.equal(docxSession.sourceMeta.existingDocumentId, null);

    // Valid TXT containing "%PDF-1.4" text in body — must STILL stay non-PDF!
    const txtFile = await writeTempFile(
      'tricky-notes.txt',
      Buffer.from('%PDF-1.4 this is actually plain lecture text about compilers and parsing trees.'),
      'text/plain'
    );
    const txtSession = await createStudioSessionFromUpload(userA.id, txtFile, {}, basicStudioAi);
    assert.equal(txtSession.sourceMeta.fileExt, '.txt');
    assert.equal(txtSession.sourceMeta.existingDocumentId, null);

    // Text/Voice session
    const voiceLikeSession = await createStudioSessionFromText(
      userA.id,
      { text: 'Explain database B-Tree indexing with examples.' },
      basicStudioAi
    );
    assert.equal(voiceLikeSession.sourceType, 'text');
    assert.equal(voiceLikeSession.sourceMeta.existingDocumentId, null);

    // Spoofed .pdf file rejected via HTTP upload endpoint
    const badForm = new FormData();
    badForm.append('file', new Blob(['Plain text claiming to be PDF'], { type: 'application/pdf' }), 'spoofed.pdf');
    const badRes = await fetch(`${baseUrl}/api/studio/sources/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: badForm,
    });
    assert.equal(badRes.status, 400);

    // Blank/unreadable PDF rejected cleanly without creating Document or StudioSession
    const blankPdfFile = await writeTempFile('blank.pdf', buildValidPdfBuffer(['   ']), 'application/pdf');
    await assert.rejects(
      () =>
        createStudioSessionFromUpload(
          userA.id,
          blankPdfFile,
          {},
          {
            models: {
              async generateContent() {
                return { text: JSON.stringify({ extractedText: '', pageCountEstimate: 1, limitations: [] }) };
              },
            },
          }
        ),
      (err) => err.code === 'NO_EXTRACTABLE_TEXT'
    );

    const docsAfter = await Document.countDocuments({ userId: userA.id });
    assert.equal(docsAfter, docsBefore, 'Non-PDFs, spoofed PDFs, and blank PDFs must never create Document rows');
  });

  it('Supports follow-up source attachment selection, duplicate prevention, removal, isolation, and grounded submission', async () => {
    const pdfBuf1 = buildValidPdfBuffer([
      'Quantum tunneling lets particles pass through potential energy barriers with exponential decay.',
    ]);
    const pdfBuf2 = buildValidPdfBuffer([
      'Hash tables resolve collisions using separate chaining or open addressing probing.',
    ]);

    const pdfFile1 = await writeTempFile('quantum-tunneling.pdf', pdfBuf1, 'application/pdf');
    const pdfFile2 = await writeTempFile('hash-tables.pdf', pdfBuf2, 'application/pdf');

    const session1 = await createStudioSessionFromUpload(
      userA.id,
      pdfFile1,
      { title: 'Quantum Tunneling' },
      makeDocAnalysisAi('Quantum Tunneling')
    );
    const session2 = await createStudioSessionFromUpload(
      userA.id,
      pdfFile2,
      { title: 'Hash Tables' },
      makeDocAnalysisAi('Hash Tables')
    );

    // 1. Session source descriptor reflects actual PDF & handles non-PDF / empty sessions honestly
    const desc1 = buildSessionSourceDescriptor(session1);
    assert.equal(desc1.isPdf, true);
    assert.equal(desc1.sourceLabel, 'Analyzed PDF');
    assert.equal(desc1.sessionId, session1.id);
    assert.equal(desc1.documentId, String(session1.sourceMeta.existingDocumentId));
    assert.equal(desc1.title, 'quantum-tunneling.pdf');

    const docxDescriptor = buildSessionSourceDescriptor({
      id: 'sess_docx_1',
      title: 'OS Scheduling',
      sourceType: 'document',
      sourceMeta: {
        originalName: 'os.docx',
        fileExt: '.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      },
      extractedContent: { charCount: 120, previewText: 'Scheduling notes' },
    });
    assert.equal(docxDescriptor.isPdf, false);
    assert.equal(docxDescriptor.sourceLabel, 'Analyzed DOCX');

    const emptyDescriptor = buildSessionSourceDescriptor({
      id: 'sess_empty',
      title: 'Empty',
      sourceType: 'document',
      sourceMeta: {},
      extractedContent: { charCount: 0, previewText: '' },
    });
    assert.equal(emptyDescriptor, null);

    // 2. Duplicate prevention & removal/reattach cycle
    const firstAttach = attachSessionSource(null, session1);
    assert.equal(firstAttach.alreadyAttached, false);
    assert.equal(firstAttach.attachment.key, desc1.key);

    const dupAttach = attachSessionSource(firstAttach.attachment, session1);
    assert.equal(dupAttach.alreadyAttached, true);
    assert.equal(dupAttach.attachment.key, desc1.key);

    const removed = null;
    const reattached = attachSessionSource(removed, session1);
    assert.equal(reattached.alreadyAttached, false);
    assert.equal(reattached.attachment.key, desc1.key);

    // 3. Submit follow-up with attached source -> receives Session 1 PDF content, NOT Session 2
    const withAttachment = await sendStudioFollowupMessage(
      userA.id,
      session1.id,
      {
        content: 'How do barriers affect quantum tunneling?',
        includeSourceContext: true,
        attachedSessionId: desc1.sessionId,
        attachedDocumentId: desc1.documentId,
      },
      {
        models: {
          async generateContent({ contents }) {
            const promptText = String(contents?.[0]?.text || contents || '');
            assert.match(promptText, /Quantum tunneling lets particles pass/);
            assert.doesNotMatch(promptText, /Hash tables resolve collisions/);
            return {
              text: JSON.stringify({
                answer: 'Particles tunnel through potential energy barriers with exponential decay.',
                groundingNote: 'Grounded in quantum-tunneling.pdf.',
              }),
            };
          },
        },
      }
    );
    assert.equal(withAttachment.assistantMessage.groundingNote, 'Grounded in quantum-tunneling.pdf.');

    // 4. Submit after removing attachment -> omits PDF source text cleanly
    const withoutAttachment = await sendStudioFollowupMessage(
      userA.id,
      session1.id,
      {
        content: 'Give a general definition of tunneling.',
        includeSourceContext: false,
      },
      {
        models: {
          async generateContent({ contents }) {
            const promptText = String(contents?.[0]?.text || contents || '');
            assert.doesNotMatch(promptText, /Quantum tunneling lets particles pass/);
            assert.match(promptText, /\[No source attachment included for this message\.\]/);
            return {
              text: JSON.stringify({
                answer: 'General explanation without attached source file.',
                groundingNote: 'No source file was attached for this turn.',
              }),
            };
          },
        },
      }
    );
    assert.equal(
      withoutAttachment.assistantMessage.groundingNote,
      'No source file was attached for this turn.'
    );

    // 5. Isolation: cannot attach another session's ID or document ID or cross-user session
    await assert.rejects(
      () =>
        sendStudioFollowupMessage(userA.id, session1.id, {
          content: 'Cross session injection attempt',
          includeSourceContext: true,
          attachedSessionId: session2.id,
        }),
      (err) => err.code === 'SOURCE_SESSION_MISMATCH'
    );

    await assert.rejects(
      () =>
        sendStudioFollowupMessage(userA.id, session1.id, {
          content: 'Cross document injection attempt',
          includeSourceContext: true,
          attachedSessionId: session1.id,
          attachedDocumentId: String(session2.sourceMeta.existingDocumentId),
        }),
      (err) => err.code === 'SOURCE_DOCUMENT_MISMATCH'
    );

    await assert.rejects(
      () =>
        sendStudioFollowupMessage(userB.id, session1.id, {
          content: 'Cross user attempt',
          includeSourceContext: true,
          attachedSessionId: session1.id,
        }),
      (err) => err.code === 'STUDIO_SESSION_NOT_FOUND'
    );
  });
});
