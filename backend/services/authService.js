import User from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { signAuthToken } from '../utils/jwt.js';
import { validateLoginInput, validateRegisterInput } from '../utils/validation.js';

export async function registerUser(input) {
  const { isValid, errors, sanitized } = validateRegisterInput(input);
  if (!isValid) {
    throw new AppError('Please fix the validation errors.', 400, 'VALIDATION_ERROR', errors);
  }

  const existingUser = await User.findOne({ email: sanitized.email }).lean();
  if (existingUser) {
    throw new AppError(
      'An account with this email address already exists.',
      409,
      'EMAIL_ALREADY_EXISTS',
      { email: 'An account with this email address already exists.' }
    );
  }

  const user = await User.create({
    name: sanitized.name,
    email: sanitized.email,
    password: sanitized.password,
  });

  const token = signAuthToken(user._id);
  return {
    user: user.toSafeObject(),
    token,
  };
}

export async function loginUser(input) {
  const { isValid, errors, sanitized } = validateLoginInput(input);
  if (!isValid) {
    throw new AppError('Please fix the validation errors.', 400, 'VALIDATION_ERROR', errors);
  }

  const user = await User.findOne({ email: sanitized.email }).select('+password');
  if (!user) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const isPasswordValid = await user.comparePassword(sanitized.password);
  if (!isPasswordValid) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const token = signAuthToken(user._id);
  return {
    user: user.toSafeObject(),
    token,
  };
}
