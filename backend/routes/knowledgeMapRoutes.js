import { Router } from 'express';
import {
  deleteKnowledgeMap,
  generateKnowledgeMap,
  getKnowledgeMapById,
  getKnowledgeMaps,
  regenerateKnowledgeMap,
} from '../controllers/knowledgeMapController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.post('/generate', generateKnowledgeMap);
router.get('/', getKnowledgeMaps);
router.get('/:mapId', getKnowledgeMapById);
router.post('/:mapId/regenerate', regenerateKnowledgeMap);
router.delete('/:mapId', deleteKnowledgeMap);

export default router;
