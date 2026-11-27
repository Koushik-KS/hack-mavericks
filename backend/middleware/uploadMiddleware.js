import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { getEnv } from '../config/env.js';
import { cleanupTempFile, getTempUploadDir } from '../services/storageService.js';
import { AppError } from '../utils/AppError.js';

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      cb(null, getTempUploadDir());
    } catch (error) {
      cb(error);
    }
  },
  filename(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ['.pdf', '.png', '.jpg', '.jpeg', '.webp'].includes(ext) ? ext : '.bin';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

export function uploadPdfBatch(req, res, next) {
  const { maxPdfSizeBytes, maxPdfSizeMb, maxUploadFiles } = getEnv();

  const uploader = multer({
    storage,
    limits: {
      files: maxUploadFiles,
      fileSize: maxPdfSizeBytes,
    },
  }).array('files', maxUploadFiles);

  uploader(req, res, (err) => {
    if (!err) {
      return next();
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            `Each PDF must be ${maxPdfSizeMb} MB or smaller.`,
            413,
            'FILE_TOO_LARGE'
          )
        );
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(
          new AppError(
            `You can upload at most ${maxUploadFiles} PDF files per batch.`,
            400,
            'TOO_MANY_FILES'
          )
        );
      }
      return next(new AppError(err.message || 'File upload failed.', 400, 'UPLOAD_ERROR'));
    }

    return next(err);
  });
}

export function uploadAnswerPaperFiles(req, res, next) {
  const { maxPdfSizeBytes, maxPdfSizeMb } = getEnv();

  const uploader = multer({
    storage,
    limits: {
      files: 11,
      fileSize: maxPdfSizeBytes,
    },
  }).fields([
    { name: 'questionPaper', maxCount: 1 },
    { name: 'answerSheets', maxCount: 10 },
  ]);

  uploader(req, res, async (err) => {
    if (!err) {
      return next();
    }

    // Clean up any partial files written before Multer threw
    const allFiles = [
      ...(req.files?.questionPaper || []),
      ...(req.files?.answerSheets || []),
    ];
    await Promise.all(allFiles.map((f) => cleanupTempFile(f.path)));

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            `Each uploaded file must be ${maxPdfSizeMb} MB or smaller.`,
            413,
            'FILE_TOO_LARGE'
          )
        );
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(
          new AppError(
            'Upload 1 question paper PDF and up to 10 answer sheet files (PDF or images).',
            400,
            'INVALID_UPLOAD_FIELDS'
          )
        );
      }
      return next(new AppError(err.message || 'Answer paper upload failed.', 400, 'UPLOAD_ERROR'));
    }

    return next(err);
  });
}

const STUDIO_ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.txt',
  '.ppt',
  '.pptx',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.mp4',
]);

const STUDIO_MAX_BYTES = 50 * 1024 * 1024; // 50 MB hard cap for MP4 & Studio files

const studioStorage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      cb(null, getTempUploadDir());
    } catch (error) {
      cb(error);
    }
  },
  filename(_req, file, cb) {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = STUDIO_ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
    cb(null, `studio_${crypto.randomUUID()}${safeExt}`);
  },
});

export function uploadStudioFile(req, res, next) {
  const uploader = multer({
    storage: studioStorage,
    limits: {
      files: 1,
      fileSize: STUDIO_MAX_BYTES,
    },
  }).single('file');

  uploader(req, res, async (err) => {
    if (!err) {
      return next();
    }

    if (req.file?.path) {
      await cleanupTempFile(req.file.path);
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(
          new AppError(
            'Uploaded file exceeds the 50 MB maximum upload limit.',
            413,
            'FILE_TOO_LARGE'
          )
        );
      }
      return next(new AppError(err.message || 'Studio file upload failed.', 400, 'UPLOAD_ERROR'));
    }

    return next(err);
  });
}

export function sanitizeDisplayFilename(originalName = 'document.pdf') {
  const base = path.basename(String(originalName)).replace(/[\r\n\0]/g, '').trim();
  return base.slice(0, 200) || 'document.pdf';
}

export function deriveDocumentTitle(filename = 'Untitled Document') {
  const base = sanitizeDisplayFilename(filename).replace(/\.pdf$/i, '');
  const cleaned = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Untitled Document';
}
