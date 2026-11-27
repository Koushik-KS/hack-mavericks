import { useCallback, useEffect, useState } from 'react';
import {
  FiAlertTriangle,
  FiBookOpen,
  FiChevronDown,
  FiChevronRight,
  FiCpu,
  FiEye,
  FiFileText,
  FiLayers,
  FiList,
  FiLoader,
  FiRefreshCw,
  FiSearch,
  FiTag,
  FiTrash2,
} from 'react-icons/fi';
import {
  getDocumentContentRequest,
  getDocumentRequest,
} from '../../services/documentService.js';
import { extractApiError } from '../../services/api.js';
import { AlertBanner } from '../common/AlertBanner.jsx';
import { LoadingSpinner } from '../common/LoadingSpinner.jsx';
import {
  StatusBadge,
  formatDateTime,
  formatFileSize,
  isProcessingStatus,
} from './StatusBadge.jsx';
import { PdfViewer } from './PdfViewer.jsx';

const TABS = [
  { id: 'overview', label: 'Analysis Overview', icon: FiLayers },
  { id: 'summary', label: 'Summary', icon: FiBookOpen },
  { id: 'concepts', label: 'Key Concepts', icon: FiTag },
  { id: 'topics', label: 'Topics & Outline', icon: FiList },
  { id: 'content', label: 'Extracted Content', icon: FiFileText },
  { id: 'pdf', label: 'PDF Viewer', icon: FiEye },
];

export function DocumentDetailView({
  documentSummary,
  onReanalyze,
  reanalyzingId,
  onRequestDelete,
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [fullDocument, setFullDocument] = useState(null);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [docError, setDocError] = useState('');

  const [selectedConceptIndex, setSelectedConceptIndex] = useState(0);
  const [expandedTopics, setExpandedTopics] = useState({});

  // Extracted content state
  const [contentData, setContentData] = useState(null);
  const [contentSearch, setContentSearch] = useState('');
  const [isLoadingContent, setIsLoadingContent] = useState(false);
  const [contentError, setContentError] = useState('');
  const [activeContentPage, setActiveContentPage] = useState(1);

  // Target page for PDF Viewer when jumping from a citation pill
  const [pdfTargetPage, setPdfTargetPage] = useState(1);

  const documentId = documentSummary?.id;

  const fetchDetail = useCallback(async () => {
    if (!documentId) return;
    setIsLoadingDoc(true);
    setDocError('');
    try {
      const res = await getDocumentRequest(documentId);
      setFullDocument(res?.data?.document || null);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to load document analysis.');
      setDocError(parsed.message);
    } finally {
      setIsLoadingDoc(false);
    }
  }, [documentId]);

  useEffect(() => {
    setFullDocument(null);
    setContentData(null);
    setSelectedConceptIndex(0);
    setExpandedTopics({});
    setActiveContentPage(1);
    setPdfTargetPage(1);
    setContentSearch('');
    fetchDetail();
  }, [documentId, documentSummary?.status, documentSummary?.analyzedAt, fetchDetail]);

  const fetchExtractedContent = useCallback(
    async (searchTerm = '') => {
      if (!documentId) return;
      setIsLoadingContent(true);
      setContentError('');
      try {
        const res = await getDocumentContentRequest(
          documentId,
          searchTerm ? { q: searchTerm } : {}
        );
        const data = res?.data || null;
        setContentData(data);
        if (data?.pages?.length > 0) {
          setActiveContentPage(data.pages[0].pageNumber);
        }
      } catch (error) {
        const parsed = extractApiError(error, 'Failed to load extracted text.');
        setContentError(parsed.message);
      } finally {
        setIsLoadingContent(false);
      }
    },
    [documentId]
  );

  useEffect(() => {
    if (activeTab === 'content' && !contentData && documentId) {
      fetchExtractedContent('');
    }
  }, [activeTab, contentData, documentId, fetchExtractedContent]);

  if (!documentSummary) {
    return (
      <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-slate-800/90 bg-[#0d1224] p-8 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
          <FiFileText className="h-6 w-6" aria-hidden="true" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-white">Select a document to inspect</h3>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
          Choose an uploaded PDF from the list on the left—or upload a new study document above—to
          explore its AI-generated summary, key concepts, topic hierarchy, extracted pages, and
          original PDF.
        </p>
      </div>
    );
  }

  const doc = fullDocument || documentSummary;
  const processing = isProcessingStatus(doc.status);
  const analysis = doc.analysis || {};
  const keyConcepts = analysis.keyConcepts || [];
  const topics = analysis.topics || [];
  const outline = analysis.outline || [];
  const warnings = [
    ...(doc.extractionMeta?.warnings || []),
    ...(analysis.analysisWarnings || []),
  ];
  const uniqueWarnings = [...new Set(warnings)];

  const jumpToPdfPage = (pageNumber) => {
    setPdfTargetPage(pageNumber);
    setActiveTab('pdf');
  };

  const renderPagePills = (pages = []) => {
    if (!pages || pages.length === 0) return null;
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-slate-500">Pages:</span>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => jumpToPdfPage(p)}
            title={`Open page ${p} in PDF Viewer`}
            className="rounded-md border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 text-[11px] font-medium text-blue-300 transition hover:bg-blue-500/20"
          >
            p.{p}
          </button>
        ))}
      </div>
    );
  };

  const selectedConcept = keyConcepts[selectedConceptIndex] || keyConcepts[0] || null;

  return (
    <section className="rounded-2xl border border-slate-800/90 bg-[#0d1224] overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-800/80 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={doc.status} />
              {analysis.aiGenerated && doc.status === 'completed' && (
                <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
                  <FiCpu className="h-3 w-3" aria-hidden="true" />
                  AI-Generated ({analysis.modelUsed || 'Gemini'})
                </span>
              )}
              {analysis.documentType && doc.status === 'completed' && (
                <span className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 text-[11px] text-slate-300">
                  {analysis.documentType}
                </span>
              )}
            </div>
            <h2 className="mt-2.5 break-words text-lg font-semibold text-white sm:text-xl">
              {doc.title}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {doc.originalFilename} • {formatFileSize(doc.fileSize)} •{' '}
              {doc.pageCount > 0 ? `${doc.pageCount} pages` : 'Page count pending'} • Uploaded{' '}
              {formatDateTime(doc.uploadedAt || doc.createdAt)}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onReanalyze(doc.id)}
              disabled={processing || reanalyzingId === doc.id}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-violet-500/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FiRefreshCw
                className={`h-3.5 w-3.5 ${
                  processing || reanalyzingId === doc.id ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>{doc.status === 'failed' ? 'Retry Analysis' : 'Reanalyze'}</span>
            </button>

            <button
              type="button"
              onClick={() => onRequestDelete(doc)}
              disabled={processing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#090d1b] px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>
        </div>

        {/* Processing / Failure Status Banners */}
        {processing && (
          <div className="mt-4 flex items-center gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-3 text-xs text-violet-200">
            <FiLoader className="h-4 w-4 shrink-0 animate-spin text-violet-400" aria-hidden="true" />
            <span>
              {doc.status === 'uploaded' && 'Queued for text extraction and Gemini AI analysis...'}
              {doc.status === 'extracting' && 'Extracting text page by page from your PDF...'}
              {doc.status === 'analyzing' &&
                'Generating grounded summary, key concepts, topics, and outline with Gemini AI...'}
            </span>
          </div>
        )}

        {doc.status === 'failed' && doc.error?.message && (
          <AlertBanner
            variant="error"
            message={doc.error.message}
            className="mt-4"
            action={
              <button
                type="button"
                onClick={() => onReanalyze(doc.id)}
                disabled={reanalyzingId === doc.id}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-100 hover:bg-rose-500/25"
              >
                <FiRefreshCw className="h-3 w-3" />
                Retry
              </button>
            }
          />
        )}

        {docError && <AlertBanner variant="error" message={docError} className="mt-4" />}
      </div>

      {/* Navigation Tabs */}
      <div className="flex overflow-x-auto border-b border-slate-800/80 bg-[#0a0f1f] px-3">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-3 text-xs font-medium transition ${
                active
                  ? 'border-violet-500 text-violet-200'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="p-5">
        {isLoadingDoc && !fullDocument ? (
          <LoadingSpinner label="Loading analysis details..." />
        ) : null}

        {/* 1. ANALYSIS OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {doc.status !== 'completed' ? (
              <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-6 text-center">
                <p className="text-sm font-medium text-slate-200">
                  {processing
                    ? 'Analysis is currently in progress.'
                    : 'Analysis has not completed for this document.'}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  You can inspect the original document in the PDF Viewer tab while waiting or retry
                  analysis above.
                </p>
              </div>
            ) : (
              <>
                {uniqueWarnings.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
                    <div className="flex items-center gap-2 font-semibold">
                      <FiAlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
                      <span>Analysis Notes & Limitations</span>
                    </div>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {uniqueWarnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-3.5">
                    <p className="text-[11px] text-slate-400">Pages</p>
                    <p className="mt-1 text-lg font-semibold text-white">{doc.pageCount || 0}</p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-3.5">
                    <p className="text-[11px] text-slate-400">Key Concepts</p>
                    <p className="mt-1 text-lg font-semibold text-white">{keyConcepts.length}</p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-3.5">
                    <p className="text-[11px] text-slate-400">Topics</p>
                    <p className="mt-1 text-lg font-semibold text-white">{topics.length}</p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-3.5">
                    <p className="text-[11px] text-slate-400">Difficulty</p>
                    <p className="mt-1 text-lg font-semibold text-white">
                      {analysis.difficulty || 'Unspecified'}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                      Overview
                    </h4>
                    <span className="text-[11px] text-slate-500">
                      Analyzed {formatDateTime(doc.analyzedAt)}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-200">{analysis.overview}</p>
                </div>

                {analysis.summary && (
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4 space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                      Executive Summary
                    </h4>
                    <p className="text-sm leading-relaxed text-slate-300 whitespace-pre-line">
                      {analysis.summary}
                    </p>
                  </div>
                )}

                {analysis.importantTakeaways?.length > 0 && (
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                      Important Takeaways
                    </h4>
                    <ul className="mt-3 space-y-2">
                      {analysis.importantTakeaways.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-200">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-400" />
                          <span className="leading-relaxed">{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 2. SUMMARY */}
        {activeTab === 'summary' && (
          <div className="space-y-4">
            {doc.status !== 'completed' ? (
              <p className="text-sm text-slate-400">
                Summary will appear once AI analysis completes.
              </p>
            ) : (
              <>
                {analysis.purpose && (
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                      Main Purpose
                    </h4>
                    <p className="mt-2 text-sm leading-relaxed text-slate-200">
                      {analysis.purpose}
                    </p>
                  </div>
                )}

                <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                    Detailed Summary
                  </h4>
                  <p className="mt-2 text-sm leading-relaxed text-slate-200 whitespace-pre-line">
                    {analysis.summary}
                  </p>
                </div>

                {analysis.mainIdeas?.length > 0 && (
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                      Main Ideas
                    </h4>
                    <ul className="mt-2.5 space-y-2">
                      {analysis.mainIdeas.map((idea, i) => (
                        <li key={i} className="flex items-start gap-2.5 text-sm text-slate-200">
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-teal-500/15 text-[11px] font-semibold text-teal-300">
                            {i + 1}
                          </span>
                          <span className="leading-relaxed">{idea}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {analysis.supportingPoints?.length > 0 && (
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Supporting Points
                    </h4>
                    <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm text-slate-300">
                      {analysis.supportingPoints.map((pt, i) => (
                        <li key={i} className="leading-relaxed">
                          {pt}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {analysis.conclusion && (
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                      Conclusion & Overall Takeaway
                    </h4>
                    <p className="mt-2 text-sm leading-relaxed text-slate-200">
                      {analysis.conclusion}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 3. KEY CONCEPTS */}
        {activeTab === 'concepts' && (
          <div>
            {doc.status !== 'completed' ? (
              <p className="text-sm text-slate-400">
                Key concepts will appear once AI analysis completes.
              </p>
            ) : keyConcepts.length === 0 ? (
              <p className="text-sm text-slate-400">
                No distinct key concepts were extracted from this document.
              </p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-12">
                <div className="space-y-2 lg:col-span-5 max-h-[460px] overflow-y-auto pr-1">
                  {keyConcepts.map((concept, idx) => {
                    const isActive = idx === selectedConceptIndex;
                    return (
                      <button
                        key={`${concept.name}-${idx}`}
                        type="button"
                        onClick={() => setSelectedConceptIndex(idx)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          isActive
                            ? 'border-violet-500/50 bg-violet-600/15 text-white'
                            : 'border-slate-800 bg-[#090d1b] text-slate-300 hover:border-slate-700 hover:text-white'
                        }`}
                      >
                        <p className="text-sm font-medium">{concept.name}</p>
                        {concept.sourcePages?.length > 0 && (
                          <p className="mt-1 text-[11px] text-slate-400">
                            Source page{concept.sourcePages.length > 1 ? 's' : ''}:{' '}
                            {concept.sourcePages.join(', ')}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="lg:col-span-7">
                  {selectedConcept && (
                    <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                        <h4 className="text-base font-semibold text-white">
                          {selectedConcept.name}
                        </h4>
                        {renderPagePills(selectedConcept.sourcePages)}
                      </div>

                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                          Definition
                        </p>
                        <p className="mt-1.5 text-sm leading-relaxed text-slate-200">
                          {selectedConcept.definition || 'No definition provided.'}
                        </p>
                      </div>

                      {selectedConcept.importance && (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                            Why It Matters
                          </p>
                          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                            {selectedConcept.importance}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 4. TOPICS & SUBTOPICS + OUTLINE */}
        {activeTab === 'topics' && (
          <div className="space-y-6">
            {doc.status !== 'completed' ? (
              <p className="text-sm text-slate-400">
                Topics and document outline will appear once AI analysis completes.
              </p>
            ) : (
              <>
                <div>
                  <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-violet-300">
                    Topics & Subtopics Hierarchy
                  </h4>
                  {topics.length === 0 ? (
                    <p className="text-sm text-slate-400">No structured topics identified.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {topics.map((topic, idx) => {
                        const isOpen = expandedTopics[idx] ?? true;
                        return (
                          <div
                            key={`${topic.name}-${idx}`}
                            className="rounded-xl border border-slate-800 bg-[#090d1b] overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedTopics((prev) => ({ ...prev, [idx]: !isOpen }))
                              }
                              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-slate-800/30"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {isOpen ? (
                                  <FiChevronDown className="h-4 w-4 shrink-0 text-violet-400" />
                                ) : (
                                  <FiChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                                )}
                                <span className="text-sm font-semibold text-white">
                                  {topic.name}
                                </span>
                              </div>
                              <span className="shrink-0 text-[11px] text-slate-400">
                                {topic.subtopics?.length || 0} subtopics
                              </span>
                            </button>

                            {isOpen && (
                              <div className="border-t border-slate-800/80 px-4 py-3 space-y-3">
                                {topic.description && (
                                  <p className="text-xs leading-relaxed text-slate-300">
                                    {topic.description}
                                  </p>
                                )}
                                {topic.subtopics?.length > 0 && (
                                  <ul className="space-y-1.5 border-l-2 border-violet-500/30 pl-3.5">
                                    {topic.subtopics.map((sub, sIdx) => (
                                      <li key={sIdx} className="text-xs text-slate-200">
                                        {sub}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                {renderPagePills(topic.sourcePages)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                      Document Structure & Outline
                    </h4>
                    <span className="text-[11px] text-slate-500">
                      Distinguishes directly extracted PDF headings from AI-inferred structure
                    </span>
                  </div>

                  {outline.length === 0 ? (
                    <p className="text-sm text-slate-400">No document outline available.</p>
                  ) : (
                    <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-[#090d1b]">
                      {outline.map((item, idx) => (
                        <div key={`${item.heading}-${idx}`} className="p-4 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-white">
                                {item.heading}
                              </span>
                              <span
                                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                                  item.sourceType === 'extracted'
                                    ? 'border-teal-500/30 bg-teal-500/10 text-teal-300'
                                    : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300'
                                }`}
                              >
                                {item.sourceType === 'extracted'
                                  ? 'Directly extracted'
                                  : 'AI-inferred'}
                              </span>
                            </div>
                            {renderPagePills(item.sourcePages)}
                          </div>
                          {item.description && (
                            <p className="text-xs leading-relaxed text-slate-400">
                              {item.description}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* 5. EXTRACTED CONTENT */}
        {activeTab === 'content' && (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchExtractedContent(contentSearch);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="relative flex-1 min-w-[200px]">
                <FiSearch
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={contentSearch}
                  onChange={(e) => setContentSearch(e.target.value)}
                  placeholder="Search within extracted text..."
                  className="w-full rounded-xl border border-slate-800 bg-[#090d1b] py-2 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 focus:border-violet-500/60 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl border border-slate-700 bg-[#121933] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-violet-500/40"
              >
                Search
              </button>
              {contentSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setContentSearch('');
                    fetchExtractedContent('');
                  }}
                  className="rounded-xl border border-slate-800 px-3 py-2 text-xs text-slate-400 hover:text-white"
                >
                  Clear
                </button>
              )}
            </form>

            {contentData?.isPartial && (
              <AlertBanner
                variant="info"
                message={
                  contentData.warnings?.[0] ||
                  'Only part of this document was extracted due to page limits.'
                }
              />
            )}

            {isLoadingContent && <LoadingSpinner label="Loading extracted pages..." />}
            {contentError && <AlertBanner variant="error" message={contentError} />}

            {!isLoadingContent && !contentError && contentData && (
              <>
                {contentData.pages.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-8 text-center text-xs text-slate-400">
                    {contentSearch
                      ? 'No pages matched your search term.'
                      : 'No extracted page text is available for this document yet.'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Page Selector Pills */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-slate-400 mr-1">Page:</span>
                      {contentData.pages.map((p) => (
                        <button
                          key={p.pageNumber}
                          type="button"
                          onClick={() => setActiveContentPage(p.pageNumber)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                            activeContentPage === p.pageNumber
                              ? 'border-violet-500/50 bg-violet-600/20 text-violet-200'
                              : 'border-slate-800 bg-[#090d1b] text-slate-400 hover:text-white'
                          }`}
                        >
                          {p.pageNumber}
                        </button>
                      ))}
                    </div>

                    {/* Selected Page Text */}
                    {contentData.pages
                      .filter((p) => p.pageNumber === activeContentPage)
                      .map((p) => (
                        <div
                          key={p.pageNumber}
                          className="rounded-xl border border-slate-800 bg-[#090d1b] p-4"
                        >
                          <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2">
                            <span className="text-xs font-semibold text-violet-300">
                              Page {p.pageNumber} of {contentData.pageCount}
                            </span>
                            <button
                              type="button"
                              onClick={() => jumpToPdfPage(p.pageNumber)}
                              className="text-xs font-medium text-blue-400 hover:text-blue-300"
                            >
                              Open in PDF Viewer
                            </button>
                          </div>
                          <pre className="max-h-[480px] overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200">
                            {p.text || '[No extractable text on this page]'}
                          </pre>
                        </div>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 6. PDF VIEWER */}
        {activeTab === 'pdf' && <PdfViewer documentId={doc.id} initialPage={pdfTargetPage} />}
      </div>
    </section>
  );
}
