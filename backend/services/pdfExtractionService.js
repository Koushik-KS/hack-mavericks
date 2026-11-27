import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { getEnv } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

const EXTRACTION_TIMEOUT_MS = 35000;

function formatPageTextItems(items = []) {
  const lines = [];
  let currentLine = '';
  let lastY = null;

  for (const item of items) {
    if (!item || typeof item.str !== 'string') continue;

    const y = Array.isArray(item.transform) ? item.transform[5] : null;
    const text = item.str;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
      if (currentLine.trim()) {
        lines.push(currentLine.trimEnd());
      }
      if (Math.abs(y - lastY) > 18) {
        lines.push('');
      }
      currentLine = text;
    } else {
      if (currentLine && text && !currentLine.endsWith(' ') && !text.startsWith(' ')) {
        currentLine += ' ';
      }
      currentLine += text;
    }

    if (item.hasEOL) {
      if (currentLine.trim()) {
        lines.push(currentLine.trimEnd());
      }
      currentLine = '';
      lastY = null;
    } else if (y !== null) {
      lastY = y;
    }
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trimEnd());
  }

  return lines
    .join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function resolveOutlinePageNumber(pdfDoc, dest) {
  try {
    let resolvedDest = dest;
    if (typeof dest === 'string') {
      resolvedDest = await pdfDoc.getDestination(dest);
    }
    if (Array.isArray(resolvedDest) && resolvedDest[0]) {
      const pageIndex = await pdfDoc.getPageIndex(resolvedDest[0]);
      return pageIndex + 1;
    }
  } catch {
    return null;
  }
  return null;
}

async function extractDirectOutline(pdfDoc) {
  try {
    const rawOutline = await pdfDoc.getOutline();
    if (!Array.isArray(rawOutline) || rawOutline.length === 0) {
      return [];
    }

    const flattened = [];
    const walk = async (nodes, depth = 0) => {
      for (const node of nodes) {
        if (!node || flattened.length >= 60) break;
        const title = typeof node.title === 'string' ? node.title.trim() : '';
        if (title) {
          const pageNumber = await resolveOutlinePageNumber(pdfDoc, node.dest);
          flattened.push({
            title: depth > 0 ? `${'  '.repeat(Math.min(depth, 2))}${title}` : title,
            pageNumber,
          });
        }
        if (Array.isArray(node.items) && node.items.length > 0 && depth < 2) {
          await walk(node.items, depth + 1);
        }
      }
    };

    await walk(rawOutline);
    return flattened;
  } catch {
    return [];
  }
}

async function runExtraction(buffer) {
  const { maxExtractionPages } = getEnv();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    verbosity: 0,
    disableFontFace: true,
    useSystemFonts: true,
    isEvalSupported: false,
  });

  let pdfDoc;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (error) {
    const name = error?.name || '';
    const msg = (error?.message || '').toLowerCase();
    if (name === 'PasswordException' || msg.includes('password')) {
      throw new AppError(
        'This PDF is password-protected and cannot be extracted.',
        400,
        'ENCRYPTED_PDF'
      );
    }
    throw new AppError(
      'The uploaded file appears corrupted or is not a valid PDF document.',
      400,
      'CORRUPTED_PDF'
    );
  }

  try {
    const totalPages = pdfDoc.numPages || 0;
    if (totalPages === 0) {
      throw new AppError('The uploaded PDF contains zero pages.', 400, 'EMPTY_PDF');
    }

    const pagesToExtract = Math.min(totalPages, maxExtractionPages);
    const isPartial = totalPages > maxExtractionPages;
    const warnings = [];

    if (isPartial) {
      warnings.push(
        `Only the first ${maxExtractionPages} of ${totalPages} pages were extracted due to document processing limits.`
      );
    }

    const pages = [];
    let totalNonWhitespace = 0;

    for (let pageNumber = 1; pageNumber <= pagesToExtract; pageNumber += 1) {
      const page = await pdfDoc.getPage(pageNumber);
      const textContent = await page.getTextContent();
      const text = formatPageTextItems(textContent?.items || []);
      totalNonWhitespace += text.replace(/\s+/g, '').length;
      pages.push({ pageNumber, text });
    }

    if (totalNonWhitespace < 40) {
      throw new AppError(
        'This PDF appears to be scanned or contains no extractable text. OCR is not currently available for this document.',
        422,
        'NO_EXTRACTABLE_TEXT'
      );
    }

    const directOutline = await extractDirectOutline(pdfDoc);
    const totalCharacters = pages.reduce((acc, p) => acc + p.text.length, 0);

    return {
      pageCount: totalPages,
      extractedPagesCount: pages.length,
      pages,
      totalCharacters,
      isPartial,
      warnings,
      directOutline,
    };
  } finally {
    if (typeof pdfDoc?.cleanup === 'function') {
      await pdfDoc.cleanup();
    }
    if (typeof loadingTask?.destroy === 'function') {
      await loadingTask.destroy();
    }
  }
}

export async function extractPdfContent(buffer) {
  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new AppError(
          'PDF text extraction timed out. Please try a smaller or simpler PDF.',
          408,
          'EXTRACTION_TIMEOUT'
        )
      );
    }, EXTRACTION_TIMEOUT_MS);
  });

  try {
    return await Promise.race([runExtraction(buffer), timeoutPromise]);
  } finally {
    clearTimeout(timeoutId);
  }
}
