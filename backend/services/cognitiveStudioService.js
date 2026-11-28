import crypto from 'node:crypto';
import path from 'node:path';
import mongoose from 'mongoose';
import StudioSession from '../models/StudioSession.js';
import { AppError } from '../utils/AppError.js';
import { deriveDocumentTitle, sanitizeDisplayFilename } from '../middleware/uploadMiddleware.js';
import { cleanupTempFile, hasPdfMagicBytes } from './storageService.js';
import {
  createCompletedDocumentFromVerifiedPdf,
  deleteOwnedDocument,
} from './documentService.js';
import { requestGeminiJson } from './aiService.js';
import {
  buildStructuredLearningContext,
  validateAndLoadSelectedDocuments,
} from './documentContextService.js';
import {
  extractMp4VideoFile,
  extractStudioDocumentFile,
  extractStudioImageFile,
  extractWebsiteContent,
  extractYouTubeContent,
  parseYouTubeVideoId,
} from './studioExtractionService.js';

export const STUDIO_MODES = [
  'simple_explanation',
  'visual_learning',
  'analogies',
  'practical_examples',
  'revision_notes',
  'related_videos',
  'followup_chat',
];

const STUDIO_MODE_SET = new Set(STUDIO_MODES);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const DOC_EXTS = new Set(['.pdf', '.docx', '.txt', '.ppt', '.pptx']);
const activeModeLocks = new Set();
const activeChatLocks = new Set();

function buildSourceDigestForPrompt(session, maxChars = 65000) {
  const full = session?.extractedContent?.structuredText || '';
  if (full.length <= maxChars) return full;
  const head = Math.floor(maxChars * 0.7);
  const tail = maxChars - head;
  return `${full.slice(0, head)}\n\n[... Middle sections omitted for prompt budget ...]\n\n${full.slice(-tail)}`;
}

async function analyzeStudioSourceUnderstanding(
  { title, sourceType, structuredText, limitations = [], userId },
  aiClientOverride = null
) {
  const excerpt = structuredText.slice(0, 40000);
  const prompt = `You are KNOWORA's Cognitive Learning Studio Analyzer.
Inspect the extracted student learning source below and produce a concise grounded overview.

Source Type: ${sourceType}
Suggested Title: ${title}
${limitations.length > 0 ? `Known Extraction Limitations:\n- ${limitations.join('\n- ')}` : ''}

Extracted Source Content:
${excerpt}

Rules:
- Ground everything strictly in the provided content.
- Do NOT invent chapters, video content, or unreadable details when limitations exist.

Return ONE valid JSON object:
{
  "topicTitle": "Clean concise topic title",
  "subjectArea": "Subject or discipline (e.g. Thermodynamics, Linear Algebra, Web Architecture)",
  "summary": "2-3 sentence summary of what this source actually covers",
  "conceptTags": ["Concept 1", "Concept 2", "Concept 3"]
}`;

  const { data, modelUsed } = await requestGeminiJson({
    prompt,
    temperature: 0.2,
    userId,
    aiClientOverride,
  });

  return {
    topicTitle:
      typeof data?.topicTitle === 'string' && data.topicTitle.trim()
        ? data.topicTitle.trim().slice(0, 180)
        : title,
    subjectArea:
      typeof data?.subjectArea === 'string' ? data.subjectArea.trim().slice(0, 100) : '',
    summary: typeof data?.summary === 'string' ? data.summary.trim().slice(0, 1000) : '',
    conceptTags: Array.isArray(data?.conceptTags)
      ? data.conceptTags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 8)
      : [],
    modelUsed,
  };
}

export async function createStudioSessionFromUpload(
  userId,
  file,
  { title = '' } = {},
  aiClientOverride = null
) {
  if (!file || !file.path) {
    throw new AppError('Please upload a supported file.', 400, 'MISSING_FILE');
  }

  const cleanName = sanitizeDisplayFilename(file.originalname);
  const ext = path.extname(cleanName).toLowerCase();

  try {
    let sourceType;
    let extracted;

    if (DOC_EXTS.has(ext)) {
      sourceType = 'document';
      extracted = await extractStudioDocumentFile({
        filePath: file.path,
        originalName: cleanName,
        fileSize: file.size,
        userId,
        aiClientOverride,
      });
    } else if (IMAGE_EXTS.has(ext)) {
      sourceType = 'image';
      extracted = await extractStudioImageFile({
        filePath: file.path,
        originalName: cleanName,
        fileSize: file.size,
        userId,
        aiClientOverride,
      });
    } else if (ext === '.mp4') {
      sourceType = 'video_mp4';
      extracted = await extractMp4VideoFile({
        filePath: file.path,
        originalName: cleanName,
        fileSize: file.size,
        userId,
        aiClientOverride,
      });
    } else {
      throw new AppError(
        `Unsupported file extension "${ext || 'unknown'}". Supported files: PDF, DOCX, TXT, PPT, PPTX, JPG, JPEG, PNG, WebP, and MP4 (max 50 MB).`,
        400,
        'UNSUPPORTED_STUDIO_FILE'
      );
    }

    const baseTitle =
      (typeof title === 'string' && title.trim()) ||
      extracted.suggestedTitle ||
      deriveDocumentTitle(cleanName);

    const isVerifiedPdf =
      sourceType === 'document' &&
      extracted?.isVerifiedPdf === true &&
      extracted?.mimeType === 'application/pdf' &&
      Boolean(extracted?.pdfExtraction?.pages?.length) &&
      (await hasPdfMagicBytes(file.path));

    let linkedDocument = null;
    let sourceUnderstanding;

    if (isVerifiedPdf) {
      linkedDocument = await createCompletedDocumentFromVerifiedPdf({
        userId,
        tempFilePath: file.path,
        originalFilename: cleanName,
        fileSize: file.size,
        customTitle: title,
        pdfExtraction: extracted.pdfExtraction,
        aiClientOverride,
      });

      sourceUnderstanding = linkedDocument.analysis?.summary
        ? {
            topicTitle:
              (typeof title === 'string' && title.trim()) || linkedDocument.title || baseTitle,
            subjectArea: linkedDocument.analysis.documentType || 'Analyzed Document',
            summary: linkedDocument.analysis.overview || linkedDocument.analysis.summary,
            conceptTags: (linkedDocument.analysis.keyConcepts || [])
              .map((c) => c.name)
              .slice(0, 8),
            modelUsed: linkedDocument.analysis.modelUsed || 'gemini',
          }
        : await analyzeStudioSourceUnderstanding(
            {
              title: baseTitle,
              sourceType,
              structuredText: extracted.structuredText,
              limitations: extracted.limitations || [],
              userId,
            },
            aiClientOverride
          );
    } else {
      sourceUnderstanding = await analyzeStudioSourceUnderstanding(
        {
          title: baseTitle,
          sourceType,
          structuredText: extracted.structuredText,
          limitations: extracted.limitations || [],
          userId,
        },
        aiClientOverride
      );
    }

    let session;
    try {
      session = await StudioSession.create({
        userId,
        title:
          (typeof title === 'string' && title.trim()) ||
          linkedDocument?.title ||
          sourceUnderstanding.topicTitle ||
          baseTitle,
        sourceType,
        sourceMeta: {
          originalName: cleanName,
          fileExt: extracted.fileExt || ext,
          mimeType: extracted.mimeType || file.mimetype || '',
          fileSize: file.size,
          pageCount: linkedDocument?.pageCount ?? extracted.pageCount ?? null,
          durationSeconds: extracted.durationSeconds ?? null,
          existingDocumentId: linkedDocument?._id ?? null,
          extractionMethod: extracted.extractionMethod || '',
          processingScope: extracted.processingScope || '',
          limitations: extracted.limitations || [],
          warnings: extracted.warnings || [],
        },
        extractedContent: {
          previewText: extracted.structuredText.slice(0, 600),
          structuredText: extracted.structuredText,
          charCount: extracted.structuredText.length,
          unitCount: extracted.unitCount || 1,
        },
        sourceUnderstanding,
        activeMode: 'simple_explanation',
        modeOutputs: {},
        messages: [],
        status: 'ready',
        lastAccessedAt: new Date(),
      });
    } catch (err) {
      if (linkedDocument?._id) {
        await deleteOwnedDocument(userId, linkedDocument._id).catch(() => {});
      }
      throw err;
    }

    return session.toJSON();
  } finally {
    await cleanupTempFile(file.path);
  }
}

export async function createStudioSessionFromText(
  userId,
  { title = '', text = '' } = {},
  aiClientOverride = null
) {
  const cleanText = typeof text === 'string' ? text.trim() : '';
  if (cleanText.length < 10) {
    throw new AppError(
      'Please enter at least 10 characters of notes, a topic, or a question.',
      400,
      'TEXT_TOO_SHORT'
    );
  }
  if (cleanText.length > 100000) {
    throw new AppError(
      'Pasted text cannot exceed 100,000 characters. Upload longer material as a PDF or DOCX.',
      400,
      'TEXT_TOO_LONG'
    );
  }

  const fallbackTitle =
    (typeof title === 'string' && title.trim()) ||
    cleanText.split(/\r?\n/)[0].slice(0, 80).trim() ||
    'Text Study Session';

  const sourceUnderstanding = await analyzeStudioSourceUnderstanding(
    {
      title: fallbackTitle,
      sourceType: 'text',
      structuredText: cleanText,
      userId,
    },
    aiClientOverride
  );

  const session = await StudioSession.create({
    userId,
    title: (typeof title === 'string' && title.trim()) || sourceUnderstanding.topicTitle || fallbackTitle,
    sourceType: 'text',
    sourceMeta: {
      extractionMethod: 'direct_text_input',
      processingScope: 'full_text',
      limitations: [],
      warnings: [],
    },
    extractedContent: {
      previewText: cleanText.slice(0, 600),
      structuredText: cleanText,
      charCount: cleanText.length,
      unitCount: 1,
    },
    sourceUnderstanding,
    activeMode: 'simple_explanation',
    modeOutputs: {},
    messages: [],
    status: 'ready',
    lastAccessedAt: new Date(),
  });

  return session.toJSON();
}

export async function createStudioSessionFromUrl(
  userId,
  { url = '', sourceKind = 'auto', title = '' } = {},
  { fetchImpl = fetch, dnsLookupFn = undefined, aiClientOverride = null } = {}
) {
  const cleanUrl = typeof url === 'string' ? url.trim() : '';
  if (!cleanUrl) {
    throw new AppError('Please enter a valid public URL.', 400, 'MISSING_URL');
  }

  let isYouTube = sourceKind === 'youtube';
  if (sourceKind === 'auto') {
    try {
      const host = new URL(cleanUrl).hostname.toLowerCase().replace(/^www\./, '');
      if (host === 'youtube.com' || host === 'youtu.be' || host === 'm.youtube.com') {
        isYouTube = true;
      }
    } catch {
      throw new AppError('Please enter a valid http:// or https:// URL.', 400, 'INVALID_URL');
    }
  }

  if (isYouTube) {
    parseYouTubeVideoId(cleanUrl);
    const yt = await extractYouTubeContent(cleanUrl, { fetchImpl });
    const fallbackTitle = (typeof title === 'string' && title.trim()) || yt.title;

    const sourceUnderstanding = await analyzeStudioSourceUnderstanding(
      {
        title: fallbackTitle,
        sourceType: 'youtube',
        structuredText: yt.structuredText,
        limitations: yt.limitations,
        userId,
      },
      aiClientOverride
    );

    const session = await StudioSession.create({
      userId,
      title: (typeof title === 'string' && title.trim()) || yt.title || sourceUnderstanding.topicTitle,
      sourceType: 'youtube',
      sourceMeta: {
        sourceUrl: yt.sourceUrl,
        videoId: yt.videoId,
        channelName: yt.channelName,
        transcriptAvailable: yt.transcriptAvailable,
        extractionMethod: yt.extractionMethod,
        processingScope: yt.processingScope,
        limitations: yt.limitations,
        warnings: yt.warnings,
      },
      extractedContent: {
        previewText: yt.structuredText.slice(0, 600),
        structuredText: yt.structuredText,
        charCount: yt.structuredText.length,
        unitCount: 1,
      },
      sourceUnderstanding,
      activeMode: 'simple_explanation',
      modeOutputs: {},
      messages: [],
      status: 'ready',
      lastAccessedAt: new Date(),
    });

    return session.toJSON();
  }

  const web = await extractWebsiteContent(cleanUrl, { fetchImpl, dnsLookupFn });
  const fallbackTitle = (typeof title === 'string' && title.trim()) || web.title;

  const sourceUnderstanding = await analyzeStudioSourceUnderstanding(
    {
      title: fallbackTitle,
      sourceType: 'website',
      structuredText: web.structuredText,
      limitations: web.limitations,
      userId,
    },
    aiClientOverride
  );

  const session = await StudioSession.create({
    userId,
    title: (typeof title === 'string' && title.trim()) || web.title || sourceUnderstanding.topicTitle,
    sourceType: 'website',
    sourceMeta: {
      sourceUrl: web.finalUrl,
      extractionMethod: web.extractionMethod,
      processingScope: 'article_text_extraction',
      limitations: web.limitations,
      warnings: web.warnings,
    },
    extractedContent: {
      previewText: web.structuredText.slice(0, 600),
      structuredText: web.structuredText,
      charCount: web.structuredText.length,
      unitCount: 1,
    },
    sourceUnderstanding,
    activeMode: 'simple_explanation',
    modeOutputs: {},
    messages: [],
    status: 'ready',
    lastAccessedAt: new Date(),
  });

  return session.toJSON();
}

export async function createStudioSessionFromExistingDocument(
  userId,
  { documentId, title = '' } = {},
  aiClientOverride = null
) {
  const loaded = await validateAndLoadSelectedDocuments(userId, [documentId]);
  const doc = loaded.documents[0];
  const { contextText, warnings } = buildStructuredLearningContext(
    loaded.documents,
    loaded.contentsByDocId,
    115000
  );

  const baseTitle = (typeof title === 'string' && title.trim()) || doc.title;
  const sourceUnderstanding = doc.analysis?.summary
    ? {
        topicTitle: doc.title,
        subjectArea: doc.analysis.documentType || 'Analyzed Document',
        summary: doc.analysis.overview || doc.analysis.summary,
        conceptTags: (doc.analysis.keyConcepts || []).map((c) => c.name).slice(0, 8),
        modelUsed: doc.analysis.modelUsed || 'existing_analysis',
      }
    : await analyzeStudioSourceUnderstanding(
        {
          title: baseTitle,
          sourceType: 'existing_document',
          structuredText: contextText,
          userId,
        },
        aiClientOverride
      );

  const session = await StudioSession.create({
    userId,
    title: baseTitle,
    sourceType: 'existing_document',
    sourceMeta: {
      originalName: doc.originalFilename,
      fileExt: '.pdf',
      mimeType: 'application/pdf',
      fileSize: doc.fileSize,
      pageCount: doc.pageCount || 1,
      existingDocumentId: doc._id,
      extractionMethod: 'reused_library_document',
      processingScope: 'text_extraction',
      limitations: [],
      warnings,
    },
    extractedContent: {
      previewText: (doc.analysis?.summary || contextText).slice(0, 600),
      structuredText: contextText,
      charCount: contextText.length,
      unitCount: doc.pageCount || 1,
    },
    sourceUnderstanding,
    activeMode: 'simple_explanation',
    modeOutputs: {},
    messages: [],
    status: 'ready',
    lastAccessedAt: new Date(),
  });

  return session.toJSON();
}

export async function listUserStudioSessions(userId) {
  const sessions = await StudioSession.find({ userId })
    .select('-extractedContent.structuredText -modeOutputs -messages')
    .sort({ updatedAt: -1 })
    .limit(50);

  return sessions.map((s) => s.toJSON());
}

export async function getOwnedStudioSession(userId, sessionId) {
  if (!mongoose.isValidObjectId(sessionId)) {
    throw new AppError('Invalid studio session identifier.', 400, 'INVALID_STUDIO_SESSION_ID');
  }
  const session = await StudioSession.findOne({ _id: sessionId, userId });
  if (!session) {
    throw new AppError('Cognitive Learning Studio session not found.', 404, 'STUDIO_SESSION_NOT_FOUND');
  }
  return session;
}

/* -------------------------------------------------------------------------- */
/* MODE GENERATION & VALIDATION (MODES 1 - 6)                                 */
/* -------------------------------------------------------------------------- */

function buildModePrompt(mode, session) {
  const sourceText = buildSourceDigestForPrompt(session);
  const limitations = session.sourceMeta?.limitations || [];
  const limitHeader =
    limitations.length > 0
      ? `\nImportant Source Limitations:\n- ${limitations.join('\n- ')}\nNEVER fabricate missing content outside what is provided.\n`
      : '';

  const baseHeader = `You are KNOWORA's Cognitive Learning Studio AI Educator.
Source Title: "${session.title}"
Source Type: ${session.sourceType}
${limitHeader}
Active Source Content:
${sourceText}
`;

  if (mode === 'simple_explanation') {
    return `${baseHeader}
Create a student-friendly SIMPLE EXPLANATION of the active source content.
Rules:
- Use clear, beginner-friendly language and structured headings.
- Define technical terms simply right where relevant.
- Stay strictly faithful to facts in the active source.

Return ONE valid JSON object:
{
  "overview": "Clear 2-3 sentence intuitive overview",
  "sections": [
    {
      "heading": "Section heading",
      "content": "Accessible paragraph(s) explaining this part clearly",
      "technicalTerms": [
        { "term": "Technical term", "simpleMeaning": "Plain-language definition" }
      ]
    }
  ],
  "keyTakeaway": "Single crisp bottom-line takeaway"
}`;
  }

  if (mode === 'visual_learning') {
    return `${baseHeader}
Create a meaningful VISUAL LEARNING DIAGRAM representation of the concepts, workflow, or relationships in the active source.
Rules:
- Extract 5 to 12 distinct conceptual nodes from the source.
- Connect them with directed edges ("from" -> "to" matching exact node "id" values). No self-loops.
- Also provide ordered step-by-step visual summary steps.

Return ONE valid JSON object:
{
  "diagramType": "concept_map | flowchart | process | hierarchy",
  "diagramTitle": "Clear diagram title",
  "caption": "What this visual diagram shows",
  "nodes": [
    { "id": "n1", "label": "Short Node Label", "detail": "1-sentence explanation", "category": "Core | Step | Input | Output | Principle" }
  ],
  "edges": [
    { "from": "n1", "to": "n2", "label": "relationship verb" }
  ],
  "visualSummarySteps": [
    { "stepNumber": 1, "title": "Stage title", "description": "How this stage connects in the flow" }
  ]
}`;
  }

  if (mode === 'analogies') {
    return `${baseHeader}
Explain the difficult concepts in the active source using relatable, accurate REAL-WORLD ANALOGIES.
Rules:
- Map each part of the analogy explicitly back to the real technical/academic concept.
- Note any limitation where the analogy breaks down so students do not form misconceptions.

Return ONE valid JSON object:
{
  "analogies": [
    {
      "concept": "Concept from source",
      "analogyTitle": "Short analogy headline",
      "comparison": "Relatable everyday scenario",
      "mappingBreakdown": "How each piece maps to the real concept",
      "limitations": "Where this analogy stops applying strictly"
    }
  ]
}`;
  }

  if (mode === 'practical_examples') {
    return `${baseHeader}
Generate clear PRACTICAL EXAMPLES grounded in the active source material (worked problems, real-world scenarios, academic cases, or short programming examples when relevant).

Return ONE valid JSON object:
{
  "examples": [
    {
      "title": "Example title",
      "category": "Worked Problem | Real-World Application | Code Example | Case Study",
      "scenario": "Context or problem setup",
      "stepByStepWalkthrough": ["Step 1...", "Step 2..."],
      "codeOrFormula": "Optional concise formula or code snippet, or empty string",
      "keyLesson": "What this example teaches"
    }
  ]
}`;
  }

  if (mode === 'revision_notes') {
    return `${baseHeader}
Distill the active source into high-yield KEY POINTS & REVISION NOTES for exam and research review.

Return ONE valid JSON object:
{
  "topicSummary": "Concise cohesive summary for quick revision",
  "importantConcepts": [
    { "concept": "Concept name", "explanation": "High-yield explanation" }
  ],
  "definitions": [
    { "term": "Key term", "definition": "Crisp definition" }
  ],
  "keyTerms": ["Term 1", "Term 2"],
  "formulasOrRules": [
    { "label": "Formula or Rule name", "expression": "Exact formula/rule if present in source", "whenToUse": "When it applies" }
  ],
  "quickRevisionBullets": ["High-yield exam bullet 1", "High-yield bullet 2"]
}`;
  }

  // related_videos: Gemini ONLY generates accurate topic search queries (never fake URLs!)
  return `${baseHeader}
Suggest 3 focused educational YouTube search queries that would help a student find trustworthy explanatory lectures/tutorials specifically covering the core concepts of this source.
Do NOT output URLs, channel names, or video titles—ONLY clean search queries.

Return ONE valid JSON object:
{
  "topicFocus": "Main educational concept to search",
  "searchQueries": ["query 1", "query 2", "query 3"]
}`;
}

export function validateModePayload(mode, rawData, modelUsed) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError('AI returned an invalid learning mode response.', 502, 'AI_INVALID_SCHEMA');
  }

  if (mode === 'simple_explanation') {
    const sections = Array.isArray(rawData.sections)
      ? rawData.sections
          .filter((s) => s && typeof s.heading === 'string' && typeof s.content === 'string')
          .map((s) => ({
            heading: s.heading.trim().slice(0, 140),
            content: s.content.trim().slice(0, 3000),
            technicalTerms: Array.isArray(s.technicalTerms)
              ? s.technicalTerms
                  .filter((t) => t && t.term && t.simpleMeaning)
                  .map((t) => ({
                    term: String(t.term).trim().slice(0, 80),
                    simpleMeaning: String(t.simpleMeaning).trim().slice(0, 400),
                  }))
                  .slice(0, 8)
              : [],
          }))
          .slice(0, 10)
      : [];

    const overview = typeof rawData.overview === 'string' ? rawData.overview.trim() : '';
    if (!overview && sections.length === 0) {
      throw new AppError('AI returned an empty explanation.', 502, 'AI_INCOMPLETE_OUTPUT');
    }
    return {
      overview,
      sections,
      keyTakeaway: typeof rawData.keyTakeaway === 'string' ? rawData.keyTakeaway.trim() : '',
      modelUsed,
      generatedAt: new Date(),
    };
  }

  if (mode === 'visual_learning') {
    const rawNodes = Array.isArray(rawData.nodes) ? rawData.nodes : [];
    const nodes = [];
    const idSet = new Set();

    for (let i = 0; i < rawNodes.length && nodes.length < 18; i += 1) {
      const n = rawNodes[i];
      if (!n || typeof n.label !== 'string' || !n.label.trim()) continue;
      let id = typeof n.id === 'string' && n.id.trim() ? n.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_') : `n_${i + 1}`;
      if (idSet.has(id)) id = `${id}_${i + 1}`;
      idSet.add(id);
      nodes.push({
        id,
        label: n.label.trim().slice(0, 90),
        detail: typeof n.detail === 'string' ? n.detail.trim().slice(0, 400) : '',
        category: typeof n.category === 'string' ? n.category.trim().slice(0, 40) : 'Core',
      });
    }

    const edges = Array.isArray(rawData.edges)
      ? rawData.edges
          .filter(
            (e) =>
              e &&
              typeof e.from === 'string' &&
              typeof e.to === 'string' &&
              idSet.has(e.from.trim()) &&
              idSet.has(e.to.trim()) &&
              e.from.trim() !== e.to.trim()
          )
          .map((e) => ({
            from: e.from.trim(),
            to: e.to.trim(),
            label: typeof e.label === 'string' ? e.label.trim().slice(0, 60) : 'relates to',
          }))
          .slice(0, 30)
      : [];

    const visualSummarySteps = Array.isArray(rawData.visualSummarySteps)
      ? rawData.visualSummarySteps
          .filter((s) => s && s.title)
          .map((s, idx) => ({
            stepNumber: Number(s.stepNumber) || idx + 1,
            title: String(s.title).trim().slice(0, 120),
            description: String(s.description || '').trim().slice(0, 500),
          }))
          .slice(0, 10)
      : [];

    if (nodes.length === 0 && visualSummarySteps.length === 0) {
      throw new AppError('AI could not generate visual diagram concepts.', 502, 'AI_INCOMPLETE_OUTPUT');
    }

    return {
      diagramType: typeof rawData.diagramType === 'string' ? rawData.diagramType.trim() : 'concept_map',
      diagramTitle: typeof rawData.diagramTitle === 'string' ? rawData.diagramTitle.trim() : 'Concept Diagram',
      caption: typeof rawData.caption === 'string' ? rawData.caption.trim() : '',
      nodes,
      edges,
      visualSummarySteps,
      modelUsed,
      generatedAt: new Date(),
    };
  }

  if (mode === 'analogies') {
    const analogies = Array.isArray(rawData.analogies)
      ? rawData.analogies
          .filter((a) => a && a.concept && a.comparison)
          .map((a) => ({
            concept: String(a.concept).trim().slice(0, 140),
            analogyTitle: String(a.analogyTitle || a.concept).trim().slice(0, 160),
            comparison: String(a.comparison).trim().slice(0, 1200),
            mappingBreakdown: String(a.mappingBreakdown || '').trim().slice(0, 1200),
            limitations: String(a.limitations || '').trim().slice(0, 600),
          }))
          .slice(0, 8)
      : [];
    if (analogies.length === 0) {
      throw new AppError('AI returned no valid analogies.', 502, 'AI_INCOMPLETE_OUTPUT');
    }
    return { analogies, modelUsed, generatedAt: new Date() };
  }

  if (mode === 'practical_examples') {
    const examples = Array.isArray(rawData.examples)
      ? rawData.examples
          .filter((ex) => ex && ex.title && ex.scenario)
          .map((ex) => ({
            title: String(ex.title).trim().slice(0, 160),
            category: String(ex.category || 'Application').trim().slice(0, 60),
            scenario: String(ex.scenario).trim().slice(0, 1200),
            stepByStepWalkthrough: Array.isArray(ex.stepByStepWalkthrough)
              ? ex.stepByStepWalkthrough.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 10)
              : [],
            codeOrFormula: typeof ex.codeOrFormula === 'string' ? ex.codeOrFormula.trim().slice(0, 1500) : '',
            keyLesson: typeof ex.keyLesson === 'string' ? ex.keyLesson.trim().slice(0, 500) : '',
          }))
          .slice(0, 8)
      : [];
    if (examples.length === 0) {
      throw new AppError('AI returned no valid practical examples.', 502, 'AI_INCOMPLETE_OUTPUT');
    }
    return { examples, modelUsed, generatedAt: new Date() };
  }

  if (mode === 'revision_notes') {
    return {
      topicSummary: typeof rawData.topicSummary === 'string' ? rawData.topicSummary.trim() : '',
      importantConcepts: Array.isArray(rawData.importantConcepts)
        ? rawData.importantConcepts
            .filter((c) => c && c.concept && c.explanation)
            .map((c) => ({
              concept: String(c.concept).trim().slice(0, 120),
              explanation: String(c.explanation).trim().slice(0, 800),
            }))
            .slice(0, 15)
        : [],
      definitions: Array.isArray(rawData.definitions)
        ? rawData.definitions
            .filter((d) => d && d.term && d.definition)
            .map((d) => ({
              term: String(d.term).trim().slice(0, 100),
              definition: String(d.definition).trim().slice(0, 500),
            }))
            .slice(0, 15)
        : [],
      keyTerms: Array.isArray(rawData.keyTerms)
        ? rawData.keyTerms.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 20)
        : [],
      formulasOrRules: Array.isArray(rawData.formulasOrRules)
        ? rawData.formulasOrRules
            .filter((f) => f && f.label && f.expression)
            .map((f) => ({
              label: String(f.label).trim().slice(0, 120),
              expression: String(f.expression).trim().slice(0, 400),
              whenToUse: String(f.whenToUse || '').trim().slice(0, 300),
            }))
            .slice(0, 10)
        : [],
      quickRevisionBullets: Array.isArray(rawData.quickRevisionBullets)
        ? rawData.quickRevisionBullets.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 15)
        : [],
      modelUsed,
      generatedAt: new Date(),
    };
  }

  return rawData;
}

export async function searchYouTubeEducationalVideos(queries = [], fetchImpl = fetch) {
  const seenIds = new Set();
  const videos = [];

  for (const q of queries.slice(0, 2)) {
    const cleanQ = String(q || '').trim();
    if (!cleanQ) continue;
    try {
      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}`;
      const res = await fetchImpl(searchUrl, {
        signal: AbortSignal.timeout(7000),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (!res.ok) continue;

      const html = await res.text();
      const dataMatch = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
      if (!dataMatch) continue;

      const ytData = JSON.parse(dataMatch[1]);
      const contents =
        ytData?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ||
        [];

      for (const section of contents) {
        const items = section?.itemSectionRenderer?.contents || [];
        for (const item of items) {
          const vr = item?.videoRenderer;
          if (!vr) continue;
          const videoId = String(vr.videoId || '').trim();
          if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seenIds.has(videoId)) continue;

          const title =
            vr.title?.runs?.map((r) => r.text).join('') || vr.title?.simpleText || '';
          const channel =
            vr.ownerText?.runs?.map((r) => r.text).join('') ||
            vr.longBylineText?.runs?.map((r) => r.text).join('') ||
            'YouTube Creator';
          const durationText = vr.lengthText?.simpleText || '';

          if (!title) continue;
          seenIds.add(videoId);
          videos.push({
            videoId,
            title: title.slice(0, 160),
            channel: channel.slice(0, 100),
            durationText,
            url: `https://www.youtube.com/watch?v=${videoId}`,
            matchedQuery: cleanQ,
          });

          if (videos.length >= 6) break;
        }
        if (videos.length >= 6) break;
      }
    } catch {
      // Search request unavailable or blocked; continue gracefully
    }
  }

  return videos;
}

export async function generateStudioModeContent(
  userId,
  sessionId,
  { mode = 'simple_explanation', forceRegenerate = false } = {},
  { aiClientOverride = null, fetchImpl = fetch } = {}
) {
  if (!STUDIO_MODE_SET.has(mode)) {
    throw new AppError('Invalid Cognitive Learning Studio mode.', 400, 'INVALID_STUDIO_MODE');
  }

  const session = await getOwnedStudioSession(userId, sessionId);

  if (mode === 'followup_chat') {
    session.activeMode = 'followup_chat';
    session.lastAccessedAt = new Date();
    await session.save();
    return {
      session: session.toJSON(),
      mode,
      cached: true,
    };
  }

  const existingOutput = session.modeOutputs?.[mode];
  if (!forceRegenerate && existingOutput) {
    session.activeMode = mode;
    session.lastAccessedAt = new Date();
    await session.save();
    return {
      session: session.toJSON(),
      mode,
      output: existingOutput,
      cached: true,
    };
  }

  const lockKey = `${String(session._id)}:${mode}`;
  if (activeModeLocks.has(lockKey)) {
    throw new AppError(
      'This learning mode is already generating. Please wait a moment.',
      409,
      'MODE_GENERATION_IN_PROGRESS'
    );
  }

  activeModeLocks.add(lockKey);
  try {
    const prompt = buildModePrompt(mode, session);
    const { data: rawAiData, modelUsed } = await requestGeminiJson({
      prompt,
      temperature: mode === 'revision_notes' ? 0.15 : 0.25,
      userId,
      aiClientOverride,
    });

    let finalOutput;
    if (mode === 'related_videos') {
      const searchQueries = Array.isArray(rawAiData?.searchQueries)
        ? rawAiData.searchQueries.map((q) => String(q || '').trim()).filter(Boolean).slice(0, 4)
        : [session.sourceUnderstanding?.topicTitle || session.title].filter(Boolean);

      const videos = await searchYouTubeEducationalVideos(searchQueries, fetchImpl);
      finalOutput = {
        available: videos.length > 0,
        topicFocus:
          typeof rawAiData?.topicFocus === 'string' && rawAiData.topicFocus.trim()
            ? rawAiData.topicFocus.trim()
            : session.title,
        searchQueries,
        videos,
        fallbackSearchLinks: searchQueries.map((q) => ({
          query: q,
          url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
        })),
        limitationNote:
          videos.length === 0
            ? 'Live educational video search did not return verified results from YouTube (search may be rate-limited or offline). Use the verified YouTube search links below.'
            : '',
        modelUsed,
        generatedAt: new Date(),
      };
    } else {
      finalOutput = validateModePayload(mode, rawAiData, modelUsed);
    }

    session.activeMode = mode;
    session.modeOutputs = {
      ...(session.modeOutputs || {}),
      [mode]: finalOutput,
    };
    session.markModified('modeOutputs');
    session.lastAccessedAt = new Date();
    await session.save();

    return {
      session: session.toJSON(),
      mode,
      output: finalOutput,
      cached: false,
    };
  } finally {
    activeModeLocks.delete(lockKey);
  }
}

export async function sendStudioFollowupMessage(
  userId,
  sessionId,
  {
    content = '',
    includeSourceContext = true,
    attachedSessionId = null,
    attachedDocumentId = null,
  } = {},
  aiClientOverride = null
) {
  const cleanContent = typeof content === 'string' ? content.trim() : '';
  if (!cleanContent) {
    throw new AppError('Please enter a follow-up question.', 400, 'EMPTY_MESSAGE');
  }
  if (cleanContent.length > 4000) {
    throw new AppError('Follow-up question cannot exceed 4000 characters.', 400, 'MESSAGE_TOO_LONG');
  }

  const session = await getOwnedStudioSession(userId, sessionId);

  if (
    attachedSessionId !== null &&
    attachedSessionId !== undefined &&
    String(attachedSessionId).trim() !== '' &&
    String(attachedSessionId).trim() !== String(session._id)
  ) {
    throw new AppError(
      'Selected source does not belong to the active learning session.',
      400,
      'SOURCE_SESSION_MISMATCH'
    );
  }

  if (
    attachedDocumentId !== null &&
    attachedDocumentId !== undefined &&
    String(attachedDocumentId).trim() !== ''
  ) {
    const sessionDocId = session.sourceMeta?.existingDocumentId
      ? String(session.sourceMeta.existingDocumentId)
      : '';
    if (!sessionDocId || sessionDocId !== String(attachedDocumentId).trim()) {
      throw new AppError(
        'Selected document does not match the active learning session source.',
        400,
        'SOURCE_DOCUMENT_MISMATCH'
      );
    }
  }

  const lockKey = String(session._id);

  if (activeChatLocks.has(lockKey)) {
    throw new AppError(
      'Please wait for the current AI response before sending another question.',
      409,
      'CHAT_TURN_IN_PROGRESS'
    );
  }

  activeChatLocks.add(lockKey);
  try {
    const useSourceContext = includeSourceContext !== false;
    const sourceDigest = useSourceContext ? buildSourceDigestForPrompt(session, 55000) : '';
    const historyText =
      (session.messages || []).length > 0
        ? session.messages
            .slice(-8)
            .map((m) => `${m.role === 'user' ? 'Student' : 'KNOWORA Tutor'}: ${m.content}`)
            .join('\n\n')
        : 'No prior messages in this session.';

    const limitations = session.sourceMeta?.limitations || [];
    const prompt = `You are KNOWORA's Cognitive Learning Studio Tutor.
${
  useSourceContext
    ? "Answer the student's follow-up question strictly grounded in THIS active learning session's source content."
    : 'The student detached the session source attachment for this message. Answer helpfully using general educational concepts and state honestly in "groundingNote" that no source file was attached for this turn.'
}

Active Source Title: "${session.title}"
Source Type: ${session.sourceType}
${limitations.length > 0 ? `Known Limitations:\n- ${limitations.join('\n- ')}\n` : ''}
${useSourceContext ? `Active Source Content:\n${sourceDigest}` : 'Active Source Content:\n[No source attachment included for this message.]'}

Session Conversation History:
${historyText}

Student Question:
${cleanContent}

Rules:
- Stay strictly within the active source above when attached; never mix in unrelated topics, other sessions, or invent unavailable source content.
- If the active source lacks enough detail to fully answer (or if no source is attached), state that clearly in "groundingNote" and explain honestly.

Return ONE valid JSON object:
{
  "answer": "Clear, helpful educational response",
  "groundingNote": "Brief note describing how this answer relates to the source or any missing context"
}`;

    const { data: rawAiData, modelUsed } = await requestGeminiJson({
      prompt,
      temperature: 0.25,
      userId,
      aiClientOverride,
    });

    const answer = typeof rawAiData?.answer === 'string' ? rawAiData.answer.trim() : '';
    if (!answer) {
      throw new AppError('AI returned an empty answer. Please retry.', 502, 'AI_EMPTY_RESPONSE');
    }

    const now = new Date();
    const userMsg = {
      messageId: crypto.randomUUID(),
      role: 'user',
      content: cleanContent,
      groundingNote: '',
      modelUsed: '',
      createdAt: now,
    };
    const assistantMsg = {
      messageId: crypto.randomUUID(),
      role: 'assistant',
      content: answer.slice(0, 8000),
      groundingNote:
        typeof rawAiData?.groundingNote === 'string'
          ? rawAiData.groundingNote.trim().slice(0, 400)
          : '',
      modelUsed,
      createdAt: new Date(now.getTime() + 1),
    };

    session.activeMode = 'followup_chat';
    session.messages.push(userMsg, assistantMsg);
    session.lastAccessedAt = assistantMsg.createdAt;
    await session.save();

    return {
      session: session.toJSON(),
      userMessage: userMsg,
      assistantMessage: assistantMsg,
    };
  } finally {
    activeChatLocks.delete(lockKey);
  }
}

export async function resetStudioFollowupChat(userId, sessionId) {
  const session = await getOwnedStudioSession(userId, sessionId);
  session.messages = [];
  session.lastAccessedAt = new Date();
  await session.save();
  return session.toJSON();
}

export async function deleteOwnedStudioSession(userId, sessionId) {
  const session = await getOwnedStudioSession(userId, sessionId);
  await StudioSession.deleteOne({ _id: session._id, userId });
  return { deletedId: String(session._id) };
}
