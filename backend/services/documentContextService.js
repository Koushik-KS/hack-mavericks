import mongoose from 'mongoose';
import Document from '../models/Document.js';
import DocumentContent from '../models/DocumentContent.js';
import { AppError } from '../utils/AppError.js';

const MAX_SELECTED_DOCUMENTS = 10;
const DEFAULT_CONTEXT_CHAR_BUDGET = 120000;

/**
 * Validates selected document IDs for ownership and completed analysis readiness.
 * Never selects documents implicitly on behalf of the user.
 */
export async function validateAndLoadSelectedDocuments(userId, rawDocumentIds) {
  if (!Array.isArray(rawDocumentIds) || rawDocumentIds.length === 0) {
    throw new AppError(
      'Please select at least one analyzed document first.',
      400,
      'NO_DOCUMENTS_SELECTED'
    );
  }

  const normalizedIds = [];
  const seen = new Set();

  for (const id of rawDocumentIds) {
    const idStr = typeof id === 'string' ? id.trim() : String(id || '').trim();
    if (!mongoose.isValidObjectId(idStr)) {
      throw new AppError(`Invalid document identifier: "${idStr}".`, 400, 'INVALID_DOCUMENT_ID');
    }
    if (!seen.has(idStr)) {
      seen.add(idStr);
      normalizedIds.push(idStr);
    }
  }

  if (normalizedIds.length > MAX_SELECTED_DOCUMENTS) {
    throw new AppError(
      `You can select at most ${MAX_SELECTED_DOCUMENTS} documents at once.`,
      400,
      'TOO_MANY_DOCUMENTS_SELECTED'
    );
  }

  const docs = await Document.find({
    _id: { $in: normalizedIds },
    userId,
  });

  if (docs.length !== normalizedIds.length) {
    throw new AppError(
      'One or more selected documents could not be found or are not accessible.',
      404,
      'DOCUMENT_NOT_FOUND'
    );
  }

  const docsById = new Map(docs.map((d) => [String(d._id), d]));
  const orderedDocs = normalizedIds.map((id) => docsById.get(id));

  for (const doc of orderedDocs) {
    if (doc.status !== 'completed') {
      throw new AppError(
        `Document "${doc.title}" is currently "${doc.status}". Only completed documents can be used.`,
        400,
        'DOCUMENT_NOT_READY'
      );
    }
    if (!doc.extractionMeta?.hasExtractableText) {
      throw new AppError(
        `Document "${doc.title}" does not have usable extracted text.`,
        400,
        'DOCUMENT_MISSING_TEXT'
      );
    }
  }

  const contents = await DocumentContent.find({
    documentId: { $in: orderedDocs.map((d) => d._id) },
    userId,
  }).lean();

  const contentsByDocId = new Map(contents.map((c) => [String(c.documentId), c]));

  for (const doc of orderedDocs) {
    const content = contentsByDocId.get(String(doc._id));
    if (!content || !Array.isArray(content.pages) || content.pages.length === 0) {
      throw new AppError(
        `Extracted page text for "${doc.title}" is unavailable. Try reanalyzing the document.`,
        400,
        'DOCUMENT_CONTENT_MISSING'
      );
    }
  }

  const sortedSnapshots = [...orderedDocs]
    .sort((a, b) => String(a._id).localeCompare(String(b._id)))
    .map((doc) => ({
      documentId: doc._id,
      title: doc.title,
      originalFilename: doc.originalFilename,
      pageCount: doc.pageCount || 1,
      documentUpdatedAt: doc.analyzedAt || doc.updatedAt,
    }));

  const contextSignature = sortedSnapshots
    .map((snap) => `${String(snap.documentId)}:${new Date(snap.documentUpdatedAt || 0).getTime()}`)
    .join('|');

  return {
    documents: orderedDocs,
    docsById,
    contentsByDocId,
    documentSnapshots: orderedDocs.map((doc) => ({
      documentId: doc._id,
      title: doc.title,
      originalFilename: doc.originalFilename,
      pageCount: doc.pageCount || 1,
      documentUpdatedAt: doc.analyzedAt || doc.updatedAt,
    })),
    contextSignature,
  };
}

/**
 * Builds structured page-tagged source context for Knowledge Map and Learning Path generation.
 */
export function buildStructuredLearningContext(
  documents,
  contentsByDocId,
  charBudget = DEFAULT_CONTEXT_CHAR_BUDGET
) {
  const perDocBudget = Math.max(8000, Math.floor(charBudget / Math.max(1, documents.length)));
  const warnings = [];
  const blocks = [];

  for (const doc of documents) {
    const docId = String(doc._id);
    const content = contentsByDocId.get(docId);
    const analysis = doc.analysis || {};

    const analysisHeader = [
      `=== DOCUMENT START ===`,
      `documentId: ${docId}`,
      `documentTitle: ${doc.title}`,
      `originalFilename: ${doc.originalFilename}`,
      `totalPages: ${doc.pageCount || content?.pages?.length || 1}`,
      analysis.overview ? `overview: ${analysis.overview}` : '',
      analysis.summary ? `summary: ${analysis.summary}` : '',
      Array.isArray(analysis.keyConcepts) && analysis.keyConcepts.length > 0
        ? `analyzedConcepts:\n${analysis.keyConcepts
            .slice(0, 20)
            .map(
              (c) =>
                `- ${c.name}: ${c.definition} (pages: ${(c.sourcePages || []).join(', ') || 'unspecified'})`
            )
            .join('\n')}`
        : '',
      Array.isArray(analysis.topics) && analysis.topics.length > 0
        ? `analyzedTopics:\n${analysis.topics
            .slice(0, 15)
            .map(
              (t) =>
                `- ${t.name}: ${(t.subtopics || []).join(', ')} (pages: ${(t.sourcePages || []).join(', ') || 'unspecified'})`
            )
            .join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    let usedChars = analysisHeader.length;
    const pageLines = [];
    let truncated = false;

    for (const page of content?.pages || []) {
      const pageBlock = `[DocumentID=${docId} | DocumentTitle="${doc.title}" | Page ${page.pageNumber}]\n${(page.text || '').trim()}`;
      if (usedChars + pageBlock.length + 2 > perDocBudget) {
        if (pageLines.length === 0) {
          pageLines.push(pageBlock.slice(0, Math.max(2000, perDocBudget - usedChars - 50)));
        }
        truncated = true;
        break;
      }
      pageLines.push(pageBlock);
      usedChars += pageBlock.length + 2;
    }

    if (truncated) {
      warnings.push(
        `Context for "${doc.title}" included its full Phase 2 analysis plus the highest-priority pages within context limits.`
      );
    }

    blocks.push(`${analysisHeader}\n\nExtracted Pages:\n${pageLines.join('\n\n')}\n=== DOCUMENT END ===`);
  }

  return {
    contextText: blocks.join('\n\n'),
    warnings,
  };
}

/**
 * Retrieves top relevant pages across selected documents for grounded AI Chat turns.
 */
export function retrieveRelevantChatContext(
  documents,
  contentsByDocId,
  query,
  charBudget = 90000
) {
  const tokens = String(query || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const perDocBudget = Math.max(6000, Math.floor(charBudget / Math.max(1, documents.length)));
  const docBlocks = [];

  for (const doc of documents) {
    const docId = String(doc._id);
    const content = contentsByDocId.get(docId);
    const pages = content?.pages || [];
    const analysis = doc.analysis || {};

    const metaSection = [
      `=== DOCUMENT: "${doc.title}" (documentId: ${docId}, pages: ${doc.pageCount || pages.length}) ===`,
      analysis.summary ? `Summary: ${analysis.summary}` : '',
      Array.isArray(analysis.keyConcepts) && analysis.keyConcepts.length > 0
        ? `Key Concepts: ${analysis.keyConcepts
            .slice(0, 15)
            .map((c) => `${c.name} (p.${(c.sourcePages || []).join(',')})`)
            .join('; ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const scoredPages = pages.map((p, idx) => {
      const lower = (p.text || '').toLowerCase();
      let score = 0;
      for (const token of tokens) {
        if (lower.includes(token)) {
          score += 3;
        }
      }
      // Small positional boost for early overview pages when query is general
      if (idx < 2) score += 0.5;
      return { page: p, score };
    });

    scoredPages.sort((a, b) => b.score - a.score || a.page.pageNumber - b.page.pageNumber);

    const selectedPages = [];
    let used = metaSection.length;
    for (const entry of scoredPages) {
      const block = `[DocumentID=${docId} | DocumentTitle="${doc.title}" | Page ${entry.page.pageNumber}]\n${(entry.page.text || '').trim()}`;
      if (used + block.length + 2 > perDocBudget && selectedPages.length > 0) {
        continue;
      }
      selectedPages.push({ pageNumber: entry.page.pageNumber, block });
      used += block.length + 2;
      if (used >= perDocBudget) break;
    }

    selectedPages.sort((a, b) => a.pageNumber - b.pageNumber);
    docBlocks.push(`${metaSection}\n\nRelevant Source Pages:\n${selectedPages.map((p) => p.block).join('\n\n')}`);
  }

  return docBlocks.join('\n\n');
}

/**
 * Validates AI-returned source references against actual selected documents and valid page ranges.
 */
export function validateSourceReferences(rawRefs, docsById) {
  if (!Array.isArray(rawRefs)) return [];

  const mergedByDoc = new Map();

  for (const ref of rawRefs) {
    if (!ref || typeof ref !== 'object') continue;
    const rawId = String(ref.documentId || ref.docId || '').trim();
    const doc = docsById.get(rawId);
    if (!doc) continue;

    const maxPage = Math.max(1, doc.pageCount || 1);
    const rawPages = Array.isArray(ref.pageNumbers)
      ? ref.pageNumbers
      : Array.isArray(ref.sourcePages)
        ? ref.sourcePages
        : [];

    const validPages = rawPages
      .map((n) => Number(n))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= maxPage);

    const existing = mergedByDoc.get(rawId) || new Set();
    for (const p of validPages) {
      existing.add(p);
    }
    mergedByDoc.set(rawId, existing);
  }

  const output = [];
  for (const [docId, pageSet] of mergedByDoc.entries()) {
    const doc = docsById.get(docId);
    output.push({
      documentId: doc._id,
      documentTitle: doc.title,
      pageNumbers: [...pageSet].sort((a, b) => a - b),
    });
  }

  return output;
}
