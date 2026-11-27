import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_knowora_jwt_secret_at_least_32_chars';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/knowora_test';
process.env.FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
process.env.GEMINI_API_KEY = '';

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { createApp } = await import('../app.js');
const {
  createOrFetchKnowledgeMap,
  validateKnowledgeMapPayload,
} = await import('../services/knowledgeMapService.js');
const {
  createOrFetchLearningPath,
  validateLearningPathPayload,
} = await import('../services/learningPathService.js');
const {
  sendChatMessage,
  validateChatResponsePayload,
} = await import('../services/chatService.js');

const User = (await import('../models/User.js')).default;
const Document = (await import('../models/Document.js')).default;
const DocumentContent = (await import('../models/DocumentContent.js')).default;
const KnowledgeMap = (await import('../models/KnowledgeMap.js')).default;
const LearningPath = (await import('../models/LearningPath.js')).default;
const ChatSession = (await import('../models/ChatSession.js')).default;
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

describe('KNOWORA Phase 3 Knowledge Map, Learning Path & AI Chat', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-p3-test\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const a = await registerUser('P3 User A', `p3_a_${Date.now()}@knowora-p3-test.local`);
    const b = await registerUser('P3 User B', `p3_b_${Date.now()}@knowora-p3-test.local`);
    userA = a.user;
    userB = b.user;
    cookieA = a.cookie;
    cookieB = b.cookie;

    docA = await Document.create({
      userId: userA.id,
      originalFilename: 'ml-foundations.pdf',
      title: 'Machine Learning Foundations',
      mimeType: 'application/pdf',
      fileSize: 2048,
      storageType: 'local',
      storageKey: `${userA.id}/ml.pdf`,
      pageCount: 2,
      status: 'completed',
      extractionMeta: {
        method: 'pdfjs',
        hasExtractableText: true,
        isPartial: false,
        extractedPagesCount: 2,
        extractedCharCount: 220,
      },
      analysis: {
        overview: 'Covers supervised learning and gradient descent.',
        summary: 'Supervised learning trains models using labeled pairs via gradient descent.',
        keyConcepts: [
          {
            name: 'Gradient Descent',
            definition: 'Iterative optimization algorithm minimizing a loss function.',
            importance: 'Finds model parameters.',
            sourcePages: [2],
          },
        ],
        topics: [
          {
            name: 'Optimization',
            description: 'Minimizing error.',
            subtopics: ['Loss function', 'Learning rate'],
            sourcePages: [2],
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
          text: 'Supervised learning maps labeled input features to target outputs.',
        },
        {
          pageNumber: 2,
          text: 'Gradient descent iteratively updates weights using the derivative of the loss function and a learning rate.',
        },
      ],
      totalCharacters: 180,
    });

    docAPending = await Document.create({
      userId: userA.id,
      originalFilename: 'pending.pdf',
      title: 'Pending Document',
      mimeType: 'application/pdf',
      fileSize: 1024,
      storageType: 'local',
      storageKey: `${userA.id}/pending.pdf`,
      pageCount: 0,
      status: 'uploaded',
    });

    docB = await Document.create({
      userId: userB.id,
      originalFilename: 'user-b.pdf',
      title: 'User B Private Notes',
      mimeType: 'application/pdf',
      fileSize: 1024,
      storageType: 'local',
      storageKey: `${userB.id}/b.pdf`,
      pageCount: 1,
      status: 'completed',
      extractionMeta: {
        method: 'pdfjs',
        hasExtractableText: true,
        extractedPagesCount: 1,
        extractedCharCount: 50,
      },
    });
  });

  after(async () => {
    const uids = [userA?.id, userB?.id].filter(Boolean);
    await KnowledgeMap.deleteMany({ userId: { $in: uids } });
    await LearningPath.deleteMany({ userId: { $in: uids } });
    await ChatSession.deleteMany({ userId: { $in: uids } });
    await ActivityLog.deleteMany({ userId: { $in: uids } });
    await DocumentContent.deleteMany({ userId: { $in: uids } });
    await Document.deleteMany({ userId: { $in: uids } });
    await User.deleteMany({ email: /@knowora-p3-test\.local$/ });

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Enforces JWT authentication on all Phase 3 endpoints', async () => {
    for (const [method, url] of [
      ['GET', '/api/knowledge-map'],
      ['POST', '/api/knowledge-map/generate'],
      ['GET', '/api/learning-path'],
      ['POST', '/api/learning-path/generate'],
      ['GET', '/api/chat/sessions'],
      ['POST', '/api/chat/sessions'],
    ]) {
      const res = await fetch(`${baseUrl}${url}`, { method });
      assert.equal(res.status, 401, `${method} ${url} must require auth`);
    }
  });

  it('Rejects invalid document IDs, cross-user documents, and non-completed documents', async () => {
    const badIdRes = await fetch(`${baseUrl}/api/knowledge-map/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: ['not-an-object-id'] }),
    });
    assert.equal(badIdRes.status, 400);

    const crossUserRes = await fetch(`${baseUrl}/api/learning-path/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docB._id)] }),
    });
    assert.equal(crossUserRes.status, 404);

    const pendingRes = await fetch(`${baseUrl}/api/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docAPending._id)] }),
    });
    assert.equal(pendingRes.status, 400);
    const pendingBody = await pendingRes.json();
    assert.equal(pendingBody.error.code, 'DOCUMENT_NOT_READY');
  });

  it('Validates Knowledge Map AI output, drops dangling edges, and enforces page bounds', () => {
    const docsById = new Map([[String(docA._id), docA]]);
    const validated = validateKnowledgeMapPayload(
      {
        title: 'ML Map',
        nodes: [
          {
            nodeId: 'sup_learn',
            label: 'Supervised Learning',
            shortDescription: 'Learning from labeled pairs.',
            explanation: 'Maps inputs to target outputs.',
            difficulty: 'Foundation',
            sourceReferences: [{ documentId: String(docA._id), pageNumbers: [1, 999] }],
            evidenceSnippets: [
              { documentId: String(docA._id), pageNumber: 1, quote: 'labeled input features' },
              { documentId: String(docA._id), pageNumber: 99, quote: 'invalid page quote' },
            ],
          },
          {
            nodeId: 'grad_desc',
            label: 'Gradient Descent',
            difficulty: 'Intermediate',
            sourceReferences: [{ documentId: String(docA._id), pageNumbers: [2] }],
          },
        ],
        edges: [
          {
            source: 'sup_learn',
            target: 'grad_desc',
            relationshipType: 'Related to',
            label: 'Uses',
            grounding: 'ai_inferred',
          },
          {
            source: 'sup_learn',
            target: 'nonexistent_node',
            relationshipType: 'Prerequisite',
          },
          {
            source: 'sup_learn',
            target: 'sup_learn',
            relationshipType: 'Self-loop',
          },
        ],
      },
      docsById,
      'gemini-3.1-flash-lite'
    );

    assert.equal(validated.nodes.length, 2);
    assert.deepEqual(validated.nodes[0].sourceReferences[0].pageNumbers, [1]);
    assert.equal(validated.nodes[0].evidenceSnippets.length, 1);
    assert.equal(validated.edges.length, 1);
    assert.equal(validated.edges[0].grounding, 'ai_inferred');
  });

  it('Knowledge Map persists, caches, isolates users, handles AI failure, and deletes cleanly', async () => {
    // Missing GEMINI_API_KEY fails cleanly
    const noKeyRes = await fetch(`${baseUrl}/api/knowledge-map/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docA._id)] }),
    });
    assert.equal(noKeyRes.status, 503);

    const mockClient = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              title: 'ML Foundations Map',
              nodes: [
                {
                  nodeId: 'supervised',
                  label: 'Supervised Learning',
                  shortDescription: 'Maps labeled inputs to targets.',
                  explanation: 'Uses labeled examples.',
                  category: 'Core Concept',
                  difficulty: 'Foundation',
                  sourceReferences: [{ documentId: String(docA._id), pageNumbers: [1] }],
                },
                {
                  nodeId: 'gd',
                  label: 'Gradient Descent',
                  shortDescription: 'Optimizes weights.',
                  explanation: 'Updates weights via loss derivative.',
                  category: 'Mechanism',
                  difficulty: 'Intermediate',
                  sourceReferences: [{ documentId: String(docA._id), pageNumbers: [2] }],
                },
              ],
              edges: [
                {
                  source: 'supervised',
                  target: 'gd',
                  relationshipType: 'Depends on',
                  label: 'Trained via',
                  grounding: 'source_supported',
                },
              ],
            }),
          };
        },
      },
    };

    const first = await createOrFetchKnowledgeMap(
      userA.id,
      { documentIds: [String(docA._id)] },
      mockClient
    );
    assert.equal(first.cached, false);
    const mapId = first.knowledgeMap.id;

    // Cached hit avoids duplicate AI call
    const second = await createOrFetchKnowledgeMap(userA.id, {
      documentIds: [String(docA._id)],
    });
    assert.equal(second.cached, true);
    assert.equal(second.knowledgeMap.id, mapId);

    // User A can list & fetch; User B cannot
    const listA = await (await fetch(`${baseUrl}/api/knowledge-map`, { headers: { Cookie: cookieA } })).json();
    assert.equal(listA.data.knowledgeMaps.length, 1);

    const forbiddenB = await fetch(`${baseUrl}/api/knowledge-map/${mapId}`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(forbiddenB.status, 404);

    const delB = await fetch(`${baseUrl}/api/knowledge-map/${mapId}`, {
      method: 'DELETE',
      headers: { Cookie: cookieB },
    });
    assert.equal(delB.status, 404);

    const delA = await fetch(`${baseUrl}/api/knowledge-map/${mapId}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delA.status, 200);
  });

  it('Learning Path generates 4 stages, persists progress, blocks duplicate completions, and updates Dashboard', async () => {
    const docsById = new Map([[String(docA._id), docA]]);
    const validatedPath = validateLearningPathPayload(
      {
        title: 'ML Study Path',
        description: 'Step-by-step path.',
        stages: [
          {
            stageKey: 'foundation',
            lessons: [
              {
                lessonId: 'f1',
                title: 'Supervised Basics',
                topic: 'Labels',
                explanation: 'Labeled inputs map to outputs.',
                sourceReferences: [{ documentId: String(docA._id), pageNumbers: [1] }],
              },
            ],
          },
          {
            stageKey: 'intermediate',
            lessons: [
              {
                lessonId: 'i1',
                title: 'Gradient Descent',
                topic: 'Optimization',
                explanation: 'Updates weights iteratively.',
                sourceReferences: [{ documentId: String(docA._id), pageNumbers: [2] }],
              },
            ],
          },
          {
            stageKey: 'advanced',
            lessons: [
              {
                lessonId: 'a1',
                title: 'Learning Rate Dynamics',
                topic: 'Step Size',
                explanation: 'Learning rate controls step magnitude.',
                sourceReferences: [{ documentId: String(docA._id), pageNumbers: [2] }],
              },
            ],
          },
          {
            stageKey: 'revision',
            lessons: [
              {
                lessonId: 'r1',
                title: 'Core Synthesis',
                topic: 'Review',
                explanation: 'Recap supervised learning and gradient descent.',
                selfCheckQuestions: [{ question: 'What guides weight updates?', hint: 'Loss derivative' }],
                sourceReferences: [{ documentId: String(docA._id), pageNumbers: [1, 2] }],
              },
            ],
          },
        ],
      },
      docsById,
      'gemini-3.1-flash-lite'
    );
    assert.equal(validatedPath.stages.length, 4);
    assert.equal(validatedPath.progress.totalLessons, 4);

    const mockClient = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              title: 'ML Study Path',
              description: 'Four stages from supervised basics to revision.',
              stages: validatedPath.stages,
            }),
          };
        },
      },
    };

    const created = await createOrFetchLearningPath(
      userA.id,
      { documentIds: [String(docA._id)] },
      mockClient
    );
    const pathId = created.learningPath.id;

    // Update progress: start then complete f1
    const startRes = await fetch(`${baseUrl}/api/learning-path/${pathId}/progress`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ lessonId: 'f1', status: 'in_progress' }),
    });
    assert.equal(startRes.status, 200);

    const comp1 = await fetch(`${baseUrl}/api/learning-path/${pathId}/progress`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ lessonId: 'f1', status: 'completed' }),
    });
    const comp1Body = await comp1.json();
    assert.equal(comp1.status, 200);
    assert.equal(comp1Body.data.alreadyCompleted, false);
    assert.equal(comp1Body.data.learningPath.progress.completedLessons, 1);
    assert.equal(comp1Body.data.learningPath.progress.percentage, 25);

    // Duplicate completion is idempotent
    const compDup = await fetch(`${baseUrl}/api/learning-path/${pathId}/progress`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ lessonId: 'f1', status: 'completed' }),
    });
    const compDupBody = await compDup.json();
    assert.equal(compDupBody.data.alreadyCompleted, true);
    assert.equal(compDupBody.data.learningPath.progress.completedLessons, 1);

    // Dashboard reflects real learningSessions & learningProgress
    const dash = await (await fetch(`${baseUrl}/api/dashboard`, { headers: { Cookie: cookieA } })).json();
    assert.equal(dash.data.stats.learningSessions, 1);
    assert.equal(dash.data.stats.learningProgress, 25);

    // User B cannot access or mutate User A's path
    const bProgress = await fetch(`${baseUrl}/api/learning-path/${pathId}/progress`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieB },
      body: JSON.stringify({ lessonId: 'f1', status: 'completed' }),
    });
    assert.equal(bProgress.status, 404);

    const delA = await fetch(`${baseUrl}/api/learning-path/${pathId}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delA.status, 200);
  });

  it('AI Chat creates sessions, validates citations & message length, persists follow-ups, renames, and isolates users', async () => {
    const docsById = new Map([[String(docA._id), docA]]);
    const validatedChat = validateChatResponsePayload(
      {
        answer: 'Gradient descent updates weights using the loss derivative.',
        citations: [
          { documentId: String(docA._id), pageNumbers: [2, 50], excerpt: 'derivative of the loss' },
          { documentId: String(docB._id), pageNumbers: [1], excerpt: 'hallucinated cross-user doc' },
        ],
        includesExternalKnowledge: false,
        insufficientSourceContext: false,
      },
      docsById
    );
    assert.equal(validatedChat.citations.length, 1);
    assert.deepEqual(validatedChat.citations[0].pageNumbers, [2]);

    const sessRes = await fetch(`${baseUrl}/api/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ documentIds: [String(docA._id)] }),
    });
    const sessBody = await sessRes.json();
    assert.equal(sessRes.status, 201);
    const sessionId = sessBody.data.session.id;

    // Reject empty and oversized messages
    const emptyMsg = await fetch(`${baseUrl}/api/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ content: '   ' }),
    });
    assert.equal(emptyMsg.status, 400);

    const longMsg = await fetch(`${baseUrl}/api/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ content: 'a'.repeat(4005) }),
    });
    assert.equal(longMsg.status, 400);

    // Send grounded message via injected Gemini double
    const mockChatClient = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              answer: 'Gradient descent minimizes error by updating weights using the loss derivative.',
              citations: [
                {
                  documentId: String(docA._id),
                  pageNumbers: [2],
                  excerpt: 'iteratively updates weights using the derivative of the loss function',
                },
              ],
              includesExternalKnowledge: false,
              insufficientSourceContext: false,
            }),
          };
        },
      },
    };

    const turn1 = await sendChatMessage(
      userA.id,
      sessionId,
      { content: 'How does gradient descent update weights?' },
      mockChatClient
    );
    assert.equal(turn1.session.messages.length, 2);
    assert.equal(turn1.assistantMessage.citations[0].pageNumbers[0], 2);

    // Follow-up message persists in same session
    const turn2 = await sendChatMessage(
      userA.id,
      sessionId,
      { content: 'Which page explains this?' },
      mockChatClient
    );
    assert.equal(turn2.session.messages.length, 4);

    // Rename session
    const renameRes = await fetch(`${baseUrl}/api/chat/sessions/${sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ title: 'Gradient Descent Study' }),
    });
    const renameBody = await renameRes.json();
    assert.equal(renameRes.status, 200);
    assert.equal(renameBody.data.session.title, 'Gradient Descent Study');

    // User B isolation
    const bGet = await fetch(`${baseUrl}/api/chat/sessions/${sessionId}`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(bGet.status, 404);

    // Delete session
    const delA = await fetch(`${baseUrl}/api/chat/sessions/${sessionId}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delA.status, 200);
  });
});
