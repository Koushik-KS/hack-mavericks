import { Router } from 'express';
import {
  deleteLearningPath,
  generateLearningPath,
  getLearningPathById,
  getLearningPaths,
  regenerateLearningPath,
  updatePathProgress,
} from '../controllers/learningPathController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.post('/generate', generateLearningPath);
router.get('/', getLearningPaths);
router.get('/:pathId', getLearningPathById);
router.patch('/:pathId/progress', updatePathProgress);
router.post('/:pathId/regenerate', regenerateLearningPath);
router.delete('/:pathId', deleteLearningPath);

export default router;
