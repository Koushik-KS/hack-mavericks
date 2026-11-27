import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_knowora_jwt_secret_at_least_32_chars';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/knowora_test';
process.env.FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
process.env.UPLOAD_DIR = path.join(os.tmpdir(), `knowora_test_uploads_${Date.now()}`);
process.env.GEMINI_API_KEY = '';

const { connectDatabase, disconnectDatabase } = await import('../config/database.js');
const { createApp } = await import('../app.js');
const { extractPdfContent } = await import('../services/pdfExtractionService.js');
const { parseAndValidateAiJson } = await import('../services/aiService.js');
const { processDocumentPipeline } = await import('../services/documentService.js');
const User = (await import('../models/User.js')).default;
const Document = (await import('../models/Document.js')).default;
const DocumentContent = (await import('../models/DocumentContent.js')).default;
const ActivityLog = (await import('../models/ActivityLog.js')).default;

/**
 * Build a minimal, valid multi-page PDF buffer with real text streams.
 */
function buildValidPdfBuffer(pageTexts = ['Page one content']) {
  const objects = [];
  // 1: Catalog, 2: Pages, 3: Font
  const pageObjStart = 4;
  const kidsRefs = [];

  for (let i = 0; i < pageTexts.length; i += 1) {
    const pageObjNum = pageObjStart + i * 2;
    const contentObjNum = pageObjNum + 1;
    kidsRefs.push(`${pageObjNum} 0 R`);

    const safeText = pageTexts[i].replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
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

function buildBlankPdfBuffer() {
  return buildValidPdfBuffer(['   ']);
}

let server;
let baseUrl;
let userACookie = '';
let userBCookie = '';
let userAId = '';
let userBId = '';

async function registerTestUser(name, email) {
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

describe('KNOWORA Phase 2 Document Analysis Engine', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-p2-test\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const a = await registerTestUser('User A', `user_a_${Date.now()}@knowora-p2-test.local`);
    const b = await registerTestUser('User B', `user_b_${Date.now()}@knowora-p2-test.local`);
    userAId = a.user.id;
    userBId = b.user.id;
    userACookie = a.cookie;
    userBCookie = b.cookie;
  });

  after(async () => {
    await DocumentContent.deleteMany({ userId: { $in: [userAId, userBId] } });
    await ActivityLog.deleteMany({ userId: { $in: [userAId, userBId] } });
    await Document.deleteMany({ userId: { $in: [userAId, userBId] } });
    await User.deleteMany({ email: /@knowora-p2-test\.local$/ });

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
    await fs.rm(process.env.UPLOAD_DIR, { recursive: true, force: true });
  });

  it('extractPdfContent extracts multi-page text with accurate page numbers', async () => {
    const pdfBuffer = buildValidPdfBuffer([
      'Neural networks compute weighted sums and apply activation functions across layers.',
      'Backpropagation uses the chain rule to update network parameters during training.',
    ]);

    const result = await extractPdfContent(pdfBuffer);
    assert.equal(result.pageCount, 2);
    assert.equal(result.pages.length, 2);
    assert.equal(result.pages[0].pageNumber, 1);
    assert.equal(result.pages[1].pageNumber, 2);
    assert.ok(result.pages[0].text.includes('Neural networks'));
    assert.ok(result.pages[1].text.includes('Backpropagation'));
  });

  it('extractPdfContent detects blank/scanned PDFs and rejects corrupted PDFs', async () => {
    await assert.rejects(
      () => extractPdfContent(buildBlankPdfBuffer()),
      (err) => err.code === 'NO_EXTRACTABLE_TEXT'
    );

    await assert.rejects(
      () => extractPdfContent(Buffer.from('%PDF-1.4\ncorrupted-data', 'latin1')),
      (err) => err.code === 'CORRUPTED_PDF'
    );
  });

  it('parseAndValidateAiJson validates structured JSON and clamps out-of-range page refs', () => {
    const validRaw = JSON.stringify({
      documentTitle: 'Deep Learning Basics',
      documentType: 'Lecture Notes',
      overview: 'An introduction to neural networks and backpropagation.',
      summary: 'Explains forward computation and gradient-based training.',
      purpose: 'Teach foundational neural network optimization.',
      mainIdeas: ['Weighted layer transformations', 'Gradient descent via chain rule'],
      supportingPoints: ['Activation functions introduce nonlinearity'],
      conclusion: 'Iterative updates minimize training loss.',
      keyConcepts: [
        {
          name: 'Backpropagation',
          definition: 'Algorithm for computing gradients layer by layer.',
          importance: 'Enables training deep architectures.',
          sourcePages: [2, 999, -1, 2],
        },
      ],
      topics: [
        {
          name: 'Optimization',
          description: 'How models learn weights.',
          subtopics: ['Chain rule', 'Weight updates'],
          sourcePages: [2],
        },
      ],
      outline: [
        {
          heading: 'Training Mechanics',
          description: 'Covers parameter updates.',
          sourcePages: [2],
        },
      ],
      importantTakeaways: ['Backpropagation relies on the chain rule.'],
      difficulty: 'Intermediate',
      analysisWarnings: [],
    });

    const validated = parseAndValidateAiJson(validRaw, 2, 'gemini-2.5-flash');
    assert.equal(validated.documentTitle, 'Deep Learning Basics');
    assert.deepEqual(validated.keyConcepts[0].sourcePages, [2]);
    assert.equal(validated.outline[0].sourceType, 'inferred');
    assert.equal(validated.aiGenerated, true);

    assert.throws(
      () => parseAndValidateAiJson('not valid json', 2, 'gemini-2.5-flash'),
      (err) => err.code === 'AI_INVALID_JSON'
    );
  });

  it('POST /api/documents/upload rejects unauthenticated requests and validates batch files independently', async () => {
    const unauth = await fetch(`${baseUrl}/api/documents/upload`, { method: 'POST' });
    assert.equal(unauth.status, 401);

    const validPdf = buildValidPdfBuffer([
      'Quantum mechanics describes physical properties at atomic and subatomic scales.',
      'Wave-particle duality and superposition are fundamental quantum concepts.',
    ]);

    const form = new FormData();
    form.append('files', new Blob([validPdf], { type: 'application/pdf' }), 'quantum.pdf');
    form.append(
      'files',
      new Blob(['plain text pretending to be pdf'], { type: 'application/pdf' }),
      'fake.pdf'
    );
    form.append('files', new Blob([], { type: 'application/pdf' }), 'empty.pdf');
    form.append('files', new Blob([validPdf], { type: 'application/pdf' }), 'quantum.pdf');

    const uploadRes = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: { Cookie: userACookie },
      body: form,
    });
    const uploadBody = await uploadRes.json();

    assert.equal(uploadRes.status, 201);
    assert.equal(uploadBody.data.summary.total, 4);
    assert.equal(uploadBody.data.summary.succeeded, 2);
    assert.equal(uploadBody.data.summary.failed, 2);

    const results = uploadBody.data.results;
    assert.equal(results[0].success, true);
    assert.equal(results[1].success, false);
    assert.equal(results[1].error.code, 'INVALID_PDF_SIGNATURE');
    assert.equal(results[2].success, false);
    assert.equal(results[2].error.code, 'EMPTY_FILE');
    assert.equal(results[3].success, true);
    assert.notEqual(results[0].document.id, results[3].document.id);
  });

  it('Pipeline handles missing GEMINI_API_KEY gracefully and succeeds with structured AI analysis', async () => {
    const validPdf = buildValidPdfBuffer([
      'Distributed consensus ensures multiple nodes agree on a single state.',
      'Raft separates leader election, log replication, and safety guarantees.',
    ]);

    const form = new FormData();
    form.append('files', new Blob([validPdf], { type: 'application/pdf' }), 'raft-notes.pdf');

    const uploadRes = await fetch(`${baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers: { Cookie: userACookie },
      body: form,
    });
    const uploadBody = await uploadRes.json();
    const docId = uploadBody.data.results[0].document.id;

    // Wait briefly for queued background job (which will fail cleanly because GEMINI_API_KEY is empty)
    let failedDoc = null;
    for (let i = 0; i < 20; i += 1) {
      const checkRes = await fetch(`${baseUrl}/api/documents/${docId}`, {
        headers: { Cookie: userACookie },
      });
      const checkBody = await checkRes.json();
      if (['completed', 'failed'].includes(checkBody.data.document.status)) {
        failedDoc = checkBody.data.document;
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }

    assert.ok(failedDoc);
    assert.equal(failedDoc.status, 'failed');
    assert.equal(failedDoc.error.code, 'AI_NOT_CONFIGURED');

    // Extracted content was still preserved before the AI call failed
    const contentRes = await fetch(`${baseUrl}/api/documents/${docId}/content`, {
      headers: { Cookie: userACookie },
    });
    const contentBody = await contentRes.json();
    assert.equal(contentRes.status, 200);
    assert.equal(contentBody.data.pages.length, 2);
    assert.ok(contentBody.data.pages[1].text.includes('Raft'));

    // Re-run pipeline with an injected Gemini client double to verify full completion + dashboard stats
    const mockGeminiClient = {
      models: {
        async generateContent() {
          return {
            text: JSON.stringify({
              documentTitle: 'Distributed Consensus with Raft',
              documentType: 'Lecture Notes',
              overview: 'Covers distributed consensus fundamentals and Raft.',
              summary: 'Explains state agreement and leader-based log replication.',
              purpose: 'Introduce fault-tolerant consensus.',
              mainIdeas: ['Consensus across nodes', 'Leader election in Raft'],
              supportingPoints: ['Safety guarantees prevent conflicting logs'],
              conclusion: 'Raft decomposes consensus into understandable subproblems.',
              keyConcepts: [
                {
                  name: 'Leader Election',
                  definition: 'Mechanism for choosing a single cluster coordinator.',
                  importance: 'Directs log replication.',
                  sourcePages: [2],
                },
              ],
              topics: [
                {
                  name: 'Raft Algorithm',
                  description: 'Decomposed consensus protocol.',
                  subtopics: ['Leader election', 'Log replication'],
                  sourcePages: [2],
                },
              ],
              outline: [
                {
                  heading: 'Consensus Foundations',
                  description: 'Why nodes agree on state.',
                  sourcePages: [1],
                },
              ],
              importantTakeaways: ['Raft separates leader election and log replication.'],
              difficulty: 'Intermediate',
              analysisWarnings: [],
            }),
          };
        },
      },
    };

    const completedDoc = await processDocumentPipeline(docId, mockGeminiClient);
    assert.equal(completedDoc.status, 'completed');
    assert.equal(completedDoc.title, 'Distributed Consensus with Raft');

    // Verify Dashboard reflects real completed document count and recent activity
    const dashRes = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Cookie: userACookie },
    });
    const dashBody = await dashRes.json();
    assert.equal(dashRes.status, 200);
    assert.equal(dashBody.data.stats.documentsAnalyzed, 1);
    assert.ok(dashBody.data.recentActivity.length > 0);

    // Verify User A can stream their own PDF and search content
    const pdfRes = await fetch(`${baseUrl}/api/documents/${docId}/pdf`, {
      headers: { Cookie: userACookie },
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    assert.ok(pdfBytes.subarray(0, 8).toString('latin1').includes('%PDF-'));

    const searchContentRes = await fetch(`${baseUrl}/api/documents/${docId}/content?q=Raft`, {
      headers: { Cookie: userACookie },
    });
    const searchContentBody = await searchContentRes.json();
    assert.equal(searchContentBody.data.pages.length, 1);
    assert.equal(searchContentBody.data.pages[0].pageNumber, 2);

    // Verify status filters (completed, uploaded, processing, failed) and totalAllDocuments
    const completedListRes = await fetch(`${baseUrl}/api/documents?status=completed`, {
      headers: { Cookie: userACookie },
    });
    const completedListBody = await completedListRes.json();
    assert.equal(completedListRes.status, 200);
    assert.ok(completedListBody.data.documents.some((d) => d.id === docId));
    assert.ok(completedListBody.data.pagination.totalAllDocuments >= 1);

    const processingListRes = await fetch(`${baseUrl}/api/documents?status=processing`, {
      headers: { Cookie: userACookie },
    });
    const processingListBody = await processingListRes.json();
    assert.equal(processingListRes.status, 200);
    assert.equal(processingListBody.data.documents.some((d) => d.id === docId), false);

    // Verify User B isolation across all document endpoints
    const userBList = await fetch(`${baseUrl}/api/documents`, { headers: { Cookie: userBCookie } });
    const userBListBody = await userBList.json();
    assert.equal(userBListBody.data.documents.length, 0);

    for (const check of [
      { method: 'GET', path: `/api/documents/${docId}` },
      { method: 'GET', path: `/api/documents/${docId}/analysis` },
      { method: 'GET', path: `/api/documents/${docId}/content` },
      { method: 'GET', path: `/api/documents/${docId}/pdf` },
      { method: 'POST', path: `/api/documents/${docId}/reanalyze` },
      { method: 'DELETE', path: `/api/documents/${docId}` },
    ]) {
      const forbiddenRes = await fetch(`${baseUrl}${check.path}`, {
        method: check.method,
        headers: { Cookie: userBCookie },
      });
      assert.equal(forbiddenRes.status, 404, `User B should not access ${check.method} ${check.path}`);
    }

    // Verify User A can delete their document permanently
    const delRes = await fetch(`${baseUrl}/api/documents/${docId}`, {
      method: 'DELETE',
      headers: { Cookie: userACookie },
    });
    assert.equal(delRes.status, 200);

    const afterDel = await fetch(`${baseUrl}/api/documents/${docId}`, {
      headers: { Cookie: userACookie },
    });
    assert.equal(afterDel.status, 404);
  });
});
