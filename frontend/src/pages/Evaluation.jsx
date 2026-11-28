import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FiActivity,
  FiAlertCircle,
  FiAlertTriangle,
  FiArrowRight,
  FiAward,
  FiBarChart2,
  FiCheckCircle,
  FiCheckSquare,
  FiCompass,
  FiCpu,
  FiEdit3,
  FiLoader,
  FiRefreshCw,
  FiTarget,
  FiTrendingDown,
  FiTrendingUp,
} from 'react-icons/fi';
import {
  generateEvaluationAiSummaryRequest,
  getEvaluationRequest,
} from '../services/evaluationService.js';
import { extractApiError } from '../services/api.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import {
  ScoreProgressionChart,
  TopicMasteryBarChart,
} from '../components/evaluation/EvaluationCharts.jsx';
import { formatDateTime } from '../components/documents/StatusBadge.jsx';

const TOPIC_CLASS_BADGE = {
  Strong: 'border-teal-500/30 bg-teal-500/10 text-teal-800',
  Improving: 'border-blue-500/30 bg-blue-500/10 text-blue-800',
  'Needs practice': 'border-amber-500/35 bg-amber-500/10 text-amber-800',
  'Insufficient data': 'border-[#C8AF8A] bg-[#E5D3B3] text-[#2D261E]',
};

const TREND_BADGE = {
  improving: { icon: FiTrendingUp, cls: 'text-teal-800' },
  declining: { icon: FiTrendingDown, cls: 'text-rose-800' },
  stable: { icon: FiActivity, cls: 'text-blue-800' },
  insufficient_history: { icon: FiActivity, cls: 'text-[#625644]' },
};

export function Evaluation() {
  const [evaluation, setEvaluation] = useState(null);
  const [aiBrief, setAiBrief] = useState(null);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState('');

  const fetchEvaluation = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await getEvaluationRequest();
      setEvaluation(res?.data?.evaluation || null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load learning evaluation metrics.');
      setError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEvaluation();
  }, [fetchEvaluation]);

  const handleGenerateAiBrief = async () => {
    if (isGeneratingAi) return;
    setIsGeneratingAi(true);
    setAiError('');
    try {
      const res = await generateEvaluationAiSummaryRequest();
      setAiBrief(res?.data?.aiBrief || null);
    } catch (err) {
      const parsed = extractApiError(
        err,
        'AI coaching brief could not be generated right now. Your verified analytics remain available above.'
      );
      setAiError(parsed.message);
    } finally {
      setIsGeneratingAi(false);
    }
  };

  if (isLoading) {
    return <LoadingSpinner label="Calculating your learning evaluation metrics..." />;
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
              onClick={fetchEvaluation}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-900 hover:bg-rose-500/25"
            >
              <FiRefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          }
        />
      </div>
    );
  }

  const overview = evaluation?.overview || {};
  const topicAnalysis = evaluation?.topicAnalysis || [];
  const strengths = evaluation?.strengths || [];
  const weaknesses = evaluation?.weaknesses || [];
  const repeatedMistakes = evaluation?.repeatedMistakes || [];
  const progress = evaluation?.learningProgress || {};
  const pathSummary = progress.learningPathSummary || {};
  const recommendations = evaluation?.recommendations || [];
  const thresholds = evaluation?.thresholds || {};

  const overviewCards = [
    {
      label: 'Overall Performance',
      value:
        overview.overallPerformance !== null && overview.overallPerformance !== undefined
          ? `${overview.overallPerformance}%`
          : 'Insufficient data',
      hint: `${overview.overallStatusLabel || 'Insufficient data'} • ${
        overview.basisDescription || ''
      }`,
      icon: FiAward,
      accent: 'border-violet-500/25 bg-violet-500/10 text-violet-800',
    },
    {
      label: 'Quizzes & Questions',
      value:
        overview.totalQuizzesCompleted > 0
          ? `${overview.totalQuizzesCompleted} attempt${
              overview.totalQuizzesCompleted === 1 ? '' : 's'
            }`
          : '0 attempts',
      hint:
        overview.questionsAttempted > 0
          ? `${overview.questionsAttempted} questions • Average ${overview.averageQuizScore}%`
          : 'Complete a practice quiz to record scores',
      icon: FiCheckSquare,
      accent: 'border-blue-500/25 bg-blue-500/10 text-blue-800',
    },
    {
      label: 'MCQ vs Short Answer',
      value:
        overview.mcqAccuracy !== null || overview.shortAnswerPercentage !== null
          ? `${overview.mcqAccuracy !== null ? `${overview.mcqAccuracy}%` : '—'} / ${
              overview.shortAnswerPercentage !== null ? `${overview.shortAnswerPercentage}%` : '—'
            }`
          : 'No data',
      hint:
        overview.questionsAttempted > 0
          ? `MCQ (${overview.mcqCorrect}/${overview.mcqAttempted}) • Short Answer (${overview.shortAttempted})`
          : 'Attempt MCQ or short-answer questions',
      icon: FiTarget,
      accent: 'border-teal-500/25 bg-teal-500/10 text-teal-800',
    },
    {
      label: 'Answer Paper Performance',
      value:
        overview.answerPaperAveragePercentage !== null &&
        overview.answerPaperAveragePercentage !== undefined
          ? `${overview.answerPaperAveragePercentage}%`
          : 'No papers graded',
      hint:
        overview.answerPapersEvaluated > 0
          ? `${overview.answerPapersEvaluated} evaluated paper(s) • Latest ${overview.answerPaperLatestPercentage}%`
          : 'Upload handwritten sheets in Answer Paper Analyzer',
      icon: FiEdit3,
      accent: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-800',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#171411]">Learning Evaluation</h2>
          <p className="mt-1 text-sm text-[#625644]">
            Real performance analytics calculated directly from your saved quiz attempts, answer
            paper evaluations, topic accuracy, and learning paths.
          </p>
        </div>

        <div className="flex flex-wrap shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={fetchEvaluation}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3.5 py-2 text-xs font-medium text-[#171411] transition hover:border-violet-500/40"
          >
            <FiRefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh Metrics</span>
          </button>

          <button
            type="button"
            onClick={handleGenerateAiBrief}
            disabled={!evaluation?.hasSufficientData || isGeneratingAi}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isGeneratingAi ? (
              <>
                <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Interpreting Data...</span>
              </>
            ) : (
              <>
                <FiCpu className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Generate AI Pattern Brief</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Insufficient Data Onboarding Notice */}
      {!evaluation?.hasSufficientData && (
        <AlertBanner
          variant="info"
          message="You do not have completed quiz attempts or evaluated answer papers yet. Below you can see honest baseline statuses and recommended first steps."
        />
      )}

      {/* A. Performance Overview Cards */}
      <section aria-label="Performance overview">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {overviewCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#625644]">{card.label}</span>
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-lg border ${card.accent}`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                </div>
                <p className="mt-3 text-xl font-semibold tracking-tight text-[#171411] sm:text-2xl">
                  {card.value}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#625644]">{card.hint}</p>
              </div>
            );
          })}
        </div>

        {/* Topic Breakdown Summary Strip */}
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-teal-500/25 bg-[#F8EBD5] px-4 py-3">
            <p className="text-[11px] text-[#625644]">Strong / Mastered Topics</p>
            <p className="mt-1 text-lg font-semibold text-teal-800">
              {overview.strongTopicsCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-blue-500/25 bg-[#F8EBD5] px-4 py-3">
            <p className="text-[11px] text-[#625644]">Improving Topics</p>
            <p className="mt-1 text-lg font-semibold text-blue-800">
              {overview.improvingTopicsCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-amber-500/25 bg-[#F8EBD5] px-4 py-3">
            <p className="text-[11px] text-[#625644]">Topics Needing Practice</p>
            <p className="mt-1 text-lg font-semibold text-amber-800">
              {overview.topicsNeedingImprovementCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-[#D4BE9D] bg-[#F8EBD5] px-4 py-3">
            <p className="text-[11px] text-[#625644]">Insufficient Data Topics</p>
            <p className="mt-1 text-lg font-semibold text-[#2D261E]">
              {overview.insufficientDataTopicsCount ?? 0}
            </p>
          </div>
        </div>
      </section>

      {/* Optional Gemini AI Pattern Brief */}
      {(aiError || aiBrief) && (
        <section className="rounded-2xl border border-violet-500/30 bg-[#F8EBD5] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4BE9D] pb-3">
            <div className="flex items-center gap-2">
              <FiCpu className="h-4 w-4 text-violet-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#171411]">
                {aiBrief?.headline || 'AI Learning Pattern Interpretation'}
              </h3>
            </div>
            {aiBrief?.modelUsed && (
              <span className="rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[10px] text-violet-800">
                Grounded in backend-verified metrics • {aiBrief.modelUsed}
              </span>
            )}
          </div>

          {aiError ? (
            <AlertBanner variant="error" message={aiError} />
          ) : (
            <div className="space-y-3 text-xs">
              <p className="leading-relaxed text-[#171411]">{aiBrief.executiveSummary}</p>

              <div className="grid gap-3 md:grid-cols-2">
                {aiBrief.patternObservations?.length > 0 && (
                  <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-800">
                      Observed Patterns
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#2D261E]">
                      {aiBrief.patternObservations.map((obs, idx) => (
                        <li key={idx}>{obs}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {aiBrief.priorityRevisionPlan?.length > 0 && (
                  <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
                      Priority Revision Steps
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#2D261E]">
                      {aiBrief.priorityRevisionPlan.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {aiBrief.studyAdvice && (
                <p className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3 text-[#2D261E]">
                  <strong className="text-violet-800">Study Guidance: </strong>
                  {aiBrief.studyAdvice}
                </p>
              )}
            </div>
          )}
        </section>
      )}

      {/* D. Progress Charts */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#D4BE9D] pb-3">
            <div className="flex items-center gap-2">
              <FiTrendingUp className="h-4 w-4 text-violet-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#171411]">Score Progression</h3>
            </div>
            <span className="text-[11px] text-[#625644]">
              {progress.scoreProgression?.length || 0} assessment(s)
            </span>
          </div>

          <ScoreProgressionChart
            points={progress.scoreProgression || []}
            progressionDelta={progress.progressionDelta ?? null}
          />
        </section>

        <section className="lg:col-span-5 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#D4BE9D] pb-3">
            <div className="flex items-center gap-2">
              <FiBarChart2 className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#171411]">Topic Accuracy Overview</h3>
            </div>
            <span className="text-[11px] text-[#625644]">{topicAnalysis.length} topic(s)</span>
          </div>

          <TopicMasteryBarChart topics={topicAnalysis} />

          {pathSummary.totalPaths > 0 && (
            <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#2D261E]">Learning Path Completion</span>
                <span className="font-semibold text-teal-800">
                  {pathSummary.overallPercentage ?? 0}% ({pathSummary.completedLessons}/
                  {pathSummary.totalLessons} lessons)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E5D3B3]">
                <div
                  className="h-full bg-gradient-to-r from-violet-600 to-teal-500"
                  style={{ width: `${pathSummary.overallPercentage ?? 0}%` }}
                />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* B. Topic-Wise Analysis */}
      <section className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-b border-[#D4BE9D] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#171411]">Topic-Wise Analysis &amp; Mastery</h3>
            <p className="text-xs text-[#625644]">
              Classification thresholds: Strong (&ge; {thresholds.strongMinPercentage || 75}%),
              Improving (&ge; {thresholds.improvingMinPercentage || 50}% with &ge; +
              {thresholds.trendDeltaThreshold || 8}% gain across 2+ attempts), Insufficient data (&lt;{' '}
              {thresholds.minQuestionsForClassification || 2} questions).
            </p>
          </div>
        </div>

        {topicAnalysis.length === 0 ? (
          <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-8 text-center text-xs text-[#625644]">
            No topic-level quiz attempts recorded yet. Complete a practice quiz to unlock topic
            classification and mastery tracking.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-[#D4BE9D] text-[11px] uppercase tracking-wider text-[#625644]">
                  <th className="py-2.5 pr-4">Topic</th>
                  <th className="py-2.5 px-3">Questions</th>
                  <th className="py-2.5 px-3">Marks</th>
                  <th className="py-2.5 px-3">Score</th>
                  <th className="py-2.5 px-3">Classification</th>
                  <th className="py-2.5 px-3">Mastery</th>
                  <th className="py-2.5 pl-3">Trend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4BE9D]/75">
                {topicAnalysis.map((t) => {
                  const classCls =
                    TOPIC_CLASS_BADGE[t.classification] || TOPIC_CLASS_BADGE['Insufficient data'];
                  const trendMeta = TREND_BADGE[t.trend] || TREND_BADGE.insufficient_history;
                  const TrendIcon = trendMeta.icon;
                  return (
                    <tr key={t.topic} className="hover:bg-[#EBD9BA]/50">
                      <td className="py-3 pr-4 font-semibold text-[#171411]">{t.topic}</td>
                      <td className="py-3 px-3 text-[#2D261E]">
                        {t.questionsAttempted} ({t.attemptsCount} attempt
                        {t.attemptsCount === 1 ? '' : 's'})
                      </td>
                      <td className="py-3 px-3 text-[#2D261E]">
                        {t.marksAwarded} / {t.maxMarks}
                      </td>
                      <td className="py-3 px-3 font-semibold text-[#171411]">
                        {t.percentage !== null ? `${t.percentage}%` : '—'}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${classCls}`}
                        >
                          {t.classification}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[#2D261E]">{t.masteryStatus}</td>
                      <td className="py-3 pl-3">
                        <span className={`inline-flex items-center gap-1 ${trendMeta.cls}`}>
                          <TrendIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.trendLabel}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* C. Strengths, Weaknesses & Repeated Mistakes */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-[#D4BE9D] pb-3">
            <FiCheckCircle className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#171411]">Verified Strengths</h3>
          </div>
          {strengths.length === 0 ? (
            <p className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 text-xs text-[#625644]">
              No topics or answer-paper sections have met the &ge; 75% mastery threshold with
              sufficient attempts yet.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {strengths.map((item, idx) => (
                <li
                  key={idx}
                  className="rounded-xl border border-teal-500/20 bg-[#FAEFDD] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-teal-800">{item.title}</span>
                    <span className="text-[11px] font-semibold text-[#171411]">{item.percentage}%</span>
                  </div>
                  <p className="mt-1 text-[#2D261E]">{item.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-[#D4BE9D] pb-3">
            <FiAlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#171411]">Areas Needing Revision</h3>
          </div>
          {weaknesses.length === 0 ? (
            <p className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 text-xs text-[#625644]">
              {evaluation?.hasSufficientData
                ? 'No weak topics or low-scoring answer paper sections detected in your current assessments.'
                : 'Complete quizzes or answer paper evaluations to detect weak topics and missing concepts.'}
            </p>
          ) : (
            <ul className="space-y-2.5">
              {weaknesses.map((item, idx) => (
                <li
                  key={idx}
                  className="rounded-xl border border-amber-500/25 bg-[#FAEFDD] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-800">{item.title}</span>
                    <span className="text-[11px] font-semibold text-[#171411]">{item.percentage}%</span>
                  </div>
                  <p className="mt-1 text-[#2D261E]">{item.detail}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Repeated Mistakes */}
      {repeatedMistakes.length > 0 && (
        <section className="rounded-2xl border border-rose-500/25 bg-[#F8EBD5] p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-[#D4BE9D] pb-3">
            <FiAlertCircle className="h-4 w-4 text-rose-700" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#171411]">
              Repeated Mistakes &amp; Recurring Concept Gaps
            </h3>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {repeatedMistakes.map((rm, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-rose-500/20 bg-[#FAEFDD] p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-rose-800">{rm.topic}</span>
                  <span className="text-[11px] text-[#625644]">{rm.occurrences} occurrences</span>
                </div>
                <p className="text-[#171411]">{rm.detail}</p>
                {rm.sampleQuestions?.length > 0 && (
                  <p className="text-[11px] text-[#625644]">
                    Examples: {rm.sampleQuestions.join(' • ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* E. Personalized Recommendations */}
      <section className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#D4BE9D] pb-3">
          <FiCompass className="h-4 w-4 text-violet-700" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#171411]">Personalized Recommendations</h3>
        </div>

        {recommendations.length === 0 ? (
          <p className="text-xs text-[#625644]">
            No specific revision actions needed right now. Continue practicing to track ongoing
            mastery.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="flex flex-col justify-between rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 space-y-3"
              >
                <div>
                  <span
                    className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase ${
                      rec.priority === 'high'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-800'
                        : rec.priority === 'medium'
                          ? 'border-blue-500/30 bg-blue-500/10 text-blue-800'
                          : 'border-teal-500/30 bg-teal-500/10 text-teal-800'
                    }`}
                  >
                    {rec.priority} priority
                  </span>
                  <h4 className="mt-2 text-xs font-semibold text-[#171411]">{rec.title}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-[#625644]">{rec.reason}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={rec.actionPath}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-violet-500"
                  >
                    <span>{rec.actionLabel}</span>
                    <FiArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                  {rec.secondaryActionPath && (
                    <Link
                      to={rec.secondaryActionPath}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-1.5 text-[11px] font-medium text-[#171411] hover:border-violet-500/40"
                    >
                      <span>{rec.secondaryActionLabel}</span>
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Assessments & Activity */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#D4BE9D] pb-3">
            <h3 className="text-sm font-semibold text-[#171411]">Recent Quizzes &amp; Answer Papers</h3>
            <span className="text-[11px] text-[#625644]">Saved assessments</span>
          </div>

          {(progress.recentQuizAttempts?.length || 0) === 0 &&
          (progress.recentAnswerPapers?.length || 0) === 0 ? (
            <p className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 text-xs text-[#625644]">
              No completed quizzes or answer papers yet.
            </p>
          ) : (
            <div className="space-y-2">
              {(progress.recentQuizAttempts || []).slice(0, 5).map((att) => (
                <div
                  key={att.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#171411]">
                      {att.quizTitle} (Attempt #{att.attemptNumber})
                    </p>
                    <p className="text-[11px] text-[#625644]">
                      Quiz ({att.difficulty}) • {att.score}/{att.totalMarks} marks •{' '}
                      {formatDateTime(att.submittedAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-semibold text-violet-800">{att.percentage}%</span>
                    <Link
                      to={`/quiz-practice?attempt=${att.id}`}
                      className="rounded-lg border border-[#C8AF8A] px-2 py-1 text-[10px] text-[#171411] hover:border-violet-500/40"
                    >
                      Open
                    </Link>
                  </div>
                </div>
              ))}

              {(progress.recentAnswerPapers || []).slice(0, 4).map((paper) => (
                <div
                  key={paper.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#171411]">{paper.title}</p>
                    <p className="text-[11px] text-[#625644]">
                      Answer Paper • {paper.totalMarksAwarded}/{paper.totalMaxMarks} marks •{' '}
                      {formatDateTime(paper.evaluatedAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-semibold text-teal-800">{paper.percentage}%</span>
                    <Link
                      to={`/answer-paper-analyzer?session=${paper.id}`}
                      className="rounded-lg border border-[#C8AF8A] px-2 py-1 text-[10px] text-[#171411] hover:border-teal-500/40"
                    >
                      Report
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#D4BE9D] pb-3">
            <h3 className="text-sm font-semibold text-[#171411]">Recent Learning Activity</h3>
            <span className="text-[11px] text-[#625644]">Recorded history</span>
          </div>

          {(progress.recentActivity?.length || 0) === 0 ? (
            <p className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 text-xs text-[#625644]">
              No recorded learning activity yet.
            </p>
          ) : (
            <ul className="divide-y divide-[#D4BE9D]/75 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]">
              {progress.recentActivity.slice(0, 8).map((item) => (
                <li key={item.id} className="px-3.5 py-2.5 text-xs">
                  <p className="text-[#171411]">{item.message}</p>
                  <p className="mt-0.5 text-[10px] text-[#625644]">
                    {formatDateTime(item.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
