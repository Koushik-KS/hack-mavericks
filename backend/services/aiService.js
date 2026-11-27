import { GoogleGenAI } from '@google/genai';
import { getEnv } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const SINGLE_PASS_CHAR_LIMIT = 150000;
const CHUNK_CHAR_LIMIT = 95000;
const MAX_CHUNKS = 8;

function buildTaggedPagesText(pages) {
  return pages
    .map((p) => {
      const body = p.text && p.text.trim() ? p.text.trim() : '[No selectable text on this page]';
      return `[Page ${p.pageNumber}]\n${body}`;
    })
    .join('\n\n');
}

function splitPagesIntoChunks(pages) {
  const chunks = [];
  let currentPages = [];
  let currentLength = 0;

  for (const page of pages) {
    const tagged = `[Page ${page.pageNumber}]\n${page.text || ''}\n\n`;
    if (currentPages.length > 0 && currentLength + tagged.length > CHUNK_CHAR_LIMIT) {
      chunks.push(currentPages);
      currentPages = [];
      currentLength = 0;
    }
    currentPages.push(page);
    currentLength += tagged.length;
  }

  if (currentPages.length > 0) {
    chunks.push(currentPages);
  }

  return chunks;
}

export function stripMarkdownFences(raw = '') {
  return String(raw)
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export function parseAndValidateAiJson(rawText, pageCount, modelUsed, extraWarnings = [], directOutline = []) {
  const cleaned = stripMarkdownFences(rawText);
  if (!cleaned) {
    throw new AppError('AI returned an empty response. Please retry analysis.', 502, 'AI_EMPTY_RESPONSE');
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AppError(
      'AI returned malformed structured data. Please retry analysis.',
      502,
      'AI_INVALID_JSON'
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new AppError('AI response format was invalid.', 502, 'AI_INVALID_SCHEMA');
  }

  const normalizePages = (arr) => {
    if (!Array.isArray(arr)) return [];
    const valid = arr
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= Math.max(1, pageCount));
    return [...new Set(valid)].sort((a, b) => a - b);
  };

  const normalizeStrings = (arr, limit = 20) =>
    Array.isArray(arr)
      ? arr
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean)
          .slice(0, limit)
      : [];

  const keyConcepts = Array.isArray(parsed.keyConcepts)
    ? parsed.keyConcepts
        .filter((c) => c && typeof c.name === 'string' && c.name.trim())
        .map((c) => ({
          name: c.name.trim(),
          definition: typeof c.definition === 'string' ? c.definition.trim() : '',
          importance: typeof c.importance === 'string' ? c.importance.trim() : '',
          sourcePages: normalizePages(c.sourcePages),
        }))
        .slice(0, 30)
    : [];

  const topics = Array.isArray(parsed.topics)
    ? parsed.topics
        .filter((t) => t && typeof t.name === 'string' && t.name.trim())
        .map((t) => ({
          name: t.name.trim(),
          description: typeof t.description === 'string' ? t.description.trim() : '',
          subtopics: normalizeStrings(t.subtopics, 15),
          sourcePages: normalizePages(t.sourcePages),
        }))
        .slice(0, 25)
    : [];

  const directTitleSet = new Set(
    (directOutline || []).map((item) => item.title.trim().toLowerCase())
  );

  let outline = Array.isArray(parsed.outline)
    ? parsed.outline
        .filter((o) => o && typeof o.heading === 'string' && o.heading.trim())
        .map((o) => {
          const heading = o.heading.trim();
          const matchedDirect = directTitleSet.has(heading.toLowerCase());
          return {
            heading,
            description: typeof o.description === 'string' ? o.description.trim() : '',
            sourcePages: normalizePages(o.sourcePages),
            sourceType: matchedDirect ? 'extracted' : 'inferred',
          };
        })
        .slice(0, 30)
    : [];

  if (directOutline && directOutline.length > 0 && outline.length === 0) {
    outline = directOutline.map((item) => ({
      heading: item.title.trim(),
      description: 'Section heading directly extracted from PDF bookmarks.',
      sourcePages: item.pageNumber ? [item.pageNumber] : [],
      sourceType: 'extracted',
    }));
  }

  const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
  const overview = typeof parsed.overview === 'string' ? parsed.overview.trim() : '';

  if (!summary && !overview) {
    throw new AppError(
      'AI analysis did not produce a valid summary. Please retry.',
      502,
      'AI_INCOMPLETE_OUTPUT'
    );
  }

  const warnings = [
    ...extraWarnings,
    ...normalizeStrings(parsed.analysisWarnings, 10),
  ];

  return {
    documentTitle:
      typeof parsed.documentTitle === 'string' ? parsed.documentTitle.trim() : '',
    documentType:
      typeof parsed.documentType === 'string' ? parsed.documentType.trim() : 'Study Material',
    overview: overview || summary,
    summary: summary || overview,
    purpose: typeof parsed.purpose === 'string' ? parsed.purpose.trim() : '',
    mainIdeas: normalizeStrings(parsed.mainIdeas, 12),
    supportingPoints: normalizeStrings(parsed.supportingPoints, 15),
    conclusion: typeof parsed.conclusion === 'string' ? parsed.conclusion.trim() : '',
    keyConcepts,
    topics,
    outline,
    importantTakeaways: normalizeStrings(parsed.importantTakeaways, 12),
    difficulty: typeof parsed.difficulty === 'string' ? parsed.difficulty.trim() : 'Unspecified',
    analysisWarnings: [...new Set(warnings)],
    isPartialAnalysis: extraWarnings.some((w) => w.toLowerCase().includes('partial')),
    aiGenerated: true,
    modelUsed,
  };
}

function mapGeminiError(error, modelUsed = '') {
  if (error instanceof AppError) {
    return error;
  }

  const status = error?.status || error?.statusCode;
  const message = (error?.message || '').toLowerCase();

  if (error?.name === 'AbortError' || message.includes('timed out') || message.includes('timeout')) {
    return new AppError(
      'AI analysis request timed out. Please retry.',
      504,
      'AI_TIMEOUT'
    );
  }

  if (status === 404 || message.includes('not_found') || message.includes('no longer available')) {
    return new AppError(
      `Configured Gemini model "${modelUsed}" is unavailable (404). Update GEMINI_MODEL to "gemini-3.8-flash" in backend/.env.`,
      502,
      'AI_MODEL_NOT_FOUND'
    );
  }

  if (status === 503 || message.includes('high demand') || message.includes('unavailable')) {
    return new AppError(
      `Gemini AI model "${modelUsed}" is temporarily experiencing high demand (503). Please retry analysis shortly.`,
      503,
      'AI_UNAVAILABLE'
    );
  }

  if (status === 429 || message.includes('rate limit') || message.includes('quota')) {
    return new AppError(
      'Gemini AI rate limit or quota reached. Please wait a moment and retry.',
      429,
      'AI_RATE_LIMITED'
    );
  }

  if (status === 401 || status === 403 || message.includes('api key')) {
    return new AppError(
      'Gemini AI authentication failed. Check GEMINI_API_KEY configuration on the server.',
      502,
      'AI_AUTH_ERROR'
    );
  }

  if (status === 400 && (message.includes('token') || message.includes('too large'))) {
    return new AppError(
      'Document content exceeded AI input limits.',
      413,
      'AI_CONTENT_TOO_LARGE'
    );
  }

  return new AppError(
    `AI provider request failed (${status || 'error'}). Please retry analysis shortly.`,
    502,
    'AI_PROVIDER_ERROR'
  );
}

async function callModelOnce(ai, model, prompt, timeoutMs, temperature = 0.2) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new AppError('AI analysis request timed out. Please retry.', 504, 'AI_TIMEOUT'));
    }, timeoutMs);
  });

  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          temperature,
        },
      }),
      timeoutPromise,
    ]);
    return response?.text || '';
  } finally {
    clearTimeout(timer);
  }
}

async function generateWithTimeout(ai, model, prompt, timeoutMs, temperature = 0.2) {
  let activeModels = [model];
  if (model === 'gemini-2.5-flash') {
    activeModels = ['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.1-flash-lite'];
  } else if (model === 'gemini-3.8-flash') {
    activeModels = ['gemini-3.8-flash', 'gemini-3.1-flash-lite'];
  }

  for (let mIdx = 0; mIdx < activeModels.length; mIdx += 1) {
    const currentModel = activeModels[mIdx];
    const hasFallback = mIdx < activeModels.length - 1;
    const attemptTimeoutMs = hasFallback ? Math.min(timeoutMs, 20000) : timeoutMs;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const text = await callModelOnce(
          ai,
          currentModel,
          prompt,
          attemptTimeoutMs,
          temperature
        );
        return { text, modelUsed: currentModel };
      } catch (error) {
        const status = error?.status || error?.statusCode;
        const msg = (error?.message || '').toLowerCase();
        const isTimeout = error instanceof AppError && error.code === 'AI_TIMEOUT';

        // If deprecated model returns 404 and a fallback exists, move immediately to fallback
        if ((status === 404 || msg.includes('no longer available')) && hasFallback) {
          console.warn(
            `[AI] Model "${currentModel}" returned 404 unavailable; trying "${activeModels[mIdx + 1]}".`
          );
          break;
        }

        // If a primary model times out or is overloaded (503), move to fallback when available
        if ((isTimeout || status === 503 || msg.includes('high demand')) && hasFallback) {
          console.warn(
            `[AI] Model "${currentModel}" unavailable (${isTimeout ? 'timeout' : status}); trying "${activeModels[mIdx + 1]}".`
          );
          break;
        }

        if ((status === 503 || msg.includes('high demand')) && attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          continue;
        }

        throw mapGeminiError(error, currentModel);
      }
    }
  }

  throw mapGeminiError(new Error('AI request failed'), model);
}

/**
 * Shared backend Gemini JSON generator reused across Phase 2 and Phase 3 services.
 */
export async function requestGeminiJson({ prompt, temperature = 0.2, aiClientOverride = null }) {
  const { geminiApiKey, geminiModel, aiTimeoutMs } = getEnv();

  if (!aiClientOverride && !geminiApiKey) {
    throw new AppError(
      'Gemini AI is not configured. Please set GEMINI_API_KEY in backend/.env and retry.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }

  const ai = aiClientOverride || new GoogleGenAI({ apiKey: geminiApiKey });
  const { text, modelUsed } = await generateWithTimeout(
    ai,
    geminiModel,
    prompt,
    aiTimeoutMs,
    temperature
  );

  const cleaned = stripMarkdownFences(text);
  if (!cleaned) {
    throw new AppError('AI returned an empty response. Please retry.', 502, 'AI_EMPTY_RESPONSE');
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AppError(
      'AI returned malformed structured data. Please retry.',
      502,
      'AI_INVALID_JSON'
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new AppError('AI response format was invalid.', 502, 'AI_INVALID_SCHEMA');
  }

  return { data: parsed, modelUsed };
}

function buildFinalAnalysisPrompt({ filename, pageCount, directOutline, taggedContent, isChunkSynthesis }) {
  const outlineHint =
    directOutline && directOutline.length > 0
      ? `Directly extracted PDF bookmarks/headings:\n${directOutline
          .map((o) => `- ${o.title}${o.pageNumber ? ` (page ${o.pageNumber})` : ''}`)
          .join('\n')}\n`
      : 'No embedded PDF bookmarks were found; infer section headings cleanly from the document text.\n';

  return `You are KNOWORA's academic document analysis engine.
Analyze ONLY the provided source material below. Ground every claim, definition, topic, and page reference strictly in the supplied text.
Do NOT invent facts or cite page numbers outside 1..${pageCount}. If something is unclear or missing from the text, note it in analysisWarnings.

Document filename: ${filename}
Total PDF pages: ${pageCount}
${outlineHint}
${isChunkSynthesis ? 'Below are page-referenced section digests covering the full document:\n' : 'Below is the page-by-page extracted text:\n'}
${taggedContent}

Return a single valid JSON object matching this exact schema:
{
  "documentTitle": "Concise accurate title from the document",
  "documentType": "e.g. Lecture Notes, Research Paper, Textbook Chapter, Technical Manual, Study Guide",
  "overview": "2-3 sentence high-level orientation of what the document covers",
  "summary": "Clear cohesive summary of the document's major ideas and conclusions",
  "purpose": "The main purpose or thesis of the document",
  "mainIdeas": ["Main idea 1", "Main idea 2"],
  "supportingPoints": ["Supporting point 1", "Supporting point 2"],
  "conclusion": "Overall conclusion or closing takeaway if present in the source, otherwise state none explicitly provided",
  "keyConcepts": [
    {
      "name": "Concept name",
      "definition": "Clear, student-friendly definition grounded in the text",
      "importance": "Why this concept matters in the context of this document",
      "sourcePages": [1]
    }
  ],
  "topics": [
    {
      "name": "Topic name",
      "description": "Brief description of this topic",
      "subtopics": ["Subtopic A", "Subtopic B"],
      "sourcePages": [1, 2]
    }
  ],
  "outline": [
    {
      "heading": "Section heading",
      "description": "What this section covers",
      "sourcePages": [1]
    }
  ],
  "importantTakeaways": ["High-yield takeaway 1", "High-yield takeaway 2"],
  "difficulty": "Introductory | Intermediate | Advanced",
  "analysisWarnings": []
}`;
}

export async function analyzeDocumentWithGemini(
  { filename, pageCount, pages, directOutline = [], isPartialExtraction = false, extractionWarnings = [] },
  aiClientOverride = null
) {
  const { geminiApiKey, geminiModel, aiTimeoutMs } = getEnv();

  if (!aiClientOverride && !geminiApiKey) {
    throw new AppError(
      'Gemini AI is not configured. Please set GEMINI_API_KEY in backend/.env and retry analysis.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }

  const ai = aiClientOverride || new GoogleGenAI({ apiKey: geminiApiKey });
  const warnings = [...extractionWarnings];
  const fullTaggedText = buildTaggedPagesText(pages);

  if (fullTaggedText.length <= SINGLE_PASS_CHAR_LIMIT) {
    const prompt = buildFinalAnalysisPrompt({
      filename,
      pageCount,
      directOutline,
      taggedContent: fullTaggedText,
      isChunkSynthesis: false,
    });
    const { text: raw, modelUsed } = await generateWithTimeout(
      ai,
      geminiModel,
      prompt,
      aiTimeoutMs
    );
    return parseAndValidateAiJson(raw, pageCount, modelUsed, warnings, directOutline);
  }

  // Long document: chunked page-preserving digest followed by unified synthesis
  const allChunks = splitPagesIntoChunks(pages);
  const chunksToProcess = allChunks.slice(0, MAX_CHUNKS);

  if (allChunks.length > MAX_CHUNKS || isPartialExtraction) {
    const lastPageProcessed = chunksToProcess[chunksToProcess.length - 1]?.slice(-1)[0]?.pageNumber || pageCount;
    warnings.push(
      `Partial AI analysis: processed pages 1-${lastPageProcessed} of ${pageCount} due to document length limits.`
    );
  }

  const digests = [];
  for (let idx = 0; idx < chunksToProcess.length; idx += 1) {
    const chunkPages = chunksToProcess[idx];
    const startPage = chunkPages[0].pageNumber;
    const endPage = chunkPages[chunkPages.length - 1].pageNumber;
    const chunkPrompt = `Summarize and extract key concepts, topics, and section headings from pages ${startPage}-${endPage} of "${filename}". Preserve exact [Page N] references.
Return JSON: { "sectionSummary": "", "concepts": [{ "name": "", "definition": "", "importance": "", "sourcePages": [] }], "topics": [{ "name": "", "description": "", "subtopics": [], "sourcePages": [] }], "headings": [{ "heading": "", "description": "", "sourcePages": [] }], "takeaways": [] }

Content:
${buildTaggedPagesText(chunkPages)}`;

    const { text: chunkRaw } = await generateWithTimeout(ai, geminiModel, chunkPrompt, aiTimeoutMs);
    digests.push(`--- Chunk Pages ${startPage}-${endPage} ---\n${stripMarkdownFences(chunkRaw)}`);
  }

  const synthesisPrompt = buildFinalAnalysisPrompt({
    filename,
    pageCount,
    directOutline,
    taggedContent: digests.join('\n\n'),
    isChunkSynthesis: true,
  });

  const { text: finalRaw, modelUsed } = await generateWithTimeout(
    ai,
    geminiModel,
    synthesisPrompt,
    aiTimeoutMs
  );
  return parseAndValidateAiJson(finalRaw, pageCount, modelUsed, warnings, directOutline);
}
