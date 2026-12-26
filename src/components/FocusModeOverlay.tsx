import {
  ArrowRightLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Mic,
  Minus,
  Plus,
  ShieldAlert,
  Timer,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { MUSCLE_LABELS } from '../data/constants';
import {
  explainExerciseTarget,
  formatEffortLabel,
  ParsedVoiceCommand,
} from '../engine/coachingSuite';
import { getEffectiveExerciseIncrement } from '../engine/progression';
import {
  AthleteProfile,
  ExerciseDefinition,
  JointRegion,
  Mesocycle,
  PainEvent,
  SessionExercise,
  SetLog,
  WorkoutSession,
} from '../types/models';
import { VoiceLogBar } from './VoiceLogBar';

interface FocusModeOverlayProps {
  session: WorkoutSession;
  meso: Mesocycle;
  allMesocycles: Mesocycle[];
  profile: AthleteProfile;
  allExercises: ExerciseDefinition[];
  painHistory: PainEvent[];
  onUpdateSet: (sessionExerciseId: string, setId: string, patch: Partial<SetLog>) => void;
  onToggleSetComplete: (
    sessionExerciseId: string,
    setId: string,
    overrides?: Partial<SetLog>
  ) => void;
  onOpenPainPicker: (sessionExerciseId: string, setObj: SetLog, def: ExerciseDefinition) => void;
  onRecordPainEvent?: (event: PainEvent) => void;
  onOpenSwap: (sessionExerciseId: string, def: ExerciseDefinition) => void;
  onStartRestTimer: (seconds: number, label?: string) => void;
  restRemaining?: number | null;
  overRestSec?: number | null;
  restPaused?: boolean;
  onAdjustRest?: (deltaSec: number) => void;
  onSkipRest?: () => void;
  onFinishWorkout: () => void;
  onClose: () => void;
}

function formatRestClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function FocusModeOverlay({
  session,
  meso,
  allMesocycles,
  profile,
  allExercises,
  painHistory,
  onUpdateSet,
  onToggleSetComplete,
  onOpenPainPicker,
  onRecordPainEvent,
  onOpenSwap,
  onStartRestTimer,
  restRemaining = null,
  overRestSec = null,
  restPaused = false,
  onAdjustRest,
  onSkipRest,
  onFinishWorkout,
  onClose,
}: FocusModeOverlayProps) {
  const byId = useMemo(
    () => new Map(allExercises.map((e) => [e.id, e])),
    [allExercises]
  );

  // Default to the first exercise with an uncompleted working set
  const initialIdx = useMemo(() => {
    const idx = session.exercises.findIndex((ex) =>
      ex.sets.some((s) => !s.isWarmup && !s.completed)
    );
    return idx >= 0 ? idx : 0;
  }, [session.exercises]);

  const [exIdx, setExIdx] = useState<number>(initialIdx);
  const [showWhy, setShowWhy] = useState<boolean>(false);
  const [showVoice, setShowVoice] = useState<boolean>(false);

  const safeIdx = Math.max(0, Math.min(session.exercises.length - 1, exIdx));
  const ex: SessionExercise | undefined = session.exercises[safeIdx];
  const def = ex ? byId.get(ex.exerciseId) : undefined;

  const workingSets = useMemo(
    () => (ex ? ex.sets.filter((s) => !s.isWarmup) : []),
    [ex]
  );
  const activeSet = useMemo(() => {
    if (workingSets.length === 0) return undefined;
    return workingSets.find((s) => !s.completed) ?? workingSets[workingSets.length - 1];
  }, [workingSets]);

  const allSessionWorkingDone = useMemo(
    () =>
      session.exercises.every((item) =>
        item.sets.filter((s) => !s.isWarmup).every((s) => s.completed)
      ),
    [session.exercises]
  );

  const explanation = useMemo(() => {
    if (!ex || !def) return null;
    return explainExerciseTarget(ex, def, session, meso, profile, painHistory, allMesocycles);
  }, [ex, def, session, meso, profile, painHistory, allMesocycles]);

  if (!ex || !def || !activeSet) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#080B10] p-6 text-center">
        <p className="text-sm text-slate-300">No exercises in this session yet.</p>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 h-11 rounded-2xl bg-emerald-500 px-5 text-sm font-bold text-slate-950"
        >
          Exit Focus Mode
        </button>
      </div>
    );
  }

  const inc =
    def.equipment === 'dumbbell'
      ? getEffectiveExerciseIncrement(def, profile)
      : ex.increment || (profile.unit === 'lb' ? 5 : 2.5);
  const curWeight = activeSet.weight ?? activeSet.targetWeight ?? 0;
  const curReps = activeSet.reps ?? activeSet.targetRepsMin;
  const curRir = activeSet.rir ?? activeSet.targetRir;
  const effortMode = profile.effortDisplay ?? 'rir';
  const activeSetIndex = workingSets.findIndex((s) => s.id === activeSet.id) + 1;
  const completedCount = workingSets.filter((s) => s.completed).length;

  const findNextExerciseIndex = (afterCompletingSetId?: string): number | null => {
    const hasOpenWorking = (item: SessionExercise, excludeSetId?: string) =>
      item.sets.some((s) => !s.isWarmup && !s.completed && s.id !== excludeSetId);

    // 1. If in a superset group, alternate to a partner that still has open working sets
    if (ex.supersetGroup) {
      for (let offset = 1; offset < session.exercises.length; offset++) {
        const idx = (safeIdx + offset) % session.exercises.length;
        const cand = session.exercises[idx];
        if (cand.supersetGroup === ex.supersetGroup && hasOpenWorking(cand)) {
          return idx;
        }
      }
    }

    // 2. If completing a set and this exercise still has open working sets, stay here
    if (afterCompletingSetId && hasOpenWorking(ex, afterCompletingSetId)) {
      return null;
    }

    // 3. Wrap around to find the next uncompleted exercise in the session
    for (let offset = 1; offset < session.exercises.length; offset++) {
      const idx = (safeIdx + offset) % session.exercises.length;
      if (hasOpenWorking(session.exercises[idx])) {
        return idx;
      }
    }
    return null;
  };

  const handleVoiceCommand = (cmd: ParsedVoiceCommand) => {
    if (cmd.action === 'start_rest' && cmd.restSeconds) {
      onStartRestTimer(cmd.restSeconds, 'Voice Rest Timer');
      return;
    }
    if (cmd.action === 'log_pain' && cmd.painScore !== undefined) {
      const resolvedJoint: JointRegion | undefined =
        cmd.painJoint ??
        activeSet.painJoint ??
        (Object.keys(def.jointStress) as JointRegion[]).find(
          (j) => (def.jointStress[j] ?? 0) >= 1
        );
      onUpdateSet(ex.id, activeSet.id, {
        painScore: cmd.painScore,
        painJoint: resolvedJoint,
      });
      if (cmd.painScore >= 3 && resolvedJoint && onRecordPainEvent) {
        onRecordPainEvent({
          id: `pain-${Date.now()}`,
          timestamp: new Date().toISOString(),
          exerciseId: def.id,
          exerciseName: def.name,
          joint: resolvedJoint,
          painScore: cmd.painScore,
          weight: activeSet.weight ?? null,
          reps: activeSet.reps ?? null,
          actionTaken:
            cmd.painScore >= 5 ? 'Flagged for high-SFR swap' : 'Amber rep/tempo guard',
        });
      }
      return;
    }
    if (cmd.action === 'log_set') {
      const overrides: Partial<SetLog> = {
        weight: cmd.weight !== undefined ? cmd.weight : curWeight,
        reps: cmd.reps ?? curReps,
        rir: cmd.rir !== undefined ? cmd.rir : curRir,
      };
      if (!activeSet.completed) {
        onToggleSetComplete(ex.id, activeSet.id, overrides);
        const nextIdx = findNextExerciseIndex(activeSet.id);
        if (nextIdx !== null) {
          setExIdx(nextIdx);
          setShowWhy(false);
        }
      } else {
        onUpdateSet(ex.id, activeSet.id, overrides);
      }
      setShowVoice(false);
    }
  };

  const handleBigButton = () => {
    if (allSessionWorkingDone) {
      onFinishWorkout();
      onClose();
      return;
    }
    if (!activeSet.completed) {
      onToggleSetComplete(ex.id, activeSet.id, {
        weight: curWeight,
        reps: curReps,
        rir: curRir,
      });
      const nextIdx = findNextExerciseIndex(activeSet.id);
      if (nextIdx !== null) {
        setExIdx(nextIdx);
        setShowWhy(false);
      }
    } else {
      const nextIdx = findNextExerciseIndex();
      if (nextIdx !== null) {
        setExIdx(nextIdx);
        setShowWhy(false);
      } else if (safeIdx < session.exercises.length - 1) {
        setExIdx(safeIdx + 1);
        setShowWhy(false);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Focus Mode"
      className="fixed inset-0 z-50 mx-auto flex w-full max-w-[460px] flex-col bg-[#080B10] px-4 pb-6 pt-4"
    >
      {/* Top Bar — 44px One-Handed Targets */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.1]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safeIdx === 0}
            onClick={() => {
              setExIdx((i) => Math.max(0, i - 1));
              setShowWhy(false);
            }}
            aria-label="Previous exercise"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-[#141923] text-slate-200 disabled:opacity-35"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-3 py-1.5 text-xs font-bold text-emerald-300 tabular-nums">
            Focus • {safeIdx + 1} / {session.exercises.length}
          </span>
          <button
            type="button"
            disabled={safeIdx >= session.exercises.length - 1}
            onClick={() => {
              setExIdx((i) => Math.min(session.exercises.length - 1, i + 1));
              setShowWhy(false);
            }}
            aria-label="Next exercise"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-[#141923] text-slate-200 disabled:opacity-35"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-700 bg-[#141923] px-3.5 text-xs font-bold text-slate-200"
        >
          <X className="h-4 w-4" />
          Exit Focus
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto py-4 space-y-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
            {MUSCLE_LABELS[def.primaryMuscle]} • Set {activeSetIndex} of {workingSets.length} (
            {completedCount} done)
          </div>
          <h2 className="mt-1 text-2xl font-extrabold leading-tight text-white">{def.name}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full border border-slate-700 bg-[#141923] px-2.5 py-0.5 text-xs font-semibold text-slate-200 tabular-nums">
              Target {ex.targetMinReps}–{ex.targetMaxReps} reps •{' '}
              {formatEffortLabel(activeSet.targetRir, effortMode)}
            </span>
            <button
              type="button"
              onClick={() => setShowWhy((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/12 px-3 text-xs font-bold text-sky-200"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Why this target?
            </button>
          </div>
        </div>

        {showWhy && explanation && (
          <div className="rounded-2xl border border-sky-500/35 bg-[#141923] p-3 text-xs space-y-1.5">
            <div className="font-bold text-sky-200">{explanation.headline}</div>
            {explanation.reasons.map((r) => (
              <p key={r.category} className="text-[11px] text-slate-300">
                <strong className="text-white">{r.category}:</strong> {r.detail}
              </p>
            ))}
          </div>
        )}

        {/* Huge Weight & Reps Steppers */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-3.5 text-center space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Weight ({profile.unit})
            </div>
            <div className="text-3xl font-extrabold text-white tabular-nums">{curWeight}</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-label="Decrease weight"
                onClick={() =>
                  onUpdateSet(ex.id, activeSet.id, {
                    weight: Math.max(0, Number((curWeight - inc).toFixed(2))),
                  })
                }
                className="flex h-11 items-center justify-center rounded-xl border border-slate-700 bg-[#0B0E14] text-slate-200 active:scale-95"
              >
                <Minus className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Increase weight"
                onClick={() =>
                  onUpdateSet(ex.id, activeSet.id, {
                    weight: Number((curWeight + inc).toFixed(2)),
                  })
                }
                className="flex h-11 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 active:scale-95"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-3.5 text-center space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Reps
            </div>
            <div className="text-3xl font-extrabold text-white tabular-nums">{curReps}</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-label="Decrease reps"
                onClick={() =>
                  onUpdateSet(ex.id, activeSet.id, {
                    reps: Math.max(1, curReps - 1),
                  })
                }
                className="flex h-11 items-center justify-center rounded-xl border border-slate-700 bg-[#0B0E14] text-slate-200 active:scale-95"
              >
                <Minus className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Increase reps"
                onClick={() =>
                  onUpdateSet(ex.id, activeSet.id, {
                    reps: Math.min(60, curReps + 1),
                  })
                }
                className="flex h-11 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 active:scale-95"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Effort Selector */}
        <div className="rounded-2xl border border-[#1E2635] bg-[#141923] p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-300">Effort Logged</span>
            <span className="font-bold text-emerald-300 tabular-nums">
              {formatEffortLabel(curRir, effortMode)}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {[4, 3, 2, 1, 0].map((val) => {
              const active = curRir === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => onUpdateSet(ex.id, activeSet.id, { rir: val })}
                  className={`h-11 rounded-xl border text-xs font-bold tabular-nums ${
                    active
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-[#0B0E14] text-slate-300'
                  }`}
                >
                  {effortMode === 'rpe' ? `RPE ${10 - val}` : `${val} RIR`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Tools Row — 44px Targets */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setShowVoice((v) => !v)}
            className={`flex h-11 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
              showVoice
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                : 'border-slate-700 bg-[#141923] text-slate-200'
            }`}
          >
            <Mic className="h-4 w-4 text-emerald-400" />
            Voice Log
          </button>
          <button
            type="button"
            onClick={() => onOpenPainPicker(ex.id, activeSet, def)}
            className={`flex h-11 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
              activeSet.painScore >= 3
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                : 'border-slate-700 bg-[#141923] text-slate-200'
            }`}
          >
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            Pain {activeSet.painScore}/10
          </button>
          <button
            type="button"
            onClick={() => onOpenSwap(ex.id, def)}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#141923] text-xs font-bold text-slate-200"
          >
            <ArrowRightLeft className="h-4 w-4 text-sky-400" />
            Swap
          </button>
        </div>

        {showVoice && (
          <VoiceLogBar
            activeExerciseName={def.name}
            unit={profile.unit}
            fallbackWeight={curWeight}
            onApplyCommand={handleVoiceCommand}
            onClose={() => setShowVoice(false)}
          />
        )}
      </div>

      {/* Live Rest Timer Strip (Always Visible Inside Focus Mode) */}
      {(restRemaining !== null || overRestSec !== null) && (
        <div
          className={`mb-2.5 flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 ${
            overRestSec !== null
              ? 'border-emerald-400/60 bg-emerald-500/15'
              : 'border-sky-400/40 bg-[#141923]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Timer
              className={`h-5 w-5 shrink-0 ${
                overRestSec !== null ? 'text-emerald-300' : 'text-sky-400'
              }`}
            />
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                {overRestSec !== null
                  ? 'Ready to Lift!'
                  : restPaused
                    ? 'Rest Paused'
                    : 'Rest Countdown'}
              </div>
              <div className="text-xl font-extrabold leading-tight text-white tabular-nums">
                {overRestSec !== null
                  ? `+${formatRestClock(overRestSec)}`
                  : formatRestClock(restRemaining ?? 0)}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onAdjustRest && (
              <button
                type="button"
                onClick={() => onAdjustRest(30)}
                className="flex h-11 items-center rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs font-bold text-slate-200"
              >
                +30s
              </button>
            )}
            {onSkipRest && (
              <button
                type="button"
                onClick={onSkipRest}
                className={`flex h-11 items-center rounded-xl px-3.5 text-xs font-bold ${
                  overRestSec !== null
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-slate-700 bg-[#0B0E14] text-slate-200'
                }`}
              >
                {overRestSec !== null ? 'Lift' : 'Skip'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* ONE GIANT BUTTON */}
      <div className="pt-3 border-t border-white/[0.08]">
        <button
          type="button"
          onClick={handleBigButton}
          className="flex h-16 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 text-base font-extrabold text-slate-950 active:scale-[0.98]"
        >
          <Check className="h-6 w-6 stroke-[2.6]" />
          {allSessionWorkingDone
            ? 'All Sets Complete — Finish Workout'
            : activeSet.completed
              ? 'Next Exercise →'
              : `Complete Set ${activeSetIndex} of ${workingSets.length} (${curWeight} ${profile.unit} × ${curReps})`}
        </button>
      </div>
    </div>
  );
}
