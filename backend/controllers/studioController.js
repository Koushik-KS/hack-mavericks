import {
  createStudioSessionFromExistingDocument,
  createStudioSessionFromText,
  createStudioSessionFromUpload,
  createStudioSessionFromUrl,
  deleteOwnedStudioSession,
  generateStudioModeContent,
  getOwnedStudioSession,
  listUserStudioSessions,
  resetStudioFollowupChat,
  sendStudioFollowupMessage,
} from '../services/cognitiveStudioService.js';

export async function uploadStudioSource(req, res, next) {
  try {
    const session = await createStudioSessionFromUpload(req.user._id, req.file, {
      title: req.body?.title,
    });
    return res.status(201).json({
      success: true,
      message: 'Learning source processed and added to Cognitive Learning Studio.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function createStudioTextSource(req, res, next) {
  try {
    const session = await createStudioSessionFromText(req.user._id, req.body || {});
    return res.status(201).json({
      success: true,
      message: 'Text source added to Cognitive Learning Studio.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function createStudioUrlSource(req, res, next) {
  try {
    const session = await createStudioSessionFromUrl(req.user._id, req.body || {});
    return res.status(201).json({
      success: true,
      message: 'URL content extracted for Cognitive Learning Studio.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function createStudioExistingDocSource(req, res, next) {
  try {
    const session = await createStudioSessionFromExistingDocument(req.user._id, req.body || {});
    return res.status(201).json({
      success: true,
      message: 'Library document opened in Cognitive Learning Studio.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function listStudioSessions(req, res, next) {
  try {
    const sessions = await listUserStudioSessions(req.user._id);
    return res.status(200).json({
      success: true,
      data: { sessions },
    });
  } catch (error) {
    return next(error);
  }
}

export async function getStudioSessionById(req, res, next) {
  try {
    const session = await getOwnedStudioSession(req.user._id, req.params.sessionId);
    return res.status(200).json({
      success: true,
      data: { session: session.toJSON() },
    });
  } catch (error) {
    return next(error);
  }
}

export async function runStudioMode(req, res, next) {
  try {
    const result = await generateStudioModeContent(
      req.user._id,
      req.params.sessionId,
      req.body || {}
    );
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function postStudioFollowupMessage(req, res, next) {
  try {
    const result = await sendStudioFollowupMessage(
      req.user._id,
      req.params.sessionId,
      req.body || {}
    );
    return res.status(201).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function resetStudioMessages(req, res, next) {
  try {
    const session = await resetStudioFollowupChat(req.user._id, req.params.sessionId);
    return res.status(200).json({
      success: true,
      message: 'Follow-up conversation cleared for this session.',
      data: { session },
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteStudioSession(req, res, next) {
  try {
    const result = await deleteOwnedStudioSession(req.user._id, req.params.sessionId);
    return res.status(200).json({
      success: true,
      message: 'Studio session deleted.',
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
