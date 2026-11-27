import { FiCpu } from 'react-icons/fi';

export function BrandLogo({ compact = false, showTagline = false }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600/90 to-indigo-600/90 border border-violet-400/25 shadow-sm shadow-violet-950/50">
        <FiCpu className="h-4.5 w-4.5 text-white" aria-hidden="true" />
      </div>
      {!compact && (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold tracking-tight text-white">KNOWORA</span>
            <span className="rounded-md bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300 border border-violet-500/20">
              Phase 1
            </span>
          </div>
          {showTagline && (
            <p className="truncate text-xs text-slate-400">
              From information overload to real understanding.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
