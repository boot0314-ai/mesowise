import { Check, CheckCircle2, Play, RotateCcw, Timer, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { playTempoTick, triggerSubtleHaptic, unlockAudioContext } from '../utils/device';

interface MyoRepPacerProps {
  initialActivationReps: number;
  soundEnabled: boolean;
  onSaveActivationReps: (activationReps: number, miniSets: number[]) => void;
  onClose: () => void;
}

const BREATH_REST_SEC = 15;

export function MyoRepPacer({
  initialActivationReps,
  soundEnabled,
  onSaveActivationReps,
  onClose,
}: MyoRepPacerProps) {
  const [activationReps, setActivationReps] = useState<number>(
    Math.max(10, Math.min(30, initialActivationReps || 15))
  );
  const [miniSets, setMiniSets] = useState<number[]>([]);
  const [endTimeMs, setEndTimeMs] = useState<number | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const lastSpokenSecRef = useRef<number | null>(null);

  const firstMini = miniSets[0];
  const lastMini = miniSets[miniSets.length - 1];
  const clusterDone =
    miniSets.length >= 5 ||
    (miniSets.length >= 2 && lastMini !== undefined && firstMini !== undefined && lastMini < firstMini) ||
    (miniSets.length >= 1 && lastMini !== undefined && lastMini <= 2);

  const totalClusterReps = activationReps + miniSets.reduce((sum, r) => sum + r, 0);

  const startBreathTimer = () => {
    unlockAudioContext();
    const now = Date.now();
    lastSpokenSecRef.current = null;
    setRemainingSec(BREATH_REST_SEC);
    setEndTimeMs(now + BREATH_REST_SEC * 1000);
  };

  useEffect(() => {
    if (endTimeMs === null) return;
    const tick = () => {
      const rem = Math.max(0, Math.ceil((endTimeMs - Date.now()) / 1000));
      setRemainingSec(rem);
      if (rem !== lastSpokenSecRef.current) {
        if (rem > 0 && rem <= 3) {
          if (soundEnabled) playTempoTick(false);
          lastSpokenSecRef.current = rem;
        } else if (rem === 0) {
          triggerSubtleHaptic([80, 50, 80]);
          if (soundEnabled) playTempoTick(true);
          lastSpokenSecRef.current = 0;
        }
      }
      if (rem <= 0) {
        setEndTimeMs(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [endTimeMs, soundEnabled]);

  const logMiniSet = (reps: number) => {
    const next = [...miniSets, reps];
    setMiniSets(next);
    const nextDone =
      next.length >= 5 ||
      (next.length >= 2 && next[next.length - 1] < next[0]) ||
      next[next.length - 1] <= 2;

    if (nextDone) {
      setEndTimeMs(null);
      setRemainingSec(0);
    } else {
      startBreathTimer();
    }
  };

  const progressPct =
    endTimeMs !== null ? Math.round(((BREATH_REST_SEC - remainingSec) / BREATH_REST_SEC) * 100) : 0;

  return (
    <div className="mt-2 rounded-2xl border border-violet-500/45 bg-violet-950/25 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-violet-200">
          <Timer className="h-3.5 w-3.5 text-violet-400" />
          15s Myo-Rep Cluster Pacer
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Myo-Rep cluster pacer"
          className="rounded-lg p-1 text-slate-400 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="mt-1 text-[11px] text-slate-300">
        Hit 12–20 activation reps @ 1–2 RIR, take 15s deep breaths (~5 breaths), then log 3–5 rep mini-sets until reps drop or 5 clusters finish.
      </p>

      {/* Step 1: Activation Set Reps */}
      <div className="mt-2.5 flex items-center justify-between rounded-xl border border-slate-800 bg-[#0B0E14] px-2.5 py-2">
        <span className="text-[11px] font-semibold text-slate-300">Activation Reps</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActivationReps((r) => Math.max(8, r - 1))}
            aria-label="Decrease activation reps"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-xs font-bold text-slate-200"
          >
            -
          </button>
          <span className="w-8 text-center text-sm font-bold text-white tabular-nums">
            {activationReps}
          </span>
          <button
            type="button"
            onClick={() => setActivationReps((r) => Math.min(30, r + 1))}
            aria-label="Increase activation reps"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-xs font-bold text-slate-200"
          >
            +
          </button>
        </div>
      </div>

      {/* Step 2: 15-Second Breath Countdown */}
      <div className="mt-2 rounded-xl border border-violet-500/30 bg-[#0B0E14] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] text-slate-300">
            {endTimeMs !== null ? (
              <span className="font-bold text-violet-300 tabular-nums">
                Deep Breaths: {remainingSec}s remaining
              </span>
            ) : (
              <span>Ready for 15s breath rest</span>
            )}
          </div>
          <button
            type="button"
            onClick={startBreathTimer}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-violet-500 px-2.5 text-[11px] font-bold text-slate-950"
          >
            <Play className="h-3 w-3" />
            {endTimeMs !== null ? 'Restart 15s' : 'Start 15s Breath'}
          </button>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full rounded-full bg-violet-400 transition-all duration-200"
            style={{ width: `${endTimeMs !== null ? progressPct : 0}%` }}
          />
        </div>
      </div>

      {/* Step 3: Mini-Set Cluster Tap Logger */}
      <div className="mt-2.5">
        <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
          <span>Log Mini-Set Cluster ({miniSets.length}/5)</span>
          {miniSets.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMiniSets([]);
                setEndTimeMs(null);
                setRemainingSec(0);
              }}
              className="inline-flex items-center gap-0.5 text-[10px] text-slate-400 hover:text-white"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              Reset
            </button>
          )}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {[5, 4, 3, 2].map((reps) => (
            <button
              key={reps}
              type="button"
              disabled={clusterDone}
              onClick={() => logMiniSet(reps)}
              className="h-9 rounded-xl border border-violet-500/40 bg-[#0B0E14] text-xs font-bold text-violet-200 transition hover:bg-violet-500/20 disabled:opacity-40"
            >
              +{reps} reps
            </button>
          ))}
        </div>
      </div>

      {/* Cluster Summary & Stop Cue */}
      {miniSets.length > 0 && (
        <div className="mt-2 text-[11px] text-slate-300 tabular-nums">
          Cluster log: <strong className="text-white">{activationReps}</strong> +{' '}
          <strong className="text-violet-300">{miniSets.join(', ')}</strong> ={' '}
          <strong className="text-emerald-300">{totalClusterReps} total reps</strong>
        </div>
      )}

      {clusterDone && (
        <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-2 text-[11px] font-bold text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          Target Reached — Cluster Stimulus Complete! Stop set.
        </div>
      )}

      <button
        type="button"
        onClick={() => onSaveActivationReps(activationReps, miniSets)}
        className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-bold text-slate-950"
      >
        <Check className="h-3.5 w-3.5" />
        Apply {activationReps} Activation Reps to Set
      </button>
    </div>
  );
}
