import { useCallback, useEffect, useState } from 'react';
import {
  FiActivity,
  FiCheckCircle,
  FiCpu,
  FiDatabase,
  FiEye,
  FiEyeOff,
  FiKey,
  FiLoader,
  FiRefreshCw,
  FiSave,
  FiServer,
  FiTrash2,
} from 'react-icons/fi';
import { useAuth } from '../../hooks/useAuth.js';
import { extractApiError } from '../../services/api.js';
import {
  getLlmSettingsRequest,
  removeCustomLlmKeyRequest,
  testLlmConnectionRequest,
  updateLlmSettingsRequest,
} from '../../services/settingsService.js';
import { AlertBanner } from '../common/AlertBanner.jsx';
import { LoadingSpinner } from '../common/LoadingSpinner.jsx';

export function SystemLlmSettingsPanel({ onClose = null }) {
  const { updateUser } = useAuth();

  const [snapshot, setSnapshot] = useState(null);
  const [provider, setProvider] = useState('gemini');
  const [customApiKey, setCustomApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);

  const [testResult, setTestResult] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  const fetchLlmStatus = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const res = await getLlmSettingsRequest();
      const data = res?.data || null;
      setSnapshot(data);
      setProvider(data?.llm?.provider || 'gemini');
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to load System & LLM settings.');
      setLoadError(parsed.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLlmStatus();
  }, [fetchLlmStatus]);

  const handleTestConnection = async () => {
    if (isTesting) return;
    setIsTesting(true);
    setTestResult(null);
    setFeedback({ type: '', message: '' });

    try {
      const entered = customApiKey.trim();
      const res = await testLlmConnectionRequest(entered ? { apiKey: entered } : {});
      const data = res?.data || {};
      setTestResult({
        ok: Boolean(data.ok),
        status: data.status || 'unknown',
        message: data.message || (data.ok ? 'Connection successful.' : 'Connection failed.'),
      });
    } catch (err) {
      const parsed = extractApiError(err, 'Connection test failed.');
      setTestResult({
        ok: false,
        status: 'error',
        message: parsed.message,
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setFeedback({ type: '', message: '' });

    try {
      const entered = customApiKey.trim();
      const payload = { provider };
      if (entered) {
        payload.customApiKey = entered;
      }

      const res = await updateLlmSettingsRequest(payload);
      const data = res?.data || null;
      setSnapshot(data);
      setCustomApiKey('');
      setShowKey(false);
      if (data?.user) {
        updateUser(data.user);
      }
      setFeedback({
        type: 'success',
        message:
          res?.message ||
          (entered
            ? 'Custom Gemini API key encrypted and saved to your account.'
            : 'LLM settings saved.'),
      });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to save System & LLM settings.');
      setFeedback({ type: 'error', message: parsed.message });
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemoveCustomKey = async () => {
    if (isRemoving) return;
    setIsRemoving(true);
    setFeedback({ type: '', message: '' });
    setTestResult(null);

    try {
      const res = await removeCustomLlmKeyRequest();
      const data = res?.data || null;
      setSnapshot(data);
      setCustomApiKey('');
      setShowKey(false);
      if (data?.user) {
        updateUser(data.user);
      }
      setFeedback({
        type: 'info',
        message:
          res?.message ||
          'Custom Gemini API key removed. Your AI requests will now use the server default key.',
      });
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to remove custom Gemini API key.');
      setFeedback({ type: 'error', message: parsed.message });
    } finally {
      setIsRemoving(false);
    }
  };

  if (isLoading) {
    return <LoadingSpinner label="Checking System & LLM status..." />;
  }

  if (loadError) {
    return (
      <AlertBanner
        variant="error"
        message={loadError}
        action={
          <button
            type="button"
            onClick={fetchLlmStatus}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 px-2.5 py-1 text-xs hover:bg-rose-500/20"
          >
            <FiRefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        }
      />
    );
  }

  const infra = snapshot?.infrastructure || {};
  const llm = snapshot?.llm || {};
  const dbConnected = infra.databaseStatus === 'connected';
  const enteredKeyPresent = customApiKey.trim().length > 0;
  const canTestConnection = enteredKeyPresent || llm.hasCustomKey || llm.hasServerDefaultKey;

  return (
    <div className="space-y-5">
      {/* Infrastructure, Database & Backend Model Status */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
          <div className="flex items-center justify-between text-xs text-[#625644]">
            <span>Infrastructure Status</span>
            <FiServer className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          </div>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-teal-800">
            <FiActivity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>API Online ({infra.nodeEnv || 'development'})</span>
          </p>
        </div>

        <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
          <div className="flex items-center justify-between text-xs text-[#625644]">
            <span>Database Status</span>
            <FiDatabase
              className={`h-3.5 w-3.5 ${dbConnected ? 'text-teal-700' : 'text-amber-700'}`}
              aria-hidden="true"
            />
          </div>
          <p
            className={`mt-1.5 text-xs font-semibold capitalize ${
              dbConnected ? 'text-teal-800' : 'text-amber-800'
            }`}
          >
            MongoDB {infra.databaseStatus || 'unknown'}
          </p>
        </div>

        <div className="rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] p-3.5">
          <div className="flex items-center justify-between text-xs text-[#625644]">
            <span>Backend Gemini Model</span>
            <FiCpu className="h-3.5 w-3.5 text-violet-700" aria-hidden="true" />
          </div>
          <p className="mt-1.5 truncate text-xs font-semibold text-violet-800">
            {llm.backendModel || 'gemini-3.1-flash-lite'}
          </p>
        </div>
      </div>

      {/* Active Key Priority Status */}
      <div
        className={`rounded-xl border p-3.5 text-xs ${
          llm.hasCustomKey
            ? 'border-teal-500/35 bg-teal-500/10 text-teal-900'
            : llm.hasServerDefaultKey
              ? 'border-blue-500/30 bg-blue-500/10 text-blue-900'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-900'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <FiKey className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {llm.hasCustomKey
                ? `Custom Key Active (${llm.customKeyHint})`
                : llm.hasServerDefaultKey
                  ? 'Using Server Default Gemini Key (.env)'
                  : 'No Gemini API Key Configured'}
            </span>
          </div>
          {llm.hasCustomKey && (
            <span className="inline-flex items-center gap-1 rounded-full border border-teal-400/30 bg-teal-500/15 px-2 py-0.5 text-[10px] font-medium text-teal-800">
              <FiCheckCircle className="h-3 w-3" />
              User Priority Override
            </span>
          )}
        </div>
        <p className="mt-1 text-[11px] opacity-90">
          {llm.hasCustomKey
            ? 'Your encrypted personal Gemini key is prioritized for your AI requests only. Other users are unaffected.'
            : 'If the shared server Gemini key reaches its quota or rate limit, enter and save your own Gemini API key below.'}
        </p>
      </div>

      {feedback.message && <AlertBanner variant={feedback.type} message={feedback.message} />}
      {testResult && (
        <AlertBanner variant={testResult.ok ? 'success' : 'error'} message={testResult.message} />
      )}

      {/* Provider & Custom Key Form */}
      <form onSubmit={handleSaveSettings} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="llm-provider-select" className="block text-xs font-medium text-[#2D261E]">
              LLM Provider
            </label>
            <select
              id="llm-provider-select"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              disabled={isSaving}
              className="mt-1.5 w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] px-3.5 py-2.5 text-xs text-[#171411] focus:border-violet-500/60 focus:outline-none"
            >
              {(llm.supportedProviders || [{ id: 'gemini', label: 'Google Gemini' }]).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[10px] text-[#625644]">
              Only providers genuinely integrated in the backend are listed.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#2D261E]">
              Model &amp; Fallback Chain
            </label>
            <div className="mt-1.5 rounded-xl border border-[#D4BE9D] bg-[#FAEFDD]/70 px-3.5 py-2.5 text-xs text-[#2D261E]">
              {llm.backendModel}
              {llm.fallbackModels?.length > 0 && (
                <span className="text-[#625644]"> → {llm.fallbackModels.join(' → ')}</span>
              )}
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="custom-gemini-key" className="block text-xs font-medium text-[#2D261E]">
            Custom Gemini API Key
          </label>
          <div className="relative mt-1.5">
            <input
              id="custom-gemini-key"
              type={showKey ? 'text' : 'password'}
              value={customApiKey}
              onChange={(e) => {
                setCustomApiKey(e.target.value);
                setTestResult(null);
              }}
              disabled={isSaving || isTesting || isRemoving}
              autoComplete="off"
              spellCheck={false}
              placeholder={
                llm.hasCustomKey
                  ? 'Custom key configured (hidden). Enter a new key to replace it...'
                  : 'Paste your Google AI Studio Gemini API key...'
              }
              className="w-full rounded-xl border border-[#D4BE9D] bg-[#FAEFDD] py-2.5 pl-3.5 pr-10 text-xs text-[#171411] placeholder-[#8C7A62] focus:border-violet-500/60 focus:outline-none disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => setShowKey((prev) => !prev)}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              title={showKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#625644] hover:text-[#171411]"
            >
              {showKey ? <FiEyeOff className="h-4 w-4" /> : <FiEye className="h-4 w-4" />}
            </button>
          </div>
          <p className="mt-1 text-[11px] text-[#625644]">
            Encrypted at rest on the server and never stored in browser storage or returned in API
            responses. Testing a key does not save it automatically.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#D4BE9D] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={!canTestConnection || isTesting || isSaving || isRemoving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-500/15 px-3.5 py-2 text-xs font-medium text-blue-800 transition hover:bg-blue-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isTesting ? (
                <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FiRefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {isTesting
                  ? 'Testing...'
                  : enteredKeyPresent
                    ? 'Test Connection'
                    : 'Test Active Key'}
              </span>
            </button>

            {llm.hasCustomKey && (
              <button
                type="button"
                onClick={handleRemoveCustomKey}
                disabled={isRemoving || isSaving || isTesting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-800 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                {isRemoving ? (
                  <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FiTrash2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isRemoving ? 'Removing...' : 'Remove Custom Key'}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving || isRemoving}
                className="rounded-xl border border-[#C8AF8A] bg-[#FAEFDD] px-4 py-2 text-xs font-medium text-[#171411] hover:bg-[#E7D4B5] disabled:opacity-50"
              >
                Close
              </button>
            )}
            <button
              type="submit"
              disabled={isSaving || isTesting || isRemoving || (!enteredKeyPresent && provider === llm.provider)}
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSaving ? (
                <FiLoader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FiSave className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
