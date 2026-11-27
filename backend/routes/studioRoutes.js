import { Router } from 'express';
import {
  createStudioExistingDocSource,
  createStudioTextSource,
  createStudioUrlSource,
  deleteStudioSession,
  getStudioSessionById,
  listStudioSessions,
  postStudioFollowupMessage,
  resetStudioMessages,
  runStudioMode,
  uploadStudioSource,
} from '../controllers/studioController.js';
import { protect } from '../middleware/authMiddleware.js';
import { uploadStudioFile } from '../middleware/uploadMiddleware.js';

const router = Router();

router.use(protect);

router.post('/sources/upload', uploadStudioFile, uploadStudioSource);
router.post('/sources/text', createStudioTextSource);
router.post('/sources/url', createStudioUrlSource);
router.post('/sources/document', createStudioExistingDocSource);

router.get('/sessions', listStudioSessions);
router.get('/sessions/:sessionId', getStudioSessionById);
router.post('/sessions/:sessionId/mode', runStudioMode);
router.post('/sessions/:sessionId/messages', postStudioFollowupMessage);
router.post('/sessions/:sessionId/messages/reset', resetStudioMessages);
router.delete('/sessions/:sessionId', deleteStudioSession);

export default router;
