import {
  createOrFetchKnowledgeMap,
  deleteOwnedKnowledgeMap,
  getOwnedKnowledgeMap,
  listUserKnowledgeMaps,
  regenerateOwnedKnowledgeMap,
} from '../services/knowledgeMapService.js';

export async function generateKnowledgeMap(req, res, next) {
  try {
    const { documentIds, title, forceRegenerate } = req.body || {};
    const { knowledgeMap, cached } = await createOrFetchKnowledgeMap(req.user._id, {
      documentIds,
      title,
      forceRegenerate: Boolean(forceRegenerate),
    });

    return res.status(cached ? 200 : 201).json({
      success: true,
      message: cached
        ? 'Loaded saved knowledge map for selected documents.'
        : 'Knowledge map generated successfully.',
      data: {
        knowledgeMap,
        cached,
      },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getKnowledgeMaps(req, res, next) {
  try {
    const knowledgeMaps = await listUserKnowledgeMaps(req.user._id);
    return res.status(200).json({
      success: true,
      data: { knowledgeMaps },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getKnowledgeMapById(req, res, next) {
  try {
    const map = await getOwnedKnowledgeMap(req.user._id, req.params.mapId);
    return res.status(200).json({
      success: true,
      data: { knowledgeMap: map.toJSON() },
    });
  } catch (error) {
    return next(error);
  }
}

export async function regenerateKnowledgeMap(req, res, next) {
  try {
    const knowledgeMap = await regenerateOwnedKnowledgeMap(req.user._id, req.params.mapId);
    return res.status(200).json({
      success: true,
      message: 'Knowledge map regenerated successfully.',
      data: { knowledgeMap },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteKnowledgeMap(req, res, next) {
  try {
    const result = await deleteOwnedKnowledgeMap(req.user._id, req.params.mapId);
    return res.status(200).json({
      success: true,
      message: 'Knowledge map deleted.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
