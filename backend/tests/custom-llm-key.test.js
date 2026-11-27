import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_knowora_jwt_secret_at_least_32_chars';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/knowora_test';
process.env.FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
process.env.GEMINI_API_KEY = 'server-default-env-test-key-0001';
process.env.GEMINI_MODEL = 'gemini-3.1-flash-lite';

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { createApp } = await import('../app.js');
const { encryptSecret, decryptSecret } = await import('../utils/cryptoUtil.js');
const { resolveGeminiConfigForUser, requestGeminiJson } = await import('../services/aiService.js');
const { testUserLlmKey } = await import('../services/settingsService.js');

const User = (await import('../models/User.js')).default;

let server;
let baseUrl;
let userA;
let userB;
let cookieA = '';
let cookieB = '';

const CUSTOM_KEY_A = 'AIzaSyTestCustomKeyUserA_9876543210';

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

describe('KNOWORA Custom Gemini API Key & LLM Settings', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-llm-test\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const a = await registerUser('LLM User A', `llm_a_${Date.now()}@knowora-llm-test.local`);
    const b = await registerUser('LLM User B', `llm_b_${Date.now()}@knowora-llm-test.local`);
    userA = a.user;
    userB = b.user;
    cookieA = a.cookie;
    cookieB = b.cookie;
  });

  after(async () => {
    await User.deleteMany({ email: /@knowora-llm-test\.local$/ });
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Enforces JWT authentication on all /api/settings/llm endpoints', async () => {
    for (const [method, url] of [
      ['GET', '/api/settings/llm'],
      ['PATCH', '/api/settings/llm'],
      ['POST', '/api/settings/llm/test'],
      ['DELETE', '/api/settings/llm/key'],
    ]) {
      const res = await fetch(`${baseUrl}${url}`, { method });
      assert.equal(res.status, 401, `${method} ${url} must require auth`);
    }
  });

  it('Encrypts custom keys at rest with AES-256-GCM and never stores plaintext', () => {
    const encrypted = encryptSecret(CUSTOM_KEY_A);
    assert.ok(encrypted.startsWith('v1:'));
    assert.ok(!encrypted.includes(CUSTOM_KEY_A));
    assert.equal(decryptSecret(encrypted), CUSTOM_KEY_A);
  });

  it('Uses server default key when no custom key is set, validates inputs, and saves encrypted custom key without exposing it', async () => {
    // Initial default key check
    const initialStatus = await fetch(`${baseUrl}/api/settings/llm`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(initialStatus.status, 200);
    const initialBody = (await initialStatus.json()).data;
    assert.equal(initialBody.llm.hasCustomKey, false);
    assert.equal(initialBody.llm.hasServerDefaultKey, true);
    assert.equal(initialBody.llm.activeKeySource, 'server_default');
    assert.equal(initialBody.llm.backendModel, 'gemini-3.1-flash-lite');
    assert.equal(initialBody.infrastructure.databaseStatus, 'connected');

    const resolvedInitial = await resolveGeminiConfigForUser(userA.id);
    assert.equal(resolvedInitial.keySource, 'server_default');
    assert.equal(resolvedInitial.apiKey, 'server-default-env-test-key-0001');

    // Reject unsupported provider & malformed key
    const badProvider = await fetch(`${baseUrl}/api/settings/llm`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ provider: 'openai', customApiKey: CUSTOM_KEY_A }),
    });
    assert.equal(badProvider.status, 400);

    const badFormat = await fetch(`${baseUrl}/api/settings/llm`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ provider: 'gemini', customApiKey: 'bad key' }),
    });
    assert.equal(badFormat.status, 400);

    // Save valid custom key for User A
    const saveRes = await fetch(`${baseUrl}/api/settings/llm`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ provider: 'gemini', customApiKey: CUSTOM_KEY_A }),
    });
    assert.equal(saveRes.status, 200);
    const saveText = await saveRes.text();
    // Full API key must NEVER appear in API response
    assert.ok(!saveText.includes(CUSTOM_KEY_A));

    const saveBody = JSON.parse(saveText).data;
    assert.equal(saveBody.llm.hasCustomKey, true);
    assert.equal(saveBody.llm.activeKeySource, 'user_custom');
    assert.ok(saveBody.llm.customKeyHint.includes('3210'));

    // /api/auth/me must also never leak encrypted or plaintext key
    const meText = await (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookieA } })).text();
    assert.ok(!meText.includes(CUSTOM_KEY_A));
    assert.ok(!meText.includes('customGeminiKeyEncrypted'));

    // MongoDB stores encrypted ciphertext, not plaintext
    const storedUser = await User.findById(userA.id).select('+llmSettings.customGeminiKeyEncrypted');
    assert.ok(storedUser.llmSettings.customGeminiKeyEncrypted.startsWith('v1:'));
    assert.ok(!storedUser.llmSettings.customGeminiKeyEncrypted.includes(CUSTOM_KEY_A));
  });

  it('Enforces strict user isolation and key priority (custom for User A, server default for User B)', async () => {
    const resolvedA = await resolveGeminiConfigForUser(userA.id);
    const resolvedB = await resolveGeminiConfigForUser(userB.id);

    assert.equal(resolvedA.keySource, 'user_custom');
    assert.equal(resolvedA.apiKey, CUSTOM_KEY_A);

    assert.equal(resolvedB.keySource, 'server_default');
    assert.equal(resolvedB.apiKey, 'server-default-env-test-key-0001');

    // User B settings endpoint does not reflect User A's custom key
    const bLlm = await (await fetch(`${baseUrl}/api/settings/llm`, { headers: { Cookie: cookieB } })).json();
    assert.equal(bLlm.data.llm.hasCustomKey, false);
    assert.equal(bLlm.data.llm.activeKeySource, 'server_default');
  });

  it('Tests connection realistically for valid, invalid, quota, model-unavailable, and network failures without auto-saving', async () => {
    // 1. Valid connection for User B without auto-saving
    const okRes = await testUserLlmKey(
      userB.id,
      { apiKey: 'AIzaSyTempCandidateKey_123456' },
      {
        models: {
          async generateContent() {
            return { text: 'OK' };
          },
        },
      }
    );
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status, 'connected');
    assert.equal((await resolveGeminiConfigForUser(userB.id)).keySource, 'server_default');

    // 2. Invalid key
    const badRes = await testUserLlmKey(
      userB.id,
      { apiKey: 'AIzaSyInvalidKey_123456' },
      {
        models: {
          async generateContent() {
            const err = new Error('API_KEY_INVALID');
            err.status = 403;
            throw err;
          },
        },
      }
    );
    assert.equal(badRes.ok, false);
    assert.equal(badRes.status, 'invalid_key');

    // 3. Quota / rate limit exceeded
    const quotaRes = await testUserLlmKey(
      userB.id,
      { apiKey: 'AIzaSyQuotaKey_123456' },
      {
        models: {
          async generateContent() {
            const err = new Error('Quota exceeded');
            err.status = 429;
            throw err;
          },
        },
      }
    );
    assert.equal(quotaRes.ok, false);
    assert.equal(quotaRes.status, 'quota_exceeded');

    // 4. Model unavailable
    const modelRes = await testUserLlmKey(
      userB.id,
      { apiKey: 'AIzaSyGoodKey_123456' },
      {
        models: {
          async generateContent() {
            const err = new Error('Model not found');
            err.status = 404;
            throw err;
          },
        },
      }
    );
    assert.equal(modelRes.ok, false);
    assert.equal(modelRes.status, 'model_unavailable');

    // 5. Network failure
    const netRes = await testUserLlmKey(
      userB.id,
      { apiKey: 'AIzaSyGoodKey_123456' },
      {
        models: {
          async generateContent() {
            throw new Error('fetch failed: ECONNREFUSED');
          },
        },
      }
    );
    assert.equal(netRes.ok, false);
    assert.equal(netRes.status, 'network_failure');
  });

  it('Handles quota/rate-limit errors cleanly without retry loops and falls back to server key when custom key is removed', async () => {
    let attempts = 0;
    await assert.rejects(
      () =>
        requestGeminiJson({
          prompt: 'Hello',
          userId: userA.id,
          aiClientOverride: {
            models: {
              async generateContent() {
                attempts += 1;
                const err = new Error('RESOURCE_EXHAUSTED quota reached');
                err.status = 429;
                throw err;
              },
            },
          },
        }),
      (err) => err.code === 'AI_RATE_LIMITED' && err.statusCode === 429
    );
    // Auth/Quota errors must NOT trigger fallback retry loops
    assert.equal(attempts, 1);

    // Remove User A's custom key
    const delRes = await fetch(`${baseUrl}/api/settings/llm/key`, {
      method: 'DELETE',
      headers: { Cookie: cookieA },
    });
    assert.equal(delRes.status, 200);
    const delBody = (await delRes.json()).data;
    assert.equal(delBody.llm.hasCustomKey, false);
    assert.equal(delBody.llm.activeKeySource, 'server_default');

    const resolvedAfterDelete = await resolveGeminiConfigForUser(userA.id);
    assert.equal(resolvedAfterDelete.keySource, 'server_default');
    assert.equal(resolvedAfterDelete.apiKey, 'server-default-env-test-key-0001');
  });

  it('Confirms frontend files never store custom API keys in localStorage or sessionStorage', async () => {
    const panelSrc = await fs.readFile(
      path.resolve(process.cwd(), '../frontend/src/components/settings/SystemLlmSettingsPanel.jsx'),
      'utf8'
    ).catch(() =>
      fs.readFile(
        path.resolve(process.cwd(), 'frontend/src/components/settings/SystemLlmSettingsPanel.jsx'),
        'utf8'
      )
    );
    const settingsSvcSrc = await fs.readFile(
      path.resolve(process.cwd(), '../frontend/src/services/settingsService.js'),
      'utf8'
    ).catch(() =>
      fs.readFile(
        path.resolve(process.cwd(), 'frontend/src/services/settingsService.js'),
        'utf8'
      )
    );

    assert.ok(!panelSrc.includes('localStorage'));
    assert.ok(!panelSrc.includes('sessionStorage'));
    assert.ok(!settingsSvcSrc.includes('localStorage'));
    assert.ok(!settingsSvcSrc.includes('sessionStorage'));
  });
});
