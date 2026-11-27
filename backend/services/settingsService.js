import crypto from 'node:crypto';
import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';

const VALID_ROLES = new Set(['student', 'researcher', 'educator']);
const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const VALID_QUESTION_TYPES = new Set(['mixed', 'mcq', 'short_answer']);

export function buildSettingsSnapshot(user) {
  const safe = user.toSafeObject();
  return {
    user: safe,
    profile: {
      name: safe.name,
      email: safe.email,
      role: safe.role,
      createdAt: safe.createdAt,
      updatedAt: safe.updatedAt,
    },
    learningPreferences: safe.learningPreferences,
    studyGoals: safe.studyGoals,
    securitySummary: {
      authMethod: 'HttpOnly JWT Cookie + bcryptjs Password Hash',
      emailEditable: false,
      passwordChangeSupported: true,
      lastUpdatedAt: safe.updatedAt,
    },
  };
}

export async function getUserSettings(userId) {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');
  }
  return buildSettingsSnapshot(user);
}

export async function updateUserProfile(userId, payload = {}) {
  const errors = {};
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const role = typeof payload.role === 'string' ? payload.role.trim().toLowerCase() : '';

  if (name.length < 2 || name.length > 80) {
    errors.name = 'Full name must be between 2 and 80 characters.';
  }
  if (!VALID_ROLES.has(role)) {
    errors.role = 'Role must be student, researcher, or educator.';
  }

  if (Object.keys(errors).length > 0) {
    throw new AppError('Please fix the profile validation errors.', 400, 'VALIDATION_ERROR', errors);
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');
  }

  user.name = name;
  user.role = role;
  await user.save();

  return buildSettingsSnapshot(user);
}

export async function updateUserPreferences(userId, payload = {}) {
  const errors = {};

  const diff =
    typeof payload.defaultQuizDifficulty === 'string'
      ? payload.defaultQuizDifficulty.trim().toLowerCase()
      : 'medium';
  const qTypes =
    typeof payload.defaultQuizTypes === 'string'
      ? payload.defaultQuizTypes.trim().toLowerCase()
      : 'mixed';
  const qCount = Number(payload.defaultQuizQuestionCount);
  const studyFocus =
    typeof payload.studyFocus === 'string' ? payload.studyFocus.trim().slice(0, 120) : '';

  if (!VALID_DIFFICULTIES.has(diff)) {
    errors.defaultQuizDifficulty = 'Default quiz difficulty must be easy, medium, or hard.';
  }
  if (!VALID_QUESTION_TYPES.has(qTypes)) {
    errors.defaultQuizTypes = 'Default quiz question format must be mixed, mcq, or short_answer.';
  }
  if (!Number.isInteger(qCount) || qCount < 3 || qCount > 15) {
    errors.defaultQuizQuestionCount = 'Default question count must be an integer between 3 and 15.';
  }

  if (Object.keys(errors).length > 0) {
    throw new AppError(
      'Please fix the learning preference validation errors.',
      400,
      'VALIDATION_ERROR',
      errors
    );
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');
  }

  user.learningPreferences = {
    defaultQuizDifficulty: diff,
    defaultQuizQuestionCount: qCount,
    defaultQuizTypes: qTypes,
    studyFocus,
  };
  await user.save();

  return buildSettingsSnapshot(user);
}

export async function updateUserStudyGoals(userId, payload = {}) {
  const errors = {};

  const weeklyQuizTarget =
    payload.weeklyQuizTarget === undefined || payload.weeklyQuizTarget === null
      ? 0
      : Number(payload.weeklyQuizTarget);
  const targetAverageScore =
    payload.targetAverageScore === undefined || payload.targetAverageScore === null
      ? 0
      : Number(payload.targetAverageScore);

  if (!Number.isInteger(weeklyQuizTarget) || weeklyQuizTarget < 0 || weeklyQuizTarget > 50) {
    errors.weeklyQuizTarget = 'Weekly quiz target must be an integer between 0 and 50.';
  }
  if (!Number.isInteger(targetAverageScore) || targetAverageScore < 0 || targetAverageScore > 100) {
    errors.targetAverageScore = 'Target average score must be an integer between 0 and 100.';
  }

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  if (rawItems.length > 20) {
    errors.items = 'You can keep up to 20 saved study goals.';
  }

  const sanitizedItems = [];
  for (let i = 0; i < rawItems.length && sanitizedItems.length < 20; i += 1) {
    const item = rawItems[i];
    if (!item || typeof item !== 'object') continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) continue;
    if (title.length > 160) {
      errors.items = 'Each study goal title must be 160 characters or fewer.';
      break;
    }

    let parsedDate = null;
    if (item.targetDate) {
      const candidate = new Date(item.targetDate);
      if (Number.isNaN(candidate.getTime())) {
        errors.items = 'Invalid target date in study goals.';
        break;
      }
      parsedDate = candidate;
    }

    sanitizedItems.push({
      goalId:
        typeof item.goalId === 'string' && item.goalId.trim()
          ? item.goalId.trim().slice(0, 64)
          : crypto.randomUUID(),
      title,
      targetDate: parsedDate,
      completed: Boolean(item.completed),
      createdAt: item.createdAt ? new Date(item.createdAt) : new Date(),
    });
  }

  if (Object.keys(errors).length > 0) {
    throw new AppError('Please fix the study goal validation errors.', 400, 'VALIDATION_ERROR', errors);
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');
  }

  user.studyGoals = {
    weeklyQuizTarget,
    targetAverageScore,
    items: sanitizedItems,
  };
  await user.save();

  return buildSettingsSnapshot(user);
}

export async function changeUserPassword(userId, payload = {}) {
  const errors = {};
  const currentPassword =
    typeof payload.currentPassword === 'string' ? payload.currentPassword : '';
  const newPassword = typeof payload.newPassword === 'string' ? payload.newPassword : '';
  const confirmPassword =
    typeof payload.confirmPassword === 'string' ? payload.confirmPassword : '';

  if (!currentPassword) {
    errors.currentPassword = 'Current password is required.';
  }
  if (newPassword.length < 8) {
    errors.newPassword = 'New password must be at least 8 characters.';
  }
  if (!confirmPassword || newPassword !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  if (Object.keys(errors).length > 0) {
    throw new AppError('Please fix the password validation errors.', 400, 'VALIDATION_ERROR', errors);
  }

  if (currentPassword === newPassword) {
    throw new AppError(
      'New password must be different from your current password.',
      400,
      'SAME_PASSWORD',
      { newPassword: 'New password must be different from your current password.' }
    );
  }

  const user = await User.findById(userId).select('+password');
  if (!user) {
    throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');
  }

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new AppError('Current password is incorrect.', 401, 'INVALID_CURRENT_PASSWORD', {
      currentPassword: 'Current password is incorrect.',
    });
  }

  user.password = newPassword;
  await user.save();

  return buildSettingsSnapshot(user);
}
