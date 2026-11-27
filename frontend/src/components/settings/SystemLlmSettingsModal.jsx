import { FiSliders, FiX } from 'react-icons/fi';
import { SystemLlmSettingsPanel } from './SystemLlmSettingsPanel.jsx';

export function SystemLlmSettingsModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-llm-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#0d1224] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/10 text-violet-300">
              <FiSliders className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="system-llm-modal-title" className="text-base font-semibold text-white">
                System &amp; LLM Settings
              </h2>
              <p className="text-xs text-slate-400">
                Inspect backend AI status and manage your personal Gemini API key override.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close System & LLM Settings"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <FiX className="h-4 w-4" />
          </button>
        </div>

        <SystemLlmSettingsPanel onClose={onClose} />
      </div>
    </div>
  );
}
