import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FiArrowRight,
  FiCheckSquare,
  FiChevronLeft,
  FiChevronRight,
  FiEdit3,
  FiFileText,
  FiFilter,
  FiFolder,
  FiInfo,
  FiMap,
  FiMessageSquare,
  FiRefreshCw,
  FiSearch,
  FiShare2,
  FiTrash2,
  FiX,
  FiZap,
} from 'react-icons/fi';
import { deleteLibraryItemRequest, getLibraryRequest } from '../services/libraryService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import {
  StatusBadge,
  formatDateTime,
  formatFileSize,
} from '../components/documents/StatusBadge.jsx';

const CATEGORY_META = {
  all: { label: 'All Items', icon: FiFolder, accent: 'text-violet-800 bg-violet-500/10 border-violet-500/20' },
  documents: { label: 'Documents', icon: FiFileText, accent: 'text-violet-800 bg-violet-500/10 border-violet-500/20' },
  knowledge_maps: { label: 'Knowledge Maps', icon: FiShare2, accent: 'text-blue-800 bg-blue-500/10 border-blue-500/20' },
  learning_paths: { label: 'Learning Paths', icon: FiMap, accent: 'text-indigo-800 bg-indigo-500/10 border-indigo-500/20' },
  ai_chats: { label: 'AI Chats', icon: FiMessageSquare, accent: 'text-teal-800 bg-teal-500/10 border-teal-500/20' },
  quizzes: { label: 'Quizzes', icon: FiCheckSquare, accent: 'text-emerald-800 bg-emerald-500/10 border-emerald-500/20' },
  answer_papers: { label: 'Answer Papers', icon: FiEdit3, accent: 'text-amber-800 bg-amber-500/10 border-amber-500/20' },
  key_insights: { label: 'Key Insights', icon: FiZap, accent: 'text-rose-800 bg-rose-500/10 border-rose-500/20' },
};

const CATEGORY_ORDER = [
  'all',
  'documents',
  'knowledge_maps',
  'learning_paths',
  'ai_chats',
  'quizzes',
  'answer_papers',
  'key_insights',
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'completed', label: 'Completed' },
  { value: 'saved', label: 'Saved modules' },
  { value: 'processing', label: 'Processing' },
  { value: 'uploaded', label: 'Queued / Uploaded' },
  { value: 'failed', label: 'Failed' },
];

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'title_asc', label: 'Title A–Z' },
  { value: 'title_desc', label: 'Title Z–A' },
];

export function Library() {
  const navigate = useNavigate();

  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({});
  const [totalLibrarySize, setTotalLibrarySize] = useState(0);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 12, totalPages: 1 });

  const [category, setCategory] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const [detailItem, setDetailItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [forceDeleteNeeded, setForceDeleteNeeded] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchLibrary = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await getLibraryRequest({
        q: search.trim(),
        category,
        status: statusFilter,
        sort: sortBy,
        page,
        limit: 12,
      });
      const data = res?.data || {};
      setItems(data.items || []);
      setCounts(data.counts || {});
      setTotalLibrarySize(data.totalLibrarySize || 0);
      setPagination(data.pagination || { total: 0, page: 1, limit: 12, totalPages: 1 });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load your library.');
      setError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, [search, category, statusFilter, sortBy, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLibrary();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchLibrary]);

  const handleCategoryChange = (nextCategory) => {
    setCategory(nextCategory);
    setPage(1);
  };

  const handleResetFilters = () => {
    setSearch('');
    setCategory('all');
    setStatusFilter('all');
    setSortBy('newest');
    setPage(1);
  };

  const requestDeleteItem = (item) => {
    setSuccessMessage('');
    setError('');
    setForceDeleteNeeded(Boolean(item.category === 'documents' && item.referencedBy?.total > 0));
    setDeleteTarget(item);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setError('');

    try {
      await deleteLibraryItemRequest(deleteTarget.category, deleteTarget.id, {
        force: forceDeleteNeeded,
      });
      setSuccessMessage(`Removed "${deleteTarget.title}" from your library.`);
      if (detailItem?.id === deleteTarget.id) {
        setDetailItem(null);
      }
      setDeleteTarget(null);
      setForceDeleteNeeded(false);
      await fetchLibrary();
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to remove item from library.');
      if (parsed.code === 'DOCUMENT_REFERENCED_IN_MODULES') {
        setForceDeleteNeeded(true);
      } else {
        setError(parsed.message);
        setDeleteTarget(null);
        setForceDeleteNeeded(false);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const hasActiveFilters =
    Boolean(search.trim()) || category !== 'all' || statusFilter !== 'all' || sortBy !== 'newest';

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#171411]">My Library</h2>
          <p className="mt-1 text-sm text-[#625644]">
            Browse, search, filter, and manage your uploaded PDFs, Knowledge Maps, Learning Paths,
            AI Chats, Quizzes, Answer Papers, and Key Insights ({totalLibrarySize} total saved).
          </p>
        </div>

        <div className="flex flex-wrap shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={fetchLibrary}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#171411] hover:border-violet-500/40 disabled:opacity-50"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link
            to="/document-analysis"
            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-violet-500"
          >
            <span>Upload PDF</span>
            <FiArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Search, Filter & Sort Controls */}
      <section className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-4">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <FiSearch
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#625644]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by title, filename, category, or summary..."
              aria-label="Search library items"
              className="w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] py-2 pl-9 pr-3 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by status"
              className="w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
              aria-label="Sort library items"
              className="w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {CATEGORY_ORDER.map((catKey) => {
            const meta = CATEGORY_META[catKey];
            const count = counts[catKey] ?? 0;
            const active = category === catKey;
            return (
              <button
                key={catKey}
                type="button"
                onClick={() => handleCategoryChange(catKey)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border-violet-500/55 bg-violet-600/20 text-violet-800'
                    : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
                }`}
              >
                {meta.label} ({count})
              </button>
            );
          })}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-xl border border-[#C8AF8A] px-3 py-1.5 text-[11px] text-[#2D261E] hover:text-[#171411]"
            >
              <FiFilter className="h-3 w-3" />
              <span>Clear filters</span>
            </button>
          )}
        </div>
      </section>

      {error && (
        <AlertBanner
          variant="error"
          message={error}
          action={
            <button
              type="button"
              onClick={fetchLibrary}
              className="rounded-lg border border-rose-400/30 px-2.5 py-1 text-xs hover:bg-rose-500/20"
            >
              Retry
            </button>
          }
        />
      )}
      {successMessage && <AlertBanner variant="success" message={successMessage} />}

      {/* Library Grid / States */}
      {isLoading ? (
        <LoadingSpinner label="Loading your KNOWORA library..." />
      ) : totalLibrarySize === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644]">
            <FiFolder className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[#171411]">Your library is empty</h3>
          <p className="mt-1 max-w-md text-xs text-[#625644]">
            Upload PDFs in Document Analysis or evaluate handwritten answer sheets to build your
            personal knowledge library.
          </p>
          <Link
            to="/document-analysis"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-500"
          >
            <span>Go to Document Analysis</span>
            <FiArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644]">
            <FiSearch className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[#171411]">No matching items found</h3>
          <p className="mt-1 max-w-md text-xs text-[#625644]">
            Try adjusting your search query, status filter, or category tab.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-4 py-2 text-xs font-medium text-[#171411] hover:border-violet-500/40"
            >
              Reset all filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => {
              const meta = CATEGORY_META[item.category] || CATEGORY_META.documents;
              const Icon = meta.icon;
              return (
                <article
                  key={`${item.category}-${item.id}`}
                  className="flex flex-col justify-between rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 transition hover:border-[#C8AF8A]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${meta.accent}`}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="rounded-md border border-[#D4BE9D] bg-[#FAEFDD] px-2 py-0.5 text-[10px] font-medium text-[#2D261E]">
                          {item.categoryLabel}
                        </span>
                      </div>

                      {item.status && item.status !== 'saved' ? (
                        <StatusBadge status={item.status} />
                      ) : (
                        <span className="rounded-full border border-[#C8AF8A] bg-[#E5D3B3] px-2 py-0.5 text-[10px] font-medium text-[#2D261E]">
                          Saved
                        </span>
                      )}
                    </div>

                    <h3 className="mt-3 line-clamp-1 text-sm font-semibold text-[#171411]">
                      {item.title}
                    </h3>
                    {item.subtitle && (
                      <p className="mt-0.5 truncate text-xs text-[#625644]">{item.subtitle}</p>
                    )}

                    <div className="mt-2.5 space-y-1 text-[11px] text-[#625644]">
                      <p>
                        {item.fileType}
                        {item.fileSize ? ` • ${formatFileSize(item.fileSize)}` : ''}
                        {item.metaText ? ` • ${item.metaText}` : ''}
                      </p>
                      <p>Added {formatDateTime(item.createdAt)}</p>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center gap-2 border-t border-[#D4BE9D] pt-3">
                    <button
                      type="button"
                      onClick={() => navigate(item.openPath)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#171411] transition hover:border-violet-500/45 hover:text-[#171411]"
                    >
                      <span>Open</span>
                      <FiArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setDetailItem(item)}
                      aria-label={`Inspect details for ${item.title}`}
                      title="Inspect details"
                      className="inline-flex items-center justify-center rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-2 text-[#2D261E] transition hover:border-blue-500/40 hover:text-blue-800"
                    >
                      <FiInfo className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => requestDeleteItem(item)}
                      disabled={!item.canDeleteDirectly}
                      aria-label={`Remove ${item.title}`}
                      title={
                        item.canDeleteDirectly
                          ? 'Remove from library'
                          : 'Cannot delete while processing'
                      }
                      className="inline-flex items-center justify-center rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-2 text-[#625644] transition hover:border-rose-500/40 hover:text-rose-800 disabled:opacity-40"
                    >
                      <FiTrash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Pagination */}
          {pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] px-4 py-3 text-xs">
              <span className="text-[#625644]">
                Showing page <strong className="text-[#171411]">{pagination.page}</strong> of{' '}
                <strong className="text-[#171411]">{pagination.totalPages}</strong> ({pagination.total}{' '}
                matching items)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={pagination.page <= 1}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-1.5 text-[#171411] hover:border-violet-500/40 disabled:opacity-40"
                >
                  <FiChevronLeft className="h-3.5 w-3.5" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  disabled={pagination.page >= pagination.totalPages}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-1.5 text-[#171411] hover:border-violet-500/40 disabled:opacity-40"
                >
                  <span>Next</span>
                  <FiChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Item Details Modal */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#171411]/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="library-detail-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="rounded-md border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-800">
                  {detailItem.categoryLabel}
                </span>
                <h3 id="library-detail-title" className="mt-2 text-base font-semibold text-[#171411]">
                  {detailItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                aria-label="Close details dialog"
                className="rounded-lg p-1 text-[#625644] hover:bg-[#E7D4B5] hover:text-[#171411]"
              >
                <FiX className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 text-xs text-[#2D261E]">
              {detailItem.subtitle && (
                <p>
                  <strong className="text-[#625644]">Source / File:</strong> {detailItem.subtitle}
                </p>
              )}
              <p>
                <strong className="text-[#625644]">Type:</strong> {detailItem.fileType}
              </p>
              {detailItem.pageCount && (
                <p>
                  <strong className="text-[#625644]">Pages:</strong> {detailItem.pageCount}
                </p>
              )}
              {detailItem.fileSize && (
                <p>
                  <strong className="text-[#625644]">File Size:</strong>{' '}
                  {formatFileSize(detailItem.fileSize)}
                </p>
              )}
              {detailItem.metaText && (
                <p>
                  <strong className="text-[#625644]">Details:</strong> {detailItem.metaText}
                </p>
              )}
              <p>
                <strong className="text-[#625644]">Created:</strong>{' '}
                {formatDateTime(detailItem.createdAt)}
              </p>
              {detailItem.description && (
                <p className="pt-1 text-[#171411] leading-relaxed">{detailItem.description}</p>
              )}
              {detailItem.category === 'documents' && detailItem.referencedBy?.total > 0 && (
                <p className="pt-1 text-amber-800">
                  Referenced by {detailItem.referencedBy.total} study resource(s) (Maps:{' '}
                  {detailItem.referencedBy.knowledgeMaps}, Paths:{' '}
                  {detailItem.referencedBy.learningPaths}, Chats:{' '}
                  {detailItem.referencedBy.chatSessions}, Quizzes:{' '}
                  {detailItem.referencedBy.quizzes}, Insights:{' '}
                  {detailItem.referencedBy.keyInsights}).
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-4 py-2 text-xs font-medium text-[#171411] hover:bg-[#E7D4B5]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailItem.openPath;
                  setDetailItem(null);
                  navigate(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-500"
              >
                <span>Open in Module</span>
                <FiArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={
          forceDeleteNeeded
            ? 'Document Referenced by Study Modules'
            : `Remove ${deleteTarget?.categoryLabel || 'Item'}`
        }
        message={
          deleteTarget
            ? forceDeleteNeeded
              ? `"${deleteTarget.title}" is currently referenced by ${
                  deleteTarget.referencedBy?.total || 'one or more'
                } saved study item(s). Permanently deleting this PDF will remove the stored document file while leaving your historical records intact. Proceed with deletion?`
              : deleteTarget.category === 'documents'
                ? `Are you sure you want to permanently delete "${deleteTarget.title}" and its stored PDF file?`
                : `Are you sure you want to remove "${deleteTarget.title}"? Underlying uploaded source PDFs will not be deleted.`
            : ''
        }
        confirmLabel={forceDeleteNeeded ? 'Permanently Delete PDF' : 'Remove Item'}
        isProcessing={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteTarget(null);
          setForceDeleteNeeded(false);
        }}
      />
    </div>
  );
}
