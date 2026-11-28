import { FiCpu } from 'react-icons/fi';

export function BrandLogo({ compact = false, showTagline = false }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-600 border border-violet-400/30 shadow-xs">
        <FiCpu className="h-4.5 w-4.5 text-white" aria-hidden="true" />
      </div>
      {!compact && (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold tracking-tight text-[#171411]">KNOWORA</span>
            <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-700 border border-violet-500/25">
              AI
            </span>
          </div>
          {showTagline && (
            <p className="truncate text-xs text-[#625644]">
              From information overload to real understanding.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
