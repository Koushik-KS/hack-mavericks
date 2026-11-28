import { useCallback, useEffect, useState } from 'react';
import {
  FiCheck,
  FiCheckCircle,
  FiCpu,
  FiEye,
  FiEyeOff,
  FiLoader,
  FiLock,
  FiLogOut,
  FiPlus,
  FiRefreshCw,
  FiSave,
  FiShield,
  FiSliders,
  FiTarget,
  FiTrash2,
  FiUser,
} from 'react-icons/fi';
import { useAuth } from '../hooks/useAuth.js';
import { extractApiError } from '../services/api.js';
import {
  changePasswordRequest,
  getSettingsRequest,
  updatePreferencesRequest,
  updateProfileRequest,
  updateStudyGoalsRequest,
} from '../services/settingsService.js';
import { AlertBanner } from '../components/common/AlertBanner.jsx';
import { LoadingSpinner } from '../components/common/LoadingSpinner.jsx';
import { SystemLlmSettingsPanel } from '../components/settings/SystemLlmSettingsPanel.jsx';
import { formatDateTime } from '../components/documents/StatusBadge.jsx';

const TABS = [
  { id: 'profile', label: 'Profile', icon: FiUser },
  { id: 'preferences', label: 'Learning Preferences', icon: FiSliders },
  { id: 'goals', label: 'Study Goals', icon: FiTarget },
  { id: 'llm', label: 'System & LLM', icon: FiCpu },
  { id: 'security', label: 'Security & Session', icon: FiShield },
];

const ROLE_OPTIONS = [
  { value: 'student', label: 'Student' },
  { value: 'researcher', label: 'Researcher' },
  { value: 'educator', label: 'Educator' },
];

const DIFFICULTY_OPTIONS = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
];

const QUIZ_TYPE_OPTIONS = [
  { value: 'mixed', label: 'Mixed (MCQ + Short Answer)' },
  { value: 'mcq', label: 'MCQ Only' },
  { value: 'short_answer', label: 'Short Answer Only' },
];

export function Settings() {
  const { logout, updateUser } = useAuth();

  const [activeTab, setActiveTab] = useState('profile');
  const [savedSnapshot, setSavedSnapshot] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Profile state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('student');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileErrors, setProfileErrors] = useState({});
  const [profileFeedback, setProfileFeedback] = useState({ type: '', message: '' });

  // Learning preferences state
  const [defaultQuizDifficulty, setDefaultQuizDifficulty] = useState('medium');
  const [defaultQuizQuestionCount, setDefaultQuizQuestionCount] = useState(6);
  const [defaultQuizTypes, setDefaultQuizTypes] = useState('mixed');
  const [studyFocus, setStudyFocus] = useState('');
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsFeedback, setPrefsFeedback] = useState({ type: '', message: '' });

  // Study goals state
  const [weeklyQuizTarget, setWeeklyQuizTarget] = useState(0);
  const [targetAverageScore, setTargetAverageScore] = useState(0);
  const [goalItems, setGoalItems] = useState([]);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalDate, setNewGoalDate] = useState('');
  const [goalsSaving, setGoalsSaving] = useState(false);
  const [goalsFeedback, setGoalsFeedback] = useState({ type: '', message: '' });

  // Security / password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordErrors, setPasswordErrors] = useState({});
  const [passwordFeedback, setPasswordFeedback] = useState({ type: '', message: '' });
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const hydrateFromSnapshot = useCallback((data) => {
    if (!data) return;
    setSavedSnapshot(data);
    setName(data.profile?.name || '');
    setEmail(data.profile?.email || '');
    setRole(data.profile?.role || 'student');

    setDefaultQuizDifficulty(data.learningPreferences?.defaultQuizDifficulty || 'medium');
    setDefaultQuizQuestionCount(Number(data.learningPreferences?.defaultQuizQuestionCount) || 6);
    setDefaultQuizTypes(data.learningPreferences?.defaultQuizTypes || 'mixed');
    setStudyFocus(data.learningPreferences?.studyFocus || '');

    setWeeklyQuizTarget(Number(data.studyGoals?.weeklyQuizTarget) || 0);
    setTargetAverageScore(Number(data.studyGoals?.targetAverageScore) || 0);
    setGoalItems(Array.isArray(data.studyGoals?.items) ? data.studyGoals.items : []);
  }, []);

  const fetchSettings = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const res = await getSettingsRequest();
      const data = res?.data || null;
      hydrateFromSnapshot(data);
      if (data?.user) {
        updateUser(data.user);
      }
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load account settings.');
      setLoadError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, [hydrateFromSnapshot, updateUser]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileFeedback({ type: '', message: '' });
    setProfileErrors({});

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setProfileErrors({ name: 'Full name must be between 2 and 80 characters.' });
      return;
    }

    setProfileSaving(true);
    try {
      const res = await updateProfileRequest({ name: trimmedName, role });
      const data = res?.data || null;
      hydrateFromSnapshot(data);
      if (data?.user) {
        updateUser(data.user);
      }
      setProfileFeedback({ type: 'success', message: 'Profile changes saved to your account.' });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to save profile changes.');
      setProfileErrors(parsed.fieldErrors || {});
      setProfileFeedback({ type: 'error', message: parsed.message });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleResetProfile = () => {
    if (!savedSnapshot?.profile) return;
    setName(savedSnapshot.profile.name || '');
    setRole(savedSnapshot.profile.role || 'student');
    setProfileErrors({});
    setProfileFeedback({ type: '', message: '' });
  };

  const handleSavePreferences = async (e) => {
    e.preventDefault();
    setPrefsFeedback({ type: '', message: '' });
    setPrefsSaving(true);
    try {
      const res = await updatePreferencesRequest({
        defaultQuizDifficulty,
        defaultQuizQuestionCount: Number(defaultQuizQuestionCount),
        defaultQuizTypes,
        studyFocus: studyFocus.trim(),
      });
      const data = res?.data || null;
      hydrateFromSnapshot(data);
      if (data?.user) {
        updateUser(data.user);
      }
      setPrefsFeedback({
        type: 'success',
        message: 'Learning preferences saved. Quiz & Practice defaults will use these settings.',
      });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to save learning preferences.');
      setPrefsFeedback({ type: 'error', message: parsed.message });
    } finally {
      setPrefsSaving(false);
    }
  };

  const handleResetPreferences = () => {
    if (!savedSnapshot?.learningPreferences) return;
    setDefaultQuizDifficulty(savedSnapshot.learningPreferences.defaultQuizDifficulty || 'medium');
    setDefaultQuizQuestionCount(
      Number(savedSnapshot.learningPreferences.defaultQuizQuestionCount) || 6
    );
    setDefaultQuizTypes(savedSnapshot.learningPreferences.defaultQuizTypes || 'mixed');
    setStudyFocus(savedSnapshot.learningPreferences.studyFocus || '');
    setPrefsFeedback({ type: '', message: '' });
  };

  const handleAddGoalItem = () => {
    const clean = newGoalTitle.trim();
    if (!clean || goalItems.length >= 20) return;
    setGoalItems((prev) => [
      ...prev,
      {
        goalId: `goal_${Date.now()}_${prev.length + 1}`,
        title: clean.slice(0, 160),
        targetDate: newGoalDate || null,
        completed: false,
      },
    ]);
    setNewGoalTitle('');
    setNewGoalDate('');
    setGoalsFeedback({ type: '', message: '' });
  };

  const handleToggleGoalItem = (goalId) => {
    setGoalItems((prev) =>
      prev.map((item) =>
        item.goalId === goalId ? { ...item, completed: !item.completed } : item
      )
    );
  };

  const handleRemoveGoalItem = (goalId) => {
    setGoalItems((prev) => prev.filter((item) => item.goalId !== goalId));
  };

  const handleSaveGoals = async (e) => {
    e.preventDefault();
    setGoalsFeedback({ type: '', message: '' });
    setGoalsSaving(true);
    try {
      const res = await updateStudyGoalsRequest({
        weeklyQuizTarget: Number(weeklyQuizTarget) || 0,
        targetAverageScore: Number(targetAverageScore) || 0,
        items: goalItems,
      });
      const data = res?.data || null;
      hydrateFromSnapshot(data);
      if (data?.user) {
        updateUser(data.user);
      }
      setGoalsFeedback({ type: 'success', message: 'Study goals saved successfully.' });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to save study goals.');
      setGoalsFeedback({ type: 'error', message: parsed.message });
    } finally {
      setGoalsSaving(false);
    }
  };

  const handleResetGoals = () => {
    if (!savedSnapshot?.studyGoals) return;
    setWeeklyQuizTarget(Number(savedSnapshot.studyGoals.weeklyQuizTarget) || 0);
    setTargetAverageScore(Number(savedSnapshot.studyGoals.targetAverageScore) || 0);
    setGoalItems(Array.isArray(savedSnapshot.studyGoals.items) ? savedSnapshot.studyGoals.items : []);
    setGoalsFeedback({ type: '', message: '' });
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordFeedback({ type: '', message: '' });
    setPasswordErrors({});

    const nextErrs = {};
    if (!currentPassword) nextErrs.currentPassword = 'Enter your current password.';
    if (newPassword.length < 8) {
      nextErrs.newPassword = 'New password must be at least 8 characters.';
    }
    if (newPassword !== confirmPassword) {
      nextErrs.confirmPassword = 'Passwords do not match.';
    }
    if (Object.keys(nextErrs).length > 0) {
      setPasswordErrors(nextErrs);
      return;
    }

    setPasswordSaving(true);
    try {
      const res = await changePasswordRequest({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      if (res?.data?.user) {
        hydrateFromSnapshot(res.data);
        updateUser(res.data.user);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordFeedback({
        type: 'success',
        message: 'Password updated securely.',
      });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to change password.');
      setPasswordErrors(parsed.fieldErrors || {});
      setPasswordFeedback({ type: 'error', message: parsed.message });
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      setIsLoggingOut(false);
    }
  };

  if (isLoading) {
    return <LoadingSpinner label="Loading your KNOWORA settings..." />;
  }

  if (loadError) {
    return (
      <div className="space-y-4">
        <AlertBanner
          variant="error"
          message={loadError}
          action={
            <button
              type="button"
              onClick={fetchSettings}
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

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#171411]">Account Settings</h2>
          <p className="mt-1 text-sm text-[#625644]">
            Manage your KNOWORA profile, quiz defaults, personal study goals, and account security.
          </p>
        </div>

        <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-4 py-2.5 text-xs">
          <p className="font-medium text-[#171411]">{savedSnapshot?.profile?.name}</p>
          <p className="text-[#625644] capitalize">
            {savedSnapshot?.profile?.role} • Member since{' '}
            {formatDateTime(savedSnapshot?.profile?.createdAt)}
          </p>
        </div>
      </section>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                active
                  ? 'border-violet-500/60 bg-violet-600/20 text-violet-800'
                  : 'border-[#D4BE9D] bg-[#F8EBD5] text-[#625644] hover:text-[#171411]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'profile' && (
        <form
          onSubmit={handleSaveProfile}
          className="max-w-2xl rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 space-y-4"
        >
          <div className="border-b border-[#D4BE9D] pb-3">
            <h3 className="text-base font-semibold text-[#171411]">Profile Information</h3>
            <p className="mt-0.5 text-xs text-[#625644]">
              Update your display name and primary learning role.
            </p>
          </div>

          {profileFeedback.message && (
            <AlertBanner variant={profileFeedback.type} message={profileFeedback.message} />
          )}

          <div>
            <label htmlFor="settings-name" className="block text-xs font-medium text-[#2D261E]">
              Full Name
            </label>
            <input
              id="settings-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={profileSaving}
              maxLength={80}
              className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
            />
            {profileErrors.name && (
              <p className="mt-1 text-xs text-rose-700">{profileErrors.name}</p>
            )}
          </div>

          <div>
            <label htmlFor="settings-email" className="block text-xs font-medium text-[#2D261E]">
              Email Address (Sign-in Identifier)
            </label>
            <input
              id="settings-email"
              type="email"
              value={email}
              disabled
              readOnly
              className="mt-1.5 w-full cursor-not-allowed rounded-xl border border-[#D4BE9D]/80 bg-[#FAEFDD]/70 px-3.5 py-2.5 text-xs text-[#625644]"
            />
            <p className="mt-1 text-[11px] text-[#625644]">
              Email is locked as your authenticated sign-in identifier.
            </p>
          </div>

          <div>
            <label htmlFor="settings-role" className="block text-xs font-medium text-[#2D261E]">
              Role
            </label>
            <select
              id="settings-role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              disabled={profileSaving}
              className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {profileErrors.role && (
              <p className="mt-1 text-xs text-rose-700">{profileErrors.role}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#D4BE9D] pt-4">
            <button
              type="button"
              onClick={handleResetProfile}
              disabled={profileSaving}
              className="rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-4 py-2 text-xs font-medium text-[#171411] hover:bg-[#E7D4B5] disabled:opacity-50"
            >
              Cancel / Reset
            </button>
            <button
              type="submit"
              disabled={profileSaving}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {profileSaving ? (
                <FiLoader className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FiSave className="h-3.5 w-3.5" />
              )}
              <span>{profileSaving ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'preferences' && (
        <form
          onSubmit={handleSavePreferences}
          className="max-w-2xl rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 space-y-4"
        >
          <div className="border-b border-[#D4BE9D] pb-3">
            <h3 className="text-base font-semibold text-[#171411]">Learning Preferences</h3>
            <p className="mt-0.5 text-xs text-[#625644]">
              Configure your default Quiz &amp; Practice settings and primary study focus.
            </p>
          </div>

          {prefsFeedback.message && (
            <AlertBanner variant={prefsFeedback.type} message={prefsFeedback.message} />
          )}

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#2D261E]">
              Default Quiz Difficulty
            </span>
            <div className="grid grid-cols-3 gap-2">
              {DIFFICULTY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDefaultQuizDifficulty(opt.value)}
                  disabled={prefsSaving}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    defaultQuizDifficulty === opt.value
                      ? 'border-violet-500/60 bg-violet-600/20 text-[#171411]'
                      : 'border-[#D4BE9D] bg-[#FAEFDD] text-[#625644] hover:text-[#171411]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-quiz-types"
                className="block text-xs font-medium text-[#2D261E]"
              >
                Default Question Format
              </label>
              <select
                id="settings-quiz-types"
                value={defaultQuizTypes}
                onChange={(e) => setDefaultQuizTypes(e.target.value)}
                disabled={prefsSaving}
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
              >
                {QUIZ_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="settings-quiz-count"
                className="block text-xs font-medium text-[#2D261E]"
              >
                Default Question Count ({defaultQuizQuestionCount})
              </label>
              <select
                id="settings-quiz-count"
                value={defaultQuizQuestionCount}
                onChange={(e) => setDefaultQuizQuestionCount(Number(e.target.value))}
                disabled={prefsSaving}
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
              >
                {[3, 5, 6, 8, 10, 12, 15].map((num) => (
                  <option key={num} value={num}>
                    {num} questions
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="settings-study-focus"
              className="block text-xs font-medium text-[#2D261E]"
            >
              Preferred Learning Focus (optional)
            </label>
            <input
              id="settings-study-focus"
              type="text"
              value={studyFocus}
              onChange={(e) => setStudyFocus(e.target.value)}
              disabled={prefsSaving}
              maxLength={120}
              placeholder="e.g., Operating Systems, Organic Chemistry, Thesis Literature"
              className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#D4BE9D] pt-4">
            <button
              type="button"
              onClick={handleResetPreferences}
              disabled={prefsSaving}
              className="rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-4 py-2 text-xs font-medium text-[#171411] hover:bg-[#E7D4B5] disabled:opacity-50"
            >
              Cancel / Reset
            </button>
            <button
              type="submit"
              disabled={prefsSaving}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {prefsSaving ? (
                <FiLoader className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FiSave className="h-3.5 w-3.5" />
              )}
              <span>{prefsSaving ? 'Saving...' : 'Save Preferences'}</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'goals' && (
        <form
          onSubmit={handleSaveGoals}
          className="max-w-2xl rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 space-y-5"
        >
          <div className="border-b border-[#D4BE9D] pb-3">
            <h3 className="text-base font-semibold text-[#171411]">Study Goals</h3>
            <p className="mt-0.5 text-xs text-[#625644]">
              Set weekly quiz targets, score benchmarks, and track personal learning milestones.
            </p>
          </div>

          {goalsFeedback.message && (
            <AlertBanner variant={goalsFeedback.type} message={goalsFeedback.message} />
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="settings-weekly-target"
                className="block text-xs font-medium text-[#2D261E]"
              >
                Weekly Quiz Target (0 = unset)
              </label>
              <input
                id="settings-weekly-target"
                type="number"
                min={0}
                max={50}
                value={weeklyQuizTarget}
                onChange={(e) => setWeeklyQuizTarget(e.target.value)}
                disabled={goalsSaving}
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="settings-score-target"
                className="block text-xs font-medium text-[#2D261E]"
              >
                Target Average Score % (0 = unset)
              </label>
              <input
                id="settings-score-target"
                type="number"
                min={0}
                max={100}
                value={targetAverageScore}
                onChange={(e) => setTargetAverageScore(e.target.value)}
                disabled={goalsSaving}
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
              />
            </div>
          </div>

          {/* Goal Items Builder */}
          <div className="space-y-3">
            <span className="block text-xs font-medium text-[#2D261E]">
              Personal Learning Milestones ({goalItems.length}/20)
            </span>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={newGoalTitle}
                onChange={(e) => setNewGoalTitle(e.target.value)}
                disabled={goalsSaving}
                maxLength={160}
                placeholder="e.g., Master Statistical Thermodynamics formulas"
                className="flex-1 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none"
              />
              <input
                type="date"
                value={newGoalDate}
                onChange={(e) => setNewGoalDate(e.target.value)}
                disabled={goalsSaving}
                aria-label="Target date"
                className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3 py-2 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddGoalItem}
                disabled={!newGoalTitle.trim() || goalItems.length >= 20 || goalsSaving}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-600/20 px-3.5 py-2 text-xs font-medium text-violet-800 hover:bg-violet-600/30 disabled:opacity-40"
              >
                <FiPlus className="h-3.5 w-3.5" />
                <span>Add Goal</span>
              </button>
            </div>

            {goalItems.length === 0 ? (
              <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 text-center text-xs text-[#625644]">
                No study milestones added yet. Add a goal above and click Save Study Goals.
              </div>
            ) : (
              <ul className="space-y-2">
                {goalItems.map((item) => (
                  <li
                    key={item.goalId}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleGoalItem(item.goalId)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          item.completed
                            ? 'border-teal-500 bg-teal-600 text-white'
                            : 'border-[#BEA37B] bg-[#F8EBD5]'
                        }`}
                      >
                        {item.completed && <FiCheck className="h-3 w-3" />}
                      </span>
                      <span
                        className={`truncate ${
                          item.completed ? 'line-through text-[#625644]' : 'text-[#171411]'
                        }`}
                      >
                        {item.title}
                      </span>
                      {item.targetDate && (
                        <span className="shrink-0 text-[10px] text-[#625644]">
                          Target: {String(item.targetDate).slice(0, 10)}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRemoveGoalItem(item.goalId)}
                      aria-label={`Remove goal ${item.title}`}
                      className="rounded-lg p-1 text-[#625644] hover:text-rose-800"
                    >
                      <FiTrash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#D4BE9D] pt-4">
            <button
              type="button"
              onClick={handleResetGoals}
              disabled={goalsSaving}
              className="rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-4 py-2 text-xs font-medium text-[#171411] hover:bg-[#E7D4B5] disabled:opacity-50"
            >
              Cancel / Reset
            </button>
            <button
              type="submit"
              disabled={goalsSaving}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {goalsSaving ? (
                <FiLoader className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FiSave className="h-3.5 w-3.5" />
              )}
              <span>{goalsSaving ? 'Saving...' : 'Save Study Goals'}</span>
            </button>
          </div>
        </form>
      )}

      {activeTab === 'llm' && (
        <section className="max-w-3xl rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 space-y-4">
          <div className="border-b border-[#D4BE9D] pb-3">
            <h3 className="text-base font-semibold text-[#171411]">System &amp; LLM Settings</h3>
            <p className="mt-0.5 text-xs text-[#625644]">
              Monitor backend AI status and configure your encrypted personal Gemini API key
              override.
            </p>
          </div>
          <SystemLlmSettingsPanel />
        </section>
      )}

      {activeTab === 'security' && (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          <form
            onSubmit={handleChangePassword}
            className="lg:col-span-7 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#D4BE9D] pb-3">
              <div>
                <h3 className="text-base font-semibold text-[#171411]">Change Password</h3>
                <p className="mt-0.5 text-xs text-[#625644]">
                  Verify your current password and set a new password (minimum 8 characters).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs text-[#625644] hover:text-[#171411]"
              >
                {showPasswords ? <FiEyeOff className="h-3.5 w-3.5" /> : <FiEye className="h-3.5 w-3.5" />}
                <span>{showPasswords ? 'Hide' : 'Show'}</span>
              </button>
            </div>

            {passwordFeedback.message && (
              <AlertBanner variant={passwordFeedback.type} message={passwordFeedback.message} />
            )}

            <div>
              <label
                htmlFor="settings-current-password"
                className="block text-xs font-medium text-[#2D261E]"
              >
                Current Password
              </label>
              <input
                id="settings-current-password"
                type={showPasswords ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={passwordSaving}
                autoComplete="current-password"
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
              />
              {passwordErrors.currentPassword && (
                <p className="mt-1 text-xs text-rose-700">{passwordErrors.currentPassword}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="settings-new-password"
                className="block text-xs font-medium text-[#2D261E]"
              >
                New Password
              </label>
              <input
                id="settings-new-password"
                type={showPasswords ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={passwordSaving}
                autoComplete="new-password"
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
              />
              {passwordErrors.newPassword && (
                <p className="mt-1 text-xs text-rose-700">{passwordErrors.newPassword}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="settings-confirm-password"
                className="block text-xs font-medium text-[#2D261E]"
              >
                Confirm New Password
              </label>
              <input
                id="settings-confirm-password"
                type={showPasswords ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={passwordSaving}
                autoComplete="new-password"
                className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
              />
              {passwordErrors.confirmPassword && (
                <p className="mt-1 text-xs text-rose-700">{passwordErrors.confirmPassword}</p>
              )}
            </div>

            <div className="flex justify-end border-t border-[#D4BE9D] pt-4">
              <button
                type="submit"
                disabled={passwordSaving}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"
              >
                {passwordSaving ? (
                  <FiLoader className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FiLock className="h-3.5 w-3.5" />
                )}
                <span>{passwordSaving ? 'Updating...' : 'Update Password'}</span>
              </button>
            </div>
          </form>

          <section className="lg:col-span-5 rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 space-y-4">
            <div className="border-b border-[#D4BE9D] pb-3">
              <h3 className="text-base font-semibold text-[#171411]">Session &amp; Security</h3>
              <p className="mt-0.5 text-xs text-[#625644]">
                Active authentication details for this workspace session.
              </p>
            </div>

            <div className="space-y-2.5 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-4 text-xs">
              <div className="flex items-center gap-2 text-teal-800 font-medium">
                <FiCheckCircle className="h-4 w-4 shrink-0" />
                <span>Authenticated Session Active</span>
              </div>
              <p className="text-[#2D261E]">
                <strong className="text-[#625644]">Protection:</strong>{' '}
                {savedSnapshot?.securitySummary?.authMethod || 'HttpOnly JWT Cookie'}
              </p>
              <p className="text-[#2D261E]">
                <strong className="text-[#625644]">Account Updated:</strong>{' '}
                {formatDateTime(savedSnapshot?.securitySummary?.lastUpdatedAt)}
              </p>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-800 transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              <FiLogOut className="h-4 w-4" aria-hidden="true" />
              <span>{isLoggingOut ? 'Signing out...' : 'Sign Out of KNOWORA'}</span>
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
