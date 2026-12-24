import { Check, Sparkles, Target, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ALL_MUSCLES, MUSCLE_LABELS } from '../data/constants';
import { assessExerciseSafety } from '../engine/injuryAdvisor';
import { buildSpecializationMesocycleTemplate } from '../engine/proCoach';
import {
  AthleteProfile,
  ExerciseDefinition,
  MesoTemplate,
  MuscleGroup,
  PainEvent,
} from '../types/models';
import { SafetyBadge, SfrBadge } from './SafetyBadge';

interface SpecializationBuilderModalProps {
  allExercises: ExerciseDefinition[];
  profile: AthleteProfile;
  painHistory: PainEvent[];
  onLaunch: (template: MesoTemplate, name: string, totalWeeks: number) => void;
  onClose: () => void;
}

export function SpecializationBuilderModal({
  allExercises,
  profile,
  painHistory,
  onLaunch,
  onClose,
}: SpecializationBuilderModalProps) {
  const byId = useMemo(
    () => new Map(allExercises.map((e) => [e.id, e])),
    [allExercises]
  );

  const [focusMuscles, setFocusMuscles] = useState<MuscleGroup[]>(['chest', 'side_delts']);
  const [daysPerWeek, setDaysPerWeek] = useState<3 | 4 | 5>(4);
  const [totalWeeks, setTotalWeeks] = useState<number>(
    profile.ageTier === '50_64' || profile.ageTier === '65_plus' ? 5 : 6
  );

  const toggleMuscle = (m: MuscleGroup) => {
    setFocusMuscles((prev) => {
      if (prev.includes(m)) {
        return prev.length > 1 ? prev.filter((item) => item !== m) : prev;
      }
      if (prev.length >= 3) {
        return [...prev.slice(1), m];
      }
      return [...prev, m];
    });
  };

  const previewTemplate = useMemo(
    () =>
      buildSpecializationMesocycleTemplate(
        focusMuscles,
        daysPerWeek,
        allExercises,
        profile,
        painHistory
      ),
    [focusMuscles, daysPerWeek, allExercises, profile, painHistory]
  );

  const [customName, setCustomName] = useState<string>('');
  const effectiveName = customName.trim() || previewTemplate.name;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
    >
      <div className="flex max-h-[92vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between border-b border-[#1E2635] px-5 py-4">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              Pro Coach Specialization Architect
            </div>
            <h3 className="mt-0.5 text-base font-bold text-white">
              Design a Weak-Point Block
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Prioritizes 1–3 muscles at MAV (2–3×/wk) while holding other muscles at joint-sparing maintenance.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close specialization architect"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Focus Muscle Picker (1-3) */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-white">
                <Target className="h-3.5 w-3.5 text-emerald-400" />
                Pick 1–3 Priority Focus Muscles
              </span>
              <span className="text-[11px] font-bold text-emerald-300 tabular-nums">
                {focusMuscles.length}/3 selected
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_MUSCLES.map((m) => {
                const active = focusMuscles.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleMuscle(m)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                        : 'border-slate-800 bg-[#0B0E14] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {MUSCLE_LABELS[m]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Days/Week + Length + Name */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="mb-1 text-[11px] font-medium text-slate-400">Days / Week</div>
                <div className="grid grid-cols-3 gap-1">
                  {([3, 4, 5] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDaysPerWeek(d)}
                      className={`h-9 rounded-xl border text-xs font-bold tabular-nums ${
                        daysPerWeek === d
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700 bg-[#141923] text-slate-300'
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="mb-1 text-[11px] font-medium text-slate-400">Block Length</div>
                <div className="grid grid-cols-3 gap-1">
                  {[4, 5, 6].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setTotalWeeks(w)}
                      className={`h-9 rounded-xl border text-xs font-bold tabular-nums ${
                        totalWeeks === w
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700 bg-[#141923] text-slate-300'
                      }`}
                    >
                      {w}w
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-400">
                Block Name (optional)
              </label>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={previewTemplate.name}
                className="h-9 w-full rounded-xl border border-slate-700 bg-[#141923] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Live Day-by-Day Blueprint Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white">Live Joint-Safe Blueprint</span>
              <span className="text-[11px] text-emerald-300">
                {previewTemplate.days.reduce((s, d) => s + d.slots.length, 0)} exercises
              </span>
            </div>

            {previewTemplate.days.map((day, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">{day.dayName}</span>
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {day.slots.reduce((s, sl) => s + sl.sets, 0)} sets
                  </span>
                </div>
                <div className="space-y-1">
                  {day.slots.map((slot, sIdx) => {
                    const def = byId.get(slot.exerciseId);
                    const safety = def
                      ? assessExerciseSafety(def, profile, painHistory)
                      : null;
                    const isFocus = focusMuscles.includes(slot.muscle);
                    return (
                      <div
                        key={`${slot.exerciseId}-${sIdx}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-[#141923] px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                isFocus
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {isFocus ? 'Focus' : 'MV'}
                            </span>
                            <span className="truncate font-semibold text-white">
                              {def?.name ?? slot.exerciseId}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {def && <SfrBadge score={def.sfrScore} />}
                            {safety && <SafetyBadge level={safety.level} />}
                          </div>
                        </div>
                        <span className="shrink-0 font-bold text-slate-300 tabular-nums">
                          {slot.sets} sets
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-[#1E2635] p-4">
          <button
            type="button"
            onClick={() => onLaunch(previewTemplate, effectiveName, totalWeeks)}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 text-sm font-bold text-slate-950 active:scale-[0.98]"
          >
            <Check className="h-4 w-4" />
            Launch Specialization Mesocycle
          </button>
        </div>
      </div>
    </div>
  );
}
