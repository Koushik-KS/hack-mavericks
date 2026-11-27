import crypto from 'node:crypto';
import { getEnv } from '../config/env.js';
import { AppError } from './AppError.js';

const ALGORITHM = 'aes-256-gcm';
const KEY_DERIVATION_CONTEXT = 'knowora-user-llm-key-v1';

function deriveEncryptionKey() {
  const env = getEnv();
  const baseSecret =
    (process.env.API_KEY_ENCRYPTION_SECRET && process.env.API_KEY_ENCRYPTION_SECRET.trim()) ||
    env.jwtSecret;

  if (!baseSecret) {
    throw new AppError(
      'Server encryption secret is not configured.',
      500,
      'ENCRYPTION_NOT_CONFIGURED'
    );
  }

  return crypto
    .createHmac('sha256', baseSecret)
    .update(KEY_DERIVATION_CONTEXT)
    .digest();
}

export function encryptSecret(plaintext) {
  if (typeof plaintext !== 'string' || !plaintext.trim()) {
    throw new AppError('Secret value cannot be empty.', 400, 'EMPTY_SECRET');
  }

  const key = deriveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(encodedPayload) {
  if (typeof encodedPayload !== 'string' || !encodedPayload.trim()) {
    return '';
  }

  try {
    const parts = encodedPayload.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') {
      throw new Error('Unsupported ciphertext format');
    }

    const [, ivHex, tagHex, cipherHex] = parts;
    const key = deriveEncryptionKey();
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    throw new AppError(
      'Stored custom Gemini API key could not be decrypted. Please re-enter or remove it in System & LLM Settings.',
      400,
      'CUSTOM_KEY_UNREADABLE'
    );
  }
}
