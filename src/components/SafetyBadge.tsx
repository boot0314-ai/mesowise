import { AlertTriangle, CheckCircle2, ShieldAlert, Sparkles } from 'lucide-react';
import { SafetyLevel } from '../types/models';

export function SafetyBadge({ level }: { level: SafetyLevel }) {
  switch (level) {
    case 'safe':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold tracking-[0.015em] text-emerald-300/95">
          <CheckCircle2 className="h-3 w-3 stroke-[2.2]" />
          Joint Safe
        </span>
      );
    case 'modify':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-sky-400/20 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold tracking-[0.015em] text-sky-300/95">
          <Sparkles className="h-3 w-3 stroke-[2.2]" />
          Tempo Guard
        </span>
      );
    case 'caution':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold tracking-[0.015em] text-amber-200">
          <AlertTriangle className="h-3 w-3 stroke-[2.2]" />
          Joint Caution
        </span>
      );
    case 'avoid':
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-rose-400/25 bg-rose-500/12 px-2 py-0.5 text-[10px] font-semibold tracking-[0.015em] text-rose-200">
          <ShieldAlert className="h-3 w-3 stroke-[2.2]" />
          Swap Advised
        </span>
      );
  }
}

export function SfrBadge({ score }: { score: number }) {
  const color =
    score >= 9
      ? 'bg-white/[0.05] text-emerald-300 border-emerald-400/20'
      : score >= 7.5
        ? 'bg-white/[0.04] text-slate-200 border-white/[0.09]'
        : 'bg-amber-500/10 text-amber-200 border-amber-400/20';

  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-[0.015em] tabular-nums ${color}`}
    >
      SFR {score.toFixed(1)}
    </span>
  );
}
