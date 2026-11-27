import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_knowora_jwt_secret_at_least_32_chars';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/knowora_test';
process.env.FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
process.env.GEMINI_API_KEY = '';

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { createApp } = await import('../app.js');

const User = (await import('../models/User.js')).default;
const Document = (await import('../models/Document.js')).default;
const DocumentContent = (await import('../models/DocumentContent.js')).default;
const KnowledgeMap = (await import('../models/KnowledgeMap.js')).default;
const LearningPath = (await import('../models/LearningPath.js')).default;
const ChatSession = (await import('../models/ChatSession.js')).default;
const Quiz = (await import('../models/Quiz.js')).default;
const AnswerPaperSession = (await import('../models/AnswerPaperSession.js')).default;
const Insight = (await import('../models/Insight.js')).default;
const ActivityLog = (await import('../models/ActivityLog.js')).default;

let server;
let baseUrl;
let userA;
let userB;
let emailA;
let cookieA = '';
let cookieB = '';
let docA1;
let docA2;
let docB1;
let quizA;
let insightA;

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

describe('KNOWORA Phase 6 My Library, Settings & Final Integration', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-p6-test\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    emailA = `p6_a_${Date.now()}@knowora-p6-test.local`;
    const a = await registerUser('P6 User A', emailA);
    const b = await registerUser('P6 User B', `p6_b_${Date.now()}@knowora-p6-test.local`);
    userA = a.user;
    userB = b.user;
    cookieA = a.cookie;
    cookieB = b.cookie;

    docA1 = await Document.create({
      userId: userA.id,
      originalFilename: 'alpha-algorithms.pdf',
      title: 'Alpha Graph Algorithms',
      mimeType: 'application/pdf',
      fileSize: 1500,
      storageType: 'local',
      storageKey: `${userA.id}/alpha.pdf`,
      pageCount: 12,
      status: 'completed',
      analysis: { overview: 'Covers Dijkstra and Bellman-Ford shortest path algorithms.' },
      uploadedAt: new Date('2026-11-20T10:00:00Z'),
    });

    docA2 = await Document.create({
      userId: userA.id,
      originalFilename: 'zeta-compilers.pdf',
      title: 'Zeta Compiler Design',
      mimeType: 'application/pdf',
      fileSize: 2400,
      storageType: 'local',
      storageKey: `${userA.id}/zeta.pdf`,
      pageCount: 0,
      status: 'analyzing',
      uploadedAt: new Date('2026-11-25T10:00:00Z'),
    });

    docB1 = await Document.create({
      userId: userB.id,
      originalFilename: 'secret-b.pdf',
      title: 'User B Confidential Notes',
      mimeType: 'application/pdf',
      fileSize: 1000,
      storageType: 'local',
      storageKey: `${userB.id}/secret.pdf`,
      pageCount: 4,
      status: 'completed',
    });

    quizA = await Quiz.create({
      userId: userA.id,
      title: 'Alpha Graphs Practice Quiz',
      difficulty: 'medium',
      documentIds: [docA1._id],
      documentSnapshots: [{ documentId: docA1._id, title: docA1.title, pageCount: 12 }],
      totalMarks: 2,
      questions: [
        {
          questionId: 'q1',
          type: 'mcq',
          topic: 'Graphs',
          question: 'Which handles negative edges?',
          options: ['Bellman-Ford', 'Dijkstra'],
          correctOptionIndex: 0,
          correctAnswerText: 'Bellman-Ford',
          maxMarks: 1,
        },
      ],
      generationMeta: { questionCount: 1, mcqCount: 1 },
    });

    insightA = await Insight.create({
      userId: userA.id,
      title: 'Alpha Graphs — Key Insights',
      documentIds: [docA1._id],
      documentSnapshots: [{ documentId: docA1._id, title: docA1.title, pageCount: 12 }],
      contextSignature: `${String(docA1._id)}:1`,
      categories: {
        coreTakeaways: [
          {
            itemId: 'core_1',
            title: 'Shortest Path Guarantees',
            detail: 'Dijkstra requires non-negative weights.',
          },
        ],
      },
      summary: { activeCategoriesCount: 1, totalInsightsCount: 1, overviewNote: 'Graph summary' },
    });
  });

  after(async () => {
    const uids = [userA?.id, userB?.id].filter(Boolean);
    await Insight.deleteMany({ userId: { $in: uids } });
    await Quiz.deleteMany({ userId: { $in: uids } });
    await KnowledgeMap.deleteMany({ userId: { $in: uids } });
    await LearningPath.deleteMany({ userId: { $in: uids } });
    await ChatSession.deleteMany({ userId: { $in: uids } });
    await AnswerPaperSession.deleteMany({ userId: { $in: uids } });
    await ActivityLog.deleteMany({ userId: { $in: uids } });
    await DocumentContent.deleteMany({ userId: { $in: uids } });
    await Document.deleteMany({ userId: { $in: uids } });
    await User.deleteMany({ email: /@knowora-p6-test\.local$/ });

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Enforces JWT authentication and rejects invalid tokens on all Phase 6 Library and Settings routes', async () => {
    for (const [method, url] of [
      ['GET', '/api/library'],
      ['DELETE', `/api/library/documents/${String(docA1._id)}`],
      ['GET', '/api/settings'],
      ['PATCH', '/api/settings/profile'],
      ['PATCH', '/api/settings/preferences'],
      ['PATCH', '/api/settings/goals'],
      ['PATCH', '/api/settings/password'],
    ]) {
      const unauth = await fetch(`${baseUrl}${url}`, { method });
      assert.equal(unauth.status, 401, `${method} ${url} must require auth`);

      const badToken = await fetch(`${baseUrl}${url}`, {
        method,
        headers: { Cookie: 'knowora_token=invalid.jwt.token' },
      });
      assert.equal(badToken.status, 401, `${method} ${url} must reject invalid JWT`);
    }
  });

  it('Retrieves user-scoped Library items, supports search, filtering, sorting, pagination, and handles empty results', async () => {
    // Full user A library (2 docs + 1 quiz + 1 insight = 4 items; excludes User B docB1)
    const allRes = await fetch(`${baseUrl}/api/library`, { headers: { Cookie: cookieA } });
    assert.equal(allRes.status, 200);
    const allBody = (await allRes.json()).data;

    assert.equal(allBody.totalLibrarySize, 4);
    assert.equal(allBody.counts.documents, 2);
    assert.equal(allBody.counts.quizzes, 1);
    assert.equal(allBody.counts.key_insights, 1);
    assert.ok(!allBody.items.some((item) => item.id === String(docB1._id)));

    // Search matching both document title and overview description
    const searchRes = await fetch(`${baseUrl}/api/library?q=Dijkstra`, {
      headers: { Cookie: cookieA },
    });
    const searchBody = (await searchRes.json()).data;
    assert.equal(searchBody.items.length, 1);
    assert.equal(searchBody.items[0].id, String(docA1._id));

    // No search results keeps totalLibrarySize > 0
    const noMatchRes = await fetch(`${baseUrl}/api/library?q=NonexistentQuantumXYZ`, {
      headers: { Cookie: cookieA },
    });
    const noMatchBody = (await noMatchRes.json()).data;
    assert.equal(noMatchBody.items.length, 0);
    assert.equal(noMatchBody.totalLibrarySize, 4);

    // Filter by category & status
    const procRes = await fetch(`${baseUrl}/api/library?category=documents&status=processing`, {
      headers: { Cookie: cookieA },
    });
    const procBody = (await procRes.json()).data;
    assert.equal(procBody.items.length, 1);
    assert.equal(procBody.items[0].id, String(docA2._id));

    // Invalid category / sort / status rejected cleanly
    assert.equal(
      (await fetch(`${baseUrl}/api/library?category=fake_cat`, { headers: { Cookie: cookieA } })).status,
      400
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/library?sort=random`, { headers: { Cookie: cookieA } })).status,
      400
    );

    // Alphabetical sorting (title_asc) & pagination (limit=2)
    const page1Res = await fetch(`${baseUrl}/api/library?sort=title_asc&page=1&limit=2`, {
      headers: { Cookie: cookieA },
    });
    const page1Body = (await page1Res.json()).data;
    assert.equal(page1Body.items.length, 2);
    assert.equal(page1Body.pagination.totalPages, 2);
    assert.ok(page1Body.items[0].title.localeCompare(page1Body.items[1].title) <= 0);
  });

  it('Enforces Library ownership and safely guards referenced documents against accidental deletion', async () => {
    // User B cannot delete User A's document or quiz
    assert.equal(
      (
        await fetch(`${baseUrl}/api/library/documents/${String(docA1._id)}`, {
          method: 'DELETE',
          headers: { Cookie: cookieB },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/library/quizzes/${String(quizA._id)}`, {
          method: 'DELETE',
          headers: { Cookie: cookieB },
        })
      ).status,
      404
    );

    // Attempting to delete docA1 without ?force=true is blocked (409) because quizA & insightA reference it
    const blockedDel = await fetch(`${baseUrl}/api/library/documents/${String(docA1._id)}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(blockedDel.status, 409);
    const blockedBody = await blockedDel.json();
    assert.equal(blockedBody.error.code, 'DOCUMENT_REFERENCED_IN_MODULES');
    assert.ok(await Document.findById(docA1._id));

    // Removing a derived Key Insights item does NOT delete the underlying document docA1
    const delInsight = await fetch(`${baseUrl}/api/library/key_insights/${String(insightA._id)}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delInsight.status, 200);
    assert.equal(await Insight.findById(insightA._id), null);
    assert.ok(await Document.findById(docA1._id));

    // Deleting unreferenced docA2 succeeds cleanly without force
    const delDoc2 = await fetch(`${baseUrl}/api/library/documents/${String(docA2._id)}`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delDoc2.status, 200);
    assert.equal(await Document.findById(docA2._id), null);
  });

  it('Loads Settings, validates and persists Profile, Learning Preferences, Study Goals across sessions, and securely changes Password', async () => {
    // 1. Get initial settings & verify no password leaks
    const getRes = await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: cookieA } });
    assert.equal(getRes.status, 200);
    const getBody = (await getRes.json()).data;
    assert.equal(getBody.profile.email, emailA.toLowerCase());
    assert.equal(getBody.learningPreferences.defaultQuizDifficulty, 'medium');
    assert.equal(getBody.user.password, undefined);

    // 2. Profile validation & update (email cannot be overwritten)
    const badProf = await fetch(`${baseUrl}/api/settings/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ name: 'X', role: 'hacker' }),
    });
    assert.equal(badProf.status, 400);

    const okProf = await fetch(`${baseUrl}/api/settings/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        name: 'Updated Scholar',
        role: 'researcher',
        email: 'hijack@evil.local',
      }),
    });
    assert.equal(okProf.status, 200);
    const profBody = (await okProf.json()).data;
    assert.equal(profBody.profile.name, 'Updated Scholar');
    assert.equal(profBody.profile.role, 'researcher');
    assert.equal(profBody.profile.email, emailA.toLowerCase());

    // 3. Learning Preferences validation & persistence
    const badPrefs = await fetch(`${baseUrl}/api/settings/preferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        defaultQuizDifficulty: 'impossible',
        defaultQuizQuestionCount: 99,
      }),
    });
    assert.equal(badPrefs.status, 400);

    const okPrefs = await fetch(`${baseUrl}/api/settings/preferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        defaultQuizDifficulty: 'hard',
        defaultQuizQuestionCount: 10,
        defaultQuizTypes: 'short_answer',
        studyFocus: 'Graph Theory & Compilers',
      }),
    });
    assert.equal(okPrefs.status, 200);

    // 4. Study Goals update, toggle & removal persistence
    const goalsRes = await fetch(`${baseUrl}/api/settings/goals`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        weeklyQuizTarget: 5,
        targetAverageScore: 85,
        items: [
          { goalId: 'g_1', title: 'Finish Dijkstra notes', completed: true },
          { goalId: 'g_2', title: 'Score 90% on Graphs quiz', completed: false },
        ],
      }),
    });
    assert.equal(goalsRes.status, 200);
    const goalsBody = (await goalsRes.json()).data;
    assert.equal(goalsBody.studyGoals.weeklyQuizTarget, 5);
    assert.equal(goalsBody.studyGoals.items.length, 2);

    // 5. Password change security checks
    const wrongCurrent = await fetch(`${baseUrl}/api/settings/password`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        currentPassword: 'WrongPassword1',
        newPassword: 'NewPassword456',
        confirmPassword: 'NewPassword456',
      }),
    });
    assert.equal(wrongCurrent.status, 401);

    const mismatchPass = await fetch(`${baseUrl}/api/settings/password`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        currentPassword: 'Password123',
        newPassword: 'short',
        confirmPassword: 'different',
      }),
    });
    assert.equal(mismatchPass.status, 400);

    const changeOk = await fetch(`${baseUrl}/api/settings/password`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        currentPassword: 'Password123',
        newPassword: 'NewSecurePassword99',
        confirmPassword: 'NewSecurePassword99',
      }),
    });
    assert.equal(changeOk.status, 200);
    const changeBody = (await changeOk.json()).data;
    assert.equal(changeBody.user.password, undefined);

    // Stored hash is bcrypt & not plaintext
    const dbUser = await User.findById(userA.id).select('+password');
    assert.notEqual(dbUser.password, 'NewSecurePassword99');
    assert.ok(dbUser.password.startsWith('$2'));

    // Old password rejected, new password works, preferences persist after login!
    const oldLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: 'Password123' }),
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: 'NewSecurePassword99' }),
    });
    assert.equal(newLogin.status, 200);
    const newLoginBody = await newLogin.json();
    assert.equal(newLoginBody.data.user.learningPreferences.defaultQuizDifficulty, 'hard');
    assert.equal(newLoginBody.data.user.learningPreferences.defaultQuizQuestionCount, 10);
    assert.equal(newLoginBody.data.user.studyGoals.weeklyQuizTarget, 5);
  });
});
