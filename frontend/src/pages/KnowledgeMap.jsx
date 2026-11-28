import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FiAlertTriangle,
  FiArrowRight,
  FiBookOpen,
  FiCpu,
  FiExternalLink,
  FiGitBranch,
  FiLoader,
  FiPlus,
  FiRefreshCw,
  FiShare2,
  FiTrash2,
} from 'react-icons/fi';
import {
  deleteKnowledgeMapRequest,
  generateKnowledgeMapRequest,
  getKnowledgeMapRequest,
  listKnowledgeMapsRequest,
  regenerateKnowledgeMapRequest,
} from '../services/knowledgeMapService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { DocumentContextSelector } from '../components/common/DocumentContextSelector.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { KnowledgeGraphCanvas } from '../components/knowledge/KnowledgeGraphCanvas.jsx';
import { formatDateTime } from '../components/documents/StatusBadge.jsx';

export function KnowledgeMap() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialId = searchParams.get('id') || '';
  const initialDocParam = searchParams.get('doc') || '';

  const [savedMaps, setSavedMaps] = useState([]);
  const [activeMap, setActiveMap] = useState(null);
  const [selectedDocIds, setSelectedDocIds] = useState(() =>
    initialDocParam ? [initialDocParam] : []
  );
  const [selectedNodeId, setSelectedNodeId] = useState('');

  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingMap, setIsLoadingMap] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);

  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [showBuilder, setShowBuilder] = useState(true);

  const [regenConfirmOpen, setRegenConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const openSavedMap = useCallback(
    async (mapId) => {
      if (!mapId) return;
      setIsLoadingMap(true);
      setError('');
      try {
        const res = await getKnowledgeMapRequest(mapId);
        const map = res?.data?.knowledgeMap || null;
        setActiveMap(map);
        setSelectedNodeId(map?.nodes?.[0]?.nodeId || '');
        setSearchParams({ id: mapId }, { replace: true });
      } catch (err) {
        const parsed = extractApiError(err, 'Failed to load knowledge map.');
        setError(parsed.message);
      } finally {
        setIsLoadingMap(false);
      }
    },
    [setSearchParams]
  );

  const fetchSavedMaps = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const res = await listKnowledgeMapsRequest();
      const maps = res?.data?.knowledgeMaps || [];
      setSavedMaps(maps);
      return maps;
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load saved knowledge maps.');
      setError(parsed.message);
      return [];
    } finally {
      setIsLoadingList(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const maps = await fetchSavedMaps();
      const targetId = initialId && maps.some((m) => m.id === initialId) ? initialId : maps[0]?.id;
      if (targetId) {
        await openSavedMap(targetId);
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
      const res = await generateKnowledgeMapRequest({ documentIds: selectedDocIds });
      const map = res?.data?.knowledgeMap || null;
      const cached = Boolean(res?.data?.cached);

      if (map) {
        setActiveMap(map);
        setSelectedNodeId(map.nodes?.[0]?.nodeId || '');
        setSearchParams({ id: map.id }, { replace: true });
        setInfoMessage(
          cached
            ? 'Loaded your existing saved knowledge map for these documents (no duplicate AI call needed).'
            : 'Generated and saved a new knowledge map from your selected documents.'
        );
        await fetchSavedMaps();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to generate knowledge map.');
      setError(parsed.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleConfirmRegenerate = async () => {
    if (!activeMap || isRegenerating) return;
    setRegenConfirmOpen(false);
    setIsRegenerating(true);
    setError('');
    setInfoMessage('');

    try {
      const res = await regenerateKnowledgeMapRequest(activeMap.id);
      const updated = res?.data?.knowledgeMap || null;
      if (updated) {
        setActiveMap(updated);
        setSelectedNodeId(updated.nodes?.[0]?.nodeId || '');
        setInfoMessage('Knowledge map regenerated from the latest document content.');
        await fetchSavedMaps();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to regenerate knowledge map.');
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
      await deleteKnowledgeMapRequest(deleteTarget.id);
      const remaining = await fetchSavedMaps();
      if (activeMap?.id === deleteTarget.id) {
        setActiveMap(null);
        setSelectedNodeId('');
        setSearchParams({}, { replace: true });
        if (remaining[0]?.id) {
          await openSavedMap(remaining[0].id);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete knowledge map.');
      setError(parsed.message);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const nodesById = useMemo(() => {
    const map = new Map();
    for (const node of activeMap?.nodes || []) {
      map.set(node.nodeId, node);
    }
    return map;
  }, [activeMap]);

  const selectedNode = useMemo(
    () => (selectedNodeId ? nodesById.get(selectedNodeId) || null : null),
    [nodesById, selectedNodeId]
  );

  const nodeConnections = useMemo(() => {
    if (!selectedNode || !activeMap) return { prerequisites: [], related: [] };
    const prerequisites = [];
    const related = [];

    for (const edge of activeMap.edges || []) {
      if (edge.target === selectedNode.nodeId) {
        const srcNode = nodesById.get(edge.source);
        if (srcNode) {
          const isPrereq =
            edge.relationshipType?.toLowerCase().includes('prerequisite') ||
            edge.relationshipType?.toLowerCase().includes('depends');
          const entry = { edge, node: srcNode, direction: 'incoming' };
          if (isPrereq) prerequisites.push(entry);
          else related.push(entry);
        }
      } else if (edge.source === selectedNode.nodeId) {
        const tgtNode = nodesById.get(edge.target);
        if (tgtNode) {
          related.push({ edge, node: tgtNode, direction: 'outgoing' });
        }
      }
    }

    return { prerequisites, related };
  }, [selectedNode, activeMap, nodesById]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#171411]">Knowledge Map</h2>
          <p className="mt-1 text-sm text-[#625644]">
            Explore an interactive concept graph built from your selected PDF documents, with
            source-supported and AI-inferred relationships.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBuilder((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-violet-500"
        >
          <FiPlus className="h-4 w-4" aria-hidden="true" />
          <span>{showBuilder ? 'Hide Document Selector' : 'New Knowledge Map'}</span>
        </button>
      </section>

      {error && (
        <AlertBanner
          variant="error"
          message={error}
          action={
            activeMap ? (
              <button
                type="button"
                onClick={() => openSavedMap(activeMap.id)}
                className="rounded-lg border border-rose-400/30 px-2.5 py-1 text-xs hover:bg-rose-500/20"
              >
                Retry
              </button>
            ) : null
          }
        />
      )}
      {infoMessage && <AlertBanner variant="info" message={infoMessage} />}

      {/* Context Selection & Saved Maps */}
      {showBuilder && (
        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 space-y-3">
            <DocumentContextSelector
              selectedIds={selectedDocIds}
              onChange={setSelectedDocIds}
              disabled={isGenerating}
              title="1. Select Documents for Knowledge Map"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4BE9D] bg-[#F8EBD5] px-4 py-3">
              <p className="text-xs text-[#625644]">
                {selectedDocIds.length === 0
                  ? 'Select at least one analyzed PDF above to generate a knowledge map.'
                  : `Ready to map concepts across ${selectedDocIds.length} selected document${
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
                    <span>Generating Map...</span>
                  </>
                ) : (
                  <>
                    <FiShare2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Generate Knowledge Map</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Saved Maps List */}
          <div className="lg:col-span-5 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#171411]">Saved Knowledge Maps</h3>
              <span className="text-[11px] text-[#625644]">{savedMaps.length} saved</span>
            </div>

            {isLoadingList ? (
              <LoadingSpinner label="Loading saved maps..." />
            ) : savedMaps.length === 0 ? (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-5 text-center text-xs text-[#625644]">
                No saved knowledge maps yet. Select documents on the left and click Generate.
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-[#D4BE9D]/75 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]">
                {savedMaps.map((map) => {
                  const isActive = activeMap?.id === map.id;
                  return (
                    <div
                      key={map.id}
                      className={`flex items-center justify-between gap-2 p-3 transition ${
                        isActive ? 'bg-violet-600/15' : 'hover:bg-[#EBD9BA]/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openSavedMap(map.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-[#171411]">{map.title}</p>
                        <p className="mt-0.5 text-[11px] text-[#625644]">
                          {map.generationMeta?.nodeCount || 0} concepts •{' '}
                          {map.generationMeta?.edgeCount || 0} links •{' '}
                          {formatDateTime(map.updatedAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(map)}
                        aria-label={`Delete ${map.title}`}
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

      {/* Active Knowledge Map Workspace */}
      {isLoadingMap ? (
        <LoadingSpinner label="Loading knowledge graph..." />
      ) : !activeMap ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-800">
            <FiShare2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[#171411]">No Knowledge Map Selected</h3>
          <p className="mt-1 max-w-md text-xs text-[#625644]">
            Select one or more analyzed documents above and generate an interactive concept map, or
            choose an existing map from your saved list.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Map Header Bar */}
          <div className="flex flex-col gap-3 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-800">
                  <FiCpu className="h-3 w-3" aria-hidden="true" />
                  AI-Generated ({activeMap.generationMeta?.modelUsed || 'Gemini'})
                </span>
                <span className="text-[11px] text-[#625644]">
                  {activeMap.nodes?.length || 0} concepts • {activeMap.edges?.length || 0} links
                </span>
              </div>
              <h3 className="mt-1.5 truncate text-base font-semibold text-[#171411]">
                {activeMap.title}
              </h3>
              <p className="mt-0.5 text-[11px] text-[#625644]">
                Sources:{' '}
                {(activeMap.documentSnapshots || []).map((s) => s.title).join(', ') ||
                  'Selected documents'}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setRegenConfirmOpen(true)}
                disabled={isRegenerating}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#171411] transition hover:border-violet-500/40 hover:text-[#171411] disabled:opacity-50"
              >
                <FiRefreshCw
                  className={`h-3.5 w-3.5 ${isRegenerating ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isRegenerating ? 'Regenerating...' : 'Regenerate'}</span>
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(activeMap)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs font-medium text-[#2D261E] transition hover:border-rose-500/40 hover:text-rose-900"
              >
                <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          </div>

          {activeMap.generationMeta?.warnings?.length > 0 && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <FiAlertTriangle className="h-4 w-4 text-amber-700" />
                <span>Generation Notes</span>
              </div>
              <ul className="mt-1 list-disc pl-5 space-y-0.5">
                {activeMap.generationMeta.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Graph + Concept Details Panel */}
          <div className="grid gap-5 xl:grid-cols-12 items-start">
            <div className="xl:col-span-8">
              <KnowledgeGraphCanvas
                conceptNodes={activeMap.nodes || []}
                conceptEdges={activeMap.edges || []}
                selectedNodeId={selectedNodeId}
                onSelectNode={setSelectedNodeId}
              />
            </div>

            <aside className="xl:col-span-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4">
              {!selectedNode ? (
                <div className="py-8 text-center text-xs text-[#625644]">
                  Click any concept node in the graph to inspect its definition, connections, and
                  source page references.
                </div>
              ) : (
                <>
                  <div className="border-b border-[#D4BE9D] pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium text-violet-800">
                        {selectedNode.category || 'Concept'}
                      </span>
                      <span className="rounded border border-[#C8AF8A] bg-[#E5D3B3] px-2 py-0.5 text-[10px] text-[#2D261E]">
                        {selectedNode.difficulty || 'Unspecified'}
                      </span>
                    </div>
                    <h4 className="mt-2 text-base font-semibold text-[#171411]">
                      {selectedNode.label}
                    </h4>
                    {selectedNode.shortDescription && (
                      <p className="mt-1 text-xs text-[#2D261E]">{selectedNode.shortDescription}</p>
                    )}
                  </div>

                  {selectedNode.explanation && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-800">
                        Explanation
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-[#171411]">
                        {selectedNode.explanation}
                      </p>
                    </div>
                  )}

                  {selectedNode.importance && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
                        Why It Matters
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-[#2D261E]">
                        {selectedNode.importance}
                      </p>
                    </div>
                  )}

                  {/* Prerequisites & Related Concepts */}
                  {nodeConnections.prerequisites.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-800">
                        Prerequisites
                      </p>
                      <div className="mt-1.5 space-y-1.5">
                        {nodeConnections.prerequisites.map(({ edge, node }) => (
                          <button
                            key={edge.edgeId}
                            type="button"
                            onClick={() => setSelectedNodeId(node.nodeId)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] px-2.5 py-1.5 text-left text-xs text-[#171411] hover:border-violet-500/40"
                          >
                            <span className="truncate font-medium">{node.label}</span>
                            <span className="shrink-0 text-[10px] text-[#625644]">
                              {edge.grounding === 'ai_inferred' ? 'AI-inferred' : edge.relationshipType}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {nodeConnections.related.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-800">
                        Connected Concepts
                      </p>
                      <div className="mt-1.5 space-y-1.5">
                        {nodeConnections.related.map(({ edge, node, direction }) => (
                          <button
                            key={edge.edgeId}
                            type="button"
                            onClick={() => setSelectedNodeId(node.nodeId)}
                            className="w-full rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] p-2 text-left hover:border-violet-500/40"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="flex items-center gap-1.5 font-medium text-[#171411] truncate">
                                <FiGitBranch className="h-3 w-3 shrink-0 text-violet-700" />
                                {node.label}
                              </span>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                                  edge.grounding === 'ai_inferred'
                                    ? 'bg-amber-500/15 text-amber-800'
                                    : 'bg-violet-500/15 text-violet-800'
                                }`}
                              >
                                {edge.label}
                                {edge.grounding === 'ai_inferred' ? ' (AI-inferred)' : ''}
                              </span>
                            </div>
                            {edge.explanation && (
                              <p className="mt-1 text-[11px] text-[#625644]">
                                {direction === 'incoming' ? '← ' : '→ '}
                                {edge.explanation}
                              </p>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Source References */}
                  {selectedNode.sourceReferences?.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#625644]">
                        Source Documents & Pages
                      </p>
                      <div className="mt-1.5 space-y-1.5">
                        {selectedNode.sourceReferences.map((ref) => (
                          <div
                            key={ref.documentId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] px-2.5 py-2 text-xs"
                          >
                            <span className="flex items-center gap-1.5 text-[#171411] truncate max-w-[190px]">
                              <FiBookOpen className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                              <span className="truncate">{ref.documentTitle}</span>
                            </span>
                            <div className="flex items-center gap-1">
                              {(ref.pageNumbers || []).map((p) => (
                                <Link
                                  key={p}
                                  to={`/document-analysis?doc=${ref.documentId}`}
                                  className="inline-flex items-center gap-0.5 rounded border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-800 hover:bg-blue-500/20"
                                >
                                  p.{p}
                                  <FiExternalLink className="h-2.5 w-2.5" />
                                </Link>
                              ))}
                              {(!ref.pageNumbers || ref.pageNumbers.length === 0) && (
                                <Link
                                  to={`/document-analysis?doc=${ref.documentId}`}
                                  className="inline-flex items-center gap-1 text-[10px] text-blue-800 hover:underline"
                                >
                                  Open <FiArrowRight className="h-2.5 w-2.5" />
                                </Link>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Evidence Snippets */}
                  {selectedNode.evidenceSnippets?.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#625644]">
                        Supporting Evidence
                      </p>
                      <div className="mt-1.5 space-y-2">
                        {selectedNode.evidenceSnippets.map((snip, i) => (
                          <blockquote
                            key={i}
                            className="rounded-lg border-l-2 border-teal-500/50 bg-[#FAEFDD] px-3 py-2 text-[11px] italic text-[#2D261E]"
                          >
                            “{snip.quote}”
                            <footer className="mt-1 not-italic text-[10px] text-[#625644]">
                              {snip.documentTitle} • p.{snip.pageNumber}
                            </footer>
                          </blockquote>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </aside>
          </div>
        </div>
      )}

      <ConfirmModal
        open={regenConfirmOpen}
        title="Regenerate knowledge map?"
        message="Regenerating will replace the current concept graph with a fresh AI analysis of the selected documents."
        confirmLabel="Regenerate Map"
        isProcessing={isRegenerating}
        onConfirm={handleConfirmRegenerate}
        onCancel={() => setRegenConfirmOpen(false)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete knowledge map?"
        message={`This will permanently delete "${deleteTarget?.title || 'this knowledge map'}".`}
        confirmLabel="Delete Map"
        isProcessing={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !isDeleting && setDeleteTarget(null)}
      />
    </div>
  );
}
