import { Router } from 'express';
import {
  createEvaluationAiSummary,
  getEvaluation,
} from '../controllers/evaluationController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.get('/', getEvaluation);
router.post('/ai-summary', createEvaluationAiSummary);

export default router;
