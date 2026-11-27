import {
  createChatSession,
  deleteOwnedChatSession,
  getOwnedChatSession,
  listUserChatSessions,
  sendChatMessage,
  updateOwnedChatSession,
} from '../services/chatService.js';

export async function createSession(req, res, next) {
  try {
    const { documentIds, title } = req.body || {};
    const session = await createChatSession(req.user._id, { documentIds, title });
    return res.status(201).json({
      success: true,
      message: 'Chat session created.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getSessions(req, res, next) {
  try {
    const sessions = await listUserChatSessions(req.user._id);
    return res.status(200).json({
      success: true,
      data: { sessions },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getSessionById(req, res, next) {
  try {
    const session = await getOwnedChatSession(req.user._id, req.params.sessionId);
    return res.status(200).json({
      success: true,
      data: { session: session.toJSON() },
    });
  } catch (error) {
    return next(error);
  }
}

export async function postMessage(req, res, next) {
  try {
    const { content } = req.body || {};
    const result = await sendChatMessage(req.user._id, req.params.sessionId, { content });
    return res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function patchSession(req, res, next) {
  try {
    const { title, documentIds } = req.body || {};
    const session = await updateOwnedChatSession(req.user._id, req.params.sessionId, {
      title,
      documentIds,
    });
    return res.status(200).json({
      success: true,
      message: 'Chat session updated.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteSession(req, res, next) {
  try {
    const result = await deleteOwnedChatSession(req.user._id, req.params.sessionId);
    return res.status(200).json({
      success: true,
      message: 'Chat session deleted.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
