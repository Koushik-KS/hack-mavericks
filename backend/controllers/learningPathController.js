import {
  createOrFetchLearningPath,
  deleteOwnedLearningPath,
  getOwnedLearningPath,
  listUserLearningPaths,
  regenerateOwnedLearningPath,
  updateLearningPathProgress,
} from '../services/learningPathService.js';

export async function generateLearningPath(req, res, next) {
  try {
    const { documentIds, title, forceRegenerate } = req.body || {};
    const { learningPath, cached } = await createOrFetchLearningPath(req.user._id, {
      documentIds,
      title,
      forceRegenerate: Boolean(forceRegenerate),
    });

    return res.status(cached ? 200 : 201).json({
      success: true,
      message: cached
        ? 'Loaded saved learning path for selected documents.'
        : 'Learning path generated successfully.',
      data: {
        learningPath,
        cached,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getLearningPaths(req, res, next) {
  try {
    const learningPaths = await listUserLearningPaths(req.user._id);
    return res.status(200).json({
      success: true,
      data: { learningPaths },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getLearningPathById(req, res, next) {
  try {
    const learningPath = await getOwnedLearningPath(req.user._id, req.params.pathId);
    return res.status(200).json({
      success: true,
      data: { learningPath: learningPath.toJSON() },
    });
  } catch (error) {
    return next(error);
  }
}

export async function updatePathProgress(req, res, next) {
  try {
    const { lessonId, status } = req.body || {};
    const result = await updateLearningPathProgress(req.user._id, req.params.pathId, {
      lessonId,
      status,
    });

    return res.status(200).json({
      success: true,
      message: result.alreadyCompleted
        ? 'Lesson was already marked completed.'
        : 'Learning progress updated.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function regenerateLearningPath(req, res, next) {
  try {
    const learningPath = await regenerateOwnedLearningPath(req.user._id, req.params.pathId);
    return res.status(200).json({
      success: true,
      message: 'Learning path regenerated successfully.',
      data: { learningPath },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteLearningPath(req, res, next) {
  try {
    const result = await deleteOwnedLearningPath(req.user._id, req.params.pathId);
    return res.status(200).json({
      success: true,
      message: 'Learning path deleted.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
