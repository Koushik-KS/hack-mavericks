import { useNavigate } from 'react-router-dom';
import { FiArrowLeft, FiCheckCircle, FiClock } from 'react-icons/fi';

export function ComingSoon({ feature }) {
  const navigate = useNavigate();

  if (!feature) {
    return null;
  }

  const Icon = feature.icon;

  return (
    <div className="mx-auto max-w-2xl py-4 sm:py-8">
      <div className="rounded-2xl border border-slate-800/90 bg-[#0d1224] p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/25 bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-300">
            <FiClock className="h-3.5 w-3.5" aria-hidden="true" />
            Coming in Phase {feature.phase}
          </span>
        </div>

        <h2 className="mt-5 text-2xl font-semibold tracking-tight text-white">{feature.label}</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">{feature.description}</p>

        <div className="mt-6 rounded-xl border border-slate-800/80 bg-[#090d1b] p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Planned in Phase {feature.phase}
          </p>
          <ul className="mt-3 space-y-2.5">
            {(feature.highlights || []).map((highlight) => (
              <li key={highlight} className="flex items-start gap-2.5 text-sm text-slate-300">
                <FiCheckCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-teal-400"
                  aria-hidden="true"
                />
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-5">
          <p className="text-xs text-slate-500">
            This module is not yet active in Phase 1 (Foundation, UI & Authentication).
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#121933] px-4 py-2 text-sm font-medium text-slate-100 transition hover:border-violet-500/40 hover:bg-violet-600/15 hover:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30"
          >
            <FiArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Dashboard</span>
          </button>
        </div>
      </div>
    </div>
  );
}
