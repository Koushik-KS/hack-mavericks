import { Router } from 'express';
import {
  createSession,
  deleteSession,
  getSessionById,
  getSessions,
  patchSession,
  postMessage,
} from '../controllers/chatController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.post('/sessions', createSession);
router.get('/sessions', getSessions);
router.get('/sessions/:sessionId', getSessionById);
router.post('/sessions/:sessionId/messages', postMessage);
router.patch('/sessions/:sessionId', patchSession);
router.delete('/sessions/:sessionId', deleteSession);

export default router;
