import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FiActivity,
  FiAlertCircle,
  FiArrowRight,
  FiBookOpen,
  FiCheckCircle,
  FiCheckSquare,
  FiCompass,
  FiEdit3,
  FiFileText,
  FiLayers,
  FiMap,
  FiMessageSquare,
  FiRefreshCw,
  FiShare2,
  FiTrendingUp,
  FiUpload,
} from 'react-icons/fi';
import { useAuth } from '../hooks/useAuth.js';
import { extractApiError } from '../services/api.js';
import { getDashboardRequest } from '../services/dashboardService.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { formatDateTime } from '../components/documents/StatusBadge.jsx';

const GETTING_STARTED_STEPS = [
  {
    step: 1,
    title: 'Upload study material',
    description: 'Bring in research papers, lecture slides, or complex textbooks.',
  },
  {
    step: 2,
    title: 'Understand the document with AI',
    description: 'Break down dense sections into clear, structured explanations.',
  },
  {
    step: 3,
    title: 'Explore connected concepts',
    description: 'See how key ideas and prerequisites link together across topics.',
  },
  {
    step: 4,
    title: 'Follow a structured learning path',
    description: 'Study step by step from fundamentals to deeper mastery.',
  },
  {
    step: 5,
    title: 'Practice and evaluate understanding',
    description: 'Verify retention with adaptive quizzes and answer evaluations.',
  },
];

function getActivityMeta(type) {
  if (type === 'analysis_completed' || type === 'lesson_completed') {
    return { icon: FiCheckCircle, color: 'text-teal-400' };
  }
  if (type === 'analysis_failed') {
    return { icon: FiAlertCircle, color: 'text-rose-400' };
  }
  if (type === 'knowledge_map_generated') {
    return { icon: FiShare2, color: 'text-violet-400' };
  }
  if (type === 'learning_path_generated') {
    return { icon: FiMap, color: 'text-blue-400' };
  }
  if (type === 'chat_session_created') {
    return { icon: FiMessageSquare, color: 'text-indigo-400' };
  }
  if (type === 'quiz_generated' || type === 'quiz_completed') {
    return { icon: FiCheckSquare, color: 'text-teal-400' };
  }
  if (type === 'answer_paper_evaluated') {
    return { icon: FiEdit3, color: 'text-violet-400' };
  }
  if (type === 'answer_paper_failed') {
    return { icon: FiAlertCircle, color: 'text-rose-400' };
  }
  return { icon: FiUpload, color: 'text-violet-400' };
}

function getActivityTarget(item) {
  if (item.resourceType === 'knowledge_map' && item.resourceId) {
    return `/knowledge-map?id=${item.resourceId}`;
  }
  if (item.resourceType === 'learning_path' && item.resourceId) {
    return `/learning-path?id=${item.resourceId}`;
  }
  if (item.resourceType === 'chat_session' && item.resourceId) {
    return `/ai-chat?session=${item.resourceId}`;
  }
  if (item.resourceType === 'quiz' && item.resourceId) {
    return `/quiz-practice?quiz=${item.resourceId}`;
  }
  if (item.resourceType === 'answer_paper' && item.resourceId) {
    return `/answer-paper-analyzer?session=${item.resourceId}`;
  }
  if (item.documentId) {
    return `/document-analysis?doc=${item.documentId}`;
  }
  return '';
}

export function Dashboard() {
  const { user: authUser } = useAuth();
  const navigate = useNavigate();

  const [dashboard, setDashboard] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchDashboard = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const response = await getDashboardRequest();
      setDashboard(response?.data || null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load dashboard data.');
      setError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  if (isLoading) {
    return <LoadingSpinner label="Loading your KNOWORA dashboard..." />;
  }

  if (error) {
    return (
      <div className="space-y-4">
        <AlertBanner
          variant="error"
          message={error}
          action={
            <button
              type="button"
              onClick={fetchDashboard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-rose-500/25"
            >
              <FiRefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          }
        />
      </div>
    );
  }

  const displayUser = dashboard?.user || authUser;
  const stats = dashboard?.stats || {
    documentsAnalyzed: 0,
    totalDocuments: 0,
    processingDocuments: 0,
    learningSessions: 0,
    quizzesCompleted: 0,
    answerPapersEvaluated: 0,
    learningProgress: 0,
    knowledgeMapsCount: 0,
    learningPathsCount: 0,
    chatSessionsCount: 0,
  };
  const recentActivity = dashboard?.recentActivity || [];

  const statCards = [
    {
      label: 'Documents analyzed',
      value: String(stats.documentsAnalyzed),
      hint:
        stats.processingDocuments > 0
          ? `${stats.processingDocuments} currently processing`
          : `${stats.totalDocuments || 0} total uploaded`,
      icon: FiFileText,
      accent: 'text-violet-400 bg-violet-500/10 border-violet-500/20',
    },
    {
      label: 'Learning sessions',
      value: String(stats.learningSessions),
      hint: `${stats.learningPathsCount || 0} path(s) • ${stats.knowledgeMapsCount || 0} map(s) • ${stats.chatSessionsCount || 0} chat(s)`,
      icon: FiBookOpen,
      accent: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
    },
    {
      label: 'Quizzes & papers',
      value: String((stats.quizzesCompleted || 0) + (stats.answerPapersEvaluated || 0)),
      hint: `${stats.quizzesCompleted || 0} quiz attempt(s) • ${stats.answerPapersEvaluated || 0} answer paper(s)`,
      icon: FiCheckSquare,
      accent: 'text-teal-400 bg-teal-500/10 border-teal-500/20',
    },
    {
      label: 'Overall learning progress',
      value: stats.learningProgress > 0 ? `${stats.learningProgress}%` : 'Not started',
      hint:
        stats.learningPathsCount > 0
          ? 'Based on completed learning path lessons'
          : 'Start a Learning Path to track progress',
      icon: FiTrendingUp,
      accent: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20',
    },
  ];

  const quickActions = [
    {
      label: 'Upload document',
      description: 'AI breakdown & key concepts',
      phase: null,
      path: '/document-analysis',
      icon: FiUpload,
    },
    {
      label: 'Practice quiz',
      description: 'Source-based MCQs & short answers',
      phase: null,
      path: '/quiz-practice',
      icon: FiCheckSquare,
    },
    {
      label: 'Answer paper analyzer',
      description: 'Grade handwritten answer sheets',
      phase: null,
      path: '/answer-paper-analyzer',
      icon: FiEdit3,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Welcome & Platform Intro */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-xs font-medium text-violet-300">
              <FiCompass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Phase 4 • Quiz &amp; Answer Evaluation Active</span>
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Welcome back, {displayUser?.name || 'Learner'}
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-400">
              <span className="font-medium text-slate-200">
                From information overload to real understanding.
              </span>{' '}
              Analyze PDFs, study with Knowledge Maps, Learning Paths &amp; AI Chat, test mastery
              with source quizzes, and evaluate handwritten answer sheets.
            </p>
          </div>
          <div className="shrink-0 rounded-xl border border-slate-800 bg-[#090d1b] px-4 py-3 text-xs text-slate-400">
            <p className="font-medium text-slate-200">Signed in as</p>
            <p className="mt-0.5 truncate max-w-[220px]">{displayUser?.email}</p>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.path}
                type="button"
                onClick={() => navigate(action.path)}
                className="group flex items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#0a0f1f] p-3.5 text-left transition hover:border-violet-500/40 hover:bg-[#11172f] focus:outline-none focus:ring-2 focus:ring-violet-500/30"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#121933] text-violet-400 transition group-hover:border-violet-500/30 group-hover:text-violet-300">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-slate-100">
                        {action.label}
                      </span>
                      {action.phase ? (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                          {action.phase}
                        </span>
                      ) : (
                        <span className="rounded border border-teal-500/25 bg-teal-500/10 px-1.5 py-0.5 text-[10px] font-medium text-teal-300">
                          Ready
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-400">{action.description}</p>
                  </div>
                </div>
                <FiArrowRight
                  className="h-4 w-4 shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-violet-300"
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </section>

      {/* Truthful Overview Cards */}
      <section aria-label="Workspace overview">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {statCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-400">{card.label}</span>
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${card.accent}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                </div>
                <p className="mt-3 text-2xl font-semibold tracking-tight text-white">
                  {card.value}
                </p>
                <p className="mt-1 text-xs text-slate-500">{card.hint}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Activity & Learning Progress */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
            <div className="flex items-center gap-2.5">
              <FiActivity className="h-4 w-4 text-violet-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-white">Recent Activity</h3>
            </div>
            <span className="text-xs text-slate-500">Live feed</span>
          </div>

          {recentActivity.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-800 bg-[#090d1b] text-slate-400">
                <FiActivity className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-200">No activity recorded yet</p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-400">
                Upload a PDF in Document Analysis or start a Learning Path to see real activity
                appear here.
              </p>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-slate-800/70">
              {recentActivity.map((item) => {
                const meta = getActivityMeta(item.type);
                const Icon = meta.icon;
                const targetUrl = getActivityTarget(item);
                return (
                  <li key={item.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${meta.color}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-xs leading-relaxed text-slate-200">{item.message}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {formatDateTime(item.createdAt)}
                        </p>
                      </div>
                    </div>
                    {targetUrl && (
                      <button
                        type="button"
                        onClick={() => navigate(targetUrl)}
                        className="shrink-0 text-[11px] font-medium text-violet-400 hover:text-violet-300"
                      >
                        Open
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
            <div className="flex items-center gap-2.5">
              <FiLayers className="h-4 w-4 text-teal-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-white">Learning Progress</h3>
            </div>
            <span className="text-xs text-slate-400">{stats.learningProgress}% overall</span>
          </div>

          {stats.learningPathsCount === 0 &&
          (stats.quizzesCompleted || 0) === 0 &&
          (stats.answerPapersEvaluated || 0) === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-800 bg-[#090d1b] text-slate-400">
                <FiTrendingUp className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-200">
                Learning tracking has not started
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-400">
                {stats.documentsAnalyzed > 0
                  ? `${stats.documentsAnalyzed} document${
                      stats.documentsAnalyzed === 1 ? '' : 's'
                    } analyzed and ready. Start a Learning Path, Quiz, or Answer Paper evaluation.`
                  : 'Analyze a PDF document first, or evaluate an Answer Paper to track progress.'}
              </p>
            </div>
          ) : (
            <div className="py-5 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Overall Learning Path Completion</span>
                  <span className="font-semibold text-teal-300">{stats.learningProgress}%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-gradient-to-r from-violet-500 to-teal-400 transition-all duration-300"
                    style={{ width: `${stats.learningProgress}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <button
                  type="button"
                  onClick={() => navigate('/knowledge-map')}
                  className="rounded-xl border border-slate-800 bg-[#090d1b] p-3 hover:border-violet-500/40"
                >
                  <p className="text-lg font-semibold text-white">{stats.knowledgeMapsCount || 0}</p>
                  <p className="text-[11px] text-slate-400">Knowledge Maps</p>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/learning-path')}
                  className="rounded-xl border border-slate-800 bg-[#090d1b] p-3 hover:border-violet-500/40"
                >
                  <p className="text-lg font-semibold text-white">{stats.learningPathsCount || 0}</p>
                  <p className="text-[11px] text-slate-400">Learning Paths</p>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/ai-chat')}
                  className="rounded-xl border border-slate-800 bg-[#090d1b] p-3 hover:border-violet-500/40"
                >
                  <p className="text-lg font-semibold text-white">{stats.chatSessionsCount || 0}</p>
                  <p className="text-[11px] text-slate-400">AI Chats</p>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-center">
                <button
                  type="button"
                  onClick={() => navigate('/quiz-practice')}
                  className="rounded-xl border border-slate-800 bg-[#090d1b] p-3 hover:border-teal-500/40"
                >
                  <p className="text-lg font-semibold text-white">{stats.quizzesCompleted || 0}</p>
                  <p className="text-[11px] text-slate-400">Quiz Attempts</p>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/answer-paper-analyzer')}
                  className="rounded-xl border border-slate-800 bg-[#090d1b] p-3 hover:border-teal-500/40"
                >
                  <p className="text-lg font-semibold text-white">
                    {stats.answerPapersEvaluated || 0}
                  </p>
                  <p className="text-[11px] text-slate-400">Answer Papers Graded</p>
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Getting Started Onboarding */}
      <section className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-5 sm:p-6">
        <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Getting Started with KNOWORA</h3>
            <p className="text-xs text-slate-400">
              The five-step workflow designed to turn dense sources into lasting understanding.
            </p>
          </div>
          <span className="text-xs font-medium text-violet-300">5-Step Learning Flow</span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {GETTING_STARTED_STEPS.map((item) => (
            <div
              key={item.step}
              className="rounded-xl border border-slate-800/80 bg-[#090d1b] p-3.5"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-violet-500/15 text-xs font-semibold text-violet-300 border border-violet-500/25">
                  {item.step}
                </span>
                <h4 className="text-xs font-semibold text-slate-100">{item.title}</h4>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">{item.description}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
