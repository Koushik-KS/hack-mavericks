import {
  FiFileText,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
} from 'react-icons/fi';
import {
  StatusBadge,
  formatDateTime,
  formatFileSize,
  isProcessingStatus,
} from './StatusBadge.jsx';

export function DocumentList({
  documents,
  totalAllDocuments,
  selectedId,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  sortOrder,
  onSortOrderChange,
  onRefresh,
  isRefreshing,
  onSelectDocument,
  onReanalyze,
  reanalyzingId,
  onRequestDelete,
}) {
  const totalCount =
    typeof totalAllDocuments === 'number' ? totalAllDocuments : documents.length;

  return (
    <section className="flex flex-col rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5]">
      <div className="border-b border-[#D4BE9D] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#171411]">Your Documents</h3>
            <p className="text-[11px] text-[#625644]">
              {statusFilter !== 'all' || searchQuery
                ? `${documents.length} of ${totalCount} document${totalCount === 1 ? '' : 's'}`
                : `${totalCount} document${totalCount === 1 ? '' : 's'}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            title="Refresh documents"
            aria-label="Refresh documents"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#2D261E] transition hover:border-[#C8AF8A] hover:text-[#171411] disabled:opacity-50"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Search */}
        <div className="relative">
          <FiSearch
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#625644]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by title or filename..."
            aria-label="Search documents"
            className="w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] py-2 pl-8 pr-3 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
          />
        </div>

        {/* Filter & Sort */}
        <div className="grid grid-cols-2 gap-2">
          <select
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            aria-label="Filter by status"
            className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-2.5 py-1.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
          >
            <option value="all">All statuses</option>
            <option value="completed">Completed</option>
            <option value="uploaded">Uploaded</option>
            <option value="processing">Processing</option>
            <option value="failed">Failed</option>
          </select>

          <select
            value={sortOrder}
            onChange={(e) => onSortOrderChange(e.target.value)}
            aria-label="Sort documents"
            className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-2.5 py-1.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Title (A–Z)</option>
          </select>
        </div>
      </div>

      {/* Document Items */}
      <div className="max-h-[560px] overflow-y-auto divide-y divide-[#D4BE9D]/75">
        {documents.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644]">
              <FiFileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-xs font-medium text-[#171411]">No documents found</p>
            <p className="mt-1 max-w-[230px] text-[11px] leading-relaxed text-[#625644]">
              {searchQuery || statusFilter !== 'all'
                ? 'Try clearing your search or status filter.'
                : 'Upload a PDF above to extract text, analyze concepts, and inspect its structure.'}
            </p>
          </div>
        ) : (
          documents.map((doc) => {
            const isSelected = doc.id === selectedId;
            const processing = isProcessingStatus(doc.status);
            const isReanalyzing = reanalyzingId === doc.id;

            return (
              <div
                key={doc.id}
                className={`p-3.5 transition ${
                  isSelected ? 'bg-violet-600/10 border-l-2 border-l-violet-500' : 'hover:bg-[#EBD9BA]/55'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectDocument(doc.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectDocument(doc.id);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="line-clamp-1 text-xs font-semibold text-[#171411]">{doc.title}</p>
                    <StatusBadge status={doc.status} />
                  </div>
                  <p className="mt-1 truncate text-[11px] text-[#625644]">
                    {doc.originalFilename}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#625644]">
                    <span>{formatFileSize(doc.fileSize)}</span>
                    <span>•</span>
                    <span>{doc.pageCount > 0 ? `${doc.pageCount} pages` : 'Pending pages'}</span>
                    <span>•</span>
                    <span>{formatDateTime(doc.uploadedAt || doc.createdAt)}</span>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectDocument(doc.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      isSelected
                        ? 'bg-violet-600 text-white'
                        : 'border border-[#C8AF8A] bg-[#FAEFDD] text-[#171411] hover:border-violet-500/40'
                    }`}
                  >
                    {isSelected ? 'Selected' : 'Open Analysis'}
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onReanalyze(doc.id)}
                      disabled={processing || isReanalyzing}
                      title="Reanalyze document"
                      aria-label={`Reanalyze ${doc.title}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] px-2 py-1 text-[11px] text-[#2D261E] transition hover:border-violet-500/40 hover:text-violet-900 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <FiRefreshCw
                        className={`h-3 w-3 ${isReanalyzing ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Reanalyze</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRequestDelete(doc)}
                      disabled={processing}
                      title="Delete document"
                      aria-label={`Delete ${doc.title}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-800 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
