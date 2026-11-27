import {
  computeUserEvaluation,
  generateEvaluationAiBrief,
} from '../services/evaluationService.js';

export async function getEvaluation(req, res, next) {
  try {
    const evaluation = await computeUserEvaluation(req.user._id);
    return res.status(200).json({
      success: true,
      data: { evaluation },
    });
  } catch (error) {
    return next(error);
  }
}

export async function createEvaluationAiSummary(req, res, next) {
  try {
    const aiBrief = await generateEvaluationAiBrief(req.user._id);
    return res.status(200).json({
      success: true,
      message: 'AI evaluation summary generated from verified learning metrics.',
      data: { aiBrief },
    });
  } catch (error) {
    return next(error);
  }
}
