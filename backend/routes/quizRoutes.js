import { Router } from 'express';
import {
  deleteQuiz,
  generateQuiz,
  getAllAttempts,
  getAttemptById,
  getAttemptsForQuiz,
  getQuizById,
  getQuizzes,
  submitQuiz,
} from '../controllers/quizController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.use(protect);

router.post('/generate', generateQuiz);
router.get('/', getQuizzes);
router.get('/attempts/history', getAllAttempts);
router.get('/attempts/:attemptId', getAttemptById);
router.get('/:quizId', getQuizById);
router.post('/:quizId/submit', submitQuiz);
router.get('/:quizId/attempts', getAttemptsForQuiz);
router.delete('/:quizId', deleteQuiz);

export default router;
