import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FiArrowRight,
  FiBookOpen,
  FiCheckCircle,
  FiCircle,
  FiClock,
  FiCpu,
  FiExternalLink,
  FiHelpCircle,
  FiInfo,
  FiLoader,
  FiMap,
  FiPlayCircle,
  FiPlus,
  FiRefreshCw,
  FiTrash2,
} from 'react-icons/fi';
import {
  deleteLearningPathRequest,
  generateLearningPathRequest,
  getLearningPathRequest,
  listLearningPathsRequest,
  regenerateLearningPathRequest,
  updateLessonProgressRequest,
} from '../services/learningPathService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { DocumentContextSelector } from '../components/common/DocumentContextSelector.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { formatDateTime } from '../components/documents/StatusBadge.jsx';

const LESSON_STATUS_BADGE = {
  not_started: {
    label: 'Not started',
    cls: 'border-slate-700 bg-slate-800/80 text-slate-300',
    icon: FiCircle,
  },
  in_progress: {
    label: 'In progress',
    cls: 'border-blue-500/30 bg-blue-500/10 text-blue-300',
    icon: FiPlayCircle,
  },
  completed: {
    label: 'Completed',
    cls: 'border-teal-500/30 bg-teal-500/10 text-teal-300',
    icon: FiCheckCircle,
  },
};

export function LearningPath() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialId = searchParams.get('id') || '';
  const initialDocParam = searchParams.get('doc') || '';

  const [savedPaths, setSavedPaths] = useState([]);
  const [activePath, setActivePath] = useState(null);
  const [activeStageKey, setActiveStageKey] = useState('foundation');
  const [activeLessonId, setActiveLessonId] = useState('');
  const [revealedHints, setRevealedHints] = useState({});

  const [selectedDocIds, setSelectedDocIds] = useState(() =>
    initialDocParam ? [initialDocParam] : []
  );
  const [showBuilder, setShowBuilder] = useState(true);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingPath, setIsLoadingPath] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isUpdatingProgress, setIsUpdatingProgress] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);

  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [regenConfirmOpen, setRegenConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const syncSelectionFromPath = useCallback((pathObj) => {
    if (!pathObj) return;
    const allLessons = (pathObj.stages || []).flatMap((s) => s.lessons || []);
    const targetLessonId = pathObj.progress?.currentLessonId || allLessons[0]?.lessonId || '';
    const targetLesson = allLessons.find((l) => l.lessonId === targetLessonId) || allLessons[0];
    if (targetLesson) {
      setActiveStageKey(targetLesson.stage);
      setActiveLessonId(targetLesson.lessonId);
    } else if (pathObj.stages?.[0]) {
      setActiveStageKey(pathObj.stages[0].stageKey);
      setActiveLessonId('');
    }
    setRevealedHints({});
  }, []);

  const openSavedPath = useCallback(
    async (pathId) => {
      if (!pathId) return;
      setIsLoadingPath(true);
      setError('');
      try {
        const res = await getLearningPathRequest(pathId);
        const pathObj = res?.data?.learningPath || null;
        setActivePath(pathObj);
        syncSelectionFromPath(pathObj);
        setSearchParams({ id: pathId }, { replace: true });
      } catch (err) {
        const parsed = extractApiError(err, 'Failed to load learning path.');
        setError(parsed.message);
      } finally {
        setIsLoadingPath(false);
      }
    },
    [setSearchParams, syncSelectionFromPath]
  );

  const fetchSavedPaths = useCallback(async () => {
    setIsLoadingList(true);
    try {
      const res = await listLearningPathsRequest();
      const paths = res?.data?.learningPaths || [];
      setSavedPaths(paths);
      return paths;
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load learning paths.');
      setError(parsed.message);
      return [];
    } finally {
      setIsLoadingList(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const paths = await fetchSavedPaths();
      const targetId = initialId && paths.some((p) => p.id === initialId) ? initialId : paths[0]?.id;
      if (targetId) {
        await openSavedPath(targetId);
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
      const res = await generateLearningPathRequest({ documentIds: selectedDocIds });
      const pathObj = res?.data?.learningPath || null;
      const cached = Boolean(res?.data?.cached);

      if (pathObj) {
        setActivePath(pathObj);
        syncSelectionFromPath(pathObj);
        setSearchParams({ id: pathObj.id }, { replace: true });
        setInfoMessage(
          cached
            ? 'Loaded your existing saved learning path for these documents.'
            : 'Generated and saved a 4-stage progressive learning path.'
        );
        await fetchSavedPaths();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to generate learning path.');
      setError(parsed.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const orderedLessons = useMemo(
    () => (activePath?.stages || []).flatMap((s) => s.lessons || []),
    [activePath]
  );

  const activeStage = useMemo(
    () => (activePath?.stages || []).find((s) => s.stageKey === activeStageKey) || activePath?.stages?.[0] || null,
    [activePath, activeStageKey]
  );

  const activeLesson = useMemo(() => {
    if (!activeStage) return null;
    return (
      activeStage.lessons.find((l) => l.lessonId === activeLessonId) ||
      activeStage.lessons[0] ||
      null
    );
  }, [activeStage, activeLessonId]);

  const nextLesson = useMemo(() => {
    if (!activeLesson) return null;
    const idx = orderedLessons.findIndex((l) => l.lessonId === activeLesson.lessonId);
    if (idx === -1 || idx >= orderedLessons.length - 1) return null;
    return orderedLessons[idx + 1];
  }, [orderedLessons, activeLesson]);

  const handleUpdateStatus = async (lessonId, status) => {
    if (!activePath || isUpdatingProgress) return;
    setIsUpdatingProgress(true);
    setError('');
    try {
      const res = await updateLessonProgressRequest(activePath.id, { lessonId, status });
      const updated = res?.data?.learningPath;
      if (updated) {
        setActivePath(updated);
        await fetchSavedPaths();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to update lesson progress.');
      setError(parsed.message);
    } finally {
      setIsUpdatingProgress(false);
    }
  };

  const handleSelectLesson = (lesson) => {
    setActiveStageKey(lesson.stage);
    setActiveLessonId(lesson.lessonId);
    setRevealedHints({});
  };

  const handleContinueLearning = () => {
    if (!activePath) return;
    const targetId = activePath.progress?.currentLessonId;
    const target =
      orderedLessons.find((l) => l.lessonId === targetId) ||
      orderedLessons.find((l) => l.status !== 'completed') ||
      orderedLessons[0];
    if (target) {
      handleSelectLesson(target);
    }
  };

  const handleConfirmRegenerate = async () => {
    if (!activePath || isRegenerating) return;
    setRegenConfirmOpen(false);
    setIsRegenerating(true);
    setError('');
    setInfoMessage('');

    try {
      const res = await regenerateLearningPathRequest(activePath.id);
      const updated = res?.data?.learningPath;
      if (updated) {
        setActivePath(updated);
        syncSelectionFromPath(updated);
        setInfoMessage('Learning path regenerated and progress reset.');
        await fetchSavedPaths();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to regenerate learning path.');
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
      await deleteLearningPathRequest(deleteTarget.id);
      const remaining = await fetchSavedPaths();
      if (activePath?.id === deleteTarget.id) {
        setActivePath(null);
        setActiveLessonId('');
        setSearchParams({}, { replace: true });
        if (remaining[0]?.id) {
          await openSavedPath(remaining[0].id);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete learning path.');
      setError(parsed.message);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const activeStatusBadge = activeLesson
    ? LESSON_STATUS_BADGE[activeLesson.status] || LESSON_STATUS_BADGE.not_started
    : null;
  const ActiveStatusIcon = activeStatusBadge?.icon;

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-white">Learning Path</h2>
          <p className="mt-1 text-sm text-slate-400">
            Progress through Foundation, Intermediate, Advanced, and Revision lessons tailored from
            your selected PDFs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowBuilder((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-violet-500"
        >
          <FiPlus className="h-4 w-4" aria-hidden="true" />
          <span>{showBuilder ? 'Hide Document Selector' : 'New Learning Path'}</span>
        </button>
      </section>

      {error && <AlertBanner variant="error" message={error} />}
      {infoMessage && <AlertBanner variant="info" message={infoMessage} />}

      {/* Context Builder & Saved Paths */}
      {showBuilder && (
        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 space-y-3">
            <DocumentContextSelector
              selectedIds={selectedDocIds}
              onChange={setSelectedDocIds}
              disabled={isGenerating}
              title="1. Select Documents for Learning Path"
            />
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#0d1224] px-4 py-3">
              <p className="text-xs text-slate-400">
                {selectedDocIds.length === 0
                  ? 'Select at least one analyzed PDF to generate a 4-stage learning path.'
                  : `Generate progressive lessons across ${selectedDocIds.length} document${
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
                    <span>Generating Path...</span>
                  </>
                ) : (
                  <>
                    <FiMap className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Generate Learning Path</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Saved Learning Paths</h3>
              <span className="text-[11px] text-slate-400">{savedPaths.length} saved</span>
            </div>

            {isLoadingList ? (
              <LoadingSpinner label="Loading paths..." />
            ) : savedPaths.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-5 text-center text-xs text-slate-400">
                No learning paths generated yet.
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-800/70 rounded-xl border border-slate-800 bg-[#090d1b]">
                {savedPaths.map((p) => {
                  const isActive = activePath?.id === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-2 p-3 transition ${
                        isActive ? 'bg-violet-600/15' : 'hover:bg-slate-800/35'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openSavedPath(p.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-xs font-semibold text-white">{p.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {p.progress?.completedLessons || 0}/{p.progress?.totalLessons || 0}{' '}
                          lessons ({p.progress?.percentage || 0}%) • {formatDateTime(p.updatedAt)}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(p)}
                        aria-label={`Delete ${p.title}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-300"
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

      {/* Active Learning Path Workspace */}
      {isLoadingPath ? (
        <LoadingSpinner label="Loading learning path..." />
      ) : !activePath ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800/90 bg-[#0d1224] p-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
            <FiMap className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-white">No Learning Path Selected</h3>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            Select analyzed PDFs above to generate a structured 4-stage study sequence, or open a
            saved path.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Progress Header */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
                  <FiCpu className="h-3 w-3" aria-hidden="true" />
                  AI-Generated ({activePath.generationMeta?.modelUsed || 'Gemini'})
                </span>
                <h3 className="mt-2 text-lg font-semibold text-white">{activePath.title}</h3>
                {activePath.description && (
                  <p className="mt-1 text-xs text-slate-400">{activePath.description}</p>
                )}
              </div>

              <div className="flex flex-wrap shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleContinueLearning}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-teal-500"
                >
                  <FiPlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Continue Learning</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRegenConfirmOpen(true)}
                  disabled={isRegenerating}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-2 text-xs font-medium text-slate-200 hover:border-violet-500/40 disabled:opacity-50"
                >
                  <FiRefreshCw
                    className={`h-3.5 w-3.5 ${isRegenerating ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Reset / Regenerate</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activePath)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#090d1b] px-3 py-2 text-xs font-medium text-slate-300 hover:border-rose-500/40 hover:text-rose-200"
                >
                  <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-medium">
                  Progress: {activePath.progress?.completedLessons || 0} of{' '}
                  {activePath.progress?.totalLessons || 0} lessons completed
                </span>
                <span className="font-semibold text-teal-300">
                  {activePath.progress?.percentage || 0}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-r from-violet-500 to-teal-400 transition-all duration-300"
                  style={{ width: `${activePath.progress?.percentage || 0}%` }}
                />
              </div>
            </div>

            {/* 4-Stage Navigation */}
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 pt-1">
              {(activePath.stages || []).map((stage, idx) => {
                const total = stage.lessons?.length || 0;
                const done = (stage.lessons || []).filter((l) => l.status === 'completed').length;
                const isSelected = activeStage?.stageKey === stage.stageKey;
                return (
                  <button
                    key={stage.stageKey}
                    type="button"
                    onClick={() => {
                      setActiveStageKey(stage.stageKey);
                      setActiveLessonId(stage.lessons?.[0]?.lessonId || '');
                      setRevealedHints({});
                    }}
                    className={`rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-violet-500/50 bg-violet-600/15'
                        : 'border-slate-800 bg-[#090d1b] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                        Stage {idx + 1}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {done}/{total}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-white">{stage.title}</p>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                      {stage.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stage Lessons & Reader */}
          <div className="grid gap-5 lg:grid-cols-12 items-start">
            {/* Lesson Cards */}
            <div className="lg:col-span-4 space-y-2.5">
              <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4 space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {activeStage?.title} Lessons
                </h4>
                {(activeStage?.lessons || []).length === 0 ? (
                  <p className="text-xs text-slate-400">No lessons in this stage.</p>
                ) : (
                  <div className="space-y-2">
                    {activeStage.lessons.map((lesson) => {
                      const badge =
                        LESSON_STATUS_BADGE[lesson.status] || LESSON_STATUS_BADGE.not_started;
                      const StatusIcon = badge.icon;
                      const isCurrent = activeLesson?.lessonId === lesson.lessonId;

                      return (
                        <button
                          key={lesson.lessonId}
                          type="button"
                          onClick={() => handleSelectLesson(lesson)}
                          className={`w-full rounded-xl border p-3 text-left transition ${
                            isCurrent
                              ? 'border-violet-500/50 bg-violet-600/15'
                              : 'border-slate-800 bg-[#090d1b] hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-white">{lesson.title}</p>
                            <StatusIcon
                              className={`h-4 w-4 shrink-0 ${
                                lesson.status === 'completed'
                                  ? 'text-teal-400'
                                  : lesson.status === 'in_progress'
                                    ? 'text-blue-400'
                                    : 'text-slate-500'
                              }`}
                            />
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] ${badge.cls}`}>
                              {badge.label}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <FiClock className="h-3 w-3" />
                              {lesson.estimatedMinutes} min
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Active Lesson Content */}
            <div className="lg:col-span-8">
              {!activeLesson ? (
                <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-8 text-center text-xs text-slate-400">
                  Select a lesson on the left to read its content.
                </div>
              ) : (
                <article className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:p-6 space-y-5">
                  <div className="border-b border-slate-800 pb-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${activeStatusBadge.cls}`}
                        >
                          <ActiveStatusIcon className="h-3 w-3" />
                          {activeStatusBadge.label}
                        </span>
                        <span className="rounded-full border border-slate-700 bg-slate-800/70 px-2.5 py-0.5 text-[11px] text-slate-300">
                          {activeLesson.difficulty}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <FiClock className="h-3 w-3" />
                          ~{activeLesson.estimatedMinutes} min
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {activeLesson.status === 'not_started' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(activeLesson.lessonId, 'in_progress')}
                            disabled={isUpdatingProgress}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-blue-200 hover:bg-blue-500/25 disabled:opacity-50"
                          >
                            <FiPlayCircle className="h-3.5 w-3.5" />
                            <span>Start Lesson</span>
                          </button>
                        )}
                        {activeLesson.status !== 'completed' ? (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(activeLesson.lessonId, 'completed')}
                            disabled={isUpdatingProgress}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-500 disabled:opacity-50"
                          >
                            <FiCheckCircle className="h-3.5 w-3.5" />
                            <span>Mark Completed</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(activeLesson.lessonId, 'in_progress')}
                            disabled={isUpdatingProgress}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-[#121933] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-blue-500/40 disabled:opacity-50"
                          >
                            <FiRefreshCw className="h-3.5 w-3.5" />
                            <span>Revisit (In Progress)</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <h3 className="mt-3 text-lg font-semibold text-white sm:text-xl">
                      {activeLesson.title}
                    </h3>
                    {activeLesson.topic && (
                      <p className="mt-0.5 text-xs text-violet-300">Topic: {activeLesson.topic}</p>
                    )}
                  </div>

                  {activeLesson.objectives?.length > 0 && (
                    <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                        Learning Objectives
                      </h4>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-200">
                        {activeLesson.objectives.map((obj, i) => (
                          <li key={i}>{obj}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                      Explanation
                    </h4>
                    <p className="whitespace-pre-line text-sm leading-relaxed text-slate-200">
                      {activeLesson.explanation}
                    </p>
                  </div>

                  {activeLesson.externalContextNote && (
                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <FiInfo className="h-3.5 w-3.5 text-amber-400" />
                        <span>Additional Educational Context (Beyond Source PDF)</span>
                      </div>
                      <p className="mt-1 leading-relaxed">{activeLesson.externalContextNote}</p>
                    </div>
                  )}

                  {activeLesson.importantConcepts?.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Important Concepts
                      </h4>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {activeLesson.importantConcepts.map((c, i) => (
                          <span
                            key={i}
                            className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-2.5 py-1 text-xs text-violet-200"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeLesson.examples?.length > 0 && (
                    <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4 space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                        Source-Based Examples
                      </h4>
                      <ul className="space-y-2 text-xs leading-relaxed text-slate-200">
                        {activeLesson.examples.map((ex, i) => (
                          <li key={i} className="border-l-2 border-teal-500/40 pl-3">
                            {ex}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeLesson.keyTakeaways?.length > 0 && (
                    <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                        Key Takeaways
                      </h4>
                      <ul className="mt-2 space-y-1.5 text-xs text-slate-200">
                        {activeLesson.keyTakeaways.map((t, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
                            <span>{t}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {activeLesson.selfCheckQuestions?.length > 0 && (
                    <div className="rounded-xl border border-slate-800 bg-[#090d1b] p-4 space-y-2.5">
                      <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-300">
                        <FiHelpCircle className="h-3.5 w-3.5" />
                        Self-Check Recall
                      </h4>
                      {activeLesson.selfCheckQuestions.map((q, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-slate-800/80 bg-[#0d1224] p-3 text-xs"
                        >
                          <p className="font-medium text-slate-100">{q.question}</p>
                          {q.hint && (
                            <div className="mt-2">
                              {revealedHints[idx] ? (
                                <p className="text-teal-300">Hint: {q.hint}</p>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedHints((prev) => ({ ...prev, [idx]: true }))
                                  }
                                  className="text-[11px] font-medium text-violet-400 hover:text-violet-300"
                                >
                                  Reveal hint
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {activeLesson.sourceReferences?.length > 0 && (
                    <div className="space-y-1.5 border-t border-slate-800 pt-4">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Source References
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {activeLesson.sourceReferences.map((ref) => (
                          <Link
                            key={ref.documentId}
                            to={`/document-analysis?doc=${ref.documentId}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/25 bg-blue-500/10 px-2.5 py-1 text-[11px] text-blue-200 hover:bg-blue-500/20"
                          >
                            <FiBookOpen className="h-3 w-3" />
                            <span>{ref.documentTitle}</span>
                            {ref.pageNumbers?.length > 0 && (
                              <span className="text-blue-300">
                                (p.{ref.pageNumbers.join(', ')})
                              </span>
                            )}
                            <FiExternalLink className="h-3 w-3" />
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}

                  {nextLesson && (
                    <div className="flex justify-end border-t border-slate-800 pt-4">
                      <button
                        type="button"
                        onClick={() => handleSelectLesson(nextLesson)}
                        className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#121933] px-4 py-2 text-xs font-medium text-slate-100 hover:border-violet-500/40"
                      >
                        <span>Next Lesson: {nextLesson.title}</span>
                        <FiArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </article>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={regenConfirmOpen}
        title="Reset and regenerate learning path?"
        message="Regenerating will create fresh lessons from your selected documents and reset lesson completion progress to 0%."
        confirmLabel="Regenerate Path"
        isProcessing={isRegenerating}
        onConfirm={handleConfirmRegenerate}
        onCancel={() => setRegenConfirmOpen(false)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete learning path?"
        message={`This will permanently delete "${deleteTarget?.title || 'this learning path'}" and its saved progress.`}
        confirmLabel="Delete Path"
        isProcessing={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => !isDeleting && setDeleteTarget(null)}
      />
    </div>
  );
}
