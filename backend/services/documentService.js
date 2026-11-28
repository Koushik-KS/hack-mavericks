import mongoose from 'mongoose';
import Document from '../models/Document.js';
import DocumentContent from '../models/DocumentContent.js';
import ActivityLog from '../models/ActivityLog.js';
import { getEnv } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import {
  deriveDocumentTitle,
  sanitizeDisplayFilename,
} from '../middleware/uploadMiddleware.js';
import {
  buildDocumentStorageKey,
  cleanupTempFile,
  deleteStoredPdf,
  getStoredPdfStreamInfo,
  hasPdfMagicBytes,
  moveTempFileToStorage,
  readStoredPdfBuffer,
} from './storageService.js';
import { extractPdfContent } from './pdfExtractionService.js';
import { analyzeDocumentWithGemini } from './aiService.js';

const MAX_CONCURRENT_JOBS = 2;
const activeJobs = new Set();
const pendingQueue = [];
let runningCount = 0;

function enqueueDocumentJob(documentId, runner) {
  const idStr = String(documentId);
  if (activeJobs.has(idStr)) {
    return false;
  }

  activeJobs.add(idStr);
  pendingQueue.push({ idStr, runner });
  drainQueue();
  return true;
}

function drainQueue() {
  while (runningCount < MAX_CONCURRENT_JOBS && pendingQueue.length > 0) {
    const job = pendingQueue.shift();
    runningCount += 1;

    Promise.resolve()
      .then(() => job.runner())
      .catch((err) => {
        console.error(`[Pipeline] Unhandled job error for ${job.idStr}:`, err.message);
      })
      .finally(() => {
        runningCount -= 1;
        activeJobs.delete(job.idStr);
        drainQueue();
      });
  }
}

async function recordActivity({ userId, type, documentId, documentTitle, message }) {
  try {
    await ActivityLog.create({
      userId,
      type,
      documentId,
      documentTitle,
      message,
    });
  } catch (error) {
    console.warn('[ActivityLog] Failed to record activity:', error.message);
  }
}

export async function recoverInterruptedDocuments() {
  const result = await Document.updateMany(
    { status: { $in: ['uploaded', 'extracting', 'analyzing'] } },
    {
      $set: {
        status: 'failed',
        error: {
          code: 'PROCESSING_INTERRUPTED',
          message: 'Processing was interrupted by a server restart. Click Reanalyze to retry.',
          stage: 'interrupted',
        },
      },
    }
  );
  if (result.modifiedCount > 0) {
    console.log(`[Pipeline] Recovered ${result.modifiedCount} interrupted document job(s).`);
  }
}

export async function processDocumentPipeline(documentId, aiClientOverride = null) {
  const doc = await Document.findById(documentId).select('+storageKey');
  if (!doc) {
    return null;
  }

  let currentStage = 'extracting';
  try {
    // Stage 1: Extract text page-by-page (or reuse existing extracted pages on retry if already extracted)
    doc.status = 'extracting';
    doc.error = { code: '', message: '', stage: '' };
    await doc.save();

    const buffer = await readStoredPdfBuffer(doc.storageKey);
    const extraction = await extractPdfContent(buffer);

    doc.pageCount = extraction.pageCount;
    doc.extractionMeta = {
      method: 'pdfjs',
      hasExtractableText: true,
      isPartial: extraction.isPartial,
      extractedPagesCount: extraction.extractedPagesCount,
      extractedCharCount: extraction.totalCharacters,
      directOutlineCount: extraction.directOutline.length,
      warnings: extraction.warnings,
    };

    await DocumentContent.findOneAndUpdate(
      { documentId: doc._id, userId: doc.userId },
      {
        documentId: doc._id,
        userId: doc.userId,
        pages: extraction.pages,
        totalCharacters: extraction.totalCharacters,
      },
      { upsert: true, new: true }
    );

    // Stage 2: Analyze with Gemini AI
    currentStage = 'analyzing';
    doc.status = 'analyzing';
    await doc.save();

    const analysisResult = await analyzeDocumentWithGemini(
      {
        filename: doc.originalFilename,
        pageCount: extraction.pageCount,
        pages: extraction.pages,
        directOutline: extraction.directOutline,
        isPartialExtraction: extraction.isPartial,
        extractionWarnings: extraction.warnings,
        userId: doc.userId,
      },
      aiClientOverride
    );

    doc.analysis = analysisResult;
    if (analysisResult.documentTitle) {
      doc.title = analysisResult.documentTitle.slice(0, 255);
    }
    doc.status = 'completed';
    doc.error = { code: '', message: '', stage: '' };
    doc.analyzedAt = new Date();
    await doc.save();

    await recordActivity({
      userId: doc.userId,
      type: 'analysis_completed',
      documentId: doc._id,
      documentTitle: doc.title,
      message: `Completed AI analysis for "${doc.title}" (${doc.pageCount} pages).`,
    });

    return doc;
  } catch (error) {
    const safeMessage =
      error instanceof AppError
        ? error.message
        : 'Document processing failed. Please try reanalyzing.';
    const safeCode = error instanceof AppError ? error.code : 'PROCESSING_FAILED';

    console.error(`[Pipeline] Document ${documentId} failed at ${currentStage}: ${safeCode} - ${safeMessage}`);

    doc.status = 'failed';
    doc.error = {
      code: safeCode,
      message: safeMessage,
      stage: currentStage,
    };
    await doc.save();

    await recordActivity({
      userId: doc.userId,
      type: 'analysis_failed',
      documentId: doc._id,
      documentTitle: doc.title,
      message: `Analysis failed for "${doc.title}": ${safeMessage}`,
    });

    return doc;
  }
}

export async function handleBatchUpload(userId, files = []) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new AppError('Please select at least one PDF file to upload.', 400, 'NO_FILES_UPLOADED');
  }

  const { maxPdfSizeBytes, maxPdfSizeMb } = getEnv();
  const results = [];

  for (const file of files) {
    const originalFilename = sanitizeDisplayFilename(file.originalname);
    try {
      const hasPdfExtension = originalFilename.toLowerCase().endsWith('.pdf');
      const allowedMime =
        file.mimetype === 'application/pdf' ||
        file.mimetype === 'application/x-pdf' ||
        file.mimetype === 'application/octet-stream';

      if (!hasPdfExtension || !allowedMime) {
        throw new AppError(
          'Unsupported file type. Only valid PDF documents (.pdf) are accepted.',
          400,
          'INVALID_FILE_TYPE'
        );
      }

      if (!file.size || file.size <= 0) {
        throw new AppError('Uploaded PDF file is empty.', 400, 'EMPTY_FILE');
      }

      if (file.size > maxPdfSizeBytes) {
        throw new AppError(
          `File exceeds maximum size of ${maxPdfSizeMb} MB.`,
          413,
          'FILE_TOO_LARGE'
        );
      }

      const validHeader = await hasPdfMagicBytes(file.path);
      if (!validHeader) {
        throw new AppError(
          'File content is not a valid PDF (missing %PDF signature).',
          400,
          'INVALID_PDF_SIGNATURE'
        );
      }

      const documentId = new mongoose.Types.ObjectId();
      const storageKey = buildDocumentStorageKey(userId, documentId);
      await moveTempFileToStorage(file.path, storageKey);

      const title = deriveDocumentTitle(originalFilename);
      const doc = await Document.create({
        _id: documentId,
        userId,
        originalFilename,
        title,
        mimeType: 'application/pdf',
        fileSize: file.size,
        storageType: 'local',
        storageKey,
        status: 'uploaded',
        uploadedAt: new Date(),
      });

      await recordActivity({
        userId,
        type: 'document_uploaded',
        documentId: doc._id,
        documentTitle: doc.title,
        message: `Uploaded "${doc.originalFilename}" for analysis.`,
      });

      enqueueDocumentJob(doc._id, () => processDocumentPipeline(doc._id));

      results.push({
        success: true,
        originalFilename,
        document: doc.toJSON(),
      });
    } catch (error) {
      await cleanupTempFile(file.path);
      results.push({
        success: false,
        originalFilename,
        error: {
          code: error instanceof AppError ? error.code : 'UPLOAD_FAILED',
          message:
            error instanceof AppError
              ? error.message
              : 'Failed to process this uploaded file.',
        },
      });
    }
  }

  return results;
}

function assertValidObjectId(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError('Invalid document identifier.', 400, 'INVALID_DOCUMENT_ID');
  }
}

export async function listUserDocuments(userId, query = {}) {
  const { q = '', status = 'all', sort = 'newest', page = 1, limit = 50 } = query;

  const filter = { userId };
  const validStatuses = new Set(['uploaded', 'extracting', 'analyzing', 'completed', 'failed']);

  if (status && status !== 'all') {
    if (status === 'processing') {
      filter.status = { $in: ['extracting', 'analyzing'] };
    } else if (status.includes(',')) {
      const requested = status
        .split(',')
        .map((s) => s.trim())
        .filter((s) => validStatuses.has(s));
      if (requested.length > 0) {
        filter.status = { $in: requested };
      }
    } else if (validStatuses.has(status)) {
      filter.status = status;
    }
  }

  const trimmedQuery = typeof q === 'string' ? q.trim() : '';
  if (trimmedQuery) {
    const escaped = trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ title: regex }, { originalFilename: regex }];
  }

  const sortMap = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    title: { title: 1, createdAt: -1 },
  };
  const sortOrder = sortMap[sort] || sortMap.newest;

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const safePage = Math.max(Number(page) || 1, 1);
  const skip = (safePage - 1) * safeLimit;

  const [documents, total, totalAllDocuments] = await Promise.all([
    Document.find(filter)
      .select('-analysis.summary -analysis.overview -analysis.keyConcepts -analysis.topics -analysis.outline')
      .sort(sortOrder)
      .skip(skip)
      .limit(safeLimit),
    Document.countDocuments(filter),
    Document.countDocuments({ userId }),
  ]);

  return {
    documents: documents.map((d) => d.toJSON()),
    pagination: {
      total,
      totalAllDocuments,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function getOwnedDocument(userId, documentId, includeStorageKey = false) {
  assertValidObjectId(documentId);

  const query = Document.findOne({ _id: documentId, userId });
  if (includeStorageKey) {
    query.select('+storageKey');
  }

  const doc = await query;
  if (!doc) {
    throw new AppError('Document not found.', 404, 'DOCUMENT_NOT_FOUND');
  }
  return doc;
}

export async function getDocumentContentPages(userId, documentId, query = {}) {
  const doc = await getOwnedDocument(userId, documentId);
  const content = await DocumentContent.findOne({ documentId: doc._id, userId }).lean();

  if (!content) {
    return {
      documentId: String(doc._id),
      pageCount: doc.pageCount,
      isPartial: Boolean(doc.extractionMeta?.isPartial),
      warnings: doc.extractionMeta?.warnings || [],
      pages: [],
      totalMatchedPages: 0,
    };
  }

  const search = typeof query.q === 'string' ? query.q.trim().toLowerCase() : '';
  let pages = content.pages || [];

  if (search) {
    pages = pages.filter((p) => (p.text || '').toLowerCase().includes(search));
  }

  const totalMatchedPages = pages.length;

  if (query.page) {
    const requestedPage = Number(query.page);
    const limit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
    const start = (Math.max(requestedPage, 1) - 1) * limit;
    pages = pages.slice(start, start + limit);
  }

  return {
    documentId: String(doc._id),
    pageCount: doc.pageCount,
    isPartial: Boolean(doc.extractionMeta?.isPartial),
    warnings: doc.extractionMeta?.warnings || [],
    pages,
    totalMatchedPages,
  };
}

export async function getOwnedPdfStream(userId, documentId) {
  const doc = await getOwnedDocument(userId, documentId, true);
  const streamInfo = await getStoredPdfStreamInfo(doc.storageKey);

  return {
    filename: doc.originalFilename,
    mimeType: doc.mimeType || 'application/pdf',
    size: streamInfo.size,
    stream: streamInfo.stream,
  };
}

export async function reanalyzeOwnedDocument(userId, documentId) {
  const doc = await getOwnedDocument(userId, documentId, true);

  if (activeJobs.has(String(doc._id)) || ['extracting', 'analyzing'].includes(doc.status)) {
    throw new AppError(
      'This document is already being processed. Please wait for it to finish.',
      409,
      'ANALYSIS_IN_PROGRESS'
    );
  }

  doc.status = 'uploaded';
  doc.error = { code: '', message: '', stage: '' };
  await doc.save();

  enqueueDocumentJob(doc._id, () => processDocumentPipeline(doc._id));
  return doc.toJSON();
}

export async function deleteOwnedDocument(userId, documentId) {
  const doc = await getOwnedDocument(userId, documentId, true);

  if (activeJobs.has(String(doc._id))) {
    throw new AppError(
      'Cannot delete a document while analysis is actively running. Please wait a moment.',
      409,
      'DOCUMENT_PROCESSING'
    );
  }

  const storageKey = doc.storageKey;
  await Promise.all([
    DocumentContent.deleteOne({ documentId: doc._id, userId }),
    ActivityLog.deleteMany({ documentId: doc._id, userId }),
    Document.deleteOne({ _id: doc._id, userId }),
  ]);

  try {
    await deleteStoredPdf(storageKey);
  } catch (error) {
    console.warn(`[Storage] Failed to delete PDF file for ${doc._id}:`, error.message);
  }

  return { deletedId: String(doc._id) };
}

export async function createCompletedDocumentFromVerifiedPdf({
  userId,
  tempFilePath,
  originalFilename,
  fileSize,
  customTitle = '',
  pdfExtraction,
  aiClientOverride = null,
}) {
  const { maxPdfSizeBytes, maxPdfSizeMb } = getEnv();
  if (!fileSize || fileSize <= 0) {
    throw new AppError('Uploaded PDF file is empty.', 400, 'EMPTY_FILE');
  }
  if (fileSize > maxPdfSizeBytes) {
    throw new AppError(
      `PDF exceeds maximum size of ${maxPdfSizeMb} MB.`,
      413,
      'FILE_TOO_LARGE'
    );
  }

  const validHeader = await hasPdfMagicBytes(tempFilePath);
  if (!validHeader) {
    throw new AppError(
      'File content is not a valid PDF (missing %PDF signature).',
      400,
      'INVALID_PDF_SIGNATURE'
    );
  }

  const pages = Array.isArray(pdfExtraction?.pages) ? pdfExtraction.pages : [];
  const nonWhitespaceChars = pages
    .map((p) => (p?.text || '').replace(/\s+/g, ''))
    .join('').length;
  if (pages.length === 0 || nonWhitespaceChars < 10) {
    throw new AppError(
      'No readable text could be extracted from this PDF.',
      422,
      'NO_EXTRACTABLE_TEXT'
    );
  }

  const cleanOriginalFilename = sanitizeDisplayFilename(originalFilename);
  const cleanCustomTitle = typeof customTitle === 'string' ? customTitle.trim().slice(0, 255) : '';
  const pageCount = Math.max(1, Number(pdfExtraction.pageCount) || pages.length);

  const analysisResult = await analyzeDocumentWithGemini(
    {
      filename: cleanOriginalFilename,
      pageCount,
      pages,
      directOutline: pdfExtraction.directOutline || [],
      isPartialExtraction: Boolean(pdfExtraction.isPartial),
      extractionWarnings: pdfExtraction.warnings || [],
      userId,
    },
    aiClientOverride
  );

  const documentId = new mongoose.Types.ObjectId();
  const storageKey = buildDocumentStorageKey(userId, documentId);
  await moveTempFileToStorage(tempFilePath, storageKey);

  const resolvedTitle =
    cleanCustomTitle ||
    (typeof analysisResult.documentTitle === 'string' && analysisResult.documentTitle.trim()) ||
    deriveDocumentTitle(cleanOriginalFilename);

  try {
    const doc = await Document.create({
      _id: documentId,
      userId,
      originalFilename: cleanOriginalFilename,
      title: resolvedTitle.slice(0, 255),
      mimeType: 'application/pdf',
      fileSize,
      storageType: 'local',
      storageKey,
      pageCount,
      status: 'completed',
      extractionMeta: {
        method: 'pdfjs',
        hasExtractableText: true,
        isPartial: Boolean(pdfExtraction.isPartial),
        extractedPagesCount: pdfExtraction.extractedPagesCount || pages.length,
        extractedCharCount: pdfExtraction.totalCharacters || nonWhitespaceChars,
        directOutlineCount: (pdfExtraction.directOutline || []).length,
        warnings: Array.isArray(pdfExtraction.warnings) ? pdfExtraction.warnings : [],
      },
      analysis: analysisResult,
      error: { code: '', message: '', stage: '' },
      uploadedAt: new Date(),
      analyzedAt: new Date(),
    });

    await DocumentContent.findOneAndUpdate(
      { documentId: doc._id, userId },
      {
        documentId: doc._id,
        userId,
        pages,
        totalCharacters: pdfExtraction.totalCharacters || nonWhitespaceChars,
      },
      { upsert: true, new: true }
    );

    await recordActivity({
      userId,
      type: 'analysis_completed',
      documentId: doc._id,
      documentTitle: doc.title,
      message: `Completed AI analysis for "${doc.title}" (${doc.pageCount} pages).`,
    });

    return doc;
  } catch (error) {
    await Promise.allSettled([
      DocumentContent.deleteOne({ documentId, userId }),
      ActivityLog.deleteMany({ documentId, userId }),
      Document.deleteOne({ _id: documentId, userId }),
      deleteStoredPdf(storageKey),
    ]);
    throw error;
  }
}
