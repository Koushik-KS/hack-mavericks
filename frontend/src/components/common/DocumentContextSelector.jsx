import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FiAlertCircle,
  FiCheck,
  FiFileText,
  FiLoader,
  FiRefreshCw,
  FiX,
} from 'react-icons/fi';
import { listDocumentsRequest } from '../../services/documentService.js';
import { extractApiError } from '../../services/api.js';
import { StatusBadge } from '../documents/StatusBadge.jsx';

export function DocumentContextSelector({
  selectedIds = [],
  onChange,
  maxSelection = 10,
  title = 'Select Source Documents',
  description = 'Choose one or more analyzed PDFs to ground AI generation. Documents are never combined automatically.',
  disabled = false,
}) {
  const [documents, setDocuments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchDocuments = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await listDocumentsRequest({ sort: 'newest', limit: 100 });
      setDocuments(res?.data?.documents || []);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load your documents.');
      setError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const eligibleDocs = useMemo(
    () => documents.filter((d) => d.status === 'completed'),
    [documents]
  );
  const ineligibleDocs = useMemo(
    () => documents.filter((d) => d.status !== 'completed'),
    [documents]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedDocs = useMemo(
    () => eligibleDocs.filter((d) => selectedSet.has(d.id)),
    [eligibleDocs, selectedSet]
  );

  // Clean up deleted/non-existent IDs if documents list loaded
  useEffect(() => {
    if (isLoading || documents.length === 0 || selectedIds.length === 0) return;
    const validIds = new Set(eligibleDocs.map((d) => d.id));
    const filtered = selectedIds.filter((id) => validIds.has(id));
    if (filtered.length !== selectedIds.length && typeof onChange === 'function') {
      onChange(filtered);
    }
  }, [isLoading, documents.length, eligibleDocs, selectedIds, onChange]);

  const toggleDocument = (docId) => {
    if (disabled || typeof onChange !== 'function') return;
    if (selectedSet.has(docId)) {
      onChange(selectedIds.filter((id) => id !== docId));
    } else if (selectedIds.length < maxSelection) {
      onChange([...selectedIds, docId]);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-400">{description}</p>
        </div>
        <button
          type="button"
          onClick={fetchDocuments}
          disabled={isLoading || disabled}
          title="Refresh available documents"
          aria-label="Refresh available documents"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#090d1b] text-slate-300 transition hover:border-slate-700 hover:text-white disabled:opacity-50"
        >
          <FiRefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Selected Chips */}
      {selectedDocs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-violet-500/20 bg-violet-500/5 p-2.5">
          <span className="text-[11px] font-medium text-violet-300 mr-1">
            Active Context ({selectedDocs.length}):
          </span>
          {selectedDocs.map((doc) => (
            <span
              key={doc.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/30 bg-[#131936] px-2 py-1 text-[11px] text-slate-100"
            >
              <span className="max-w-[160px] truncate">{doc.title}</span>
              <button
                type="button"
                onClick={() => toggleDocument(doc.id)}
                disabled={disabled}
                aria-label={`Remove ${doc.title} from selection`}
                className="text-slate-400 hover:text-rose-300 disabled:opacity-50"
              >
                <FiX className="h-3 w-3" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => onChange([])}
            disabled={disabled}
            className="ml-auto text-[11px] text-slate-400 hover:text-slate-200 disabled:opacity-50"
          >
            Clear
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-slate-400">
          <FiLoader className="h-4 w-4 animate-spin text-violet-400" aria-hidden="true" />
          <span>Loading analyzed documents...</span>
        </div>
      ) : error ? (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          <span className="flex items-center gap-2">
            <FiAlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            {error}
          </span>
          <button
            type="button"
            onClick={fetchDocuments}
            className="rounded-lg border border-rose-400/30 px-2.5 py-1 text-[11px] hover:bg-rose-500/20"
          >
            Retry
          </button>
        </div>
      ) : documents.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4 text-center">
          <p className="text-xs font-medium text-slate-200">No documents uploaded yet</p>
          <p className="mt-1 text-[11px] text-slate-400">
            Upload and analyze at least one PDF in Document Analysis first.
          </p>
          <Link
            to="/document-analysis"
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
          >
            Go to Document Analysis
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          {eligibleDocs.length === 0 ? (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
              None of your uploaded documents have completed AI analysis yet. Wait for processing to
              finish or retry failed documents in{' '}
              <Link to="/document-analysis" className="underline hover:text-white">
                Document Analysis
              </Link>
              .
            </div>
          ) : (
            <div className="max-h-52 overflow-y-auto divide-y divide-slate-800/70 rounded-xl border border-slate-800 bg-[#090d1b]">
              {eligibleDocs.map((doc) => {
                const isSelected = selectedSet.has(doc.id);
                const atLimit = !isSelected && selectedIds.length >= maxSelection;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => toggleDocument(doc.id)}
                    disabled={disabled || atLimit}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition ${
                      isSelected
                        ? 'bg-violet-600/15 text-white'
                        : 'text-slate-300 hover:bg-slate-800/40'
                    } disabled:cursor-not-allowed disabled:opacity-50`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          isSelected
                            ? 'border-violet-400 bg-violet-600 text-white'
                            : 'border-slate-600 bg-[#0d1224]'
                        }`}
                      >
                        {isSelected && <FiCheck className="h-3 w-3" aria-hidden="true" />}
                      </span>
                      <FiFileText className="h-3.5 w-3.5 shrink-0 text-violet-400" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium">{doc.title}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {doc.originalFilename} • {doc.pageCount || 0} pages
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={doc.status} />
                  </button>
                );
              })}
            </div>
          )}

          {ineligibleDocs.length > 0 && (
            <details className="rounded-xl border border-slate-800/80 bg-[#090d1b] px-3 py-2 text-[11px] text-slate-400">
              <summary className="cursor-pointer select-none font-medium text-slate-400 hover:text-slate-200">
                {ineligibleDocs.length} document{ineligibleDocs.length === 1 ? '' : 's'} not ready
                (processing or failed)
              </summary>
              <ul className="mt-2 space-y-1.5 border-t border-slate-800 pt-2">
                {ineligibleDocs.map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-400">{doc.title}</span>
                    <StatusBadge status={doc.status} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
