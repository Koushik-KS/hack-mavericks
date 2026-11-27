import { Router } from 'express';
import {
  deleteDocument,
  getDocumentAnalysis,
  getDocumentById,
  getDocumentContent,
  getDocuments,
  reanalyzeDocument,
  streamDocumentPdf,
  uploadDocuments,
} from '../controllers/documentController.js';
import { protect } from '../middleware/authMiddleware.js';
import { uploadPdfBatch } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(protect);

router.post('/upload', uploadPdfBatch, uploadDocuments);
router.get('/', getDocuments);
router.get('/:documentId', getDocumentById);
router.get('/:documentId/analysis', getDocumentAnalysis);
router.get('/:documentId/content', getDocumentContent);
router.get('/:documentId/pdf', streamDocumentPdf);
router.post('/:documentId/reanalyze', reanalyzeDocument);
router.delete('/:documentId', deleteDocument);

export default router;
