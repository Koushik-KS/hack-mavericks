import mongoose from 'mongoose';
import Insight from '../models/Insight.js';
import ActivityLog from '../models/ActivityLog.js';
import { AppError } from '../utils/AppError.js';
import { requestGeminiJson } from './aiService.js';
import {
  buildStructuredLearningContext,
  validateAndLoadSelectedDocuments,
  validateSourceReferences,
} from './documentContextService.js';

const activeInsightJobs = new Set();

export const INSIGHT_CATEGORY_KEYS = [
  'coreTakeaways',
  'importantConcepts',
  'keyFactsAndFindings',
  'conceptConnections',
  'practicalApplications',
  'pointsToRemember',
  'examAndResearchPoints',
];

function sanitizeInsightCategory(rawItems, categoryKey, docsById) {
  if (!Array.isArray(rawItems)) return [];
  const clean = [];

  for (let i = 0; i < rawItems.length && clean.length < 12; i += 1) {
    const item = rawItems[i];
    if (!item || typeof item !== 'object') continue;

    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const detail = typeof item.detail === 'string' ? item.detail.trim() : '';
    if (!title || !detail) continue;

    const sourceReferences = validateSourceReferences(item.sourceReferences, docsById);
    const hasAnyPageNumbers = sourceReferences.some(
      (ref) => Array.isArray(ref.pageNumbers) && ref.pageNumbers.length > 0
    );

    const grounding = item.grounding === 'ai_synthesized' ? 'ai_synthesized' : 'source_supported';
    const pagePrecisionNote = !hasAnyPageNumbers
      ? 'Exact page reference not available in source extraction for this point.'
      : '';

    clean.push({
      itemId: `${categoryKey}_${clean.length + 1}`,
      title: title.slice(0, 160),
      detail: detail.slice(0, 1400),
      supportingEvidence:
        typeof item.supportingEvidence === 'string'
          ? item.supportingEvidence.trim().slice(0, 500)
          : '',
      grounding,
      pagePrecisionNote,
      sourceReferences,
    });
  }

  return clean;
}

export function validateInsightPayload(rawData, docsById, modelUsed, extraWarnings = []) {
  if (!rawData || typeof rawData !== 'object') {
    throw new AppError('AI returned invalid insights structure.', 502, 'AI_INVALID_SCHEMA');
  }

  const rawCategories =
    rawData.categories && typeof rawData.categories === 'object' ? rawData.categories : rawData;

  const categories = {};
  let activeCategoriesCount = 0;
  let totalInsightsCount = 0;

  for (const key of INSIGHT_CATEGORY_KEYS) {
    const validatedList = sanitizeInsightCategory(rawCategories[key], key, docsById);
    categories[key] = validatedList;
    if (validatedList.length > 0) {
      activeCategoriesCount += 1;
      totalInsightsCount += validatedList.length;
    }
  }

  if (totalInsightsCount === 0) {
    throw new AppError(
      'AI could not extract enough source-supported insights from the selected documents. Please retry.',
      502,
      'AI_INCOMPLETE_OUTPUT'
    );
  }

  const aiWarnings = Array.isArray(rawData.warnings)
    ? rawData.warnings.filter((w) => typeof w === 'string' && w.trim()).map((w) => w.trim())
    : [];

  return {
    title: typeof rawData.title === 'string' ? rawData.title.trim().slice(0, 200) : '',
    categories,
    summary: {
      overviewNote:
        typeof rawData.overviewNote === 'string'
          ? rawData.overviewNote.trim().slice(0, 800)
          : '',
      activeCategoriesCount,
      totalInsightsCount,
      unsupportedCategoriesNote:
        typeof rawData.unsupportedCategoriesNote === 'string'
          ? rawData.unsupportedCategoriesNote.trim().slice(0, 500)
          : '',
    },
    generationMeta: {
      modelUsed,
      aiGenerated: true,
      warnings: [...new Set([...extraWarnings, ...aiWarnings])],
      generatedAt: new Date(),
    },
  };
}

function buildInsightsPrompt(documents, contextText) {
  const docList = documents
    .map((d) => `- documentId="${String(d._id)}", title="${d.title}", pages=${d.pageCount || 1}`)
    .join('\n');

  return `You are KNOWORA's Research & Key Insights Analyst.
Extract high-signal, strictly source-grounded insights from the selected documents below.

Selected Documents:
${docList}

Categories (generate ONLY categories genuinely supported by the source material; return [] for any unsupported category rather than inventing filler):
1. "coreTakeaways": High-level central theses and essential conclusions.
2. "importantConcepts": Fundamental definitions, models, laws, or frameworks.
3. "keyFactsAndFindings": Concrete facts, equations, empirical findings, or claims stated in the text.
4. "conceptConnections": How ideas, principles, or topics connect across sections or documents.
5. "practicalApplications": Real-world or applied uses ONLY if present/supported in the documents.
6. "pointsToRemember": Critical caveats, edge cases, constraints, or high-yield retention points.
7. "examAndResearchPoints": High-value exam or research questions/implications supported by the material.

Strict Citation Rules:
- Every insight item MUST include accurate "sourceReferences" using exact "documentId" values from Selected Documents and ONLY valid integer "pageNumbers" present in the provided text.
- If a precise page number cannot be determined for a synthesis point, return "pageNumbers": [] rather than guessing a page number.
- NEVER invent facts, citations, or unsupported categories.
- Use "grounding": "source_supported" for direct facts/explanations from the text, and "ai_synthesized" when synthesizing connections or exam/research implications across sections.

Source Material:
${contextText}

Return ONE valid JSON object matching this schema:
{
  "title": "Concise title for these key insights",
  "overviewNote": "1-2 sentence synthesis of what the selected document(s) establish",
  "unsupportedCategoriesNote": "Brief note if any category was omitted because the source does not cover it, or empty string",
  "categories": {
    "coreTakeaways": [
      {
        "title": "Headline",
        "detail": "Clear grounded explanation",
        "supportingEvidence": "Short direct phrase or concept from source",
        "grounding": "source_supported",
        "sourceReferences": [{ "documentId": "<exact documentId>", "pageNumbers": [1] }]
      }
    ],
    "importantConcepts": [],
    "keyFactsAndFindings": [],
    "conceptConnections": [],
    "practicalApplications": [],
    "pointsToRemember": [],
    "examAndResearchPoints": []
  },
  "warnings": []
}`;
}

async function generateInsightPayload(userId, loadedContext, customTitle, aiClientOverride) {
  const { documents, docsById, contentsByDocId, documentSnapshots, contextSignature } = loadedContext;
  const { contextText, warnings } = buildStructuredLearningContext(documents, contentsByDocId);

  const prompt = buildInsightsPrompt(documents, contextText);
  const { data: rawAiData, modelUsed } = await requestGeminiJson({
    prompt,
    temperature: 0.2,
    userId,
    aiClientOverride,
  });

  const validated = validateInsightPayload(rawAiData, docsById, modelUsed, warnings);
  const defaultTitle =
    documents.length === 1
      ? `${documents[0].title} — Key Insights`
      : `${documents[0].title} + ${documents.length - 1} more — Key Insights`;

  return {
    userId,
    title: (typeof customTitle === 'string' && customTitle.trim()) || validated.title || defaultTitle,
    documentIds: documents.map((d) => d._id),
    documentSnapshots,
    contextSignature,
    categories: validated.categories,
    summary: validated.summary,
    generationMeta: validated.generationMeta,
  };
}

export async function generateOrFetchInsights(
  userId,
  { documentIds, title = '', forceRegenerate = false } = {},
  aiClientOverride = null
) {
  const loadedContext = await validateAndLoadSelectedDocuments(userId, documentIds);

  if (!forceRegenerate) {
    const existing = await Insight.findOne({
      userId,
      contextSignature: loadedContext.contextSignature,
    }).sort({ updatedAt: -1 });

    if (existing) {
      return {
        insight: existing.toJSON(),
        cached: true,
        duplicatePrevented: true,
      };
    }
  }

  const jobKey = `${String(userId)}:${loadedContext.contextSignature}`;
  if (activeInsightJobs.has(jobKey)) {
    throw new AppError(
      'Insights for these documents are already being generated. Please wait.',
      409,
      'INSIGHTS_GENERATION_IN_PROGRESS'
    );
  }

  activeInsightJobs.add(jobKey);
  try {
    const payload = await generateInsightPayload(userId, loadedContext, title, aiClientOverride);
    const created = await Insight.create(payload);

    await ActivityLog.create({
      userId,
      type: 'insight_generated',
      documentId: loadedContext.documents[0]._id,
      resourceId: created._id,
      resourceType: 'insight',
      documentTitle: created.title,
      message: `Generated ${created.summary.totalInsightsCount} key insights across ${created.summary.activeCategoriesCount} categories for "${created.title}".`,
    }).catch(() => {});

    return {
      insight: created.toJSON(),
      cached: false,
      duplicatePrevented: false,
    };
  } finally {
    activeInsightJobs.delete(jobKey);
  }
}

export async function listUserInsights(userId) {
  const insights = await Insight.find({ userId })
    .select('-categories')
    .sort({ updatedAt: -1 })
    .limit(50);

  return insights.map((item) => item.toJSON());
}

export async function getOwnedInsight(userId, insightId) {
  if (!mongoose.isValidObjectId(insightId)) {
    throw new AppError('Invalid insight session identifier.', 400, 'INVALID_INSIGHT_ID');
  }
  const insight = await Insight.findOne({ _id: insightId, userId });
  if (!insight) {
    throw new AppError('Saved key insights session not found.', 404, 'INSIGHT_NOT_FOUND');
  }
  return insight;
}

export async function regenerateOwnedInsight(userId, insightId, aiClientOverride = null) {
  const existing = await getOwnedInsight(userId, insightId);
  const lockKey = String(existing._id);

  if (activeInsightJobs.has(lockKey)) {
    throw new AppError(
      'This insights session is already being regenerated.',
      409,
      'INSIGHTS_REGENERATION_IN_PROGRESS'
    );
  }

  activeInsightJobs.add(lockKey);
  try {
    const loadedContext = await validateAndLoadSelectedDocuments(userId, existing.documentIds);
    const regenerated = await generateInsightPayload(
      userId,
      loadedContext,
      existing.title,
      aiClientOverride
    );

    existing.documentSnapshots = regenerated.documentSnapshots;
    existing.contextSignature = regenerated.contextSignature;
    existing.categories = regenerated.categories;
    existing.summary = regenerated.summary;
    existing.generationMeta = regenerated.generationMeta;
    await existing.save();

    return existing.toJSON();
  } finally {
    activeInsightJobs.delete(lockKey);
  }
}

export async function deleteOwnedInsight(userId, insightId) {
  const existing = await getOwnedInsight(userId, insightId);
  await Promise.all([
    Insight.deleteOne({ _id: existing._id, userId }),
    ActivityLog.deleteMany({ resourceId: existing._id, resourceType: 'insight', userId }),
  ]);
  return { deletedId: String(existing._id) };
}
