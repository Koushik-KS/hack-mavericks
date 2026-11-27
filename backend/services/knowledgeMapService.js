import mongoose from 'mongoose';
import KnowledgeMap from '../models/KnowledgeMap.js';
import ActivityLog from '../models/ActivityLog.js';
import { AppError } from '../utils/AppError.js';
import { requestGeminiJson } from './aiService.js';
import {
  buildStructuredLearningContext,
  validateAndLoadSelectedDocuments,
  validateSourceReferences,
} from './documentContextService.js';

const activeMapJobs = new Set();
const VALID_DIFFICULTIES = new Set(['Foundation', 'Intermediate', 'Advanced', 'Unspecified']);

function normalizeDifficulty(value) {
  if (typeof value !== 'string') return 'Unspecified';
  const trimmed = value.trim();
  const match = [...VALID_DIFFICULTIES].find((d) => d.toLowerCase() === trimmed.toLowerCase());
  return match || 'Unspecified';
}

export function validateKnowledgeMapPayload(rawData, docsById, modelUsed, extraWarnings = []) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError('AI returned invalid knowledge map structure.', 502, 'AI_INVALID_SCHEMA');
  }

  const rawNodes = Array.isArray(rawData.nodes) ? rawData.nodes : [];
  const rawEdges = Array.isArray(rawData.edges) ? rawData.edges : [];

  const nodes = [];
  const nodeIdSet = new Set();

  for (let i = 0; i < rawNodes.length && nodes.length < 36; i += 1) {
    const item = rawNodes[i];
    if (!item || typeof item !== 'object') continue;

    const label = typeof item.label === 'string' ? item.label.trim() : '';
    if (!label) continue;

    let nodeId =
      typeof item.nodeId === 'string' && item.nodeId.trim()
        ? item.nodeId.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
        : `node_${i + 1}`;

    if (nodeIdSet.has(nodeId)) {
      nodeId = `${nodeId}_${i + 1}`;
    }
    nodeIdSet.add(nodeId);

    const sourceReferences = validateSourceReferences(item.sourceReferences, docsById);
    const sourceDocumentIds = sourceReferences.map((ref) => String(ref.documentId));

    const evidenceSnippets = Array.isArray(item.evidenceSnippets)
      ? item.evidenceSnippets
          .map((snip) => {
            if (!snip || typeof snip !== 'object') return null;
            const doc = docsById.get(String(snip.documentId || '').trim());
            const pageNum = Number(snip.pageNumber);
            const quote = typeof snip.quote === 'string' ? snip.quote.trim() : '';
            if (!doc || !quote || !Number.isInteger(pageNum) || pageNum < 1 || pageNum > (doc.pageCount || 1)) {
              return null;
            }
            return {
              documentId: doc._id,
              documentTitle: doc.title,
              pageNumber: pageNum,
              quote: quote.slice(0, 500),
            };
          })
          .filter(Boolean)
          .slice(0, 4)
      : [];

    nodes.push({
      nodeId,
      label: label.slice(0, 120),
      shortDescription:
        typeof item.shortDescription === 'string' ? item.shortDescription.trim().slice(0, 260) : '',
      explanation:
        typeof item.explanation === 'string' ? item.explanation.trim().slice(0, 1600) : '',
      category:
        typeof item.category === 'string' && item.category.trim()
          ? item.category.trim().slice(0, 60)
          : 'Concept',
      importance:
        typeof item.importance === 'string' ? item.importance.trim().slice(0, 600) : '',
      difficulty: normalizeDifficulty(item.difficulty),
      sourceDocumentIds,
      sourceReferences,
      evidenceSnippets,
    });
  }

  if (nodes.length === 0) {
    throw new AppError(
      'AI could not extract enough concepts to build a knowledge map. Please retry.',
      502,
      'AI_INCOMPLETE_OUTPUT'
    );
  }

  const edges = [];
  const edgeKeys = new Set();

  for (let i = 0; i < rawEdges.length && edges.length < 60; i += 1) {
    const item = rawEdges[i];
    if (!item || typeof item !== 'object') continue;

    const source = typeof item.source === 'string' ? item.source.trim().replace(/[^a-zA-Z0-9_-]/g, '_') : '';
    const target = typeof item.target === 'string' ? item.target.trim().replace(/[^a-zA-Z0-9_-]/g, '_') : '';

    if (!source || !target || source === target) continue;
    if (!nodeIdSet.has(source) || !nodeIdSet.has(target)) continue;

    const relationshipType =
      typeof item.relationshipType === 'string' && item.relationshipType.trim()
        ? item.relationshipType.trim().slice(0, 50)
        : 'Related to';

    const dedupKey = `${source}->${target}:${relationshipType.toLowerCase()}`;
    if (edgeKeys.has(dedupKey)) continue;
    edgeKeys.add(dedupKey);

    const grounding = item.grounding === 'ai_inferred' ? 'ai_inferred' : 'source_supported';

    edges.push({
      edgeId: `edge_${edges.length + 1}`,
      source,
      target,
      relationshipType,
      label:
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, 60)
          : relationshipType,
      explanation:
        typeof item.explanation === 'string' ? item.explanation.trim().slice(0, 500) : '',
      grounding,
      sourceReferences: validateSourceReferences(item.sourceReferences, docsById),
    });
  }

  const aiWarnings = Array.isArray(rawData.warnings)
    ? rawData.warnings.filter((w) => typeof w === 'string' && w.trim()).map((w) => w.trim())
    : [];

  return {
    title: typeof rawData.title === 'string' && rawData.title.trim() ? rawData.title.trim().slice(0, 200) : '',
    nodes,
    edges,
    generationMeta: {
      modelUsed,
      aiGenerated: true,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      warnings: [...new Set([...extraWarnings, ...aiWarnings])],
      generatedAt: new Date(),
    },
  };
}

function buildKnowledgeMapPrompt(documents, contextText) {
  const docList = documents
    .map((d) => `- documentId="${String(d._id)}", title="${d.title}", pages=${d.pageCount || 1}`)
    .join('\n');

  return `You are KNOWORA's Knowledge Map Architect.
Build a clear, educational, non-redundant concept graph strictly grounded in the selected documents below.

Selected Documents:
${docList}

Rules:
1. Extract 8 to 20 meaningful, distinct concepts (nodes). Group overlapping terms rather than creating duplicates.
2. Build logical, meaningful directed relationships (edges) using relationship types such as: "Prerequisite", "Depends on", "Part of", "Related to", "Causes", "Application of", "Contrast with".
3. Every edge's "source" and "target" MUST match an exact "nodeId" from your "nodes" array. No self-loops or dangling IDs.
4. Preserve exact "documentId" values from the Selected Documents list and valid integer "pageNumbers" within each document's page range.
5. Set edge "grounding" to "source_supported" ONLY when the connection is explicitly stated in the text; set "grounding" to "ai_inferred" when the pedagogical link is inferred by you.
6. Include concise supporting "evidenceSnippets" (short verbatim or closely grounded quotes) when directly supported.
7. Do NOT invent facts or citations outside the provided text.

Source Material:
${contextText}

Return ONE valid JSON object matching this schema:
{
  "title": "Concise title for this knowledge map",
  "nodes": [
    {
      "nodeId": "concept_slug_1",
      "label": "Concept Name",
      "shortDescription": "1-sentence summary",
      "explanation": "Clear educational explanation grounded in the document",
      "category": "Core Concept | Mechanism | Principle | Method | Application | Definition",
      "importance": "Why this concept matters in the material",
      "difficulty": "Foundation | Intermediate | Advanced",
      "sourceReferences": [
        { "documentId": "<exact documentId>", "pageNumbers": [1, 2] }
      ],
      "evidenceSnippets": [
        { "documentId": "<exact documentId>", "pageNumber": 1, "quote": "Short supporting excerpt" }
      ]
    }
  ],
  "edges": [
    {
      "source": "concept_slug_1",
      "target": "concept_slug_2",
      "relationshipType": "Prerequisite | Depends on | Part of | Related to | Causes | Application of | Contrast with",
      "label": "Short edge label",
      "explanation": "Why these two concepts are connected",
      "grounding": "source_supported | ai_inferred",
      "sourceReferences": [
        { "documentId": "<exact documentId>", "pageNumbers": [1] }
      ]
    }
  ],
  "warnings": []
}`;
}

async function generateMapFromDocuments(userId, loadedContext, customTitle, aiClientOverride) {
  const { documents, docsById, contentsByDocId, documentSnapshots, contextSignature } = loadedContext;
  const { contextText, warnings } = buildStructuredLearningContext(documents, contentsByDocId);

  const prompt = buildKnowledgeMapPrompt(documents, contextText);
  const { data: rawAiData, modelUsed } = await requestGeminiJson({
    prompt,
    temperature: 0.2,
    userId,
    aiClientOverride,
  });

  const validated = validateKnowledgeMapPayload(rawAiData, docsById, modelUsed, warnings);
  const defaultTitle =
    documents.length === 1
      ? `${documents[0].title} — Knowledge Map`
      : `${documents[0].title} + ${documents.length - 1} more — Knowledge Map`;

  return {
    title: (typeof customTitle === 'string' && customTitle.trim()) || validated.title || defaultTitle,
    documentIds: documents.map((d) => d._id),
    documentSnapshots,
    contextSignature,
    nodes: validated.nodes,
    edges: validated.edges,
    generationMeta: validated.generationMeta,
    userId,
  };
}

export async function createOrFetchKnowledgeMap(
  userId,
  { documentIds, title = '', forceRegenerate = false },
  aiClientOverride = null
) {
  const loadedContext = await validateAndLoadSelectedDocuments(userId, documentIds);

  if (!forceRegenerate) {
    const cached = await KnowledgeMap.findOne({
      userId,
      contextSignature: loadedContext.contextSignature,
    }).sort({ updatedAt: -1 });

    if (cached) {
      return {
        knowledgeMap: cached.toJSON(),
        cached: true,
      };
    }
  }

  const payload = await generateMapFromDocuments(userId, loadedContext, title, aiClientOverride);
  const created = await KnowledgeMap.create(payload);

  await ActivityLog.create({
    userId,
    type: 'knowledge_map_generated',
    documentId: loadedContext.documents[0]._id,
    resourceId: created._id,
    resourceType: 'knowledge_map',
    documentTitle: created.title,
    message: `Generated knowledge map "${created.title}" (${created.nodes.length} concepts, ${created.edges.length} links).`,
  }).catch(() => {});

  return {
    knowledgeMap: created.toJSON(),
    cached: false,
  };
}

export async function listUserKnowledgeMaps(userId) {
  const maps = await KnowledgeMap.find({ userId })
    .select('-nodes -edges')
    .sort({ updatedAt: -1 })
    .limit(50);

  return maps.map((m) => m.toJSON());
}

export async function getOwnedKnowledgeMap(userId, mapId) {
  if (!mongoose.isValidObjectId(mapId)) {
    throw new AppError('Invalid knowledge map identifier.', 400, 'INVALID_MAP_ID');
  }
  const map = await KnowledgeMap.findOne({ _id: mapId, userId });
  if (!map) {
    throw new AppError('Knowledge map not found.', 404, 'KNOWLEDGE_MAP_NOT_FOUND');
  }
  return map;
}

export async function regenerateOwnedKnowledgeMap(userId, mapId, aiClientOverride = null) {
  const existing = await getOwnedKnowledgeMap(userId, mapId);
  const key = String(existing._id);

  if (activeMapJobs.has(key)) {
    throw new AppError(
      'This knowledge map is already being regenerated.',
      409,
      'MAP_REGENERATION_IN_PROGRESS'
    );
  }

  activeMapJobs.add(key);
  try {
    const loadedContext = await validateAndLoadSelectedDocuments(userId, existing.documentIds);
    const regenerated = await generateMapFromDocuments(
      userId,
      loadedContext,
      existing.title,
      aiClientOverride
    );

    existing.documentSnapshots = regenerated.documentSnapshots;
    existing.contextSignature = regenerated.contextSignature;
    existing.nodes = regenerated.nodes;
    existing.edges = regenerated.edges;
    existing.generationMeta = regenerated.generationMeta;
    await existing.save();

    return existing.toJSON();
  } finally {
    activeMapJobs.delete(key);
  }
}

export async function deleteOwnedKnowledgeMap(userId, mapId) {
  const map = await getOwnedKnowledgeMap(userId, mapId);
  await Promise.all([
    KnowledgeMap.deleteOne({ _id: map._id, userId }),
    ActivityLog.deleteMany({ resourceId: map._id, resourceType: 'knowledge_map', userId }),
  ]);
  return { deletedId: String(map._id) };
}
