import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiArrowRight, FiClock, FiFileText, FiFolder, FiSearch } from 'react-icons/fi';
import { listDocumentsRequest } from '../services/documentService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import {
  StatusBadge,
  formatDateTime,
  formatFileSize,
} from '../components/documents/StatusBadge.jsx';

export function Library() {
  const navigate = useNavigate();
  const [documents, setDocuments] = useState([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLibraryDocs = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await listDocumentsRequest({ q: search, sort: 'newest' });
      setDocuments(res?.data?.documents || []);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load library documents.');
      setError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLibraryDocs();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchLibraryDocs]);

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/25 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
            <FiClock className="h-3 w-3" aria-hidden="true" />
            <span>Phase 2 Groundwork • Full Collections in Phase 6</span>
          </div>
          <h2 className="mt-2 text-xl font-semibold text-white">My Library</h2>
          <p className="mt-1 text-sm text-slate-400">
            Quick access to your uploaded PDFs and saved analyses. Folder organization and study
            collections arrive in Phase 6.
          </p>
        </div>

        <Link
          to="/document-analysis"
          className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white transition hover:bg-violet-500"
        >
          <span>Go to Document Analysis</span>
          <FiArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </section>

      <div className="relative max-w-md">
        <FiSearch
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search your saved documents..."
          className="w-full rounded-xl border border-slate-800 bg-[#0d1224] py-2.5 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 focus:border-violet-500/60 focus:outline-none"
        />
      </div>

      {error && <AlertBanner variant="error" message={error} />}

      {isLoading ? (
        <LoadingSpinner label="Loading your library..." />
      ) : documents.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800/90 bg-[#0d1224] p-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-800 bg-[#090d1b] text-slate-400">
            <FiFolder className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-medium text-white">No saved documents yet</p>
          <p className="mt-1 max-w-sm text-xs text-slate-400">
            Upload your first study PDF in Document Analysis to see it listed in your library.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {documents.map((doc) => (
            <div
              key={doc.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/10 text-violet-300">
                    <FiFileText className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <StatusBadge status={doc.status} />
                </div>
                <h3 className="mt-3 line-clamp-1 text-sm font-semibold text-white">{doc.title}</h3>
                <p className="mt-0.5 truncate text-xs text-slate-400">{doc.originalFilename}</p>
                <p className="mt-2 text-[11px] text-slate-500">
                  {formatFileSize(doc.fileSize)} •{' '}
                  {doc.pageCount > 0 ? `${doc.pageCount} pages` : 'Pending pages'} •{' '}
                  {formatDateTime(doc.uploadedAt || doc.createdAt)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => navigate(`/document-analysis?doc=${doc.id}`)}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-violet-500/40 hover:text-white"
              >
                <span>Open in Document Analysis</span>
                <FiArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
