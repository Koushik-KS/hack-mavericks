import { useRef, useState } from 'react';
import {
  FiFile,
  FiInfo,
  FiLoader,
  FiTrash2,
  FiUploadCloud,
  FiX,
} from 'react-icons/fi';
import { uploadDocumentsRequest } from '../../services/documentService.js';
import { extractApiError } from '../../services/api.js';
import { AlertBanner } from '../common/AlertBanner.jsx';
import { StatusBadge, formatFileSize } from './StatusBadge.jsx';

const MAX_FILES_PER_BATCH = 5;
const MAX_FILE_SIZE_MB = 20;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

function validateClientPdf(file) {
  const name = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (!name.endsWith('.pdf') || (mime && mime !== 'application/pdf' && mime !== 'application/x-pdf')) {
    return 'Only valid PDF (.pdf) documents are supported.';
  }
  if (file.size <= 0) {
    return 'File is empty (0 bytes).';
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `File exceeds the ${MAX_FILE_SIZE_MB} MB size limit.`;
  }
  return '';
}

function getLiveStatusNote(liveDoc, item) {
  if (!liveDoc) {
    return item.statusNote || '';
  }
  if (liveDoc.status === 'uploaded') {
    return 'Upload succeeded — queued for PDF text extraction and AI analysis.';
  }
  if (liveDoc.status === 'extracting') {
    return 'Extracting text page by page from your PDF...';
  }
  if (liveDoc.status === 'analyzing') {
    return 'Analyzing extracted text with Gemini AI...';
  }
  if (liveDoc.status === 'completed') {
    return `Analysis completed (${liveDoc.pageCount || 0} pages).`;
  }
  if (liveDoc.status === 'failed') {
    const stage = liveDoc.error?.stage;
    const msg = liveDoc.error?.message || 'Processing failed.';
    if (stage === 'extracting') {
      return `PDF extraction failed: ${msg}`;
    }
    if (stage === 'analyzing') {
      return `AI analysis failed: ${msg}`;
    }
    return msg;
  }
  return '';
}

export function DocumentUploader({ documentsById, onUploadCompleted, onSelectDocument }) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [queueItems, setQueueItems] = useState([]);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [isUploading, setIsUploading] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [batchMessage, setBatchMessage] = useState('');

  const addFiles = (fileList) => {
    setBatchError('');
    setBatchMessage('');
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    setQueueItems((prev) => {
      const existingKeys = new Set(prev.map((item) => `${item.file.name}-${item.file.size}`));
      const next = [...prev];

      for (const file of incoming) {
        if (next.length >= MAX_FILES_PER_BATCH) {
          setBatchError(
            `You can queue up to ${MAX_FILES_PER_BATCH} PDF files per upload batch.`
          );
          break;
        }
        const key = `${file.name}-${file.size}`;
        if (existingKeys.has(key)) continue;

        const validationError = validateClientPdf(file);
        next.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          status: validationError ? 'failed' : 'queued',
          error: validationError,
          statusNote: '',
          documentId: null,
        });
        existingKeys.add(key);
      }

      return next;
    });
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (!isUploading) {
      addFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveItem = (localId) => {
    setQueueItems((prev) => prev.filter((item) => item.localId !== localId));
  };

  const handleClearCompleted = () => {
    setQueueItems([]);
    setBatchError('');
    setBatchMessage('');
    setUploadPercent(0);
  };

  const validQueuedItems = queueItems.filter(
    (item) => item.status === 'queued' && !item.error
  );

  const handleStartUpload = async () => {
    if (validQueuedItems.length === 0 || isUploading) return;

    setBatchError('');
    setBatchMessage('');
    setIsUploading(true);
    setUploadPercent(0);

    const itemsToUpload = [...validQueuedItems];
    const targetIds = new Set(itemsToUpload.map((item) => item.localId));

    setQueueItems((prev) =>
      prev.map((item) =>
        targetIds.has(item.localId)
          ? { ...item, status: 'uploading', error: '', statusNote: 'Uploading PDF...' }
          : item
      )
    );

    try {
      const filesToSend = itemsToUpload.map((item) => item.file);
      const response = await uploadDocumentsRequest(filesToSend, (pct) => setUploadPercent(pct));
      const results = response?.data?.results;

      if (!response || !response.data || !Array.isArray(results)) {
        const invalidMsg =
          'Invalid upload response received from the server. Please refresh the document list.';
        setBatchError(invalidMsg);
        setQueueItems((prev) =>
          prev.map((item) =>
            targetIds.has(item.localId)
              ? { ...item, status: 'failed', error: invalidMsg, statusNote: '' }
              : item
          )
        );
        return;
      }

      const updatesByLocalId = new Map();
      const createdDocs = [];

      itemsToUpload.forEach((item, index) => {
        const result =
          results[index] ||
          results.find((entry) => entry?.originalFilename === item.file.name);

        if (!result) {
          updatesByLocalId.set(item.localId, {
            status: 'failed',
            error: 'Invalid upload response: missing file entry from server.',
            statusNote: '',
          });
          return;
        }

        if (result.success && result.document) {
          createdDocs.push(result.document);
          updatesByLocalId.set(item.localId, {
            status: result.document.status || 'uploaded',
            documentId: result.document.id,
            error: '',
            statusNote: 'Upload succeeded — queued for text extraction and AI analysis.',
          });
        } else {
          updatesByLocalId.set(item.localId, {
            status: 'failed',
            error: result.error?.message || 'Upload failed validation on the server.',
            statusNote: '',
          });
        }
      });

      setQueueItems((prev) =>
        prev.map((item) => {
          const patch = updatesByLocalId.get(item.localId);
          return patch ? { ...item, ...patch } : item;
        })
      );

      if (createdDocs.length > 0) {
        setBatchMessage(
          response.message ||
            `Uploaded ${createdDocs.length} document(s). Processing queued.`
        );
      } else {
        setBatchError(response.message || 'No valid PDF files were uploaded.');
      }

      if (typeof onUploadCompleted === 'function') {
        onUploadCompleted(createdDocs);
      }
    } catch (error) {
      const parsed = extractApiError(error, 'Upload failed. Please try again.');
      const displayMessage = parsed.isNetworkError
        ? `Network request failed: ${parsed.message}`
        : parsed.message;

      setBatchError(displayMessage);
      setQueueItems((prev) =>
        prev.map((item) =>
          targetIds.has(item.localId)
            ? { ...item, status: 'failed', error: displayMessage, statusNote: '' }
            : item
        )
      );
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-semibold text-white">Upload PDF Study Materials</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Each PDF is processed independently and saved to your account.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#090d1b] px-3 py-1.5 text-[11px] text-slate-400">
          <FiInfo className="h-3.5 w-3.5 text-blue-400 shrink-0" aria-hidden="true" />
          <span>PDF only • Max {MAX_FILE_SIZE_MB} MB/file • Up to {MAX_FILES_PER_BATCH} files/batch</span>
        </div>
      </div>

      {/* Drop Zone */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => !isUploading && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isUploading) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={handleDrop}
        className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-7 text-center transition focus:outline-none focus:ring-2 focus:ring-violet-500/30 ${
          isDragging
            ? 'border-violet-400 bg-violet-500/10'
            : 'border-slate-700/80 bg-[#090d1b] hover:border-violet-500/50 hover:bg-[#0c1224]'
        } ${isUploading ? 'cursor-not-allowed opacity-70' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
          <FiUploadCloud className="h-5 w-5" aria-hidden="true" />
        </div>
        <p className="mt-3 text-sm font-medium text-slate-100">
          Drop PDF files here, or <span className="text-violet-400">browse your device</span>
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Select one or multiple digital PDF documents for independent AI analysis
        </p>
      </div>

      {batchMessage && <AlertBanner variant="success" message={batchMessage} className="mt-4" />}
      {batchError && <AlertBanner variant="error" message={batchError} className="mt-4" />}

      {/* Upload Progress */}
      {isUploading && (
        <div className="mt-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>Uploading batch to server...</span>
            <span>{uploadPercent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-violet-500 transition-all duration-200"
              style={{ width: `${uploadPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* Per-File Queue & Live Status */}
      {queueItems.length > 0 && (
        <div className="mt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-300">
              Batch Queue ({queueItems.length} file{queueItems.length === 1 ? '' : 's'})
            </span>
            {!isUploading && (
              <button
                type="button"
                onClick={handleClearCompleted}
                className="inline-flex items-center gap-1 text-xs text-slate-400 transition hover:text-slate-200"
              >
                <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Clear list</span>
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800/80 bg-[#090d1b]">
            {queueItems.map((item) => {
              const liveDoc = item.documentId ? documentsById?.[item.documentId] : null;
              const effectiveStatus = liveDoc ? liveDoc.status : item.status;
              const statusNote = getLiveStatusNote(liveDoc, item);
              const isFailed = effectiveStatus === 'failed';
              const errorText = isFailed ? statusNote || item.error : '';

              return (
                <div
                  key={item.localId}
                  className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <FiFile className="mt-0.5 h-4 w-4 shrink-0 text-violet-400" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-100">
                        {item.file.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatFileSize(item.file.size)}
                        {item.documentId ? ` • ID: ${item.documentId}` : ''}
                      </p>
                      {errorText ? (
                        <p className="mt-1 text-[11px] text-rose-400">{errorText}</p>
                      ) : statusNote ? (
                        <p className="mt-1 text-[11px] text-slate-400">{statusNote}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <StatusBadge status={effectiveStatus} />
                    {item.documentId && typeof onSelectDocument === 'function' && (
                      <button
                        type="button"
                        onClick={() => onSelectDocument(item.documentId)}
                        className="rounded-lg border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-[11px] font-medium text-teal-200 transition hover:bg-teal-500/20"
                      >
                        Open
                      </button>
                    )}
                    {!isUploading && !item.documentId && (
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.localId)}
                        aria-label={`Remove ${item.file.name}`}
                        className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                      >
                        <FiX className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {validQueuedItems.length > 0 && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleStartUpload}
                disabled={isUploading}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-400/50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isUploading ? (
                  <>
                    <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <FiUploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Upload & Analyze ({validQueuedItems.length} PDF
                      {validQueuedItems.length === 1 ? '' : 's'})
                    </span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
