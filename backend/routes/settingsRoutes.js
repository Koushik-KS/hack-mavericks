import { Router } from 'express';
import {
  getSettings,
  patchPassword,
  patchPreferences,
  patchProfile,
  patchStudyGoals,
} from '../controllers/settingsController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.get('/', getSettings);
router.patch('/profile', patchProfile);
router.patch('/preferences', patchPreferences);
router.patch('/goals', patchStudyGoals);
router.patch('/password', patchPassword);

export default router;
