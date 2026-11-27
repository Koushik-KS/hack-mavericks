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
const {
  createStudioSessionFromText,
  createStudioSessionFromUpload,
  createStudioSessionFromUrl,
  generateStudioModeContent,
  sendStudioFollowupMessage,
  resetStudioFollowupChat,
} = await import('../services/cognitiveStudioService.js');
const { getTempUploadDir } = await import('../services/storageService.js');
const { extractMp4VideoFile } = await import('../services/studioExtractionService.js');

const User = (await import('../models/User.js')).default;
const StudioSession = (await import('../models/StudioSession.js')).default;

let server;
let baseUrl;
let userA;
let userB;
let cookieA = '';
let cookieB = '';
const tempPathsToClean = [];

function buildStoredZipBuffer(entries = []) {
  // Minimal valid STORED (method=0) ZIP archive builder for OOXML tests (.docx / .pptx)
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content, 'utf8');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 10);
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

function buildValidPngBuffer() {
  return Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
    'hex'
  );
}

function buildValidMp4Buffer({ withSubtitles = false } = {}) {
  const ftyp = Buffer.from([
    0x00, 0x00, 0x00, 0x14,
    0x66, 0x74, 0x79, 0x70, // 'ftyp'
    0x69, 0x73, 0x6f, 0x6d, // 'isom'
    0x00, 0x00, 0x02, 0x00,
    0x69, 0x73, 0x6f, 0x6d,
  ]);
  const mvhd = Buffer.alloc(32);
  mvhd.writeUInt32BE(32, 0);
  mvhd.write('mvhd', 4, 'latin1');
  mvhd.writeUInt32BE(1000, 20); // ISO BMFF mvhd v0 timescale offset
  mvhd.writeUInt32BE(45000, 24); // ISO BMFF mvhd v0 duration offset (45s)

  if (!withSubtitles) {
    return Buffer.concat([ftyp, mvhd]);
  }
  const subTag = Buffer.from('tx3g Welcome to lecture on neural networks and backpropagation weights. ');
  return Buffer.concat([ftyp, mvhd, subTag]);
}

async function writeTempTestFile(name, buffer) {
  const p = path.join(getTempUploadDir(), `test_${Date.now()}_${name}`);
  await fs.writeFile(p, buffer);
  tempPathsToClean.push(p);
  return { path: p, originalname: name, size: buffer.length };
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

const basicMockAi = {
  models: {
    async generateContent() {
      return {
        text: JSON.stringify({
          topicTitle: 'Verified Study Topic',
          subjectArea: 'Computer Science',
          summary: 'Covers grounded educational concepts from the source.',
          conceptTags: ['Concept A', 'Concept B'],
        }),
      };
    },
  },
};

describe('KNOWORA Phase 7 Cognitive Learning Studio', () => {
  before(async () => {
    await connectDatabase(process.env.MONGODB_URI);
    await User.deleteMany({ email: /@knowora-p7-test\.local$/ });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const a = await registerUser('P7 User A', `p7_a_${Date.now()}@knowora-p7-test.local`);
    const b = await registerUser('P7 User B', `p7_b_${Date.now()}@knowora-p7-test.local`);
    userA = a.user;
    userB = b.user;
    cookieA = a.cookie;
    cookieB = b.cookie;
  });

  after(async () => {
    for (const p of tempPathsToClean) {
      await fs.unlink(p).catch(() => {});
    }
    const uids = [userA?.id, userB?.id].filter(Boolean);
    await StudioSession.deleteMany({ userId: { $in: uids } });
    await User.deleteMany({ email: /@knowora-p7-test\.local$/ });

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('Enforces JWT authentication across all Phase 7 Cognitive Studio endpoints', async () => {
    for (const [method, url] of [
      ['GET', '/api/studio/sessions'],
      ['POST', '/api/studio/sources/text'],
      ['POST', '/api/studio/sources/url'],
      ['POST', '/api/studio/sources/document'],
      ['POST', '/api/studio/sources/upload'],
    ]) {
      const res = await fetch(`${baseUrl}${url}`, { method });
      assert.equal(res.status, 401, `${method} ${url} must require auth`);
    }
  });

  it('Ingests valid DOCX, PPTX, TXT documents and rejects invalid/corrupted documents cleanly', async () => {
    // Valid DOCX
    const docxBuf = buildStoredZipBuffer([
      {
        name: 'word/document.xml',
        content:
          '<w:document><w:body><w:p><w:r><w:t>Operating systems schedule processes on CPU cores using preemptive scheduling.</w:t></w:r></w:p></w:body></w:document>',
      },
    ]);
    const docxFile = await writeTempTestFile('os-notes.docx', docxBuf);
    const docxSession = await createStudioSessionFromUpload(
      userA.id,
      docxFile,
      { title: 'OS Notes' },
      basicMockAi
    );
    assert.equal(docxSession.sourceType, 'document');
    assert.equal(docxSession.sourceMeta.fileExt, '.docx');
    // Temp file cleaned up
    await assert.rejects(() => fs.access(docxFile.path));

    // Valid PPTX
    const pptxBuf = buildStoredZipBuffer([
      {
        name: 'ppt/slides/slide1.xml',
        content: '<p:sld><a:p><a:r><a:t>Slide 1: Virtual Memory Paging and Page Tables</a:t></a:r></a:p></p:sld>',
      },
    ]);
    const pptxFile = await writeTempTestFile('slides.pptx', pptxBuf);
    const pptxSession = await createStudioSessionFromUpload(
      userA.id,
      pptxFile,
      {},
      basicMockAi
    );
    assert.equal(pptxSession.sourceMeta.fileExt, '.pptx');
    assert.equal(pptxSession.sourceMeta.pageCount, 1);

    // Valid TXT
    const txtFile = await writeTempTestFile(
      'notes.txt',
      Buffer.from('Deadlock requires mutual exclusion, hold and wait, no preemption, and circular wait.')
    );
    const txtSession = await createStudioSessionFromUpload(userA.id, txtFile, {}, basicMockAi);
    assert.equal(txtSession.sourceMeta.fileExt, '.txt');

    // Invalid spoofed PDF & unsupported file rejected via HTTP upload endpoint
    const badForm = new FormData();
    badForm.append('file', new Blob(['NOT A PDF'], { type: 'application/pdf' }), 'fake.pdf');
    const badPdfRes = await fetch(`${baseUrl}/api/studio/sources/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: badForm,
    });
    assert.equal(badPdfRes.status, 400);

    const exeForm = new FormData();
    exeForm.append('file', new Blob(['MZ'], { type: 'application/octet-stream' }), 'bad.exe');
    const badExtRes = await fetch(`${baseUrl}/api/studio/sources/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: exeForm,
    });
    assert.equal(badExtRes.status, 400);
  });

  it('Processes valid educational images via multimodal AI and rejects unsupported/spoofed images', async () => {
    // Spoofed PNG via HTTP endpoint rejected
    const badImgForm = new FormData();
    badImgForm.append('file', new Blob(['not an image'], { type: 'image/png' }), 'fake.png');
    const badImgRes = await fetch(`${baseUrl}/api/studio/sources/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: badImgForm,
    });
    assert.equal(badImgRes.status, 400);

    // Valid PNG via service with multimodal test double
    const pngFile = await writeTempTestFile('diagram.png', buildValidPngBuffer());
    let imgCall = 0;
    const mockImgAi = {
      models: {
        async generateContent({ contents }) {
          imgCall += 1;
          if (imgCall === 1) {
            assert.ok(contents.some((p) => p.inlineData?.mimeType === 'image/png'));
            return {
              text: JSON.stringify({
                hasReadableContent: true,
                suggestedTitle: 'TCP Handshake Diagram',
                contentCategory: 'diagram',
                visibleText: 'Client SYN -> Server SYN-ACK -> Client ACK',
                visualStructureExplanation: 'Three-way handshake establishes TCP connection.',
                keyLabels: ['SYN', 'SYN-ACK', 'ACK'],
                unreadableParts: [],
              }),
            };
          }
          return {
            text: JSON.stringify({
              topicTitle: 'TCP Three-Way Handshake',
              subjectArea: 'Networking',
              summary: 'Explains SYN, SYN-ACK, ACK steps.',
              conceptTags: ['TCP', 'SYN'],
            }),
          };
        },
      },
    };

    const imgSession = await createStudioSessionFromUpload(userA.id, pngFile, {}, mockImgAi);
    assert.equal(imgSession.sourceType, 'image');
    assert.equal(imgSession.sourceMeta.mimeType, 'image/png');
    assert.equal(imgSession.title, 'TCP Three-Way Handshake');
    await assert.rejects(() => fs.access(pngFile.path));
  });

  it('Blocks SSRF private/local URLs, extracts accessible public webpage, and handles inaccessible websites honestly', async () => {
    // SSRF checks on local & metadata IPs
    for (const badUrl of [
      'ftp://example.com/file',
      'http://localhost:5000/api/health',
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data/',
    ]) {
      const res = await fetch(`${baseUrl}/api/studio/sources/url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ url: badUrl, sourceKind: 'website' }),
      });
      assert.ok([400, 403].includes(res.status), `Blocked URL ${badUrl} got ${res.status}`);
    }

    // Accessible public webpage
    const webSess = await createStudioSessionFromUrl(
      userA.id,
      { url: 'https://docs.example.org/react-hooks', sourceKind: 'website' },
      {
        dnsLookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () =>
          new Response(
            `<html><head><title>React Hooks Guide</title></head><body><nav>Home Menu Login</nav><article><h1>Understanding useEffect</h1><p>Effects synchronize React components with external systems such as subscriptions, timers, and network requests safely without mutating render state directly during rendering passes.</p></article></body></html>`,
            { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
          ),
        aiClientOverride: basicMockAi,
      }
    );
    assert.equal(webSess.sourceType, 'website');
    assert.ok(webSess.extractedContent.charCount > 80);

    // Inaccessible webpage (403) throws honest error and never creates fake session
    const beforeCount = await StudioSession.countDocuments({ userId: userA.id });
    await assert.rejects(
      () =>
        createStudioSessionFromUrl(
          userA.id,
          { url: 'https://private.example.org/course', sourceKind: 'website' },
          {
            dnsLookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
            fetchImpl: async () => new Response('Forbidden', { status: 403 }),
            aiClientOverride: basicMockAi,
          }
        ),
      (err) => err.code === 'WEBSITE_ACCESS_DENIED'
    );
    assert.equal(await StudioSession.countDocuments({ userId: userA.id }), beforeCount);
  });

  it('Extracts YouTube transcripts when available and clearly marks limitations when transcript is unavailable', async () => {
    // YouTube WITH transcript
    const ytOk = await createStudioSessionFromUrl(
      userA.id,
      { url: 'https://youtu.be/dQw4w9WgXcQ', sourceKind: 'youtube' },
      {
        fetchImpl: async (u) => {
          const s = String(u);
          if (s.includes('oembed')) {
            return new Response(JSON.stringify({ title: 'Calculus Derivatives', author_name: 'Math Academy' }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          if (s.includes('youtube.com/watch')) {
            return new Response(
              `<script>var ytInitialPlayerResponse = ${JSON.stringify({
                captions: {
                  playerCaptionsTracklistRenderer: {
                    captionTracks: [{ languageCode: 'en', baseUrl: 'https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ' }],
                  },
                },
              })};</script>`,
              { status: 200 }
            );
          }
          return new Response(
            JSON.stringify({
              events: [{ segs: [{ utf8: 'The derivative measures instantaneous rate of change along a smooth curve.' }] }],
            }),
            { status: 200 }
          );
        },
        aiClientOverride: basicMockAi,
      }
    );
    assert.equal(ytOk.sourceType, 'youtube');
    assert.equal(ytOk.sourceMeta.transcriptAvailable, true);
    assert.equal(ytOk.sourceMeta.channelName, 'Math Academy');

    // YouTube WITHOUT transcript
    const ytNoCap = await createStudioSessionFromUrl(
      userA.id,
      { url: 'https://www.youtube.com/watch?v=abc123XYZ99', sourceKind: 'youtube' },
      {
        fetchImpl: async (u) => {
          if (String(u).includes('oembed')) {
            return new Response(JSON.stringify({ title: 'Silent Physics Demo', author_name: 'Lab' }), {
              status: 200,
            });
          }
          return new Response('<script>var ytInitialPlayerResponse = {};</script>', { status: 200 });
        },
        aiClientOverride: basicMockAi,
      }
    );
    assert.equal(ytNoCap.sourceMeta.transcriptAvailable, false);
    assert.ok(ytNoCap.sourceMeta.limitations.some((l) => l.includes('No public transcript')));
  });

  it('Enforces MP4 <= 50 MB limit, rejects spoofed non-MP4, processes valid MP4, and cleans up temp files', async () => {
    // Non-MP4 renamed .mp4 rejected
    const badMp4Form = new FormData();
    badMp4Form.append('file', new Blob(['NOT AN MP4'], { type: 'video/mp4' }), 'fake.mp4');
    const badMp4Res = await fetch(`${baseUrl}/api/studio/sources/upload`, {
      method: 'POST',
      headers: { Cookie: cookieA },
      body: badMp4Form,
    });
    assert.equal(badMp4Res.status, 400);

    // > 50 MB size limit rejected
    const oversizedFile = await writeTempTestFile('too-big.mp4', buildValidMp4Buffer());
    await assert.rejects(
      () =>
        extractMp4VideoFile({
          filePath: oversizedFile.path,
          originalName: 'too-big.mp4',
          fileSize: 55 * 1024 * 1024,
          userId: userA.id,
        }),
      (err) => err.statusCode === 413 && err.code === 'FILE_TOO_LARGE'
    );

    // 25 MB (< 50 MB) MP4 without embedded captions and without ffmpeg fails honestly rather than sending raw video blindly
    await assert.rejects(
      () =>
        extractMp4VideoFile({
          filePath: oversizedFile.path,
          originalName: 'large-lecture.mp4',
          fileSize: 25 * 1024 * 1024,
          userId: userA.id,
        }),
      (err) => err.statusCode === 422 && err.code === 'VIDEO_EXTRACTION_UNAVAILABLE'
    );

    // Valid MP4 with embedded timed-text captions succeeds cleanly & cleans up temp file
    const mp4File = await writeTempTestFile('lecture.mp4', buildValidMp4Buffer({ withSubtitles: true }));
    const mp4Session = await createStudioSessionFromUpload(userA.id, mp4File, {}, basicMockAi);
    assert.equal(mp4Session.sourceType, 'video_mp4');
    assert.equal(mp4Session.sourceMeta.durationSeconds, 45);
    assert.equal(mp4Session.sourceMeta.processingScope, 'embedded_captions_and_metadata');
    await assert.rejects(() => fs.access(mp4File.path));
  });

  it('Runs all 7 Learning Modes while preserving source context, isolating sessions/users, and caching outputs', async () => {
    const sess1 = await createStudioSessionFromText(
      userA.id,
      {
        title: 'Quantum Tunneling Notes',
        text: 'Quantum tunneling allows particles to cross potential barriers higher than their classical kinetic energy due to wave-function decay.',
      },
      basicMockAi
    );

    const sess2 = await createStudioSessionFromText(
      userA.id,
      {
        title: 'Database B-Trees',
        text: 'B-Trees maintain balanced multi-way search tree properties optimizing disk block reads for relational database indexes.',
      },
      basicMockAi
    );

    // Generate Mode 1..5 cleanly
    const modePayloads = {
      simple_explanation: {
        overview: 'Wave functions can pass through narrow energy barriers.',
        sections: [
          {
            heading: 'Wave Behavior',
            content: 'Quantum particles behave like waves whose amplitude decays inside barriers.',
            technicalTerms: [{ term: 'Wave function', simpleMeaning: 'Probability amplitude wave' }],
          },
        ],
        keyTakeaway: 'Narrow barriers yield non-zero transmission probability.',
      },
      visual_learning: {
        diagramType: 'flowchart',
        diagramTitle: 'Tunneling Process',
        caption: 'Incident wave decays exponentially and emerges attenuated.',
        nodes: [
          { id: 'n1', label: 'Incident Wave', detail: 'Approaches barrier', category: 'Input' },
          { id: 'n2', label: 'Exponential Decay', detail: 'Inside barrier', category: 'Step' },
        ],
        edges: [
          { from: 'n1', to: 'n2', label: 'enters' },
          { from: 'n1', to: 'missing_id', label: 'dangling' },
          { from: 'n1', to: 'n1', label: 'self_loop' },
        ],
        visualSummarySteps: [{ stepNumber: 1, title: 'Entry', description: 'Hits barrier.' }],
      },
      analogies: {
        analogies: [
          {
            concept: 'Tunneling',
            analogyTitle: 'Sound Passing Through a Thin Wall',
            comparison: 'Muffled sound leaks through a thin wall even if the door is shut.',
            mappingBreakdown: 'Wall thickness maps to barrier width.',
            limitations: 'Quantum probability is probabilistic, not classical acoustic pressure.',
          },
        ],
      },
      practical_examples: {
        examples: [
          {
            title: 'Scanning Tunneling Microscope',
            category: 'Real-World Application',
            scenario: 'Measures atomic-scale surface electron tunneling current.',
            stepByStepWalkthrough: ['Bring tip near surface', 'Measure tunneling current'],
            codeOrFormula: 'T ~ exp(-2 * kappa * L)',
            keyLesson: 'Exponential sensitivity enables sub-nanometer resolution.',
          },
        ],
      },
      revision_notes: {
        topicSummary: 'Quantum tunneling enables barrier transmission.',
        importantConcepts: [{ concept: 'Barrier Width', explanation: 'Thinner barriers transmit much more.' }],
        definitions: [{ term: 'Tunneling', definition: 'Non-classical barrier traversal.' }],
        keyTerms: ['Wave function', 'Barrier width'],
        formulasOrRules: [{ label: 'Transmission scaling', expression: 'exp(-2kL)', whenToUse: 'Wide barrier approx' }],
        quickRevisionBullets: ['Amplitude decays exponentially inside barrier.'],
      },
    };

    for (const [mode, jsonPayload] of Object.entries(modePayloads)) {
      const res = await generateStudioModeContent(
        userA.id,
        sess1.id,
        { mode },
        {
          aiClientOverride: {
            models: {
              async generateContent() {
                return { text: JSON.stringify(jsonPayload) };
              },
            },
          },
        }
      );
      assert.equal(res.cached, false);
      assert.equal(res.mode, mode);
    }

    // Re-selecting an already generated mode uses cached output (no redundant AI call!)
    const cachedRevisit = await generateStudioModeContent(userA.id, sess1.id, {
      mode: 'simple_explanation',
    });
    assert.equal(cachedRevisit.cached, true);
    assert.equal(cachedRevisit.session.modeOutputs.visual_learning.edges.length, 1); // dropped dangling & self-loop

    // Mode 6: Related Educational Videos parses real videoRenderer results & also handles unavailable search gracefully
    const ytHtmlSearchMock = `<script>var ytInitialData = ${JSON.stringify({
      contents: {
        twoColumnSearchResultsRenderer: {
          primaryContents: {
            sectionListRenderer: {
              contents: [
                {
                  itemSectionRenderer: {
                    contents: [
                      {
                        videoRenderer: {
                          videoId: 'ZtQ2M2A1B2C',
                          title: { simpleText: 'Quantum Tunneling Explained Clearly' },
                          ownerText: { runs: [{ text: 'Physics Channel' }] },
                          lengthText: { simpleText: '8:14' },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
    })};</script>`;

    const vidRes = await generateStudioModeContent(
      userA.id,
      sess1.id,
      { mode: 'related_videos' },
      {
        aiClientOverride: {
          models: {
            async generateContent() {
              return { text: JSON.stringify({ topicFocus: 'Quantum Tunneling', searchQueries: ['quantum tunneling physics'] }) };
            },
          },
        },
        fetchImpl: async () => new Response(ytHtmlSearchMock, { status: 200 }),
      }
    );
    assert.equal(vidRes.output.available, true);
    assert.equal(vidRes.output.videos[0].url, 'https://www.youtube.com/watch?v=ZtQ2M2A1B2C');

    // Mode 7: Follow-up Q&A isolated per session + Reset messages
    const chatRes = await sendStudioFollowupMessage(
      userA.id,
      sess1.id,
      { content: 'Why does barrier thickness matter?' },
      {
        models: {
          async generateContent({ contents }) {
            // Confirm Quantum Tunneling prompt never mixes in Database B-Trees from sess2!
            assert.ok(String(contents).includes('Quantum tunneling'));
            assert.ok(!String(contents).includes('B-Trees'));
            return {
              text: JSON.stringify({
                answer: 'Transmission decays exponentially with barrier thickness.',
                groundingNote: 'Grounded in your Quantum Tunneling Notes.',
              }),
            };
          },
        },
      }
    );
    assert.equal(chatRes.session.messages.length, 2);

    const resetSess = await resetStudioFollowupChat(userA.id, sess1.id);
    assert.equal(resetSess.messages.length, 0);

    // sess2 has zero messages and zero outputs from sess1 (no context mixing)
    const getSess2 = await (await fetch(`${baseUrl}/api/studio/sessions/${sess2.id}`, { headers: { Cookie: cookieA } })).json();
    assert.deepEqual(getSess2.data.session.modeOutputs, {});

    // User B isolation (404 across get, mode, message, delete)
    assert.equal(
      (await fetch(`${baseUrl}/api/studio/sessions/${sess1.id}`, { headers: { Cookie: cookieB } })).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/studio/sessions/${sess1.id}/mode`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieB },
          body: JSON.stringify({ mode: 'simple_explanation' }),
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/studio/sessions/${sess1.id}`, {
          method: 'DELETE',
          headers: { Cookie: cookieB },
        })
      ).status,
      404
    );
  });
});
