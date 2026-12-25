import { CheckCircle2, Minus, Pause, Play, Plus, Timer, Volume2, VolumeX, X } from 'lucide-react';

interface RestTimerBarProps {
  remainingSec: number;
  totalSec: number;
  paused: boolean;
  overRestSec?: number | null;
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
  overRestSec = null,
  label = 'Rest Timer',
  soundEnabled,
  onToggleSound,
  onAdjust,
  onTogglePause,
  onSkip,
}: RestTimerBarProps) {
  const isCompleted = overRestSec !== null;
  const pct = isCompleted
    ? 100
    : totalSec > 0
      ? Math.max(0, Math.min(100, (remainingSec / totalSec) * 100))
      : 0;
  const isWarning = !isCompleted && remainingSec > 0 && remainingSec <= 10 && !paused;

  return (
    <div
      className={`fixed bottom-[74px] left-1/2 z-40 w-[calc(100%-1.5rem)] max-w-[440px] -translate-x-1/2 rounded-2xl border bg-[#0E131D]/92 p-3 shadow-[0_18px_42px_-12px_rgba(0,0,0,0.85)] backdrop-blur-xl transition-colors ${
        isCompleted
          ? 'border-emerald-400/60 ring-1 ring-emerald-400/30'
          : isWarning
            ? 'border-amber-400/50 ring-1 ring-amber-400/20'
            : 'border-white/[0.11] ring-1 ring-emerald-400/10'
      }`}
    >
      <div className="mb-2.5 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isCompleted
              ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.7)]'
              : isWarning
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
              isCompleted
                ? 'bg-emerald-500/25 text-emerald-300'
                : isWarning
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-emerald-500/15 text-emerald-400'
            }`}
          >
            {isCompleted ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <Timer className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <div
              className={`truncate text-[11px] font-semibold uppercase tracking-[0.06em] ${
                isCompleted
                  ? 'text-emerald-300'
                  : isWarning
                    ? 'text-amber-300'
                    : 'text-slate-300'
              }`}
            >
              {isCompleted
                ? 'Rest Complete — Ready to Lift!'
                : isWarning
                  ? 'Get Ready — Almost Up'
                  : label}
            </div>
            <div className="text-[22px] font-bold leading-none tracking-tight text-white tabular-nums">
              {isCompleted ? `+${formatTime(overRestSec)}` : formatTime(remainingSec)}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isCompleted && (
            <button
              type="button"
              onClick={() => onAdjust(-15)}
              className="flex h-11 items-center justify-center gap-0.5 rounded-xl border border-white/[0.12] bg-white/[0.06] px-2.5 text-xs font-bold text-slate-200 hover:bg-white/[0.1] active:scale-95"
              aria-label="Subtract 15 seconds"
            >
              <Minus className="h-3.5 w-3.5" />
              15s
            </button>
          )}
          <button
            type="button"
            onClick={() => onAdjust(30)}
            className="flex h-11 items-center justify-center gap-0.5 rounded-xl border border-white/[0.12] bg-white/[0.06] px-2.5 text-xs font-bold text-slate-200 hover:bg-white/[0.1] active:scale-95"
            aria-label="Add 30 seconds"
          >
            <Plus className="h-3.5 w-3.5" />
            30s
          </button>
          {!isCompleted && (
            <>
              <button
                type="button"
                onClick={onToggleSound}
                className={`flex h-11 w-11 items-center justify-center rounded-xl border active:scale-95 ${
                  soundEnabled
                    ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.12] bg-white/[0.05] text-slate-300'
                }`}
                aria-label={soundEnabled ? 'Mute rest timer sound' : 'Unmute rest timer sound'}
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={onTogglePause}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.06] text-slate-200 hover:bg-white/[0.1] active:scale-95"
                aria-label={paused ? 'Resume timer' : 'Pause timer'}
              >
                {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onSkip}
            className={`flex h-11 items-center justify-center rounded-xl active:scale-95 ${
              isCompleted
                ? 'bg-emerald-500 px-4 text-xs font-extrabold text-slate-950'
                : 'w-11 border border-white/[0.12] bg-white/[0.06] text-slate-300 hover:bg-white/[0.12] hover:text-white'
            }`}
            aria-label={isCompleted ? 'Dismiss rest complete banner' : 'Skip rest timer'}
          >
            {isCompleted ? 'Lift' : <X className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
