import { FiSliders, FiX } from 'react-icons/fi';
import { SystemLlmSettingsPanel } from './SystemLlmSettingsPanel.jsx';

export function SystemLlmSettingsModal({ open, onClose }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#171411]/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="system-llm-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#D4BE9D] bg-[#F8EBD5] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-[#D4BE9D] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/35 bg-violet-500/12 text-violet-700">
              <FiSliders className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="system-llm-modal-title" className="text-base font-semibold text-[#171411]">
                System &amp; LLM Settings
              </h2>
              <p className="text-xs text-[#625644]">
                Inspect backend AI status and manage your personal Gemini API key override.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close System & LLM Settings"
            className="rounded-lg p-1.5 text-[#625644] transition hover:bg-[#E7D4B5] hover:text-[#171411]"
          >
            <FiX className="h-4 w-4" />
          </button>
        </div>

        <SystemLlmSettingsPanel onClose={onClose} />
      </div>
    </div>
  );
}
