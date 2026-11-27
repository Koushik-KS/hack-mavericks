import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FiUploadCloud } from 'react-icons/fi';
import {
  deleteDocumentRequest,
  listDocumentsRequest,
  reanalyzeDocumentRequest,
} from '../services/documentService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { DocumentUploader } from '../components/documents/DocumentUploader.jsx';
import { DocumentList } from '../components/documents/DocumentList.jsx';
import { DocumentDetailView } from '../components/documents/DocumentDetailView.jsx';
import { isProcessingStatus } from '../components/documents/StatusBadge.jsx';

export function DocumentAnalysis() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDocRef = useRef(searchParams.get('doc') || '');

  const [documents, setDocuments] = useState([]);
  const [totalAllDocuments, setTotalAllDocuments] = useState(0);
  const [selectedId, setSelectedId] = useState(initialDocRef.current);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('newest');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [showUploader, setShowUploader] = useState(true);

  const [reanalyzingId, setReanalyzingId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchDocuments = useCallback(
    async ({ silent = false, overrideStatus = null } = {}) => {
      if (!silent) {
        setIsRefreshing(true);
      }
      setError('');
      try {
        const effectiveStatus = overrideStatus ?? statusFilter;
        const params = {
          sort: sortOrder,
        };
        if (searchQuery.trim()) {
          params.q = searchQuery.trim();
        }
        if (effectiveStatus && effectiveStatus !== 'all') {
          params.status = effectiveStatus;
        }

        const res = await listDocumentsRequest(params);
        const list = res?.data?.documents || [];
        const totalAll = res?.data?.pagination?.totalAllDocuments ?? list.length;

        setDocuments(list);
        setTotalAllDocuments(totalAll);
        setSelectedId((prev) => {
          if (prev && list.some((d) => d.id === prev)) return prev;
          if (initialDocRef.current && list.some((d) => d.id === initialDocRef.current)) {
            return initialDocRef.current;
          }
          return list[0]?.id || '';
        });
      } catch (err) {
        const parsed = extractApiError(err, 'Failed to load documents.');
        setError(parsed.message);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [searchQuery, statusFilter, sortOrder]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDocuments();
    }, 150);
    return () => clearTimeout(timer);
  }, [fetchDocuments]);

  // Poll automatically while any document is uploaded/extracting/analyzing
  const hasProcessingDocs = useMemo(
    () => documents.some((doc) => isProcessingStatus(doc.status)),
    [documents]
  );

  useEffect(() => {
    if (!hasProcessingDocs) return undefined;
    const interval = setInterval(() => {
      fetchDocuments({ silent: true });
    }, 2500);
    return () => clearInterval(interval);
  }, [hasProcessingDocs, fetchDocuments]);

  const documentsById = useMemo(
    () => Object.fromEntries(documents.map((d) => [d.id, d])),
    [documents]
  );

  const selectedDocument = useMemo(
    () => documents.find((d) => d.id === selectedId) || null,
    [documents, selectedId]
  );

  const handleSelectDocument = (docId) => {
    setSelectedId(docId);
    initialDocRef.current = docId || '';
    setSearchParams(docId ? { doc: docId } : {}, { replace: true });
  };

  const handleUploadCompleted = (createdDocs = []) => {
    if (createdDocs.length > 0 && createdDocs[0]?.id) {
      handleSelectDocument(createdDocs[0].id);
    }
    if (statusFilter !== 'all' && statusFilter !== 'uploaded') {
      setStatusFilter('all');
      fetchDocuments({ overrideStatus: 'all' });
    } else {
      fetchDocuments();
    }
  };

  const handleReanalyze = async (docId) => {
    setReanalyzingId(docId);
    setError('');
    try {
      await reanalyzeDocumentRequest(docId);
      await fetchDocuments({ silent: true });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to start reanalysis.');
      setError(parsed.message);
    } finally {
      setReanalyzingId('');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    setError('');
    try {
      await deleteDocumentRequest(deleteTarget.id);
      if (selectedId === deleteTarget.id) {
        setSelectedId('');
        initialDocRef.current = '';
        setSearchParams({}, { replace: true });
      }
      setDeleteTarget(null);
      await fetchDocuments({ silent: true });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete document.');
      setError(parsed.message);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight text-white">Document Analysis</h2>
          <p className="text-sm text-slate-400">
            Upload PDF study materials to analyze their structure, topics, summaries, and key
            concepts independently.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowUploader((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-400/50"
        >
          <FiUploadCloud className="h-4 w-4" aria-hidden="true" />
          <span>{showUploader ? 'Hide Upload Area' : 'Upload PDFs'}</span>
        </button>
      </section>

      {error && <AlertBanner variant="error" message={error} />}

      {showUploader && (
        <DocumentUploader
          documentsById={documentsById}
          onUploadCompleted={handleUploadCompleted}
          onSelectDocument={handleSelectDocument}
        />
      )}

      {/* Master-Detail Workspace */}
      {isLoading ? (
        <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-10 text-center text-xs text-slate-400">
          Loading your documents...
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-4">
            <DocumentList
              documents={documents}
              totalAllDocuments={totalAllDocuments}
              selectedId={selectedId}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              sortOrder={sortOrder}
              onSortOrderChange={setSortOrder}
              onRefresh={() => fetchDocuments()}
              isRefreshing={isRefreshing}
              onSelectDocument={handleSelectDocument}
              onReanalyze={handleReanalyze}
              reanalyzingId={reanalyzingId}
              onRequestDelete={setDeleteTarget}
            />
          </div>

          <div className="lg:col-span-8 min-w-0">
            <DocumentDetailView
              documentSummary={selectedDocument}
              onReanalyze={handleReanalyze}
              reanalyzingId={reanalyzingId}
              onRequestDelete={setDeleteTarget}
            />
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete document permanently?"
        message={`This will remove "${
          deleteTarget?.title || deleteTarget?.originalFilename || 'this document'
        }", its extracted text, and its saved AI analysis. This action cannot be undone.`}
        confirmLabel="Delete Document"
        isProcessing={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !isDeleting && setDeleteTarget(null)}
      />
    </div>
  );
}
