import crypto from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import { getEnv } from '../config/env.js';
import { getTempUploadDir } from '../services/storageService.js';
import { AppError } from '../utils/AppError.js';

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      cb(null, getTempUploadDir());
    } catch (error) {
      cb(error);
    }
  },
  filename(_req, _file, cb) {
    const safeName = `${crypto.randomUUID()}.pdf`;
    cb(null, safeName);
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

export function sanitizeDisplayFilename(originalName = 'document.pdf') {
  const base = path.basename(String(originalName)).replace(/[\r\n\0]/g, '').trim();
  return base.slice(0, 200) || 'document.pdf';
}

export function deriveDocumentTitle(filename = 'Untitled Document') {
  const base = sanitizeDisplayFilename(filename).replace(/\.pdf$/i, '');
  const cleaned = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Untitled Document';
}
