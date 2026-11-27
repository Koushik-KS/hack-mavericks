import { useState } from 'react';
import { FiBarChart2, FiTrendingUp } from 'react-icons/fi';
import { formatDateTime } from '../documents/StatusBadge.jsx';

const CLASSIFICATION_BAR_COLOR = {
  Strong: 'bg-teal-400',
  Improving: 'bg-blue-400',
  'Needs practice': 'bg-amber-400',
  'Insufficient data': 'bg-slate-600',
};

export function ScoreProgressionChart({ points = [], progressionDelta = null }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  if (!points || points.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#090d1b] px-4 py-10 text-center">
        <FiTrendingUp className="h-6 w-6 text-slate-500" aria-hidden="true" />
        <p className="mt-2 text-xs font-medium text-slate-300">No assessment history yet</p>
        <p className="mt-1 max-w-xs text-[11px] text-slate-500">
          Complete quizzes or evaluate handwritten answer papers to plot your score trajectory over
          time.
        </p>
      </div>
    );
  }

  const width = 560;
  const height = 210;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 16;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (points.length - 1)) * plotW;
    const clampedPct = Math.min(100, Math.max(0, Number(pt.percentage) || 0));
    const y = padTop + plotH - (clampedPct / 100) * plotH;
    return { ...pt, x, y, clampedPct, idx };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPoints =
    coords.length >= 2
      ? `${coords[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} ${linePoints} ${coords[
          coords.length - 1
        ].x.toFixed(1)},${(padTop + plotH).toFixed(1)}`
      : '';

  const activePoint = hoveredIdx !== null ? coords[hoveredIdx] : coords[coords.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-3 text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
            Quiz attempt
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-400" />
            Answer paper
          </span>
        </div>

        {progressionDelta !== null ? (
          <span
            className={`rounded-full border px-2 py-0.5 font-medium ${
              progressionDelta > 0
                ? 'border-teal-500/30 bg-teal-500/10 text-teal-300'
                : progressionDelta < 0
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                  : 'border-slate-700 bg-slate-800/70 text-slate-300'
            }`}
          >
            {progressionDelta > 0 ? `+${progressionDelta}%` : `${progressionDelta}%`} overall shift
          </span>
        ) : (
          <span className="text-slate-500">Single assessment recorded</span>
        )}
      </div>

      <div className="w-full overflow-hidden rounded-xl border border-slate-800 bg-[#090d1b] p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-48 w-full select-none"
          role="img"
          aria-label="Assessment score progression over time"
        >
          <defs>
            <linearGradient id="knoworaScoreGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 25, 50, 75, 100].map((tick) => {
            const y = padTop + plotH - (tick / 100) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#1e293b"
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="#64748b"
                >
                  {tick}%
                </text>
              </g>
            );
          })}

          {areaPoints && <polygon points={areaPoints} fill="url(#knoworaScoreGrad)" />}

          {coords.length >= 2 && (
            <polyline
              fill="none"
              stroke="#8b5cf6"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={linePoints}
            />
          )}

          {coords.map((c) => {
            const isActive = activePoint?.idx === c.idx;
            const fill = c.kind === 'answer_paper' ? '#2dd4bf' : '#a78bfa';
            return (
              <g
                key={c.id}
                onMouseEnter={() => setHoveredIdx(c.idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                {isActive && (
                  <circle cx={c.x} cy={c.y} r="9" fill={fill} fillOpacity="0.2" />
                )}
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={isActive ? '5.5' : '4'}
                  fill={fill}
                  stroke="#090d1b"
                  strokeWidth="1.5"
                />
                <text
                  x={c.x}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="9"
                  fill="#64748b"
                >
                  #{c.idx + 1}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-[#090d1b] px-3 py-2 text-[11px]">
          <div className="min-w-0">
            <span className="font-semibold text-white">
              #{activePoint.idx + 1} {activePoint.title}
            </span>
            <span className="ml-2 text-slate-400">
              ({activePoint.kind === 'answer_paper' ? 'Answer Paper' : `Quiz Attempt #${activePoint.attemptNumber || 1}`})
            </span>
          </div>
          <div className="shrink-0 text-slate-300">
            <span className="font-semibold text-teal-300">{activePoint.percentage}%</span> •{' '}
            {activePoint.scoreLabel} • {formatDateTime(activePoint.timestamp)}
          </div>
        </div>
      )}
    </div>
  );
}

export function TopicMasteryBarChart({ topics = [] }) {
  if (!topics || topics.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-[#090d1b] px-4 py-10 text-center">
        <FiBarChart2 className="h-6 w-6 text-slate-500" aria-hidden="true" />
        <p className="mt-2 text-xs font-medium text-slate-300">No topic data available</p>
        <p className="mt-1 max-w-xs text-[11px] text-slate-500">
          Topic accuracy bars will populate after your first evaluated quiz attempt.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {topics.slice(0, 8).map((t) => {
        const pct = Math.min(100, Math.max(0, Number(t.percentage) || 0));
        const barColor = CLASSIFICATION_BAR_COLOR[t.classification] || 'bg-violet-400';
        return (
          <div key={t.topic} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-slate-200">{t.topic}</span>
              <span className="shrink-0 text-[11px] text-slate-400">
                <strong className="text-slate-200">{pct}%</strong> • {t.classification}
              </span>
            </div>
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-300 ${barColor}`}
                style={{ width: `${pct}%` }}
              />
              {/* 75% Strong threshold marker */}
              <div
                title="75% Strong threshold"
                className="absolute top-0 bottom-0 w-px bg-slate-400/50"
                style={{ left: '75%' }}
              />
            </div>
          </div>
        );
      })}
      <p className="text-[10px] text-slate-500">
        Vertical marker indicates the 75% Strong topic classification threshold.
      </p>
    </div>
  );
}
