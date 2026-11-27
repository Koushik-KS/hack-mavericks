import { Router } from 'express';
import {
  analyzeAnswerPaper,
  deleteAnswerPaper,
  exportAnswerPaperReport,
  getAnswerPaperById,
  getAnswerPaperSessions,
  reevaluateAnswerPaper,
} from '../controllers/answerPaperController.js';
import { protect } from '../middleware/authMiddleware.js';
import { uploadAnswerPaperFiles } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(protect);

router.post('/analyze', uploadAnswerPaperFiles, analyzeAnswerPaper);
router.get('/', getAnswerPaperSessions);
router.get('/:sessionId', getAnswerPaperById);
router.get('/:sessionId/export', exportAnswerPaperReport);
router.post('/:sessionId/re-evaluate', reevaluateAnswerPaper);
router.delete('/:sessionId', deleteAnswerPaper);

export default router;
