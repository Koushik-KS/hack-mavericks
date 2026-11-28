import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FiAlertCircle,
  FiAward,
  FiBookOpen,
  FiBookmark,
  FiCpu,
  FiExternalLink,
  FiGitBranch,
  FiInfo,
  FiLayers,
  FiLoader,
  FiPlus,
  FiRefreshCw,
  FiTool,
  FiTrash2,
  FiZap,
} from 'react-icons/fi';
import {
  deleteInsightRequest,
  generateInsightsRequest,
  getInsightRequest,
  listInsightsRequest,
  regenerateInsightRequest,
} from '../services/insightService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { DocumentContextSelector } from '../components/common/DocumentContextSelector.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { formatDateTime } from '../components/documents/StatusBadge.jsx';

const INSIGHT_CATEGORIES = [
  {
    key: 'coreTakeaways',
    label: 'Core Takeaways',
    icon: FiZap,
    accent: 'text-violet-800 border-violet-500/30 bg-violet-500/10',
  },
  {
    key: 'importantConcepts',
    label: 'Important Concepts',
    icon: FiLayers,
    accent: 'text-blue-800 border-blue-500/30 bg-blue-500/10',
  },
  {
    key: 'keyFactsAndFindings',
    label: 'Key Facts & Findings',
    icon: FiBookmark,
    accent: 'text-teal-800 border-teal-500/30 bg-teal-500/10',
  },
  {
    key: 'conceptConnections',
    label: 'Connections Between Concepts',
    icon: FiGitBranch,
    accent: 'text-indigo-800 border-indigo-500/30 bg-indigo-500/10',
  },
  {
    key: 'practicalApplications',
    label: 'Practical Applications',
    icon: FiTool,
    accent: 'text-emerald-800 border-emerald-500/30 bg-emerald-500/10',
  },
  {
    key: 'pointsToRemember',
    label: 'Important Points to Remember',
    icon: FiAlertCircle,
    accent: 'text-amber-800 border-amber-500/30 bg-amber-500/10',
  },
  {
    key: 'examAndResearchPoints',
    label: 'Potential Exam or Research Points',
    icon: FiAward,
    accent: 'text-rose-800 border-rose-500/30 bg-rose-500/10',
  },
];

export function KeyInsights() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialId = searchParams.get('id') || '';
  const initialDocParam = searchParams.get('doc') || '';

  const [savedSessions, setSavedSessions] = useState([]);
  const [activeInsight, setActiveInsight] = useState(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState('all');

  const [selectedDocIds, setSelectedDocIds] = useState(() =>
    initialDocParam ? [initialDocParam] : []
  );
  const [customTitle, setCustomTitle] = useState('');
  const [showBuilder, setShowBuilder] = useState(true);

  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingSession, setIsLoadingSession] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);

  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchSavedSessions = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const res = await listInsightsRequest();
      const list = res?.data?.insights || [];
      setSavedSessions(list);
      return list;
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load saved key insights.');
      setError(parsed.message);
      return [];
    } finally {
      setIsLoadingList(false);
    }
  }, []);

  const openSession = useCallback(
    async (insightId) => {
      if (!insightId) return;
      setIsLoadingSession(true);
      setError('');
      try {
        const res = await getInsightRequest(insightId);
        const sessionObj = res?.data?.insight || null;
        setActiveInsight(sessionObj);
        setActiveCategoryFilter('all');
        setSearchParams({ id: insightId }, { replace: true });
      } catch (err) {
        const parsed = extractApiError(err, 'Failed to open saved insights session.');
        setError(parsed.message);
      } finally {
        setIsLoadingSession(false);
      }
    },
    [setSearchParams]
  );

  useEffect(() => {
    (async () => {
      const list = await fetchSavedSessions();
      const targetId =
        initialId && list.some((item) => item.id === initialId) ? initialId : list[0]?.id;
      if (targetId) {
        await openSession(targetId);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGenerate = async () => {
    if (selectedDocIds.length === 0 || isGenerating) return;
    setIsGenerating(true);
    setError('');
    setInfoMessage('');

    try {
      const res = await generateInsightsRequest({
        documentIds: selectedDocIds,
        title: customTitle.trim(),
      });
      const insight = res?.data?.insight || null;
      const cached = Boolean(res?.data?.cached);

      if (insight) {
        setActiveInsight(insight);
        setActiveCategoryFilter('all');
        setCustomTitle('');
        setSearchParams({ id: insight.id }, { replace: true });
        setInfoMessage(
          cached
            ? 'Loaded existing saved insights session for these documents to avoid duplicates. Use Regenerate below to refresh.'
            : `Generated ${insight.summary?.totalInsightsCount || 0} structured insights across ${
                insight.summary?.activeCategoriesCount || 0
              } source-supported categories.`
        );
        await fetchSavedSessions();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to generate key insights.');
      setError(parsed.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRegenerate = async () => {
    if (!activeInsight || isRegenerating) return;
    setIsRegenerating(true);
    setError('');
    setInfoMessage('');

    try {
      const res = await regenerateInsightRequest(activeInsight.id);
      const updated = res?.data?.insight || null;
      if (updated) {
        setActiveInsight(updated);
        setActiveCategoryFilter('all');
        setInfoMessage('Key insights regenerated cleanly from source documents.');
        await fetchSavedSessions();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to regenerate key insights.');
      setError(parsed.message);
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setError('');

    try {
      await deleteInsightRequest(deleteTarget.id);
      const remaining = await fetchSavedSessions();
      if (activeInsight?.id === deleteTarget.id) {
        setActiveInsight(null);
        setSearchParams({}, { replace: true });
        if (remaining[0]?.id) {
          await openSession(remaining[0].id);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete saved insights session.');
      setError(parsed.message);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const populatedCategories = useMemo(() => {
    if (!activeInsight?.categories) return [];
    return INSIGHT_CATEGORIES.filter(
      (cat) => Array.isArray(activeInsight.categories[cat.key]) && activeInsight.categories[cat.key].length > 0
    );
  }, [activeInsight]);

  const visibleCategories = useMemo(() => {
    if (activeCategoryFilter === 'all') return populatedCategories;
    return populatedCategories.filter((cat) => cat.key === activeCategoryFilter);
  }, [populatedCategories, activeCategoryFilter]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#171411]">Key Insights</h2>
          <p className="mt-1 text-sm text-[#625644]">
            Distill core takeaways, concepts, factual findings, cross-concept links, and exam or
            research points directly from your analyzed PDFs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBuilder((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-violet-500"
        >
          <FiPlus className="h-4 w-4" aria-hidden="true" />
          <span>{showBuilder ? 'Hide Document Selector' : 'New Insights Session'}</span>
        </button>
      </section>

      {error && <AlertBanner variant="error" message={error} />}
      {infoMessage && <AlertBanner variant="info" message={infoMessage} />}

      {/* Context Builder & Saved Insight Sessions */}
      {showBuilder && (
        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 space-y-3">
            <DocumentContextSelector
              selectedIds={selectedDocIds}
              onChange={setSelectedDocIds}
              disabled={isGenerating}
              title="1. Select Source Documents"
              description="Choose one or more completed PDFs to synthesize structured key insights from."
            />

            <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-3">
              <div>
                <label
                  htmlFor="insight-custom-title"
                  className="block text-xs font-medium text-[#2D261E]"
                >
                  Session Title (optional)
                </label>
                <input
                  id="insight-custom-title"
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  disabled={isGenerating}
                  maxLength={180}
                  placeholder="Leave blank to auto-name from selected document(s)"
                  className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-xs text-[#625644]">
                  {selectedDocIds.length === 0
                    ? 'Select at least one analyzed PDF above.'
                    : `Ready to extract source-grounded insights from ${selectedDocIds.length} document${
                        selectedDocIds.length === 1 ? '' : 's'
                      }.`}
                </p>
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={selectedDocIds.length === 0 || isGenerating}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isGenerating ? (
                    <>
                      <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Extracting Insights...</span>
                    </>
                  ) : (
                    <>
                      <FiZap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Generate Key Insights</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#171411]">Saved Insight Sessions</h3>
              <span className="text-[11px] text-[#625644]">{savedSessions.length} saved</span>
            </div>

            {isLoadingList ? (
              <LoadingSpinner label="Loading saved sessions..." />
            ) : savedSessions.length === 0 ? (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-5 text-center text-xs text-[#625644]">
                No insight sessions saved yet. Select analyzed documents on the left to extract your
                first synthesis.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-[#D4BE9D]/75 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]">
                {savedSessions.map((session) => {
                  const isActive = activeInsight?.id === session.id;
                  return (
                    <div
                      key={session.id}
                      className={`flex items-center justify-between gap-2 p-3 transition ${
                        isActive ? 'bg-violet-600/15' : 'hover:bg-[#EBD9BA]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openSession(session.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-[#171411]">{session.title}</p>
                        <p className="mt-0.5 text-[11px] text-[#625644]">
                          {session.summary?.totalInsightsCount || 0} insights •{' '}
                          {session.summary?.activeCategoriesCount || 0} categories •{' '}
                          {formatDateTime(session.updatedAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(session)}
                        aria-label={`Delete ${session.title}`}
                        className="rounded-lg p-1.5 text-[#625644] hover:bg-rose-500/10 hover:text-rose-800"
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

      {/* Active Insights Workspace */}
      {isLoadingSession ? (
        <LoadingSpinner label="Loading key insights session..." />
      ) : !activeInsight ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-800">
            <FiZap className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[#171411]">No Insights Session Selected</h3>
          <p className="mt-1 max-w-md text-xs text-[#625644]">
            Select one or more analyzed documents above to generate distilled revision insights, or
            open a previous session from the right panel.
          </p>
        </div>
      ) : (
        <section className="space-y-5">
          {/* Active Session Summary Header */}
          <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-800">
                    <FiCpu className="h-3 w-3" aria-hidden="true" />
                    <span>{activeInsight.generationMeta?.modelUsed || 'Gemini'}</span>
                  </span>
                  <span className="text-[11px] text-[#625644]">
                    {activeInsight.summary?.totalInsightsCount || 0} insights •{' '}
                    {activeInsight.summary?.activeCategoriesCount || 0} supported categories •{' '}
                    {formatDateTime(activeInsight.updatedAt)}
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-semibold text-[#171411]">{activeInsight.title}</h3>
                {activeInsight.summary?.overviewNote && (
                  <p className="mt-1.5 text-xs leading-relaxed text-[#2D261E]">
                    {activeInsight.summary.overviewNote}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleRegenerate}
                  disabled={isRegenerating}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3.5 py-2 text-xs font-medium text-[#171411] transition hover:border-violet-500/40 disabled:opacity-50"
                >
                  <FiRefreshCw
                    className={`h-3.5 w-3.5 ${isRegenerating ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isRegenerating ? 'Regenerating...' : 'Regenerate'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activeInsight)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#2D261E] transition hover:border-rose-500/40 hover:text-rose-900"
                >
                  <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>
            </div>

            {/* Source Document Chips */}
            {activeInsight.documentSnapshots?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#D4BE9D] pt-3">
                <span className="text-[11px] text-[#625644] mr-1">Sources:</span>
                {activeInsight.documentSnapshots.map((snap) => (
                  <Link
                    key={snap.documentId}
                    to={`/document-analysis?doc=${snap.documentId}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] px-2.5 py-1 text-[11px] text-[#171411] hover:border-violet-500/40 hover:text-[#171411]"
                  >
                    <FiBookOpen className="h-3 w-3 text-violet-700" />
                    <span>{snap.title}</span>
                    <FiExternalLink className="h-2.5 w-2.5 text-[#625644]" />
                  </Link>
                ))}
              </div>
            )}

            {/* Warnings / Unsupported categories notice */}
            {(activeInsight.summary?.unsupportedCategoriesNote ||
              activeInsight.generationMeta?.warnings?.length > 0) && (
              <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-3 text-xs text-blue-800 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <FiInfo className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                  <span>Coverage &amp; Grounding Notes</span>
                </div>
                {activeInsight.summary?.unsupportedCategoriesNote && (
                  <p>{activeInsight.summary.unsupportedCategoriesNote}</p>
                )}
                {(activeInsight.generationMeta?.warnings || []).map((w, idx) => (
                  <p key={idx}>{w}</p>
                ))}
              </div>
            )}

            {/* Category Filter Pills */}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveCategoryFilter('all')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  activeCategoryFilter === 'all'
                    ? 'border-violet-500/60 bg-violet-600/20 text-violet-800'
                    : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
                }`}
              >
                All Supported ({activeInsight.summary?.totalInsightsCount || 0})
              </button>
              {populatedCategories.map((cat) => {
                const count = activeInsight.categories[cat.key]?.length || 0;
                const active = activeCategoryFilter === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setActiveCategoryFilter(cat.key)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'border-violet-500/60 bg-violet-600/20 text-violet-800'
                        : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
                    }`}
                  >
                    {cat.label} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Insight Category Sections */}
          <div className="space-y-5">
            {visibleCategories.map((cat) => {
              const Icon = cat.icon;
              const items = activeInsight.categories[cat.key] || [];
              return (
                <div
                  key={cat.key}
                  className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#D4BE9D] pb-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-8 w-8 items-center justify-center rounded-lg border ${cat.accent}`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <h4 className="text-sm font-semibold text-[#171411]">{cat.label}</h4>
                    </div>
                    <span className="text-[11px] text-[#625644]">{items.length} item(s)</span>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    {items.map((item) => (
                      <article
                        key={item.itemId}
                        className="flex flex-col justify-between rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <h5 className="text-xs font-semibold leading-snug text-[#171411]">
                              {item.title}
                            </h5>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                item.grounding === 'ai_synthesized'
                                  ? 'border-violet-500/30 bg-violet-500/10 text-violet-800'
                                  : 'border-teal-500/30 bg-teal-500/10 text-teal-800'
                              }`}
                            >
                              {item.grounding === 'ai_synthesized'
                                ? 'AI-synthesized'
                                : 'Source-supported'}
                            </span>
                          </div>

                          <p className="text-xs leading-relaxed text-[#2D261E]">{item.detail}</p>

                          {item.supportingEvidence && (
                            <blockquote className="border-l-2 border-violet-500/40 pl-2.5 text-[11px] italic text-[#625644]">
                              &ldquo;{item.supportingEvidence}&rdquo;
                            </blockquote>
                          )}
                        </div>

                        <div className="space-y-1.5 border-t border-[#D4BE9D] pt-2.5">
                          {item.sourceReferences?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {item.sourceReferences.map((ref) => (
                                <Link
                                  key={ref.documentId}
                                  to={`/document-analysis?doc=${ref.documentId}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-0.5 text-[10px] text-blue-800 hover:bg-blue-500/20"
                                >
                                  <FiBookOpen className="h-2.5 w-2.5" />
                                  <span className="max-w-[150px] truncate">
                                    {ref.documentTitle}
                                  </span>
                                  {ref.pageNumbers?.length > 0 && (
                                    <span className="text-blue-800">
                                      (p.{ref.pageNumbers.join(', ')})
                                    </span>
                                  )}
                                  <FiExternalLink className="h-2.5 w-2.5" />
                                </Link>
                              ))}
                            </div>
                          )}

                          {item.pagePrecisionNote && (
                            <p className="text-[10px] text-[#625644]">{item.pagePrecisionNote}</p>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Saved Key Insights"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.title}"? Your source documents will remain intact.`
            : ''
        }
        confirmLabel="Delete Session"
        isProcessing={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
