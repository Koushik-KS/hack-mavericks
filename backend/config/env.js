import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

const requiredEnvVars = ['MONGODB_URI', 'JWT_SECRET'];

export function validateEnv() {
  const missing = requiredEnvVars.filter((key) => !process.env[key] || !process.env[key].trim());
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. Check backend/.env or environment configuration.`
    );
  }

  if (process.env.JWT_SECRET.length < 16) {
    throw new Error('JWT_SECRET must be at least 16 characters long.');
  }
}

export function getEnv() {
  const uploadDirSetting = process.env.UPLOAD_DIR || 'uploads';
  const uploadRoot = path.isAbsolute(uploadDirSetting)
    ? uploadDirSetting
    : path.resolve(backendRoot, uploadDirSetting);

  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    port: Number(process.env.PORT) || 5000,
    mongodbUri: process.env.MONGODB_URI,
    jwtSecret: process.env.JWT_SECRET,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    frontendOrigin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
    cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
    geminiApiKey: process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim() : '',
    geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS) || 60000,
    uploadRoot,
    maxPdfSizeBytes: (Number(process.env.MAX_PDF_SIZE_MB) || 20) * 1024 * 1024,
    maxPdfSizeMb: Number(process.env.MAX_PDF_SIZE_MB) || 20,
    maxUploadFiles: Number(process.env.MAX_UPLOAD_FILES) || 5,
    maxExtractionPages: Number(process.env.MAX_EXTRACTION_PAGES) || 300,
  };
}
