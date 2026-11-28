import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import { AppError } from '../utils/AppError.js';
import { extractPdfContent } from './pdfExtractionService.js';
import { detectUploadedFileType } from './storageService.js';
import { requestGeminiJson } from './aiService.js';

export const MAX_STUDIO_DOCUMENT_BYTES = 20 * 1024 * 1024; // 20 MB for docs/images
export const MAX_STUDIO_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB strict MP4 limit
export const MAX_DIRECT_GEMINI_MEDIA_BYTES = 15 * 1024 * 1024; // Avoid sending large raw video blindly
const MAX_STORED_SOURCE_CHARS = 120000;
const MAX_URL_DOWNLOAD_BYTES = 2 * 1024 * 1024;
const URL_FETCH_TIMEOUT_MS = 10000;

/* -------------------------------------------------------------------------- */
/* PURE-NODE ZIP READER FOR OOXML (.docx, .pptx)                              */
/* -------------------------------------------------------------------------- */

function findZipEndOfCentralDirectory(buffer) {
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

export function extractZipTextEntries(buffer, entryPredicate) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new AppError(
      'Uploaded file is not a valid ZIP/Office Open XML archive.',
      400,
      'INVALID_ARCHIVE_FORMAT'
    );
  }

  const eocdOffset = findZipEndOfCentralDirectory(buffer);
  if (eocdOffset < 0) {
    throw new AppError(
      'The Office document archive appears corrupted or incomplete.',
      400,
      'CORRUPTED_OFFICE_FILE'
    );
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  const results = [];
  let offset = centralDirOffset;

  for (let i = 0; i < totalEntries && offset + 46 <= buffer.length; i += 1) {
    const sig = buffer.readUInt32LE(offset);
    if (sig !== 0x02014b50) break;

    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);

    const entryName = buffer
      .subarray(offset + 46, offset + 46 + nameLen)
      .toString('utf8');

    offset += 46 + nameLen + extraLen + commentLen;

    if (entryPredicate && !entryPredicate(entryName)) {
      continue;
    }

    if (localHeaderOffset + 30 > buffer.length) continue;
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) continue;

    const rawSlice = buffer.subarray(dataStart, dataEnd);
    let contentBuf;
    if (compressionMethod === 0) {
      contentBuf = rawSlice;
    } else if (compressionMethod === 8) {
      contentBuf = zlib.inflateRawSync(rawSlice, { maxOutputLength: 10 * 1024 * 1024 });
    } else {
      continue;
    }

    results.push({ name: entryName, text: contentBuf.toString('utf8') });
  }

  return results;
}

function decodeXmlEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(Number(code) || 32))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16) || 32));
}

function extractTextFromOfficeXml(xml = '') {
  const withBreaks = xml
    .replace(/<\/(w:p|a:p|w:tr|a:tr|p:txBody)>/g, '\n')
    .replace(/<(w:tab|a:tab)\/>/g, ' ')
    .replace(/<(w:br|a:br)\/>/g, '\n');

  const stripped = withBreaks.replace(/<[^>]+>/g, ' ');
  return decodeXmlEntities(stripped)
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* -------------------------------------------------------------------------- */
/* DOCUMENT EXTRACTORS (PDF, DOCX, PPTX, PPT, TXT)                            */
/* -------------------------------------------------------------------------- */

function extractDocxBuffer(buffer) {
  const entries = extractZipTextEntries(
    buffer,
    (name) =>
      name === 'word/document.xml' ||
      /^word\/header\d*\.xml$/i.test(name) ||
      /^word\/footer\d*\.xml$/i.test(name) ||
      name === 'word/footnotes.xml'
  );

  if (!entries.some((e) => e.name === 'word/document.xml')) {
    throw new AppError(
      'Uploaded DOCX file is missing readable word/document.xml content.',
      400,
      'INVALID_DOCX'
    );
  }

  const sections = entries
    .map((entry) => extractTextFromOfficeXml(entry.text))
    .filter(Boolean);

  const combined = sections.join('\n\n').trim();
  if (combined.replace(/\s+/g, '').length < 15) {
    throw new AppError(
      'No readable text could be extracted from the uploaded DOCX document.',
      422,
      'EMPTY_DOCUMENT_TEXT'
    );
  }

  return {
    structuredText: combined.slice(0, MAX_STORED_SOURCE_CHARS),
    unitCount: 1,
    extractionMethod: 'ooxml_docx',
    warnings:
      combined.length > MAX_STORED_SOURCE_CHARS
        ? ['Large DOCX content was truncated to the maximum context budget.']
        : [],
  };
}

function parseSlideNumber(name = '') {
  const match = name.match(/(\d+)\.xml$/i);
  return match ? Number(match[1]) : 999999;
}

function extractPptxBuffer(buffer) {
  const slides = extractZipTextEntries(buffer, (name) =>
    /^ppt\/slides\/slide\d+\.xml$/i.test(name)
  ).sort((a, b) => parseSlideNumber(a.name) - parseSlideNumber(b.name));

  if (slides.length === 0) {
    throw new AppError(
      'Uploaded PPTX presentation does not contain readable slide XML files.',
      400,
      'INVALID_PPTX'
    );
  }

  const notes = extractZipTextEntries(buffer, (name) =>
    /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(name)
  );
  const notesMap = new Map(notes.map((n) => [parseSlideNumber(n.name), extractTextFromOfficeXml(n.text)]));

  const slideBlocks = [];
  for (const slide of slides) {
    const slideNum = parseSlideNumber(slide.name);
    const body = extractTextFromOfficeXml(slide.text);
    const speakerNote = notesMap.get(slideNum);
    const combinedSlide = [
      body,
      speakerNote ? `[Speaker Notes]: ${speakerNote}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (combinedSlide) {
      slideBlocks.push(`[Slide ${slideNum}]\n${combinedSlide}`);
    }
  }

  const combined = slideBlocks.join('\n\n').trim();
  if (combined.replace(/\s+/g, '').length < 15) {
    throw new AppError(
      'No readable slide text found in the uploaded PPTX presentation (slides may contain only images).',
      422,
      'EMPTY_PRESENTATION_TEXT'
    );
  }

  return {
    structuredText: combined.slice(0, MAX_STORED_SOURCE_CHARS),
    unitCount: slides.length,
    extractionMethod: 'ooxml_pptx',
    warnings:
      combined.length > MAX_STORED_SOURCE_CHARS
        ? [`Extracted slides were capped at ${MAX_STORED_SOURCE_CHARS.toLocaleString()} characters.`]
        : [],
  };
}

function extractLegacyPptBuffer(buffer) {
  // OLE2 Compound File Binary magic: D0 CF 11 E0 A1 B1 1A E1
  const oleSig = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  if (buffer.length < 512 || !buffer.subarray(0, 8).equals(oleSig)) {
    throw new AppError(
      'Uploaded file is not a valid legacy PowerPoint (.ppt) binary file.',
      400,
      'INVALID_PPT_FILE'
    );
  }

  // Extract printable UTF-16LE and ASCII runs from legacy PowerPoint stream cleanly
  const utf16Chunks = [];
  const utf16Text = buffer.toString('utf16le');
  const utf16Matches = utf16Text.match(/[A-Za-z0-9][A-Za-z0-9 ,.;:()?!'"/-]{10,}/g) || [];
  for (const m of utf16Matches) {
    if (!/^(Root Entry|PowerPoint Document|Current User|DocumentSummaryInformation)$/i.test(m.trim())) {
      utf16Chunks.push(m.trim());
    }
  }

  const asciiText = buffer.toString('latin1');
  const asciiMatches = asciiText.match(/[A-Za-z][A-Za-z0-9 ,.;:()?!'"/-]{14,}/g) || [];
  const deduped = [...new Set([...utf16Chunks, ...asciiMatches])].slice(0, 400);
  const combined = deduped.join('\n').trim();

  if (combined.replace(/\s+/g, '').length < 30) {
    throw new AppError(
      'Could not extract readable slide text from this legacy .ppt file. Please convert it to .pptx or .pdf and retry.',
      422,
      'UNREADABLE_LEGACY_PPT'
    );
  }

  return {
    structuredText: combined.slice(0, MAX_STORED_SOURCE_CHARS),
    unitCount: 1,
    extractionMethod: 'ole2_ppt_text',
    warnings: [
      'Legacy .ppt binary extraction retrieves raw text runs without exact slide numbering. Save as .pptx or .pdf for structured slide extraction.',
    ],
  };
}

function extractTxtBuffer(buffer) {
  if (!buffer || buffer.length === 0) {
    throw new AppError('Uploaded TXT file is empty.', 400, 'EMPTY_FILE');
  }

  // Reject obvious binary data disguised as .txt
  const sample = buffer.subarray(0, Math.min(buffer.length, 2048));
  let nullCount = 0;
  for (let i = 0; i < sample.length; i += 1) {
    if (sample[i] === 0) nullCount += 1;
  }
  const hasUtf16Bom =
    (buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff);
  if (!hasUtf16Bom && nullCount > 2) {
    throw new AppError(
      'Uploaded .txt file appears to contain binary data rather than readable text.',
      400,
      'INVALID_TEXT_FILE'
    );
  }

  const text = (hasUtf16Bom ? buffer.toString('utf16le') : buffer.toString('utf8'))
    .replace(/^\uFEFF/, '')
    .trim();

  if (text.replace(/\s+/g, '').length < 10) {
    throw new AppError(
      'Uploaded TXT file does not contain enough readable text.',
      422,
      'EMPTY_DOCUMENT_TEXT'
    );
  }

  return {
    structuredText: text.slice(0, MAX_STORED_SOURCE_CHARS),
    unitCount: 1,
    extractionMethod: 'utf8_text',
    warnings:
      text.length > MAX_STORED_SOURCE_CHARS
        ? ['Large text file was truncated to fit context limits.']
        : [],
  };
}

export async function extractStudioDocumentFile({
  filePath,
  originalName,
  fileSize,
  userId,
  aiClientOverride = null,
}) {
  const ext = path.extname(originalName || '').toLowerCase();
  const allowed = new Set(['.pdf', '.docx', '.txt', '.ppt', '.pptx']);
  if (!allowed.has(ext)) {
    throw new AppError(
      'Unsupported document format. Accepted formats: PDF, DOCX, TXT, PPT, PPTX.',
      400,
      'UNSUPPORTED_DOCUMENT_FORMAT'
    );
  }
  if (!fileSize || fileSize <= 0) {
    throw new AppError('Uploaded document file is empty.', 400, 'EMPTY_FILE');
  }
  if (fileSize > MAX_STUDIO_DOCUMENT_BYTES) {
    throw new AppError(
      'Document files must be 20 MB or smaller.',
      413,
      'FILE_TOO_LARGE'
    );
  }

  const buffer = await fs.readFile(filePath);

  if (ext === '.pdf') {
    const detected = await detectUploadedFileType(filePath);
    if (detected !== 'application/pdf') {
      throw new AppError(
        'File content is not a valid PDF document (missing %PDF signature).',
        400,
        'INVALID_PDF_SIGNATURE'
      );
    }

    try {
      const pdfRes = await extractPdfContent(buffer);
      const text = pdfRes.pages.map((p) => `[Page ${p.pageNumber}]\n${p.text}`).join('\n\n').trim();
      return {
        isVerifiedPdf: true,
        fileExt: '.pdf',
        mimeType: 'application/pdf',
        structuredText: text.slice(0, MAX_STORED_SOURCE_CHARS),
        unitCount: pdfRes.pageCount,
        pageCount: pdfRes.pageCount,
        pdfExtraction: pdfRes,
        extractionMethod: 'pdfjs',
        processingScope: 'text_extraction',
        warnings: pdfRes.warnings || [],
        limitations: [],
      };
    } catch (err) {
      if (err instanceof AppError && err.code === 'NO_EXTRACTABLE_TEXT') {
        if (fileSize > MAX_DIRECT_GEMINI_MEDIA_BYTES) {
          throw new AppError(
            'This PDF appears scanned/image-only and exceeds the 15 MB multimodal PDF limit.',
            422,
            'SCANNED_PDF_TOO_LARGE'
          );
        }

        const aiPdf = await requestGeminiJson({
          userId,
          aiClientOverride,
          temperature: 0.1,
          contents: [
            {
              text: `Read the attached PDF carefully and extract its full readable educational content, headings, formulas, and visual captions accurately without inventing anything unreadable.
Return ONE valid JSON object:
{
  "extractedText": "Accurate extracted text organized cleanly",
  "pageCountEstimate": 1,
  "limitations": []
}`,
            },
            { inlineData: { mimeType: 'application/pdf', data: buffer.toString('base64') } },
          ],
        });

        const extractedText =
          typeof aiPdf.data?.extractedText === 'string' ? aiPdf.data.extractedText.trim() : '';
        if (!extractedText) {
          throw new AppError(
            'No readable text or visual content could be extracted from this PDF.',
            422,
            'NO_EXTRACTABLE_TEXT'
          );
        }

        const estimatedPages = Math.max(1, Number(aiPdf.data?.pageCountEstimate) || 1);
        const warnings = ['Scanned/image PDF extracted via multimodal AI reading.'];

        return {
          isVerifiedPdf: true,
          fileExt: '.pdf',
          mimeType: 'application/pdf',
          structuredText: extractedText.slice(0, MAX_STORED_SOURCE_CHARS),
          unitCount: estimatedPages,
          pageCount: estimatedPages,
          pdfExtraction: {
            pageCount: estimatedPages,
            extractedPagesCount: 1,
            pages: [{ pageNumber: 1, text: extractedText }],
            totalCharacters: extractedText.length,
            isPartial: false,
            warnings,
            directOutline: [],
          },
          extractionMethod: 'gemini_multimodal_pdf',
          processingScope: 'multimodal_pdf',
          warnings,
          limitations: Array.isArray(aiPdf.data?.limitations) ? aiPdf.data.limitations : [],
        };
      }
      throw err;
    }
  }

  if (ext === '.docx') {
    const out = extractDocxBuffer(buffer);
    return {
      fileExt: '.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ...out,
      pageCount: null,
      processingScope: 'text_extraction',
      limitations: [],
    };
  }

  if (ext === '.pptx') {
    const out = extractPptxBuffer(buffer);
    return {
      fileExt: '.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ...out,
      pageCount: out.unitCount,
      processingScope: 'slide_extraction',
      limitations: [],
    };
  }

  if (ext === '.ppt') {
    const out = extractLegacyPptBuffer(buffer);
    return {
      fileExt: '.ppt',
      mimeType: 'application/vnd.ms-powerpoint',
      ...out,
      pageCount: null,
      processingScope: 'legacy_binary_text',
      limitations: ['Legacy .ppt format does not guarantee slide boundary accuracy.'],
    };
  }

  const out = extractTxtBuffer(buffer);
  return {
    fileExt: '.txt',
    mimeType: 'text/plain',
    ...out,
    pageCount: null,
    processingScope: 'plain_text',
    limitations: [],
  };
}

/* -------------------------------------------------------------------------- */
/* IMAGE UNDERSTANDING EXTRACTOR                                              */
/* -------------------------------------------------------------------------- */

export async function extractStudioImageFile({
  filePath,
  originalName,
  fileSize,
  userId,
  aiClientOverride = null,
}) {
  const ext = path.extname(originalName || '').toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    throw new AppError(
      'Unsupported image format. Accepted formats: JPG, JPEG, PNG, WebP.',
      400,
      'UNSUPPORTED_IMAGE_FORMAT'
    );
  }
  if (!fileSize || fileSize <= 0) {
    throw new AppError('Uploaded image file is empty.', 400, 'EMPTY_FILE');
  }
  if (fileSize > MAX_STUDIO_DOCUMENT_BYTES) {
    throw new AppError('Image files must be 20 MB or smaller.', 413, 'FILE_TOO_LARGE');
  }

  const detectedMime = await detectUploadedFileType(filePath);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(detectedMime)) {
    throw new AppError(
      'Image file content does not match a valid JPG, PNG, or WebP signature.',
      400,
      'INVALID_IMAGE_SIGNATURE'
    );
  }

  const buffer = await fs.readFile(filePath);
  const aiRes = await requestGeminiJson({
    userId,
    aiClientOverride,
    temperature: 0.1,
    contents: [
      {
        text: `You are KNOWORA's Educational Image Interpreter.
Examine this educational image carefully (textbook page, handwritten notes, diagram, flowchart, mind map, graph/chart, math problem, table, scientific illustration, or screenshot).

Strict Rules:
- Extract all legible visible text, labels, equations, and table entries accurately.
- Interpret visual structure, arrows, components, axes, and conceptual relationships.
- For mathematical problems or worked examples, capture exact expressions and step-by-step reasoning where visible.
- NEVER invent unreadable text or guessed labels; list anything illegible in "unreadableParts".
- If the image contains no meaningful or legible educational content, set "hasReadableContent": false.

Return ONE valid JSON object:
{
  "hasReadableContent": true,
  "suggestedTitle": "Concise topic title",
  "contentCategory": "diagram | flowchart | handwritten_notes | math_problem | chart_graph | textbook_page | table | illustration | screenshot",
  "visibleText": "Transcribed legible text and equations",
  "visualStructureExplanation": "Detailed explanation of components, visual flow, relationships, and meaning",
  "keyLabels": ["Label 1", "Label 2"],
  "unreadableParts": []
}`,
      },
      { inlineData: { mimeType: detectedMime, data: buffer.toString('base64') } },
    ],
  });

  const payload = aiRes.data || {};
  if (payload.hasReadableContent === false) {
    throw new AppError(
      'The uploaded image did not contain legible educational text or interpretable visual content.',
      422,
      'UNREADABLE_IMAGE'
    );
  }

  const parts = [
    payload.contentCategory ? `Visual Type: ${payload.contentCategory}` : '',
    payload.visibleText ? `Visible Text & Expressions:\n${payload.visibleText}` : '',
    payload.visualStructureExplanation
      ? `Visual Structure & Relationships:\n${payload.visualStructureExplanation}`
      : '',
    Array.isArray(payload.keyLabels) && payload.keyLabels.length > 0
      ? `Identified Labels/Components: ${payload.keyLabels.join(', ')}`
      : '',
  ].filter(Boolean);

  const structuredText = parts.join('\n\n').trim();
  if (structuredText.length < 15) {
    throw new AppError(
      'Could not extract interpretable educational content from this image.',
      422,
      'UNREADABLE_IMAGE'
    );
  }

  const unreadableParts = Array.isArray(payload.unreadableParts)
    ? payload.unreadableParts.map((s) => String(s || '').trim()).filter(Boolean)
    : [];

  return {
    suggestedTitle: typeof payload.suggestedTitle === 'string' ? payload.suggestedTitle.trim() : '',
    fileExt: ext,
    mimeType: detectedMime,
    structuredText: structuredText.slice(0, MAX_STORED_SOURCE_CHARS),
    unitCount: 1,
    extractionMethod: `gemini_vision_${aiRes.modelUsed}`,
    processingScope: 'multimodal_image',
    limitations: unreadableParts.length > 0 ? [`Unreadable areas noted: ${unreadableParts.join('; ')}`] : [],
    warnings: [],
  };
}

/* -------------------------------------------------------------------------- */
/* PUBLIC WEBSITE LINK EXTRACTOR WITH SSRF PROTECTION                         */
/* -------------------------------------------------------------------------- */

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

export function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const clean = ip.split('%')[0].toLowerCase();

  if (net.isIPv4(clean)) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (net.isIPv6(clean)) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrReservedIpv4(clean.slice(7));
    }
    if (clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return true;
}

export async function validateSafePublicUrl(rawUrl, dnsLookupFn = dns.lookup) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new AppError('Please enter a valid http:// or https:// URL.', 400, 'INVALID_URL');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError('Only http:// and https:// public URLs are allowed.', 400, 'INVALID_URL_PROTOCOL');
  }

  if (parsed.username || parsed.password) {
    throw new AppError('URLs containing embedded credentials are not allowed.', 400, 'INVALID_URL');
  }

  if (parsed.port && !['80', '443'].includes(parsed.port)) {
    throw new AppError('Non-standard network ports are blocked for security.', 400, 'FORBIDDEN_URL_PORT');
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new AppError(
      'Private, localhost, or internal network URLs are blocked for security.',
      403,
      'SSRF_BLOCKED_HOST'
    );
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new AppError('Private or reserved IP addresses cannot be accessed.', 403, 'SSRF_BLOCKED_IP');
    }
    return parsed;
  }

  let addresses;
  try {
    addresses = await dnsLookupFn(host, { all: true });
  } catch {
    throw new AppError(`Could not resolve domain "${host}".`, 422, 'URL_DNS_FAILED');
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    throw new AppError(`Domain "${host}" returned no reachable IP addresses.`, 422, 'URL_DNS_FAILED');
  }

  for (const entry of addresses) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new AppError(
        `Domain "${host}" resolves to a private or restricted IP address and was blocked.`,
        403,
        'SSRF_BLOCKED_IP'
      );
    }
  }

  return parsed;
}

function cleanHtmlToArticleText(html = '') {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? decodeXmlEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim()) : '';

  // Detect obvious anti-bot / login gates
  const lower = html.toLowerCase();
  const hasPasswordInput = /type=["']password["']/.test(lower);
  const looksLikeGate =
    (lower.includes('cf-browser-verification') || lower.includes('enable javascript and cookies to continue')) &&
    lower.length < 25000;
  if (looksLikeGate) {
    throw new AppError(
      'This website blocked automated content extraction (anti-bot or JavaScript challenge). Paste the relevant text directly into Text Input instead.',
      422,
      'WEBSITE_BLOCKED'
    );
  }

  let body = html
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|iframe)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  // Prefer <main> or <article> when substantial
  const articleMatch = body.match(/<(article|main)[^>]*>([\s\S]*?)<\/\1>/i);
  if (articleMatch && articleMatch[2].replace(/<[^>]+>/g, ' ').trim().length > 350) {
    body = articleMatch[2];
  }

  body = body
    .replace(/<\/(h1|h2|h3|h4|p|div|li|tr|section|pre|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeXmlEntities(body)
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (text.replace(/\s+/g, '').length < 120) {
    if (hasPasswordInput) {
      throw new AppError(
        'This URL appears to require authentication/login and could not be read.',
        422,
        'WEBSITE_LOGIN_REQUIRED'
      );
    }
    throw new AppError(
      'No meaningful readable article content could be extracted from this webpage (it may be dynamically rendered or paywalled).',
      422,
      'WEBSITE_UNREADABLE'
    );
  }

  return { pageTitle, text };
}

export async function extractWebsiteContent(
  rawUrl,
  { fetchImpl = fetch, dnsLookupFn = dns.lookup } = {}
) {
  let currentUrl = await validateSafePublicUrl(rawUrl, dnsLookupFn);

  for (let redirects = 0; redirects <= 3; redirects += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), URL_FETCH_TIMEOUT_MS);

    let response;
    try {
      response = await fetchImpl(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'KNOWORA-StudyBot/1.0 (+public-educational-fetcher)',
          Accept: 'text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.5',
        },
      });
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new AppError('Webpage request timed out after 10 seconds.', 504, 'URL_TIMEOUT');
      }
      throw new AppError(
        `Unable to reach website (${err?.message || 'network error'}).`,
        422,
        'WEBSITE_UNREACHABLE'
      );
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || redirects === 3) {
        throw new AppError('Website redirected too many times or lacked a redirect target.', 422, 'URL_REDIRECT_FAILED');
      }
      currentUrl = await validateSafePublicUrl(new URL(location, currentUrl).toString(), dnsLookupFn);
      continue;
    }

    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        `This website returned HTTP ${response.status} (access restricted or login required).`,
        422,
        'WEBSITE_ACCESS_DENIED'
      );
    }

    if (!response.ok) {
      throw new AppError(
        `Website returned HTTP ${response.status} and could not be loaded.`,
        422,
        'WEBSITE_FETCH_FAILED'
      );
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/') && !contentType.includes('application/xhtml')) {
      throw new AppError(
        `Unsupported webpage content type (${contentType || 'unknown'}). Provide a webpage URL or upload PDFs directly.`,
        422,
        'UNSUPPORTED_WEB_CONTENT'
      );
    }

    const rawText = (await response.text()).slice(0, MAX_URL_DOWNLOAD_BYTES);
    if (contentType.includes('text/plain') || contentType.includes('text/markdown')) {
      const trimmed = rawText.trim();
      if (trimmed.length < 60) {
        throw new AppError('Webpage contained insufficient readable text.', 422, 'WEBSITE_UNREADABLE');
      }
      return {
        finalUrl: currentUrl.toString(),
        title: currentUrl.hostname,
        structuredText: trimmed.slice(0, MAX_STORED_SOURCE_CHARS),
        extractionMethod: 'public_text_fetch',
        warnings: [],
        limitations: [],
      };
    }

    const { pageTitle, text } = cleanHtmlToArticleText(rawText);
    return {
      finalUrl: currentUrl.toString(),
      title: pageTitle || currentUrl.hostname,
      structuredText: text.slice(0, MAX_STORED_SOURCE_CHARS),
      extractionMethod: 'public_html_fetch',
      warnings:
        text.length > MAX_STORED_SOURCE_CHARS
          ? ['Long webpage article was truncated to fit context limits.']
          : [],
      limitations: [],
    };
  }

  throw new AppError('Failed to extract webpage.', 422, 'WEBSITE_FETCH_FAILED');
}

/* -------------------------------------------------------------------------- */
/* YOUTUBE LEARNING EXTRACTOR (METADATA + CAPTIONS/TRANSCRIPT)                */
/* -------------------------------------------------------------------------- */

export function parseYouTubeVideoId(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new AppError('Please enter a valid YouTube URL.', 400, 'INVALID_YOUTUBE_URL');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError('YouTube URL must start with http:// or https://.', 400, 'INVALID_YOUTUBE_URL');
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  let videoId = '';

  if (host === 'youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
  } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    if (parsed.pathname === '/watch') {
      videoId = parsed.searchParams.get('v') || '';
    } else if (parsed.pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    } else if (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/live/')) {
      videoId = parsed.pathname.split('/')[2] || '';
    }
  } else {
    throw new AppError(
      'URL is not a recognized YouTube domain (youtube.com or youtu.be).',
      400,
      'INVALID_YOUTUBE_URL'
    );
  }

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    throw new AppError('Could not find a valid 11-character YouTube video ID in that URL.', 400, 'INVALID_YOUTUBE_ID');
  }

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

function parseJson3Transcript(rawText) {
  const data = JSON.parse(rawText);
  const events = Array.isArray(data?.events) ? data.events : [];
  const lines = [];
  for (const ev of events) {
    const segs = Array.isArray(ev?.segs) ? ev.segs : [];
    const joined = segs.map((s) => s.utf8 || '').join('').trim();
    if (joined && joined !== '\n') {
      lines.push(joined);
    }
  }
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

function parseXmlTranscript(xml) {
  const matches = [...xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi)];
  return matches
    .map((m) => decodeXmlEntities(m[1].replace(/<[^>]+>/g, '')).trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function extractYouTubeContent(rawUrl, { fetchImpl = fetch } = {}) {
  const { videoId, canonicalUrl } = parseYouTubeVideoId(rawUrl);

  let title = '';
  let channelName = '';
  let transcript = '';
  const limitations = [];

  // Step 1: Official oEmbed for reliable verified title & channel
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const oeRes = await fetchImpl(oembedUrl, { signal: AbortSignal.timeout(7000) });
    if (oeRes.ok) {
      const oe = await oeRes.json();
      title = typeof oe?.title === 'string' ? oe.title.trim() : '';
      channelName = typeof oe?.author_name === 'string' ? oe.author_name.trim() : '';
    }
  } catch {
    // Non-fatal; continue to watch page metadata/captions attempt
  }

  // Step 2: Watch page captionTracks extraction
  try {
    const watchRes = await fetchImpl(canonicalUrl, {
      signal: AbortSignal.timeout(8000),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (watchRes.ok) {
      const html = await watchRes.text();
      if (!title) {
        const metaTitle = html.match(/<meta\s+name=["']title["']\s+content=["']([^"']+)["']/i);
        if (metaTitle) title = decodeXmlEntities(metaTitle[1]);
      }

      const playerMatch = html.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\});\s*(?:var|let|const|<\/script>)/);
      if (playerMatch) {
        try {
          const playerData = JSON.parse(playerMatch[1]);
          if (!title && playerData?.videoDetails?.title) {
            title = String(playerData.videoDetails.title);
          }
          if (!channelName && playerData?.videoDetails?.author) {
            channelName = String(playerData.videoDetails.author);
          }

          const tracks =
            playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
          const preferredTrack =
            tracks.find((t) => String(t.languageCode || '').startsWith('en') && t.kind !== 'asr') ||
            tracks.find((t) => String(t.languageCode || '').startsWith('en')) ||
            tracks[0];

          if (preferredTrack?.baseUrl) {
            const capUrl = preferredTrack.baseUrl.includes('fmt=')
              ? preferredTrack.baseUrl
              : `${preferredTrack.baseUrl}&fmt=json3`;
            const capRes = await fetchImpl(capUrl, { signal: AbortSignal.timeout(8000) });
            if (capRes.ok) {
              const capRaw = await capRes.text();
              transcript = capRaw.trim().startsWith('{')
                ? parseJson3Transcript(capRaw)
                : parseXmlTranscript(capRaw);
            }
          }
        } catch {
          // Caption JSON malformed or blocked
        }
      }
    }
  } catch {
    // Watch page unreachable
  }

  if (!title && !transcript) {
    throw new AppError(
      'Unable to retrieve metadata or captions from this YouTube URL. The video may be private, unavailable, or YouTube blocked server extraction.',
      422,
      'YOUTUBE_UNAVAILABLE'
    );
  }

  const transcriptAvailable = Boolean(transcript && transcript.replace(/\s+/g, '').length >= 25);
  if (!transcriptAvailable) {
    limitations.push(
      'No public transcript/captions were available for this YouTube video. Only video metadata was retrieved; AI cannot watch or invent video content without a transcript. Paste the transcript or upload notes for deeper study.'
    );
  } else {
    limitations.push(
      'Learning analysis is grounded in the extracted YouTube captions/transcript (visual slides not shown in captions are excluded).'
    );
  }

  const structuredParts = [
    `YouTube Video Title: ${title || 'Untitled Video'}`,
    channelName ? `Channel: ${channelName}` : '',
    `URL: ${canonicalUrl}`,
    transcriptAvailable
      ? `Extracted Transcript:\n${transcript}`
      : 'Transcript Status: Unavailable (captions disabled or restricted on YouTube).',
  ].filter(Boolean);

  return {
    videoId,
    sourceUrl: canonicalUrl,
    title: title || `YouTube Video (${videoId})`,
    channelName,
    transcriptAvailable,
    structuredText: structuredParts.join('\n\n').slice(0, MAX_STORED_SOURCE_CHARS),
    extractionMethod: transcriptAvailable ? 'youtube_oembed_and_captions' : 'youtube_metadata_only',
    processingScope: transcriptAvailable ? 'transcript_and_metadata' : 'metadata_only',
    limitations,
    warnings: [],
  };
}

/* -------------------------------------------------------------------------- */
/* MP4 VIDEO VALIDATOR, ATOM PARSER & EXTRACTOR (MAX 50 MB)                   */
/* -------------------------------------------------------------------------- */

export function inspectMp4Buffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    throw new AppError('Uploaded file is too small to be a valid MP4 video.', 400, 'INVALID_MP4');
  }

  const boxType = buffer.subarray(4, 8).toString('latin1');
  if (boxType !== 'ftyp') {
    throw new AppError(
      'File content is not a valid MP4 container (missing ISO BMFF ftyp signature).',
      400,
      'INVALID_MP4_SIGNATURE'
    );
  }

  let durationSeconds = null;
  let hasVideoTrack = false;
  let hasAudioTrack = false;
  let hasSubtitleTrack = false;

  const ascii = buffer.toString('latin1');
  if (ascii.includes('vide')) hasVideoTrack = true;
  if (ascii.includes('soun')) hasAudioTrack = true;
  if (ascii.includes('tx3g') || ascii.includes('sbtl')) hasSubtitleTrack = true;

  // Locate 'mvhd' box cleanly for duration calculation
  const mvhdIdx = buffer.indexOf(Buffer.from('mvhd', 'latin1'));
  if (mvhdIdx >= 4 && mvhdIdx + 24 < buffer.length) {
    const version = buffer[mvhdIdx + 4];
    if (version === 0 && mvhdIdx + 24 <= buffer.length) {
      const timescale = buffer.readUInt32BE(mvhdIdx + 16);
      const duration = buffer.readUInt32BE(mvhdIdx + 20);
      if (timescale > 0 && duration > 0) {
        durationSeconds = Math.round((duration / timescale) * 10) / 10;
      }
    }
  }

  // Extract printable embedded timed-text/metadata hints if any
  const embeddedStrings = [];
  if (hasSubtitleTrack) {
    const matches = buffer.toString('utf8').match(/[A-Za-z][A-Za-z0-9 ,.;:?!'-]{15,}/g) || [];
    for (const m of matches) {
      const cleaned = m
        .replace(/^(?:tx3g|sbtl)\s*/i, '')
        .trim();
      if (
        cleaned.length >= 15 &&
        !/^(?:ftyp|moov|mvhd|trak|mdia|hdlr|minf|stbl|udta|meta|tx3g|sbtl|vide|soun)$/i.test(cleaned)
      ) {
        embeddedStrings.push(cleaned);
      }
    }
  }

  return {
    majorBrand: buffer.subarray(8, 12).toString('latin1').trim(),
    durationSeconds,
    hasVideoTrack,
    hasAudioTrack,
    hasSubtitleTrack,
    embeddedCaptions: [...new Set(embeddedStrings)].slice(0, 100).join('\n'),
  };
}

export async function extractMp4VideoFile({
  filePath,
  originalName,
  fileSize,
  userId,
  aiClientOverride = null,
}) {
  const ext = path.extname(originalName || '').toLowerCase();
  if (ext !== '.mp4') {
    throw new AppError(
      'Only MP4 video files (.mp4) are accepted in Video Upload.',
      400,
      'UNSUPPORTED_VIDEO_FORMAT'
    );
  }
  if (!fileSize || fileSize <= 0) {
    throw new AppError('Uploaded MP4 file is empty.', 400, 'EMPTY_FILE');
  }
  if (fileSize > MAX_STUDIO_VIDEO_BYTES) {
    throw new AppError(
      'MP4 file exceeds the 50 MB maximum upload limit.',
      413,
      'FILE_TOO_LARGE'
    );
  }

  const buffer = await fs.readFile(filePath);
  const meta = inspectMp4Buffer(buffer);

  if (meta.embeddedCaptions && meta.embeddedCaptions.length >= 30) {
    const text = [
      `Video File: ${originalName}`,
      meta.durationSeconds ? `Duration: ${meta.durationSeconds}s` : '',
      `Embedded Captions / Timed Text:\n${meta.embeddedCaptions}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    return {
      fileExt: '.mp4',
      mimeType: 'video/mp4',
      durationSeconds: meta.durationSeconds,
      structuredText: text.slice(0, MAX_STORED_SOURCE_CHARS),
      extractionMethod: 'mp4_embedded_captions',
      processingScope: 'embedded_captions_and_metadata',
      limitations: [
        'Analysis is grounded in embedded MP4 timed text and container metadata; visual frames were not parsed frame-by-frame.',
      ],
      warnings: [],
    };
  }

  // Respect rule: Do not send large raw video files blindly to the AI model
  if (fileSize > MAX_DIRECT_GEMINI_MEDIA_BYTES && !aiClientOverride) {
    throw new AppError(
      'This MP4 exceeds 15 MB and has no embedded caption track, while local ffmpeg audio/frame extraction is unavailable on this server. Upload a compressed MP4 (<= 15 MB) or paste the lecture transcript/slides.',
      422,
      'VIDEO_EXTRACTION_UNAVAILABLE'
    );
  }

  const aiRes = await requestGeminiJson({
    userId,
    aiClientOverride,
    temperature: 0.15,
    contents: [
      {
        text: `Extract a clear spoken-audio transcript summary and observable key concepts from this short compressed MP4 educational video.
Do NOT fabricate spoken words or visual details you cannot observe. If audio/visual content is unclear or unavailable, list it in "limitations".

Return ONE valid JSON object:
{
  "hasReadableContent": true,
  "suggestedTitle": "Concise lesson title",
  "transcriptOrSummary": "Observed spoken explanation and visible key text/slides/concepts",
  "limitations": ["Note which aspects (e.g. spoken summary vs exhaustive frames) were captured"]
}`,
      },
      { inlineData: { mimeType: 'video/mp4', data: buffer.toString('base64') } },
    ],
  });

  const payload = aiRes.data || {};
  const extracted =
    typeof payload.transcriptOrSummary === 'string' ? payload.transcriptOrSummary.trim() : '';

  if (payload.hasReadableContent === false || extracted.length < 20) {
    throw new AppError(
      'Could not extract interpretable educational audio or visual content from this MP4 video.',
      422,
      'VIDEO_UNREADABLE'
    );
  }

  const customLimits = Array.isArray(payload.limitations)
    ? payload.limitations.map((l) => String(l || '').trim()).filter(Boolean)
    : [];

  return {
    suggestedTitle: typeof payload.suggestedTitle === 'string' ? payload.suggestedTitle.trim() : '',
    fileExt: '.mp4',
    mimeType: 'video/mp4',
    durationSeconds: meta.durationSeconds,
    structuredText: [
      `Video File: ${originalName}`,
      meta.durationSeconds ? `Duration: ${meta.durationSeconds}s` : '',
      extracted,
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, MAX_STORED_SOURCE_CHARS),
    extractionMethod: `mp4_gemini_multimodal_${aiRes.modelUsed}`,
    processingScope: 'compressed_video_summary',
    limitations: [
      ...customLimits,
      'Processed as a compressed MP4 summary rather than exhaustive frame-by-frame inspection.',
    ],
    warnings: [],
  };
}
