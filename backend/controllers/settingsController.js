import {
  changeUserPassword,
  getUserLlmSettings,
  getUserSettings,
  removeUserCustomGeminiKey,
  testUserLlmKey,
  updateUserLlmSettings,
  updateUserPreferences,
  updateUserProfile,
  updateUserStudyGoals,
} from '../services/settingsService.js';

export async function getSettings(req, res, next) {
  try {
    const settings = await getUserSettings(req.user._id);
    return res.status(200).json({
      success: true,
      data: settings,
    });
  } catch (error) {
    return next(error);
  }
}

export async function patchProfile(req, res, next) {
  try {
    const settings = await updateUserProfile(req.user._id, req.body || {});
    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      data: settings,
    });
  } catch (error) {
    return next(error);
  }
}

export async function patchPreferences(req, res, next) {
  try {
    const settings = await updateUserPreferences(req.user._id, req.body || {});
    return res.status(200).json({
      success: true,
      message: 'Learning preferences saved.',
      data: settings,
    });
  } catch (error) {
    return next(error);
  }
}

export async function patchStudyGoals(req, res, next) {
  try {
    const settings = await updateUserStudyGoals(req.user._id, req.body || {});
    return res.status(200).json({
      success: true,
      message: 'Study goals updated.',
      data: settings,
    });
  } catch (error) {
    return next(error);
  }
}

export async function patchPassword(req, res, next) {
  try {
    const settings = await changeUserPassword(req.user._id, req.body || {});
    return res.status(200).json({
      success: true,
      message: 'Password updated successfully.',
      data: settings,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getLlmSettings(req, res, next) {
  try {
    const data = await getUserLlmSettings(req.user._id);
    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return next(error);
  }
}

export async function patchLlmSettings(req, res, next) {
  try {
    const data = await updateUserLlmSettings(req.user._id, req.body || {});
    return res.status(200).json({
      success: true,
      message: data.llm.hasCustomKey
        ? 'LLM settings and encrypted custom Gemini API key saved.'
        : 'LLM settings updated.',
      data,
    });
  } catch (error) {
    return next(error);
  }
}

export async function testLlmSettingsConnection(req, res, next) {
  try {
    const result = await testUserLlmKey(req.user._id, req.body || {});
    return res.status(200).json({
      success: result.ok,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function deleteLlmCustomKey(req, res, next) {
  try {
    const data = await removeUserCustomGeminiKey(req.user._id);
    return res.status(200).json({
      success: true,
      message: 'Custom Gemini API key removed. Using server default key.',
      data,
    });
  } catch (error) {
    return next(error);
  }
}
