import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiAward,
  FiCheckCircle,
  FiCpu,
  FiDownload,
  FiEdit3,
  FiFileText,
  FiImage,
  FiLoader,
  FiPlus,
  FiRefreshCw,
  FiTrash2,
  FiUploadCloud,
  FiX,
} from 'react-icons/fi';
import {
  analyzeAnswerPaperRequest,
  deleteAnswerPaperRequest,
  exportAnswerPaperBlobRequest,
  getAnswerPaperRequest,
  listAnswerPapersRequest,
  reevaluateAnswerPaperRequest,
} from '../services/answerPaperService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { formatDateTime, formatFileSize } from '../components/documents/StatusBadge.jsx';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const ALLOWED_SHEET_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp']);

const SESSION_STATUS_BADGE = {
  processing: {
    label: 'Processing',
    cls: 'border-blue-500/30 bg-blue-500/10 text-blue-800',
  },
  completed: {
    label: 'Completed',
    cls: 'border-teal-500/30 bg-teal-500/10 text-teal-800',
  },
  failed: {
    label: 'Failed',
    cls: 'border-rose-500/30 bg-rose-500/10 text-rose-800',
  },
};

const QUESTION_EVAL_BADGE = {
  answered: { label: 'Answered', cls: 'border-teal-500/30 bg-teal-500/10 text-teal-800' },
  partial: { label: 'Partial Credit', cls: 'border-blue-500/30 bg-blue-500/10 text-blue-800' },
  incorrect: { label: 'Incorrect', cls: 'border-rose-500/30 bg-rose-500/10 text-rose-800' },
  missing: { label: 'Not Attempted', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-800' },
  unreadable: {
    label: 'Unreadable Handwriting',
    cls: 'border-amber-500/40 bg-amber-500/15 text-amber-900',
  },
};

function getFileExtension(name = '') {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export function AnswerPaperAnalyzer() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSessionId = searchParams.get('session') || '';

  const qpInputRef = useRef(null);
  const sheetsInputRef = useRef(null);

  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);

  const [title, setTitle] = useState('');
  const [questionPaperFile, setQuestionPaperFile] = useState(null);
  const [answerSheetFiles, setAnswerSheetFiles] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);

  const [showUploader, setShowUploader] = useState(true);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReevaluating, setIsReevaluating] = useState(false);
  const [exportingFormat, setExportingFormat] = useState('');

  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchSessions = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setIsLoadingList(true);
    try {
      const res = await listAnswerPapersRequest();
      const list = res?.data?.sessions || [];
      setSessions(list);
      return list;
    } catch (err) {
      if (!silent) {
        const parsed = extractApiError(err, 'Failed to load answer paper evaluation sessions.');
        setError(parsed.message);
      }
      return [];
    } finally {
      if (!silent) setIsLoadingList(false);
    }
  }, []);

  const openSession = useCallback(
    async (sessionId, { silent = false } = {}) => {
      if (!sessionId) return null;
      if (!silent) {
        setIsLoadingSession(true);
        setError('');
      }
      try {
        const res = await getAnswerPaperRequest(sessionId);
        const sessionObj = res?.data?.session || null;
        setActiveSession(sessionObj);
        setSearchParams({ session: sessionId }, { replace: true });
        return sessionObj;
      } catch (err) {
        if (!silent) {
          const parsed = extractApiError(err, 'Failed to load evaluation report.');
          setError(parsed.message);
        }
        return null;
      } finally {
        if (!silent) setIsLoadingSession(false);
      }
    },
    [setSearchParams]
  );

  useEffect(() => {
    (async () => {
      const list = await fetchSessions();
      const targetId =
        initialSessionId && list.some((s) => s.id === initialSessionId)
          ? initialSessionId
          : list[0]?.id;
      if (targetId) {
        await openSession(targetId);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasProcessing = useMemo(
    () =>
      activeSession?.status === 'processing' ||
      sessions.some((s) => s.status === 'processing'),
    [activeSession?.status, sessions]
  );

  // Auto-poll while any session is processing
  useEffect(() => {
    if (!hasProcessing) return undefined;
    const timer = setInterval(async () => {
      await fetchSessions({ silent: true });
      if (activeSession?.id && activeSession.status === 'processing') {
        await openSession(activeSession.id, { silent: true });
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [hasProcessing, activeSession?.id, activeSession?.status, fetchSessions, openSession]);

  const handleSelectQuestionPaper = (fileList) => {
    const file = fileList?.[0];
    if (!file) return;
    setError('');
    if (getFileExtension(file.name) !== '.pdf') {
      setError('Question paper must be a valid PDF file (.pdf).');
      return;
    }
    if (file.size <= 0) {
      setError('Selected question paper PDF is empty.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Question paper exceeds the 20 MB size limit.');
      return;
    }
    setQuestionPaperFile(file);
  };

  const handleAddAnswerSheets = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;
    setError('');

    const rejected = [];
    const accepted = [...answerSheetFiles];

    for (const file of incoming) {
      const ext = getFileExtension(file.name);
      if (!ALLOWED_SHEET_EXTENSIONS.has(ext)) {
        rejected.push(`${file.name} (unsupported file type)`);
        continue;
      }
      if (file.size <= 0) {
        rejected.push(`${file.name} (empty file)`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        rejected.push(`${file.name} (exceeds 20 MB limit)`);
        continue;
      }
      if (accepted.length >= 10) {
        rejected.push(`${file.name} (maximum 10 answer sheets per session)`);
        continue;
      }
      const alreadyExists = accepted.some(
        (existing) => existing.name === file.name && existing.size === file.size
      );
      if (!alreadyExists) {
        accepted.push(file);
      }
    }

    if (rejected.length > 0) {
      setError(`Skipped invalid file(s): ${rejected.join(', ')}`);
    }
    setAnswerSheetFiles(accepted);
  };

  const handleRemoveSheet = (index) => {
    setAnswerSheetFiles((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmitAnalysis = async (e) => {
    e.preventDefault();
    if (!questionPaperFile || answerSheetFiles.length === 0 || isSubmitting) return;

    setIsSubmitting(true);
    setUploadProgress(0);
    setError('');
    setInfoMessage('');

    try {
      const res = await analyzeAnswerPaperRequest(
        {
          title,
          questionPaperFile,
          answerSheetFiles,
        },
        setUploadProgress
      );
      const createdSession = res?.data?.session || null;
      if (createdSession) {
        setActiveSession(createdSession);
        setSearchParams({ session: createdSession.id }, { replace: true });
        setTitle('');
        setQuestionPaperFile(null);
        setAnswerSheetFiles([]);
        if (qpInputRef.current) qpInputRef.current.value = '';
        if (sheetsInputRef.current) sheetsInputRef.current.value = '';
        setInfoMessage(
          'Question paper and answer sheets uploaded. AI handwriting evaluation is now running...'
        );
        await fetchSessions({ silent: true });
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to upload answer paper files for evaluation.');
      setError(parsed.message);
    } finally {
      setIsSubmitting(false);
      setUploadProgress(0);
    }
  };

  const handleReevaluate = async () => {
    if (!activeSession || isReevaluating) return;
    setIsReevaluating(true);
    setError('');
    setInfoMessage('');
    try {
      const res = await reevaluateAnswerPaperRequest(activeSession.id);
      const updated = res?.data?.session || null;
      if (updated) {
        setActiveSession(updated);
        setInfoMessage('Re-evaluation started. Status will update automatically.');
        await fetchSessions({ silent: true });
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to trigger re-evaluation.');
      setError(parsed.message);
    } finally {
      setIsReevaluating(false);
    }
  };

  const handleExport = async (format) => {
    if (!activeSession || exportingFormat) return;
    setExportingFormat(format);
    setError('');
    try {
      const { blob, filename } = await exportAnswerPaperBlobRequest(activeSession.id, format);
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (err) {
      const parsed = extractApiError(err, `Failed to export ${format.toUpperCase()} report.`);
      setError(parsed.message);
    } finally {
      setExportingFormat('');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setError('');
    try {
      await deleteAnswerPaperRequest(deleteTarget.id);
      const remaining = await fetchSessions({ silent: true });
      if (activeSession?.id === deleteTarget.id) {
        setActiveSession(null);
        setSearchParams({}, { replace: true });
        if (remaining[0]?.id) {
          await openSession(remaining[0].id);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete evaluation report.');
      setError(parsed.message);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const ev = activeSession?.evaluation || {};

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#171411]">Answer Paper Analyzer</h2>
          <p className="mt-1 text-sm text-[#625644]">
            Upload a question paper PDF and handwritten answer sheets (PDF or images) for
            multimodal transcription, partial-mark rubric grading, and actionable feedback.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowUploader((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-violet-500"
        >
          <FiPlus className="h-4 w-4" aria-hidden="true" />
          <span>{showUploader ? 'Hide Upload Form' : 'New Evaluation'}</span>
        </button>
      </section>

      {error && <AlertBanner variant="error" message={error} />}
      {infoMessage && <AlertBanner variant="info" message={infoMessage} />}

      {/* Upload Form & Saved Reports */}
      {showUploader && (
        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <form
            onSubmit={handleSubmitAnalysis}
            className="lg:col-span-7 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-[#171411]">New Answer Paper Evaluation</h3>
              <p className="mt-0.5 text-xs text-[#625644]">
                Files uploaded here are processed separately from your Document Analysis library.
              </p>
            </div>

            <div>
              <label htmlFor="eval-title" className="block text-xs font-medium text-[#2D261E]">
                Evaluation Title (optional)
              </label>
              <input
                id="eval-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={isSubmitting}
                maxLength={200}
                placeholder="e.g., Operating Systems Midterm Exam"
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
              />
            </div>

            {/* Question Paper Upload */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#2D261E]">
                1. Question Paper (PDF, max 20 MB)
              </label>
              <input
                ref={qpInputRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => handleSelectQuestionPaper(e.target.files)}
                className="hidden"
                id="question-paper-input"
              />
              {!questionPaperFile ? (
                <label
                  htmlFor="question-paper-input"
                  className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#C8AF8A] bg-[#FAEFDD] p-5 text-center transition hover:border-violet-500/60 hover:bg-[#F8EBD5]"
                >
                  <FiFileText className="h-6 w-6 text-violet-700" aria-hidden="true" />
                  <span className="mt-2 text-xs font-medium text-[#171411]">
                    Click to select Question Paper PDF
                  </span>
                  <span className="mt-0.5 text-[11px] text-[#625644]">
                    Questions and maximum marks will be extracted automatically
                  </span>
                </label>
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-violet-500/35 bg-violet-500/10 px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FiFileText className="h-4 w-4 shrink-0 text-violet-800" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#171411]">
                        {questionPaperFile.name}
                      </p>
                      <p className="text-[11px] text-[#2D261E]">
                        {formatFileSize(questionPaperFile.size)} • Question Paper PDF
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestionPaperFile(null);
                      if (qpInputRef.current) qpInputRef.current.value = '';
                    }}
                    disabled={isSubmitting}
                    aria-label="Remove question paper"
                    className="rounded-lg p-1 text-[#2D261E] hover:bg-[#E7D4B5] hover:text-rose-800"
                  >
                    <FiX className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Handwritten Answer Sheets Upload */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#2D261E]">
                2. Handwritten Answer Sheets (1–10 files: PDF, PNG, JPEG, or WEBP)
              </label>
              <input
                ref={sheetsInputRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => handleAddAnswerSheets(e.target.files)}
                className="hidden"
                id="answer-sheets-input"
              />
              <label
                htmlFor="answer-sheets-input"
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#C8AF8A] bg-[#FAEFDD] p-5 text-center transition hover:border-teal-500/60 hover:bg-[#F8EBD5]"
              >
                <FiUploadCloud className="h-6 w-6 text-teal-700" aria-hidden="true" />
                <span className="mt-2 text-xs font-medium text-[#171411]">
                  Click to add handwritten answer sheet PDFs or photos
                </span>
                <span className="mt-0.5 text-[11px] text-[#625644]">
                  Supports scanned multi-page PDFs and clear images (.png, .jpg, .webp)
                </span>
              </label>

              {answerSheetFiles.length > 0 && (
                <ul className="space-y-1.5 pt-1">
                  {answerSheetFiles.map((file, idx) => {
                    const isPdf = getFileExtension(file.name) === '.pdf';
                    return (
                      <li
                        key={`${file.name}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isPdf ? (
                            <FiFileText className="h-4 w-4 shrink-0 text-blue-700" />
                          ) : (
                            <FiImage className="h-4 w-4 shrink-0 text-teal-700" />
                          )}
                          <span className="truncate font-medium text-[#171411]">{file.name}</span>
                          <span className="shrink-0 text-[11px] text-[#625644]">
                            {formatFileSize(file.size)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveSheet(idx)}
                          disabled={isSubmitting}
                          aria-label={`Remove ${file.name}`}
                          className="rounded-lg p-1 text-[#625644] hover:text-rose-800"
                        >
                          <FiX className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {isSubmitting && uploadProgress > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#2D261E]">
                  <span>Uploading files...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5D3B3]">
                  <div
                    className="h-full bg-violet-500 transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D4BE9D] pt-3">
              <span className="text-[11px] text-[#625644]">
                {answerSheetFiles.length} answer sheet(s) staged
              </span>
              <button
                type="submit"
                disabled={!questionPaperFile || answerSheetFiles.length === 0 || isSubmitting}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Uploading &amp; Starting...</span>
                  </>
                ) : (
                  <>
                    <FiEdit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Analyze Answer Paper</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Saved Answer Paper Reports List */}
          <div className="lg:col-span-5 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#171411]">Evaluation Reports</h3>
              <span className="text-[11px] text-[#625644]">{sessions.length} saved</span>
            </div>

            {isLoadingList ? (
              <LoadingSpinner label="Loading reports..." />
            ) : sessions.length === 0 ? (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-5 text-center text-xs text-[#625644]">
                No answer paper evaluations yet. Upload a question paper and handwritten sheets to
                begin.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto divide-y divide-[#D4BE9D]/75 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]">
                {sessions.map((s) => {
                  const isActive = activeSession?.id === s.id;
                  const badge = SESSION_STATUS_BADGE[s.status] || SESSION_STATUS_BADGE.processing;
                  return (
                    <div
                      key={s.id}
                      className={`flex items-center justify-between gap-2 p-3 transition ${
                        isActive ? 'bg-violet-600/15' : 'hover:bg-[#EBD9BA]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openSession(s.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-[#171411]">{s.title}</p>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.cls}`}
                          >
                            {s.status === 'completed'
                              ? `${s.evaluation?.percentage ?? 0}%`
                              : badge.label}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-[#625644]">
                          {s.status === 'completed'
                            ? `${s.evaluation?.totalMarksAwarded ?? 0}/${
                                s.evaluation?.totalMaxMarks ?? 0
                              } marks • `
                            : ''}
                          {s.answerSheets?.length || 0} sheet(s) • {formatDateTime(s.createdAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(s)}
                        disabled={s.status === 'processing'}
                        aria-label={`Delete ${s.title}`}
                        className="rounded-lg p-1.5 text-[#625644] hover:bg-rose-500/10 hover:text-rose-800 disabled:opacity-40"
                      >
                        <FiTrash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active Evaluation Report Workspace */}
      {isLoadingSession ? (
        <LoadingSpinner label="Loading answer paper evaluation report..." />
      ) : !activeSession ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-800">
            <FiEdit3 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[#171411]">No Evaluation Report Selected</h3>
          <p className="mt-1 max-w-md text-xs text-[#625644]">
            Upload a question paper PDF and handwritten answer sheet files above, or open a
            previous report from the right panel.
          </p>
        </div>
      ) : activeSession.status === 'processing' ? (
        <section className="rounded-2xl border border-blue-500/30 bg-[#F8EBD5] p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-800">
            <FiLoader className="h-6 w-6 animate-spin" aria-hidden="true" />
          </div>
          <h3 className="text-base font-semibold text-[#171411]">
            Evaluating &ldquo;{activeSession.title}&rdquo;
          </h3>
          <p className="mx-auto max-w-lg text-xs leading-relaxed text-[#625644]">
            KNOWORA is extracting questions and maximum marks from{' '}
            <span className="text-[#171411]">{activeSession.questionPaper?.originalFilename}</span>{' '}
            and transcribing {activeSession.answerSheets?.length || 0} handwritten answer sheet(s)
            with multimodal vision. This page updates automatically.
          </p>
        </section>
      ) : activeSession.status === 'failed' ? (
        <section className="rounded-2xl border border-rose-500/35 bg-[#F8EBD5] p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-700">
                <FiAlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#171411]">
                  Evaluation Failed: {activeSession.title}
                </h3>
                <p className="mt-1 text-xs text-rose-800">
                  {activeSession.error?.message ||
                    'Answer paper evaluation failed. Please retry or check your uploaded files.'}
                </p>
                {activeSession.error?.stage && (
                  <p className="mt-1 text-[11px] text-[#625644]">
                    Stage: {activeSession.error.stage}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleReevaluate}
                disabled={isReevaluating}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
              >
                <FiRefreshCw className={`h-3.5 w-3.5 ${isReevaluating ? 'animate-spin' : ''}`} />
                <span>Re-evaluate</span>
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(activeSession)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#2D261E] hover:border-rose-500/40 hover:text-rose-900"
              >
                <FiTrash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="space-y-5">
          {/* Completed Report Header */}
          <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-500/35 bg-teal-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                    <FiAward className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Total: {ev.totalMarksAwarded ?? 0} / {ev.totalMaxMarks ?? 0} marks (
                      {ev.percentage ?? 0}%)
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-800">
                    <FiCpu className="h-3 w-3" aria-hidden="true" />
                    <span>{ev.modelUsed || 'Gemini Vision'}</span>
                  </span>
                  <span className="text-[11px] text-[#625644]">
                    Evaluated {formatDateTime(activeSession.evaluatedAt || activeSession.updatedAt)}
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-semibold text-[#171411]">{activeSession.title}</h3>
                <p className="mt-1 text-xs text-[#625644]">
                  Question paper:{' '}
                  <span className="text-[#171411]">
                    {activeSession.questionPaper?.originalFilename}
                  </span>{' '}
                  • Sheets:{' '}
                  <span className="text-[#171411]">
                    {(activeSession.answerSheets || []).map((s) => s.originalFilename).join(', ')}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExport('markdown')}
                  disabled={Boolean(exportingFormat)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#171411] transition hover:border-teal-500/40 hover:text-[#171411] disabled:opacity-50"
                >
                  <FiDownload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{exportingFormat === 'markdown' ? 'Exporting...' : 'Export .md'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('json')}
                  disabled={Boolean(exportingFormat)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#171411] transition hover:border-teal-500/40 hover:text-[#171411] disabled:opacity-50"
                >
                  <FiDownload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{exportingFormat === 'json' ? 'Exporting...' : 'Export .json'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleReevaluate}
                  disabled={isReevaluating}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#171411] hover:border-violet-500/40 disabled:opacity-50"
                >
                  <FiRefreshCw className={`h-3.5 w-3.5 ${isReevaluating ? 'animate-spin' : ''}`} />
                  <span>Re-evaluate</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activeSession)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#2D261E] hover:border-rose-500/40 hover:text-rose-900"
                >
                  <FiTrash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>

            {/* Score Progress Bar */}
            <div className="space-y-1.5">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E5D3B3]">
                <div
                  className="h-full bg-gradient-to-r from-violet-600 to-teal-500 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, ev.percentage ?? 0))}%` }}
                />
              </div>
            </div>

            {/* Warnings & Unreadable Handwriting Notes */}
            {(ev.warnings?.length > 0 || ev.unreadableNotes?.length > 0) && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-900 space-y-1.5">
                <div className="flex items-center gap-2 font-semibold">
                  <FiAlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>Evaluation Notices &amp; Handwriting Readability</span>
                </div>
                <ul className="list-disc space-y-1 pl-5 text-amber-900/90">
                  {[...(ev.warnings || []), ...(ev.unreadableNotes || [])].map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Overall Examiner Summary */}
            {ev.overallSummary && (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-800">
                  Overall Examiner Summary
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#171411]">{ev.overallSummary}</p>
              </div>
            )}

            {/* Collapsible Extracted Question Paper Reference */}
            {activeSession.questionPaper?.questions?.length > 0 && (
              <details className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-4 py-3 text-xs">
                <summary className="cursor-pointer select-none font-medium text-[#2D261E] hover:text-[#171411]">
                  Extracted Question Paper ({activeSession.questionPaper.questions.length}{' '}
                  questions • {activeSession.questionPaper.extractionSource} extraction)
                </summary>
                <div className="mt-3 divide-y divide-[#D4BE9D] border-t border-[#D4BE9D] pt-2">
                  {activeSession.questionPaper.questions.map((q) => (
                    <div key={q.questionNumber} className="py-2 flex items-start justify-between gap-4">
                      <div>
                        <span className="font-semibold text-violet-800 mr-2">
                          Q{q.questionNumber}.
                        </span>
                        <span className="text-[#171411]">{q.questionText}</span>
                      </div>
                      <span className="shrink-0 rounded border border-[#C8AF8A] bg-[#E5D3B3] px-2 py-0.5 text-[11px] text-[#2D261E]">
                        {q.maxMarks} marks
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>

          {/* Question-Wise Evaluations */}
          <div className="space-y-4">
            <h4 className="text-sm font-semibold text-[#171411]">Question-Wise Evaluation &amp; Rubric</h4>
            {(ev.questionEvaluations || []).map((q) => {
              const statusBadge =
                QUESTION_EVAL_BADGE[q.status] || QUESTION_EVAL_BADGE.partial;
              return (
                <article
                  key={q.questionNumber}
                  className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4BE9D] pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-violet-800">
                        Question {q.questionNumber}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${statusBadge.cls}`}
                      >
                        {statusBadge.label}
                      </span>
                      <span className="rounded-md border border-[#D4BE9D] bg-[#FAEFDD] px-2 py-0.5 text-[10px] text-[#625644]">
                        Confidence: {q.confidence || 'medium'}
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-full border border-teal-500/30 bg-teal-500/10 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                      <FiCheckCircle className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {q.marksAwarded} / {q.maxMarks} marks
                      </span>
                    </span>
                  </div>

                  <p className="text-sm font-medium text-[#171411]">{q.questionText}</p>

                  {/* Transcribed Student Answer */}
                  <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#625644]">
                      Transcribed Handwritten Response
                    </p>
                    <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#171411]">
                      {q.transcribedAnswer ||
                        (q.status === 'missing'
                          ? 'No response found in the submitted answer sheets.'
                          : 'Handwriting could not be reliably transcribed.')}
                    </p>
                  </div>

                  {/* Rubric & Feedback */}
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-800">
                        Rubric &amp; Marking Feedback
                      </p>
                      {q.rubricSummary && (
                        <p className="mt-1 text-[11px] font-medium text-[#2D261E]">
                          {q.rubricSummary}
                        </p>
                      )}
                      <p className="mt-1.5 text-xs leading-relaxed text-[#171411]">{q.feedback}</p>
                    </div>

                    <div className="rounded-xl border border-teal-500/20 bg-teal-500/5 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
                        Model Answer
                      </p>
                      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[#171411]">
                        {q.modelAnswer || 'No model answer generated.'}
                      </p>
                    </div>
                  </div>

                  {/* Strengths, Missing Points, Corrections */}
                  {(q.strengths?.length > 0 ||
                    q.missingPoints?.length > 0 ||
                    q.corrections?.length > 0) && (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {q.strengths?.length > 0 && (
                        <div className="rounded-xl border border-teal-500/20 bg-[#FAEFDD] p-3">
                          <p className="text-[11px] font-semibold text-teal-800">Strengths</p>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#2D261E]">
                            {q.strengths.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {q.missingPoints?.length > 0 && (
                        <div className="rounded-xl border border-amber-500/20 bg-[#FAEFDD] p-3">
                          <p className="text-[11px] font-semibold text-amber-800">Missing Points</p>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#2D261E]">
                            {q.missingPoints.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {q.corrections?.length > 0 && (
                        <div className="rounded-xl border border-rose-500/20 bg-[#FAEFDD] p-3">
                          <p className="text-[11px] font-semibold text-rose-800">Corrections</p>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[#2D261E]">
                            {q.corrections.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Evaluation Report"
        message={
          deleteTarget
            ? `Are you sure you want to permanently delete "${deleteTarget.title}" and its uploaded question paper and answer sheets?`
            : ''
        }
        confirmLabel="Delete Report"
        isProcessing={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
