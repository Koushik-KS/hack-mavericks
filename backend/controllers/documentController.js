import {
  deleteOwnedDocument,
  getDocumentContentPages,
  getOwnedDocument,
  getOwnedPdfStream,
  handleBatchUpload,
  listUserDocuments,
  reanalyzeOwnedDocument,
} from '../services/documentService.js';

export async function uploadDocuments(req, res, next) {
  try {
    const results = await handleBatchUpload(req.user._id, req.files);
    const succeeded = results.filter((r) => r.success).length;
    const failed = results.length - succeeded;
    const statusCode = succeeded > 0 ? 201 : 400;

    return res.status(statusCode).json({
      success: succeeded > 0,
      message:
        succeeded > 0
          ? `Uploaded ${succeeded} document(s)${failed > 0 ? `, ${failed} failed validation` : ''}. Processing started.`
          : 'No valid PDF files were uploaded.',
      data: {
        results,
        summary: {
          total: results.length,
          succeeded,
          failed,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDocuments(req, res, next) {
  try {
    const data = await listUserDocuments(req.user._id, req.query);
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDocumentById(req, res, next) {
  try {
    const doc = await getOwnedDocument(req.user._id, req.params.documentId);
    return res.status(200).json({
      success: true,
      data: {
        document: doc.toJSON(),
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDocumentAnalysis(req, res, next) {
  try {
    const doc = await getOwnedDocument(req.user._id, req.params.documentId);
    return res.status(200).json({
      success: true,
      data: {
        documentId: String(doc._id),
        title: doc.title,
        status: doc.status,
        pageCount: doc.pageCount,
        analyzedAt: doc.analyzedAt,
        extractionMeta: doc.extractionMeta,
        analysis: doc.analysis,
        error: doc.error,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getDocumentContent(req, res, next) {
  try {
    const contentData = await getDocumentContentPages(
      req.user._id,
      req.params.documentId,
      req.query
    );
    return res.status(200).json({
      success: true,
      data: contentData,
    });
  } catch (error) {
    return next(error);
  }
}

export async function streamDocumentPdf(req, res, next) {
  try {
    const { filename, mimeType, size, stream } = await getOwnedPdfStream(
      req.user._id,
      req.params.documentId
    );

    const safeAsciiName = filename.replace(/["\\]/g, '_');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', size);
    res.setHeader('Content-Disposition', `inline; filename="${safeAsciiName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    stream.on('error', (err) => {
      if (!res.headersSent) {
        next(err);
      } else {
        res.destroy(err);
      }
    });

    stream.pipe(res);
  } catch (error) {
    return next(error);
  }
}

export async function reanalyzeDocument(req, res, next) {
  try {
    const doc = await reanalyzeOwnedDocument(req.user._id, req.params.documentId);
    return res.status(202).json({
      success: true,
      message: 'Reanalysis started.',
      data: {
        document: doc,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteDocument(req, res, next) {
  try {
    const result = await deleteOwnedDocument(req.user._id, req.params.documentId);
    return res.status(200).json({
      success: true,
      message: 'Document deleted permanently.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
