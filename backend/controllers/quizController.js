import {
  deleteOwnedQuiz,
  generateUserQuiz,
  getOwnedQuiz,
  getOwnedQuizAttempt,
  listQuizAttempts,
  listUserQuizzes,
  submitUserQuizAttempt,
} from '../services/quizService.js';

export async function generateQuiz(req, res, next) {
  try {
    const quiz = await generateUserQuiz(req.user._id, req.body || {});
    return res.status(201).json({
      success: true,
      message: 'Quiz generated successfully.',
      data: { quiz },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getQuizzes(req, res, next) {
  try {
    const quizzes = await listUserQuizzes(req.user._id);
    return res.status(200).json({
      success: true,
      data: { quizzes },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getQuizById(req, res, next) {
  try {
    const quiz = await getOwnedQuiz(req.user._id, req.params.quizId, { forTaking: true });
    return res.status(200).json({
      success: true,
      data: { quiz },
    });
  } catch (error) {
    return next(error);
  }
}

export async function submitQuiz(req, res, next) {
  try {
    const attempt = await submitUserQuizAttempt(req.user._id, req.params.quizId, req.body || {});
    return res.status(201).json({
      success: true,
      message: 'Quiz submitted and evaluated.',
      data: { attempt },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAttemptsForQuiz(req, res, next) {
  try {
    const attempts = await listQuizAttempts(req.user._id, req.params.quizId);
    return res.status(200).json({
      success: true,
      data: { attempts },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAllAttempts(req, res, next) {
  try {
    const attempts = await listQuizAttempts(req.user._id);
    return res.status(200).json({
      success: true,
      data: { attempts },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getAttemptById(req, res, next) {
  try {
    const attempt = await getOwnedQuizAttempt(req.user._id, req.params.attemptId);
    return res.status(200).json({
      success: true,
      data: { attempt },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteQuiz(req, res, next) {
  try {
    const result = await deleteOwnedQuiz(req.user._id, req.params.quizId);
    return res.status(200).json({
      success: true,
      message: 'Quiz and its attempt history deleted.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
