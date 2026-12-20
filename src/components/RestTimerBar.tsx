import { Minus, Pause, Play, Plus, Timer, Volume2, VolumeX, X } from 'lucide-react';

interface RestTimerBarProps {
  remainingSec: number;
  totalSec: number;
  paused: boolean;
  label?: string;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onAdjust: (deltaSec: number) => void;
  onTogglePause: () => void;
  onSkip: () => void;
}

function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function RestTimerBar({
  remainingSec,
  totalSec,
  paused,
  label = 'Rest Timer',
  soundEnabled,
  onToggleSound,
  onAdjust,
  onTogglePause,
  onSkip,
}: RestTimerBarProps) {
  const pct = totalSec > 0 ? Math.max(0, Math.min(100, (remainingSec / totalSec) * 100)) : 0;
  const isWarning = remainingSec > 0 && remainingSec <= 10 && !paused;

  return (
    <div
      className={`fixed bottom-[74px] left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-[440px] -translate-x-1/2 rounded-2xl border bg-[#0E131D]/92 p-3 shadow-[0_18px_42px_-12px_rgba(0,0,0,0.85)] backdrop-blur-xl transition-colors ${
        isWarning
          ? 'border-amber-400/50 ring-1 ring-amber-400/20'
          : 'border-white/[0.11] ring-1 ring-emerald-400/10'
      }`}
    >
      <div className="mb-2.5 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isWarning
              ? 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.5)]'
              : 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.45)]'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              isWarning
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-emerald-500/15 text-emerald-400'
            }`}
          >
            <Timer className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div
              className={`truncate text-[9.5px] font-semibold uppercase tracking-[0.08em] ${
                isWarning ? 'text-amber-300' : 'text-slate-400'
              }`}
            >
              {isWarning ? 'Get Ready — Almost Up' : label}
            </div>
            <div className="text-[21px] font-bold leading-none tracking-tight text-white tabular-nums">
              {formatTime(remainingSec)}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onAdjust(-15)}
            className="flex h-8.5 items-center justify-center gap-0.5 rounded-xl border border-white/[0.08] bg-white/[0.05] px-2 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.09] active:scale-95"
            aria-label="Subtract 15 seconds"
          >
            <Minus className="h-3 w-3" />
            15s
          </button>
          <button
            type="button"
            onClick={() => onAdjust(30)}
            className="flex h-8.5 items-center justify-center gap-0.5 rounded-xl border border-white/[0.08] bg-white/[0.05] px-2 text-[11px] font-semibold text-slate-200 hover:bg-white/[0.09] active:scale-95"
            aria-label="Add 30 seconds"
          >
            <Plus className="h-3 w-3" />
            30s
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            className={`flex h-8.5 w-8.5 items-center justify-center rounded-xl border active:scale-95 ${
              soundEnabled
                ? 'border-emerald-400/25 bg-emerald-500/12 text-emerald-300'
                : 'border-white/[0.08] bg-white/[0.04] text-slate-500'
            }`}
            aria-label={soundEnabled ? 'Mute rest timer sound' : 'Unmute rest timer sound'}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            className="flex h-8.5 w-8.5 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-slate-200 hover:bg-white/[0.09] active:scale-95"
            aria-label={paused ? 'Resume timer' : 'Pause timer'}
          >
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onSkip}
            className="flex h-8.5 w-8.5 items-center justify-center rounded-xl bg-white/[0.05] text-slate-400 hover:bg-white/[0.1] hover:text-white active:scale-95"
            aria-label="Skip rest timer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
