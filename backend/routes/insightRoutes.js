import { Router } from 'express';
import {
  deleteInsight,
  generateInsights,
  getInsightById,
  getInsights,
  regenerateInsight,
} from '../controllers/insightController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.post('/generate', generateInsights);
router.get('/', getInsights);
router.get('/:insightId', getInsightById);
router.post('/:insightId/regenerate', regenerateInsight);
router.delete('/:insightId', deleteInsight);

export default router;
