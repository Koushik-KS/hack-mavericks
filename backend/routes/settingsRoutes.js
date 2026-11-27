import { Router } from 'express';
import {
  deleteLlmCustomKey,
  getLlmSettings,
  getSettings,
  patchLlmSettings,
  patchPassword,
  patchPreferences,
  patchProfile,
  patchStudyGoals,
  testLlmSettingsConnection,
} from '../controllers/settingsController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.get('/', getSettings);
router.patch('/profile', patchProfile);
router.patch('/preferences', patchPreferences);
router.patch('/goals', patchStudyGoals);
router.patch('/password', patchPassword);

router.get('/llm', getLlmSettings);
router.patch('/llm', patchLlmSettings);
router.post('/llm/test', testLlmSettingsConnection);
router.delete('/llm/key', deleteLlmCustomKey);

export default router;
