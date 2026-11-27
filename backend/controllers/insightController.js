import {
  deleteOwnedInsight,
  generateOrFetchInsights,
  getOwnedInsight,
  listUserInsights,
  regenerateOwnedInsight,
} from '../services/insightService.js';

export async function generateInsights(req, res, next) {
  try {
    const { documentIds, title, forceRegenerate } = req.body || {};
    const result = await generateOrFetchInsights(req.user._id, {
      documentIds,
      title,
      forceRegenerate: Boolean(forceRegenerate),
    });

    return res.status(result.cached ? 200 : 201).json({
      success: true,
      message: result.cached
        ? 'Loaded existing saved insights session for these documents.'
        : 'Key insights generated successfully.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getInsights(req, res, next) {
  try {
    const insights = await listUserInsights(req.user._id);
    return res.status(200).json({
      success: true,
      data: { insights },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getInsightById(req, res, next) {
  try {
    const insight = await getOwnedInsight(req.user._id, req.params.insightId);
    return res.status(200).json({
      success: true,
      data: { insight: insight.toJSON() },
    });
  } catch (error) {
    return next(error);
  }
}

export async function regenerateInsight(req, res, next) {
  try {
    const insight = await regenerateOwnedInsight(req.user._id, req.params.insightId);
    return res.status(200).json({
      success: true,
      message: 'Key insights regenerated.',
      data: { insight },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteInsight(req, res, next) {
  try {
    const result = await deleteOwnedInsight(req.user._id, req.params.insightId);
    return res.status(200).json({
      success: true,
      message: 'Key insights session deleted.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
