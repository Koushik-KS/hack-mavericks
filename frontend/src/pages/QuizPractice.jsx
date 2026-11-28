import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FiAlertTriangle,
  FiAward,
  FiBookOpen,
  FiCheckCircle,
  FiCheckSquare,
  FiClock,
  FiCpu,
  FiExternalLink,
  FiLoader,
  FiPlus,
  FiRotateCcw,
  FiTarget,
  FiTrash2,
  FiXCircle,
} from 'react-icons/fi';
import {
  deleteQuizRequest,
  generateQuizRequest,
  getAllQuizAttemptsRequest,
  getQuizAttemptByIdRequest,
  getQuizAttemptsRequest,
  getQuizRequest,
  listQuizzesRequest,
  submitQuizRequest,
} from '../services/quizService.js';
import { extractApiError } from '../services/api.js';
import { useAuth } from '../hooks/useAuth.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { ConfirmModal } from '../components/common/ConfirmModal.jsx';
import { DocumentContextSelector } from '../components/common/DocumentContextSelector.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { formatDateTime } from '../components/documents/StatusBadge.jsx';

const DIFFICULTY_OPTIONS = [
  { value: 'easy', label: 'Easy', hint: 'Recall & definitions' },
  { value: 'medium', label: 'Medium', hint: 'Conceptual reasoning' },
  { value: 'hard', label: 'Hard', hint: 'Synthesis & edge cases' },
];

const QUESTION_TYPE_OPTIONS = [
  { value: 'mixed', label: 'Mixed (MCQ + Short)' },
  { value: 'mcq', label: 'MCQ Only' },
  { value: 'short_answer', label: 'Short Answer Only' },
];

const DIFFICULTY_BADGE = {
  easy: 'border-teal-500/30 bg-teal-500/10 text-teal-800',
  medium: 'border-blue-500/30 bg-blue-500/10 text-blue-800',
  hard: 'border-violet-500/30 bg-violet-500/10 text-violet-800',
};

function getScoreBadgeClasses(percentage) {
  if (percentage >= 80) return 'border-teal-500/35 bg-teal-500/10 text-teal-800';
  if (percentage >= 60) return 'border-blue-500/35 bg-blue-500/10 text-blue-800';
  return 'border-amber-500/35 bg-amber-500/10 text-amber-800';
}

export function QuizPractice() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuizId = searchParams.get('quiz') || '';
  const initialAttemptId = searchParams.get('attempt') || '';
  const initialDocParam = searchParams.get('doc') || '';

  const [savedQuizzes, setSavedQuizzes] = useState([]);
  const [attemptHistory, setAttemptHistory] = useState([]);
  const [quizAttempts, setQuizAttempts] = useState([]);
  const [listTab, setListTab] = useState('quizzes');

  const [selectedDocIds, setSelectedDocIds] = useState(() =>
    initialDocParam ? [initialDocParam] : []
  );
  const [difficulty, setDifficulty] = useState(
    () => user?.learningPreferences?.defaultQuizDifficulty || 'medium'
  );
  const [questionTypes, setQuestionTypes] = useState(
    () => user?.learningPreferences?.defaultQuizTypes || 'mixed'
  );
  const [questionCount, setQuestionCount] = useState(
    () => Number(user?.learningPreferences?.defaultQuizQuestionCount) || 6
  );
  const [customTitle, setCustomTitle] = useState('');

  const [activeQuiz, setActiveQuiz] = useState(null);
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [userAnswers, setUserAnswers] = useState({});

  const [showBuilder, setShowBuilder] = useState(true);
  const [isLoadingLists, setIsLoadingLists] = useState(true);
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchLists = useCallback(async () => {
    setIsLoadingLists(true);
    try {
      const [quizzesRes, historyRes] = await Promise.all([
        listQuizzesRequest(),
        getAllQuizAttemptsRequest(),
      ]);
      const quizzes = quizzesRes?.data?.quizzes || [];
      const attempts = historyRes?.data?.attempts || [];
      setSavedQuizzes(quizzes);
      setAttemptHistory(attempts);
      return { quizzes, attempts };
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load saved quizzes and attempt history.');
      setError(parsed.message);
      return { quizzes: [], attempts: [] };
    } finally {
      setIsLoadingLists(false);
    }
  }, []);

  const loadQuizForTaking = useCallback(
    async (quizId) => {
      if (!quizId) return;
      setIsLoadingWorkspace(true);
      setError('');
      setInfoMessage('');
      try {
        const [quizRes, attemptsRes] = await Promise.all([
          getQuizRequest(quizId),
          getQuizAttemptsRequest(quizId),
        ]);
        const quiz = quizRes?.data?.quiz || null;
        setActiveQuiz(quiz);
        setActiveAttempt(null);
        setUserAnswers({});
        setQuizAttempts(attemptsRes?.data?.attempts || []);
        setSearchParams({ quiz: quizId }, { replace: true });
      } catch (err) {
        const parsed = extractApiError(err, 'Failed to load quiz.');
        setError(parsed.message);
      } finally {
        setIsLoadingWorkspace(false);
      }
    },
    [setSearchParams]
  );

  const loadAttemptReport = useCallback(
    async (attemptId) => {
      if (!attemptId) return;
      setIsLoadingWorkspace(true);
      setError('');
      try {
        const res = await getQuizAttemptByIdRequest(attemptId);
        const attempt = res?.data?.attempt || null;
        if (attempt) {
          setActiveAttempt(attempt);
          setActiveQuiz(null);
          const quizAttemptsRes = await getQuizAttemptsRequest(attempt.quizId).catch(() => null);
          setQuizAttempts(quizAttemptsRes?.data?.attempts || []);
          setSearchParams({ attempt: attempt.id }, { replace: true });
        }
      } catch (err) {
        const parsed = extractApiError(err, 'Failed to load quiz attempt report.');
        setError(parsed.message);
      } finally {
        setIsLoadingWorkspace(false);
      }
    },
    [setSearchParams]
  );

  useEffect(() => {
    (async () => {
      const { quizzes } = await fetchLists();
      if (initialAttemptId) {
        await loadAttemptReport(initialAttemptId);
      } else if (initialQuizId) {
        await loadQuizForTaking(initialQuizId);
      } else if (quizzes[0]?.id) {
        await loadQuizForTaking(quizzes[0].id);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGenerateQuiz = async () => {
    if (selectedDocIds.length === 0 || isGenerating) return;
    setIsGenerating(true);
    setError('');
    setInfoMessage('');

    try {
      const res = await generateQuizRequest({
        documentIds: selectedDocIds,
        difficulty,
        questionTypes,
        questionCount,
        title: customTitle.trim(),
      });
      const quiz = res?.data?.quiz || null;
      if (quiz) {
        setActiveQuiz(quiz);
        setActiveAttempt(null);
        setUserAnswers({});
        setQuizAttempts([]);
        setCustomTitle('');
        setSearchParams({ quiz: quiz.id }, { replace: true });
        setInfoMessage(
          `Generated a ${quiz.difficulty} quiz with ${quiz.questions?.length || 0} source-grounded questions.`
        );
        await fetchLists();
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to generate quiz from selected documents.');
      setError(parsed.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSelectMcqOption = (questionId, optionIdx) => {
    setUserAnswers((prev) => ({
      ...prev,
      [questionId]: { selectedOptionIndex: optionIdx },
    }));
  };

  const handleShortAnswerChange = (questionId, text) => {
    setUserAnswers((prev) => ({
      ...prev,
      [questionId]: { answerText: text },
    }));
  };

  const answeredCount = useMemo(() => {
    if (!activeQuiz?.questions) return 0;
    return activeQuiz.questions.filter((q) => {
      const entry = userAnswers[q.questionId];
      if (!entry) return false;
      if (q.type === 'mcq') {
        return Number.isInteger(entry.selectedOptionIndex);
      }
      return typeof entry.answerText === 'string' && entry.answerText.trim().length > 0;
    }).length;
  }, [activeQuiz, userAnswers]);

  const handleSubmitQuiz = async (e) => {
    e.preventDefault();
    if (!activeQuiz || isSubmitting) return;
    setIsSubmitting(true);
    setError('');
    setInfoMessage('');

    try {
      const answersPayload = (activeQuiz.questions || []).map((q) => {
        const entry = userAnswers[q.questionId] || {};
        return q.type === 'mcq'
          ? {
              questionId: q.questionId,
              selectedOptionIndex: Number.isInteger(entry.selectedOptionIndex)
                ? entry.selectedOptionIndex
                : null,
            }
          : {
              questionId: q.questionId,
              answerText: typeof entry.answerText === 'string' ? entry.answerText : '',
            };
      });

      const res = await submitQuizRequest(activeQuiz.id, { answers: answersPayload });
      const attempt = res?.data?.attempt || null;
      if (attempt) {
        setActiveAttempt(attempt);
        setSearchParams({ attempt: attempt.id }, { replace: true });
        setInfoMessage(
          `Attempt #${attempt.attemptNumber} evaluated: ${attempt.score}/${attempt.totalMarks} (${attempt.percentage}%).`
        );
        const [, attemptsRes] = await Promise.all([
          fetchLists(),
          getQuizAttemptsRequest(activeQuiz.id).catch(() => null),
        ]);
        if (attemptsRes?.data?.attempts) {
          setQuizAttempts(attemptsRes.data.attempts);
        }
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to submit quiz. Please try again.');
      setError(parsed.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRetryQuiz = async (quizId) => {
    if (!quizId) return;
    await loadQuizForTaking(quizId);
  };

  const handleConfirmDeleteQuiz = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setError('');

    try {
      await deleteQuizRequest(deleteTarget.id);
      const { quizzes } = await fetchLists();
      if (activeQuiz?.id === deleteTarget.id || activeAttempt?.quizId === deleteTarget.id) {
        setActiveQuiz(null);
        setActiveAttempt(null);
        setQuizAttempts([]);
        setSearchParams({}, { replace: true });
        if (quizzes[0]?.id) {
          await loadQuizForTaking(quizzes[0].id);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete quiz.');
      setError(parsed.message);
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#171411]">Quiz &amp; Practice</h2>
          <p className="mt-1 text-sm text-[#625644]">
            Generate source-grounded MCQ and short-answer quizzes, get instant explanations, and
            identify weak topics.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBuilder((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-violet-500"
        >
          <FiPlus className="h-4 w-4" aria-hidden="true" />
          <span>{showBuilder ? 'Hide Quiz Builder' : 'New Quiz'}</span>
        </button>
      </section>

      {error && <AlertBanner variant="error" message={error} />}
      {infoMessage && <AlertBanner variant="info" message={infoMessage} />}

      {/* Quiz Builder + Saved Quizzes / Attempt History */}
      {showBuilder && (
        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 space-y-4">
            <DocumentContextSelector
              selectedIds={selectedDocIds}
              onChange={setSelectedDocIds}
              disabled={isGenerating}
              title="1. Select Source Documents"
              description="Pick one or more analyzed PDFs to build your practice quiz from."
            />

            <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#171411]">2. Configure Practice Quiz</h3>
                <span className="text-[11px] text-[#625644]">
                  {selectedDocIds.length} doc(s) selected
                </span>
              </div>

              <div>
                <label
                  htmlFor="quiz-custom-title"
                  className="block text-xs font-medium text-[#2D261E]"
                >
                  Quiz Title (optional)
                </label>
                <input
                  id="quiz-custom-title"
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  disabled={isGenerating}
                  maxLength={150}
                  placeholder="Leave blank to auto-name from selected documents"
                  className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
                />
              </div>

              {/* Difficulty */}
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[#2D261E]">Difficulty</span>
                <div className="grid grid-cols-3 gap-2">
                  {DIFFICULTY_OPTIONS.map((opt) => {
                    const active = difficulty === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDifficulty(opt.value)}
                        disabled={isGenerating}
                        className={`rounded-xl border px-3 py-2 text-left transition ${
                          active
                            ? 'border-violet-500/60 bg-violet-600/20 text-[#171411]'
                            : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#2D261E] hover:border-[#C8AF8A]'
                        } disabled:opacity-50`}
                      >
                        <p className="text-xs font-semibold">{opt.label}</p>
                        <p className="text-[10px] text-[#625644]">{opt.hint}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Question Format & Count */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="block text-xs font-medium text-[#2D261E]">Question Format</span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {QUESTION_TYPE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setQuestionTypes(opt.value)}
                        disabled={isGenerating}
                        className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                          questionTypes === opt.value
                            ? 'border-violet-500/60 bg-violet-600/20 text-violet-800'
                            : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
                        } disabled:opacity-50`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="quiz-question-count"
                    className="block text-xs font-medium text-[#2D261E]"
                  >
                    Question Count ({questionCount})
                  </label>
                  <select
                    id="quiz-question-count"
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    disabled={isGenerating}
                    className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
                  >
                    {[3, 5, 6, 8, 10, 12, 15].map((num) => (
                      <option key={num} value={num}>
                        {num} questions
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D4BE9D] pt-3">
                <p className="text-xs text-[#625644]">
                  {selectedDocIds.length === 0
                    ? 'Select at least one analyzed document above.'
                    : 'Questions are generated strictly from your selected documents.'}
                </p>
                <button
                  type="button"
                  onClick={handleGenerateQuiz}
                  disabled={selectedDocIds.length === 0 || isGenerating}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isGenerating ? (
                    <>
                      <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Generating Quiz...</span>
                    </>
                  ) : (
                    <>
                      <FiCheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Generate Quiz</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Right column: Saved Quizzes & Attempt History */}
          <div className="lg:col-span-5 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 space-y-3">
            <div className="flex items-center gap-2 border-b border-[#D4BE9D] pb-3">
              <button
                type="button"
                onClick={() => setListTab('quizzes')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  listTab === 'quizzes'
                    ? 'bg-violet-600/20 text-violet-800 border border-violet-500/40'
                    : 'text-[#625644] hover:text-[#171411]'
                }`}
              >
                Saved Quizzes ({savedQuizzes.length})
              </button>
              <button
                type="button"
                onClick={() => setListTab('history')}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  listTab === 'history'
                    ? 'bg-violet-600/20 text-violet-800 border border-violet-500/40'
                    : 'text-[#625644] hover:text-[#171411]'
                }`}
              >
                Attempt History ({attemptHistory.length})
              </button>
            </div>

            {isLoadingLists ? (
              <LoadingSpinner label="Loading quizzes..." />
            ) : listTab === 'quizzes' ? (
              savedQuizzes.length === 0 ? (
                <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-5 text-center text-xs text-[#625644]">
                  No saved quizzes yet. Generate your first quiz from analyzed documents.
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto divide-y divide-[#D4BE9D]/75 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]">
                  {savedQuizzes.map((q) => {
                    const isSelected = activeQuiz?.id === q.id || activeAttempt?.quizId === q.id;
                    return (
                      <div
                        key={q.id}
                        className={`flex items-center justify-between gap-2 p-3 transition ${
                          isSelected ? 'bg-violet-600/15' : 'hover:bg-[#EBD9BA]/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => loadQuizForTaking(q.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-2">
                            <p className="truncate text-xs font-semibold text-[#171411]">{q.title}</p>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] capitalize ${
                                DIFFICULTY_BADGE[q.difficulty] || DIFFICULTY_BADGE.medium
                              }`}
                            >
                              {q.difficulty}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#625644]">
                            {q.generationMeta?.questionCount || 0} questions • {q.totalMarks} marks
                            {q.attemptCount > 0
                              ? ` • Best ${q.bestPercentage ?? 0}% (${q.attemptCount}x)`
                              : ' • Not attempted'}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(q)}
                          aria-label={`Delete ${q.title}`}
                          className="rounded-lg p-1.5 text-[#625644] hover:bg-rose-500/10 hover:text-rose-800"
                        >
                          <FiTrash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )
            ) : attemptHistory.length === 0 ? (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-5 text-center text-xs text-[#625644]">
                No quiz attempts submitted yet. Complete a quiz to view detailed score reports here.
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-[#D4BE9D]/75 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]">
                {attemptHistory.map((att) => {
                  const isSelected = activeAttempt?.id === att.id;
                  return (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => loadAttemptReport(att.id)}
                      className={`w-full p-3 text-left transition ${
                        isSelected ? 'bg-violet-600/15' : 'hover:bg-[#EBD9BA]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-[#171411]">
                          {att.quizTitle}
                        </p>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getScoreBadgeClasses(
                            att.percentage
                          )}`}
                        >
                          {att.percentage}%
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#625644]">
                        Attempt #{att.attemptNumber} • {att.score}/{att.totalMarks} marks •{' '}
                        {formatDateTime(att.submittedAt)}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Workspace: Taking Quiz OR Viewing Attempt Report */}
      {isLoadingWorkspace ? (
        <LoadingSpinner label="Loading quiz workspace..." />
      ) : activeAttempt ? (
        <section className="space-y-5">
          {/* Attempt Report Summary */}
          <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getScoreBadgeClasses(
                      activeAttempt.percentage
                    )}`}
                  >
                    <FiAward className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Score: {activeAttempt.percentage}%</span>
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] capitalize ${
                      DIFFICULTY_BADGE[activeAttempt.difficulty] || DIFFICULTY_BADGE.medium
                    }`}
                  >
                    {activeAttempt.difficulty}
                  </span>
                  <span className="text-[11px] text-[#625644]">
                    Attempt #{activeAttempt.attemptNumber} •{' '}
                    {formatDateTime(activeAttempt.submittedAt)}
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-semibold text-[#171411]">{activeAttempt.quizTitle}</h3>
                <p className="mt-1 text-xs text-[#625644]">
                  Scored <span className="font-semibold text-[#171411]">{activeAttempt.score}</span>{' '}
                  out of{' '}
                  <span className="font-semibold text-[#171411]">{activeAttempt.totalMarks}</span>{' '}
                  marks ({activeAttempt.correctCount} of {activeAttempt.totalQuestions} questions
                  passed).
                  {activeAttempt.evaluationModelUsed
                    ? ` Short-answer grader: ${activeAttempt.evaluationModelUsed}.`
                    : ''}
                </p>
              </div>

              <div className="flex flex-wrap shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRetryQuiz(activeAttempt.quizId)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-violet-500"
                >
                  <FiRotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retry Quiz</span>
                </button>
              </div>
            </div>

            {/* Prior attempts quick switcher for this quiz */}
            {quizAttempts.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#D4BE9D] pt-3">
                <span className="text-[11px] text-[#625644] mr-1">Attempts:</span>
                {quizAttempts.map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => loadAttemptReport(att.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                      att.id === activeAttempt.id
                        ? 'border-violet-500/50 bg-violet-600/20 text-violet-800'
                        : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
                    }`}
                  >
                    #{att.attemptNumber} ({att.percentage}%)
                  </button>
                ))}
              </div>
            )}

            {/* Weak Topics Alert + Topic-wise Performance */}
            {activeAttempt.weakTopics?.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-semibold">
                  <FiAlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>Weak Topics Identified (&lt; 60%)</span>
                </div>
                <p className="mt-1 text-amber-900/90">
                  Focus your revision on:{' '}
                  <span className="font-semibold">{activeAttempt.weakTopics.join(', ')}</span>. You
                  can revisit these in{' '}
                  <Link to="/learning-path" className="underline hover:text-[#171411]">
                    Learning Path
                  </Link>{' '}
                  or ask targeted questions in{' '}
                  <Link to="/ai-chat" className="underline hover:text-[#171411]">
                    AI Chat
                  </Link>
                  .
                </p>
              </div>
            )}

            {activeAttempt.topicPerformance?.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#2D261E]">
                  <FiTarget className="h-3.5 w-3.5 text-violet-700" aria-hidden="true" />
                  <span>Topic-wise Performance</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {activeAttempt.topicPerformance.map((tp) => (
                    <div
                      key={tp.topic}
                      className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium text-[#171411]">{tp.topic}</span>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                            tp.isWeak
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-800'
                              : 'border-teal-500/30 bg-teal-500/10 text-teal-800'
                          }`}
                        >
                          {tp.isWeak ? 'Needs Revision' : 'Strong'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5D3B3]">
                        <div
                          className={`h-full transition-all ${
                            tp.isWeak ? 'bg-amber-400' : 'bg-teal-400'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, tp.percentage))}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-[#625644]">
                        {tp.marksAwarded}/{tp.maxMarks} marks ({tp.percentage}%) • {tp.correctCount}/
                        {tp.totalQuestions} correct
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Question-by-Question Review */}
          <div className="space-y-4">
            <h4 className="text-sm font-semibold text-[#171411]">Detailed Answer Review</h4>
            {(activeAttempt.answers || []).map((ans, index) => (
              <article
                key={ans.questionId}
                className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-violet-800">
                      Question {index + 1}
                    </span>
                    <span className="rounded-md border border-[#C8AF8A] bg-[#E5D3B3] px-2 py-0.5 text-[10px] text-[#2D261E]">
                      {ans.topic}
                    </span>
                    <span className="rounded-md border border-[#D4BE9D] bg-[#FAEFDD] px-2 py-0.5 text-[10px] uppercase text-[#625644]">
                      {ans.type === 'short_answer' ? 'Short Answer' : 'MCQ'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        ans.isCorrect
                          ? 'border-teal-500/30 bg-teal-500/10 text-teal-800'
                          : ans.marksAwarded > 0
                            ? 'border-blue-500/30 bg-blue-500/10 text-blue-800'
                            : 'border-rose-500/30 bg-rose-500/10 text-rose-800'
                      }`}
                    >
                      {ans.isCorrect ? (
                        <FiCheckCircle className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <FiXCircle className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>
                        {ans.marksAwarded} / {ans.maxMarks} marks
                      </span>
                    </span>
                  </div>
                </div>

                <p className="text-sm font-medium text-[#171411]">{ans.question}</p>

                {ans.type === 'mcq' ? (
                  <div className="space-y-1.5">
                    {(ans.options || []).map((opt, idx) => {
                      const isSelected = ans.selectedOptionIndex === idx;
                      const isCorrectOpt = opt === ans.correctAnswerText;
                      let optionCls = 'border-[#D4BE9D] bg-[#FAEFDD] text-[#2D261E]';
                      if (isCorrectOpt) {
                        optionCls = 'border-teal-500/45 bg-teal-500/10 text-teal-800';
                      } else if (isSelected && !isCorrectOpt) {
                        optionCls = 'border-rose-500/45 bg-rose-500/10 text-rose-800';
                      }
                      return (
                        <div
                          key={idx}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${optionCls}`}
                        >
                          <span>
                            <strong className="mr-2">{String.fromCharCode(65 + idx)}.</strong>
                            {opt}
                          </span>
                          <span className="text-[10px] font-medium">
                            {isCorrectOpt
                              ? isSelected
                                ? 'Your choice • Correct'
                                : 'Correct Answer'
                              : isSelected
                                ? 'Your choice'
                                : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#625644]">
                        Your Answer
                      </p>
                      <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[#171411]">
                        {ans.answerText || 'No answer submitted.'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-teal-500/25 bg-teal-500/5 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
                        Expected Model Answer
                      </p>
                      <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-[#171411]">
                        {ans.correctAnswerText}
                      </p>
                    </div>
                  </div>
                )}

                {ans.feedback && (
                  <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3 text-xs text-[#2D261E]">
                    <span className="font-semibold text-violet-800">Evaluation Feedback: </span>
                    {ans.feedback}
                  </div>
                )}

                {ans.explanation && (
                  <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-3 text-xs text-[#171411]">
                    <span className="font-semibold text-blue-800">Explanation: </span>
                    {ans.explanation}
                  </div>
                )}

                {ans.sourceReferences?.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {ans.sourceReferences.map((ref) => (
                      <Link
                        key={ref.documentId}
                        to={`/document-analysis?doc=${ref.documentId}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] px-2.5 py-1 text-[11px] text-blue-800 hover:border-blue-500/40"
                      >
                        <FiBookOpen className="h-3 w-3" />
                        <span>{ref.documentTitle}</span>
                        {ref.pageNumbers?.length > 0 && (
                          <span>(p.{ref.pageNumbers.join(', ')})</span>
                        )}
                        <FiExternalLink className="h-3 w-3" />
                      </Link>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      ) : activeQuiz ? (
        <form onSubmit={handleSubmitQuiz} className="space-y-5">
          {/* Active Quiz Header */}
          <div className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-800">
                    <FiCpu className="h-3 w-3" aria-hidden="true" />
                    <span>{activeQuiz.generationMeta?.modelUsed || 'Gemini'}</span>
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] capitalize ${
                      DIFFICULTY_BADGE[activeQuiz.difficulty] || DIFFICULTY_BADGE.medium
                    }`}
                  >
                    {activeQuiz.difficulty}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#625644]">
                    <FiClock className="h-3 w-3" />
                    {activeQuiz.questions?.length || 0} questions • {activeQuiz.totalMarks} marks
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-semibold text-[#171411]">{activeQuiz.title}</h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {quizAttempts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => loadAttemptReport(quizAttempts[0].id)}
                    className="rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-3 py-1.5 text-xs font-medium text-[#171411] hover:border-violet-500/40"
                  >
                    View Latest Attempt ({quizAttempts[0].percentage}%)
                  </button>
                )}
              </div>
            </div>

            {activeQuiz.documentSnapshots?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-[#625644]">Sources:</span>
                {activeQuiz.documentSnapshots.map((snap) => (
                  <Link
                    key={snap.documentId}
                    to={`/document-analysis?doc=${snap.documentId}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D4BE9D] bg-[#FAEFDD] px-2 py-0.5 text-[11px] text-[#2D261E] hover:border-violet-500/40 hover:text-[#171411]"
                  >
                    <span>{snap.title}</span>
                    <FiExternalLink className="h-2.5 w-2.5" />
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Questions */}
          <div className="space-y-4">
            {(activeQuiz.questions || []).map((q, index) => {
              const current = userAnswers[q.questionId] || {};
              return (
                <div
                  key={q.questionId}
                  className="rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-violet-800">
                        Question {index + 1}
                      </span>
                      <span className="rounded-md border border-[#C8AF8A] bg-[#E5D3B3] px-2 py-0.5 text-[10px] text-[#2D261E]">
                        {q.topic}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#625644]">
                      {q.type === 'short_answer' ? 'Short Answer' : 'MCQ'} • {q.maxMarks}{' '}
                      {q.maxMarks === 1 ? 'mark' : 'marks'}
                    </span>
                  </div>

                  <p className="text-sm font-medium leading-relaxed text-[#171411]">{q.question}</p>

                  {q.type === 'mcq' ? (
                    <div className="space-y-2">
                      {(q.options || []).map((opt, optIdx) => {
                        const isSelected = current.selectedOptionIndex === optIdx;
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            onClick={() => handleSelectMcqOption(q.questionId, optIdx)}
                            disabled={isSubmitting}
                            className={`flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                              isSelected
                                ? 'border-violet-500/70 bg-violet-600/20 text-[#171411]'
                                : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#2D261E] hover:border-[#C8AF8A] hover:text-[#171411]'
                            } disabled:opacity-60`}
                          >
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${
                                isSelected
                                  ? 'border-violet-400 bg-violet-600 text-white'
                                  : 'border-[#BEA37B] text-[#625644]'
                              }`}
                            >
                              {String.fromCharCode(65 + optIdx)}
                            </span>
                            <span className="leading-relaxed">{opt}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div>
                      <textarea
                        rows={3}
                        value={current.answerText || ''}
                        onChange={(e) => handleShortAnswerChange(q.questionId, e.target.value)}
                        disabled={isSubmitting}
                        maxLength={2000}
                        placeholder="Write your concise explanation grounded in the source document..."
                        className="w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3 text-xs leading-relaxed text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
                      />
                      <p className="mt-1 text-right text-[10px] text-[#625644]">
                        {(current.answerText || '').length}/2000 characters
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Submit Footer */}
          <div className="flex flex-col gap-3 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#625644]">
              Answered <span className="font-semibold text-[#171411]">{answeredCount}</span> of{' '}
              <span className="font-semibold text-[#171411]">{activeQuiz.questions?.length || 0}</span>{' '}
              questions. Unanswered questions receive 0 marks.
            </p>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-medium text-white transition hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <FiLoader className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Evaluating Answers...</span>
                </>
              ) : (
                <>
                  <FiCheckCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Submit &amp; Evaluate Quiz</span>
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-800">
            <FiCheckSquare className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-base font-semibold text-[#171411]">No Quiz Selected</h3>
          <p className="mt-1 max-w-md text-xs text-[#625644]">
            Select one or more analyzed documents above to generate a tailored quiz, or choose a
            saved quiz or previous attempt from the right panel.
          </p>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Saved Quiz"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.title}" and all of its attempt history? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Quiz"
        isProcessing={isDeleting}
        onConfirm={handleConfirmDeleteQuiz}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
