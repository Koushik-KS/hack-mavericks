import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_knowora_jwt_secret_at_least_32_chars';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/knowora_test';
process.env.FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { createApp } = await import('../app.js');
const User = (await import('../models/User.js')).default;

let server;
let baseUrl;
const testEmail = `phase1_${Date.now()}@knowora-test.local`;
let authCookie = '';

function extractCookie(response) {
  const setCookie = response.headers.get('set-cookie');
  if (!setCookie) return '';
  return setCookie.split(';')[0];
}

describe('KNOWORA Phase 1 Backend API', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-test\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await User.deleteMany({ email: /@knowora-test\.local$/ });
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('GET /api/health returns healthy status when connected to MongoDB', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.database, 'connected');
  });

  it('POST /api/auth/register rejects invalid input', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'A',
        email: 'not-an-email',
        password: 'short',
        confirmPassword: 'mismatch',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.ok(body.error.details.name);
    assert.ok(body.error.details.email);
    assert.ok(body.error.details.password);
    assert.ok(body.error.details.confirmPassword);
  });

  it('POST /api/auth/register creates user, hashes password, and sets HttpOnly cookie', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Phase One Tester',
        email: testEmail,
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.user.email, testEmail.toLowerCase());
    assert.equal(body.data.user.name, 'Phase One Tester');
    assert.equal(body.data.user.password, undefined);

    const cookie = extractCookie(res);
    assert.ok(cookie.startsWith('knowora_token='));
    authCookie = cookie;

    const storedUser = await User.findOne({ email: testEmail.toLowerCase() }).select('+password');
    assert.ok(storedUser);
    assert.notEqual(storedUser.password, 'Password123');
    assert.ok(storedUser.password.startsWith('$2'));
  });

  it('POST /api/auth/register rejects duplicate email', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Duplicate User',
        email: testEmail,
        password: 'Password123',
        confirmPassword: 'Password123',
      }),
    });
    const body = await res.json();

    assert.equal(res.status, 409);
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'EMAIL_ALREADY_EXISTS');
  });

  it('Protected endpoints reject unauthenticated and invalid token requests', async () => {
    const unauthMe = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(unauthMe.status, 401);

    const unauthDash = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(unauthDash.status, 401);

    const badTokenDash = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Cookie: 'knowora_token=invalid.jwt.token' },
    });
    assert.equal(badTokenDash.status, 401);
  });

  it('GET /api/auth/me and GET /api/dashboard return authenticated user data', async () => {
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: authCookie },
    });
    const meBody = await meRes.json();

    assert.equal(meRes.status, 200);
    assert.equal(meBody.success, true);
    assert.equal(meBody.data.user.email, testEmail.toLowerCase());
    assert.equal(meBody.data.user.password, undefined);

    const dashRes = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Cookie: authCookie },
    });
    const dashBody = await dashRes.json();

    assert.equal(dashRes.status, 200);
    assert.equal(dashBody.success, true);
    assert.equal(dashBody.data.user.name, 'Phase One Tester');
    assert.deepEqual(dashBody.data.stats, {
      documentsAnalyzed: 0,
      totalDocuments: 0,
      processingDocuments: 0,
      learningSessions: 0,
      quizzesCompleted: 0,
      answerPapersEvaluated: 0,
      learningProgress: 0,
      knowledgeMapsCount: 0,
      learningPathsCount: 0,
      chatSessionsCount: 0,
    });
    assert.deepEqual(dashBody.data.recentActivity, []);
    assert.equal(dashBody.data.featureAvailability.documentAnalysis, true);
    assert.equal(dashBody.data.featureAvailability.knowledgeMap, true);
    assert.equal(dashBody.data.featureAvailability.learningPath, true);
    assert.equal(dashBody.data.featureAvailability.aiChat, true);
    assert.equal(dashBody.data.featureAvailability.quizPractice, true);
    assert.equal(dashBody.data.featureAvailability.answerPaperAnalyzer, true);
  });

  it('POST /api/auth/login fails with wrong password and succeeds with valid credentials', async () => {
    const badRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, password: 'WrongPassword1' }),
    });
    assert.equal(badRes.status, 401);

    const okRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, password: 'Password123' }),
    });
    const okBody = await okRes.json();

    assert.equal(okRes.status, 200);
    assert.equal(okBody.success, true);
    assert.equal(okBody.data.user.email, testEmail.toLowerCase());
    assert.ok(extractCookie(okRes).startsWith('knowora_token='));
  });

  it('POST /api/auth/logout clears session cookie', async () => {
    const res = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: authCookie },
    });
    const body = await res.json();
    const setCookie = res.headers.get('set-cookie') || '';

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.ok(setCookie.includes('knowora_token=;'));
  });

  it('Unknown API route returns 404 JSON error', async () => {
    const res = await fetch(`${baseUrl}/api/non-existent`);
    const body = await res.json();
    assert.equal(res.status, 404);
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'NOT_FOUND');
  });
});
