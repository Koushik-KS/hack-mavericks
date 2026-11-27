import jwt from 'jsonwebtoken';
import { getEnv } from '../config/env.js';

export const AUTH_COOKIE_NAME = 'knowora_token';

export function signAuthToken(userId) {
  const { jwtSecret, jwtExpiresIn } = getEnv();
  return jwt.sign({ sub: String(userId) }, jwtSecret, {
    expiresIn: jwtExpiresIn,
  });
}

export function verifyAuthToken(token) {
  const { jwtSecret } = getEnv();
  return jwt.verify(token, jwtSecret);
}

export function getAuthCookieOptions() {
  const { nodeEnv, cookieSameSite } = getEnv();
  const isProd = nodeEnv === 'production';

  return {
    httpOnly: true,
    secure: isProd || cookieSameSite === 'none',
    sameSite: cookieSameSite,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}
