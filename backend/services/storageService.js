import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { getEnv } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

function getStorageDirs() {
  const { uploadRoot } = getEnv();
  return {
    root: uploadRoot,
    tmpDir: path.join(uploadRoot, 'tmp'),
    documentsDir: path.join(uploadRoot, 'documents'),
    answerPapersDir: path.join(uploadRoot, 'answer-papers'),
  };
}

export async function ensureStorageDirectories() {
  const { tmpDir, documentsDir, answerPapersDir } = getStorageDirs();
  await fs.mkdir(tmpDir, { recursive: true });
  await fs.mkdir(documentsDir, { recursive: true });
  await fs.mkdir(answerPapersDir, { recursive: true });
  return { tmpDir, documentsDir, answerPapersDir };
}

export function getTempUploadDir() {
  const { tmpDir } = getStorageDirs();
  fsSync.mkdirSync(tmpDir, { recursive: true });
  return tmpDir;
}

export function buildDocumentStorageKey(userId, documentId) {
  const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  const safeDoc = String(documentId).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUser || !safeDoc) {
    throw new AppError('Invalid storage identifier.', 400, 'INVALID_STORAGE_KEY');
  }
  return `${safeUser}/${safeDoc}.pdf`;
}

export function resolveStoredFilePath(storageKey) {
  const { documentsDir } = getStorageDirs();
  const baseDir = path.resolve(documentsDir);
  const resolved = path.resolve(baseDir, storageKey);

  if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
    throw new AppError('Invalid storage reference.', 403, 'FORBIDDEN_STORAGE_PATH');
  }

  return resolved;
}

export function buildAnswerPaperStorageKey(userId, sessionId, filename) {
  const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSession = String(sessionId).replace(/[^a-zA-Z0-9_-]/g, '');
  const safeFile = String(filename).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeUser || !safeSession || !safeFile) {
    throw new AppError('Invalid answer paper storage identifier.', 400, 'INVALID_STORAGE_KEY');
  }
  return `${safeUser}/${safeSession}/${safeFile}`;
}

export function resolveAnswerPaperFilePath(storageKey) {
  const { answerPapersDir } = getStorageDirs();
  const baseDir = path.resolve(answerPapersDir);
  const resolved = path.resolve(baseDir, storageKey);

  if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
    throw new AppError('Invalid answer paper storage reference.', 403, 'FORBIDDEN_STORAGE_PATH');
  }

  return resolved;
}

export async function hasPdfMagicBytes(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(1024);
    const { bytesRead } = await handle.read(buffer, 0, 1024, 0);
    if (bytesRead < 5) {
      return false;
    }
    const headerSlice = buffer.subarray(0, bytesRead).toString('latin1');
    return headerSlice.includes('%PDF-');
  } finally {
    await handle.close();
  }
}

export async function detectUploadedFileType(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(1024);
    const { bytesRead } = await handle.read(buffer, 0, 1024, 0);
    if (bytesRead < 4) {
      return null;
    }

    const latin1 = buffer.subarray(0, bytesRead).toString('latin1');
    if (latin1.includes('%PDF-')) {
      return 'application/pdf';
    }

    // PNG: 89 50 4E 47
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png';
    }

    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }

    // WEBP: RIFF....WEBP
    if (
      bytesRead >= 12 &&
      latin1.slice(0, 4) === 'RIFF' &&
      latin1.slice(8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }

    return null;
  } finally {
    await handle.close();
  }
}

async function moveFileToPath(tempPath, destination) {
  await fs.mkdir(path.dirname(destination), { recursive: true });

  try {
    await fs.rename(tempPath, destination);
  } catch (error) {
    if (error.code === 'EXDEV') {
      await fs.copyFile(tempPath, destination);
      await cleanupTempFile(tempPath);
    } else {
      throw error;
    }
  }

  return destination;
}

export async function moveTempFileToStorage(tempPath, storageKey) {
  const destination = resolveStoredFilePath(storageKey);
  return moveFileToPath(tempPath, destination);
}

export async function moveTempFileToAnswerPaperStorage(tempPath, storageKey) {
  const destination = resolveAnswerPaperFilePath(storageKey);
  return moveFileToPath(tempPath, destination);
}

export async function readStoredPdfBuffer(storageKey) {
  const filePath = resolveStoredFilePath(storageKey);
  try {
    return await fs.readFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new AppError(
        'Original PDF file is no longer available in storage.',
        404,
        'PDF_FILE_MISSING'
      );
    }
    throw error;
  }
}

export async function readAnswerPaperBuffer(storageKey) {
  const filePath = resolveAnswerPaperFilePath(storageKey);
  try {
    return await fs.readFile(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new AppError(
        'Stored answer paper file is no longer available.',
        404,
        'FILE_MISSING'
      );
    }
    throw error;
  }
}

export async function getStoredPdfStreamInfo(storageKey) {
  const filePath = resolveStoredFilePath(storageKey);
  let stats;
  try {
    stats = await fs.stat(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new AppError(
        'Original PDF file is no longer available in storage.',
        404,
        'PDF_FILE_MISSING'
      );
    }
    throw error;
  }

  return {
    size: stats.size,
    stream: fsSync.createReadStream(filePath),
  };
}

export async function deleteStoredPdf(storageKey) {
  if (!storageKey) return;
  try {
    const filePath = resolveStoredFilePath(storageKey);
    await fs.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
}

export async function deleteAnswerPaperSessionFiles(userId, sessionId) {
  const { answerPapersDir } = getStorageDirs();
  const safeUser = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSession = String(sessionId).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUser || !safeSession) return;

  const baseDir = path.resolve(answerPapersDir);
  const sessionDir = path.resolve(baseDir, safeUser, safeSession);
  if (!sessionDir.startsWith(`${baseDir}${path.sep}`)) return;

  await fs.rm(sessionDir, { recursive: true, force: true });
}

export async function cleanupTempFile(tempPath) {
  if (!tempPath) return;
  try {
    await fs.unlink(tempPath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn('[Storage] Failed to clean up temp file:', error.message);
    }
  }
}
