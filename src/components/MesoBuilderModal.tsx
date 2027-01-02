import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  BookmarkPlus,
  Check,
  Minus,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ALL_MUSCLES, MUSCLE_LABELS } from '../data/constants';
import { MESO_TEMPLATES } from '../data/templates';
import { generateSmartPlan } from '../engine/coachingSuite';
import { assessExerciseSafety } from '../engine/injuryAdvisor';
import {
  AthleteProfile,
  ExerciseDefinition,
  ExperienceLevel,
  MesoTemplate,
  MuscleGroup,
  MusclePriority,
  PainEvent,
  TemplateDay,
} from '../types/models';
import { ExercisePickerModal } from './ExercisePickerModal';
import { SafetyBadge, SfrBadge } from './SafetyBadge';

interface MesoBuilderModalProps {
  allExercises: ExerciseDefinition[];
  profile: AthleteProfile;
  painHistory: PainEvent[];
  savedTemplates?: MesoTemplate[];
  onSaveCustomTemplate?: (template: MesoTemplate) => void;
  onDeleteSavedTemplate?: (templateId: string) => void;
  onCreate: (
    template: MesoTemplate,
    name: string,
    totalWeeks: number,
    priorities: Partial<Record<MuscleGroup, MusclePriority>>
  ) => void;
  onClose: () => void;
}

const PRIORITY_CYCLE: MusclePriority[] = ['grow', 'maintain', 'low'];

function cloneDays(days: TemplateDay[]): TemplateDay[] {
  return days.map((d) => ({
    ...d,
    slots: d.slots.map((s) => ({
      ...s,
      repRange: s.repRange ? { ...s.repRange } : undefined,
    })),
  }));
}

export function MesoBuilderModal({
  allExercises,
  profile,
  painHistory,
  savedTemplates = [],
  onSaveCustomTemplate,
  onDeleteSavedTemplate,
  onCreate,
  onClose,
}: MesoBuilderModalProps) {
  const byId = useMemo(
    () => new Map(allExercises.map((e) => [e.id, e])),
    [allExercises]
  );

  const combinedTemplates = useMemo(
    () => [...savedTemplates, ...MESO_TEMPLATES],
    [savedTemplates]
  );

  const [step, setStep] = useState<1 | 2>(1);
  const [smartExp, setSmartExp] = useState<ExperienceLevel>(
    profile.experienceLevel ?? 'intermediate'
  );
  const [smartDays, setSmartDays] = useState<2 | 3 | 4 | 5 | 6>(4);
  const [smartMins, setSmartMins] = useState<30 | 45 | 60 | 75>(
    profile.targetSessionMinutes ?? 45
  );
  const [templateId, setTemplateId] = useState<string>(
    (savedTemplates[0] ?? MESO_TEMPLATES[0]).id
  );
  const [generatedSmartTpl, setGeneratedSmartTpl] = useState<MesoTemplate | null>(null);
  const [savedToast, setSavedToast] = useState<boolean>(false);
  const selected =
    combinedTemplates.find((t) => t.id === templateId) ?? combinedTemplates[0];

  const [name, setName] = useState<string>(selected.name);
  const [totalWeeks, setTotalWeeks] = useState<number>(selected.recommendedWeeks);
  const [priorities, setPriorities] = useState<Partial<Record<MuscleGroup, MusclePriority>>>(
    selected.defaultPriorities
  );
  const [customDays, setCustomDays] = useState<TemplateDay[]>(() =>
    cloneDays(selected.days)
  );
  const [activeDayIdx, setActiveDayIdx] = useState<number>(0);
  const [pickerTarget, setPickerTarget] = useState<
    | { mode: 'add'; dayIdx: number }
    | { mode: 'swap'; dayIdx: number; slotIdx: number }
    | null
  >(null);

  const handleSelectTemplate = (tpl: MesoTemplate) => {
    setGeneratedSmartTpl(null);
    setTemplateId(tpl.id);
    setName(tpl.name);
    setTotalWeeks(tpl.recommendedWeeks);
    setPriorities({ ...tpl.defaultPriorities });
    setCustomDays(cloneDays(tpl.days));
    setActiveDayIdx(0);
  };

  const cyclePriority = (m: MuscleGroup) => {
    const cur = priorities[m] ?? 'maintain';
    const next = PRIORITY_CYCLE[(PRIORITY_CYCLE.indexOf(cur) + 1) % PRIORITY_CYCLE.length];
    setPriorities((prev) => ({ ...prev, [m]: next }));
  };

  const safeDayIdx = Math.min(activeDayIdx, Math.max(0, customDays.length - 1));
  const currentDay = customDays[safeDayIdx];

  const weeklyMuscleSets = useMemo(() => {
    const counts = new Map<MuscleGroup, number>();
    for (const day of customDays) {
      for (const slot of day.slots) {
        counts.set(slot.muscle, (counts.get(slot.muscle) ?? 0) + slot.sets);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [customDays]);

  const totalExercisesCount = useMemo(
    () => customDays.reduce((sum, d) => sum + d.slots.length, 0),
    [customDays]
  );

  const handleAddDay = () => {
    if (customDays.length >= 6) return;
    const nextNum = customDays.length + 1;
    setCustomDays((prev) => [
      ...prev,
      {
        dayName: `Day ${nextNum} — Custom`,
        focusSummary: 'Custom training day',
        slots: [],
      },
    ]);
    setActiveDayIdx(customDays.length);
  };

  const handleRemoveDay = (dayIdx: number) => {
    if (customDays.length <= 2) return;
    setCustomDays((prev) => prev.filter((_, idx) => idx !== dayIdx));
    setActiveDayIdx((prev) => Math.max(0, Math.min(prev, customDays.length - 2)));
  };

  const updateDayName = (dayIdx: number, nextName: string) => {
    setCustomDays((prev) =>
      prev.map((d, idx) => (idx === dayIdx ? { ...d, dayName: nextName } : d))
    );
  };

  const adjustSlotSets = (dayIdx: number, slotIdx: number, delta: -1 | 1) => {
    setCustomDays((prev) =>
      prev.map((d, dIdx) =>
        dIdx !== dayIdx
          ? d
          : {
              ...d,
              slots: d.slots.map((s, sIdx) =>
                sIdx !== slotIdx
                  ? s
                  : { ...s, sets: Math.max(1, Math.min(5, s.sets + delta)) }
              ),
            }
      )
    );
  };

  const moveSlot = (dayIdx: number, slotIdx: number, delta: -1 | 1) => {
    setCustomDays((prev) =>
      prev.map((d, dIdx) => {
        if (dIdx !== dayIdx) return d;
        const targetIdx = slotIdx + delta;
        if (targetIdx < 0 || targetIdx >= d.slots.length) return d;
        const nextSlots = [...d.slots];
        const [moved] = nextSlots.splice(slotIdx, 1);
        nextSlots.splice(targetIdx, 0, moved);
        return { ...d, slots: nextSlots };
      })
    );
  };

  const removeSlot = (dayIdx: number, slotIdx: number) => {
    setCustomDays((prev) =>
      prev.map((d, dIdx) =>
        dIdx !== dayIdx
          ? d
          : { ...d, slots: d.slots.filter((_, sIdx) => sIdx !== slotIdx) }
      )
    );
  };

  const handlePickerSelect = (exercise: ExerciseDefinition) => {
    if (!pickerTarget) return;
    if (pickerTarget.mode === 'add') {
      setCustomDays((prev) =>
        prev.map((d, dIdx) =>
          dIdx !== pickerTarget.dayIdx
            ? d
            : {
                ...d,
                slots: [
                  ...d.slots,
                  {
                    exerciseId: exercise.id,
                    muscle: exercise.primaryMuscle,
                    sets: 3,
                    progressionType: 'double',
                  },
                ],
              }
        )
      );
    } else {
      setCustomDays((prev) =>
        prev.map((d, dIdx) =>
          dIdx !== pickerTarget.dayIdx
            ? d
            : {
                ...d,
                slots: d.slots.map((s, sIdx) =>
                  sIdx !== pickerTarget.slotIdx
                    ? s
                    : {
                        ...s,
                        exerciseId: exercise.id,
                        muscle: exercise.primaryMuscle,
                      }
                ),
              }
        )
      );
    }
    setPickerTarget(null);
  };

  const handleSubmit = () => {
    const validDays = customDays.filter((d) => d.slots.length > 0);
    if (validDays.length === 0) return;

    const baseTemplate = generatedSmartTpl ?? selected;
    const builtTemplate: MesoTemplate = {
      ...baseTemplate,
      name: name.trim() || baseTemplate.name,
      daysPerWeek: validDays.length,
      recommendedWeeks: totalWeeks,
      defaultPriorities: priorities,
      days: validDays,
    };
    onCreate(builtTemplate, name.trim() || baseTemplate.name, totalWeeks, priorities);
  };

  const handleSaveAsTemplate = () => {
    if (!onSaveCustomTemplate) return;
    const validDays = customDays.filter((d) => d.slots.length > 0);
    if (validDays.length === 0) return;
    const customTpl: MesoTemplate = {
      id: `user-tpl-${Date.now()}`,
      name: name.trim() || 'My Custom Split',
      subtitle: `Saved ${validDays.length}-day custom split`,
      daysPerWeek: validDays.length,
      recommendedWeeks: totalWeeks,
      olderLifterFriendly: true,
      description: 'Reusable user-saved custom hypertrophy template.',
      defaultPriorities: { ...priorities },
      days: cloneDays(validDays),
    };
    onSaveCustomTemplate(customTpl);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2200);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
    >
      <div className="flex max-h-[92vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#1E2635] px-5 py-4">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              Mesocycle Builder • Step {step} of 2
            </div>
            <h3 className="text-base font-bold text-white">
              {step === 1 ? 'Template, Length & Priorities' : 'Customize Days & Exercises'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
            aria-label="Close meso builder"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {step === 1 ? (
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {/* Smart Plan Generator */}
            <div className="rounded-2xl border border-emerald-500/35 bg-[#0B0E14] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Smart Plan Generator
                </div>
                <span className="text-[10px] text-slate-400">Auto-fits joints &amp; gear</span>
              </div>

              <div className="space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">Experience</span>
                  <div className="flex rounded-lg border border-slate-700 bg-[#141923] p-0.5">
                    {(['beginner', 'intermediate', 'advanced'] as ExperienceLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setSmartExp(lvl)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold capitalize ${
                          smartExp === lvl ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">Days / Week</span>
                  <div className="flex rounded-lg border border-slate-700 bg-[#141923] p-0.5">
                    {([2, 3, 4, 5, 6] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setSmartDays(d)}
                        className={`min-w-[28px] rounded-md px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                          smartDays === d ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300">Session Length</span>
                  <div className="flex rounded-lg border border-slate-700 bg-[#141923] p-0.5">
                    {([30, 45, 60, 75] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSmartMins(m)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                          smartMins === m ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
                        }`}
                      >
                        {m}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const smart = generateSmartPlan({
                    experienceLevel: smartExp,
                    daysPerWeek: smartDays,
                    sessionMinutes: smartMins,
                    profile,
                    allExercises,
                    painHistory,
                  });
                  setGeneratedSmartTpl(smart);
                  setName(smart.name);
                  setTotalWeeks(smart.recommendedWeeks);
                  setPriorities({ ...smart.defaultPriorities });
                  setCustomDays(cloneDays(smart.days));
                  setActiveDayIdx(0);
                  setStep(2);
                }}
                className="h-9 w-full rounded-xl bg-emerald-500 text-xs font-bold text-slate-950"
              >
                Generate Personalized Split →
              </button>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-300">Select Template</label>
              {combinedTemplates.map((tpl) => {
                const active = tpl.id === templateId;
                const isUserSaved = savedTemplates.some((s) => s.id === tpl.id);
                return (
                  <div
                    key={tpl.id}
                    className={`flex items-start justify-between gap-2 rounded-2xl border p-3 ${
                      active
                        ? 'border-emerald-500 bg-emerald-500/12'
                        : 'border-slate-800 bg-[#0B0E14]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectTemplate(tpl)}
                      className="flex-1 text-left"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-white">{tpl.name}</span>
                          {isUserSaved && (
                            <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                              Saved
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-semibold text-slate-400">
                          {tpl.daysPerWeek}d/wk
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">{tpl.subtitle}</p>
                    </button>
                    {isUserSaved && onDeleteSavedTemplate && (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSavedTemplate(tpl.id);
                          if (tpl.id === templateId) {
                            const fallback =
                              combinedTemplates.find((c) => c.id !== tpl.id) ??
                              MESO_TEMPLATES[0];
                            handleSelectTemplate(fallback);
                          }
                        }}
                        aria-label={`Delete saved template ${tpl.name}`}
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#141923] text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Block Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-700 bg-[#141923] px-3 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="text-slate-400">Length (includes final Deload)</span>
                  <span className="font-bold text-emerald-300 tabular-nums">
                    {totalWeeks} weeks
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[4, 5, 6, 7, 8].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setTotalWeeks(w)}
                      className={`h-10 rounded-xl border text-xs font-bold tabular-nums ${
                        totalWeeks === w
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-700 bg-[#141923] text-slate-300'
                      }`}
                    >
                      {w}w
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-slate-400">
                  Tip: 4–5 weeks (3–4 build + 1 deload) is optimal for Masters tendon recovery.
                </p>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300">
                  Muscle Priorities (tap to cycle)
                </span>
                <span className="text-[11px] text-slate-400">
                  Low priority skipped on Deload
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_MUSCLES.map((m) => {
                  const prio = priorities[m] ?? 'maintain';
                  const tone =
                    prio === 'grow'
                      ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                      : prio === 'maintain'
                        ? 'border-slate-700 bg-[#0B0E14] text-slate-300'
                        : 'border-slate-800 bg-slate-900/50 text-slate-400';
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => cyclePriority(m)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone}`}
                    >
                      {MUSCLE_LABELS[m]}: {prio}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
            {/* Day Tabs + Add Day */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {customDays.map((day, idx) => {
                const active = idx === safeDayIdx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveDayIdx(idx)}
                    className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                      active
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-800 bg-[#0B0E14] text-slate-400'
                    }`}
                  >
                    Day {idx + 1} ({day.slots.length})
                  </button>
                );
              })}
              {customDays.length < 6 && (
                <button
                  type="button"
                  onClick={handleAddDay}
                  className="flex shrink-0 items-center gap-1 rounded-xl border border-dashed border-slate-700 bg-[#0B0E14] px-2.5 py-1.5 text-xs font-semibold text-emerald-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Day
                </button>
              )}
            </div>

            {currentDay && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label="Day name"
                    value={currentDay.dayName}
                    onChange={(e) => updateDayName(safeDayIdx, e.target.value)}
                    className="h-10 flex-1 rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-sm font-semibold text-white focus:border-emerald-500 focus:outline-none"
                  />
                  {customDays.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveDay(safeDayIdx)}
                      aria-label="Remove day"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-800 bg-[#0B0E14] text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {currentDay.slots.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0B0E14] p-5 text-center text-xs text-slate-400">
                    No exercises on this day yet. Tap &ldquo;Add Exercise&rdquo; below to build your split.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {currentDay.slots.map((slot, slotIdx) => {
                      const def = byId.get(slot.exerciseId);
                      const safety = def
                        ? assessExerciseSafety(def, profile, painHistory)
                        : null;
                      return (
                        <div
                          key={`${slot.exerciseId}-${slotIdx}`}
                          className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                                {MUSCLE_LABELS[slot.muscle]}
                              </div>
                              <div className="truncate text-sm font-bold text-white">
                                {def?.name ?? slot.exerciseId}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={slotIdx === 0}
                                onClick={() => moveSlot(safeDayIdx, slotIdx, -1)}
                                aria-label="Move exercise up"
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-[#141923] text-slate-400 disabled:opacity-30"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={slotIdx === currentDay.slots.length - 1}
                                onClick={() => moveSlot(safeDayIdx, slotIdx, 1)}
                                aria-label="Move exercise down"
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-[#141923] text-slate-400 disabled:opacity-30"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPickerTarget({
                                    mode: 'swap',
                                    dayIdx: safeDayIdx,
                                    slotIdx,
                                  })
                                }
                                aria-label="Swap exercise"
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-[#141923] text-emerald-300"
                              >
                                <ArrowRightLeft className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeSlot(safeDayIdx, slotIdx)}
                                aria-label="Remove exercise"
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 bg-[#141923] text-slate-400 hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {def && <SfrBadge score={def.sfrScore} />}
                              {safety && <SafetyBadge level={safety.level} />}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-slate-400">Start Sets:</span>
                              <button
                                type="button"
                                onClick={() => adjustSlotSets(safeDayIdx, slotIdx, -1)}
                                aria-label="Decrease starting sets"
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-[#141923] text-slate-200"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="w-5 text-center text-xs font-bold text-white tabular-nums">
                                {slot.sets}
                              </span>
                              <button
                                type="button"
                                onClick={() => adjustSlotSets(safeDayIdx, slotIdx, 1)}
                                aria-label="Increase starting sets"
                                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-[#141923] text-slate-200"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setPickerTarget({ mode: 'add', dayIdx: safeDayIdx })}
                  className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-emerald-500/45 bg-emerald-500/10 text-xs font-bold text-emerald-300"
                >
                  <Plus className="h-4 w-4" />
                  Add Exercise to Day {safeDayIdx + 1}
                </button>
              </div>
            )}

            {/* Weekly Direct Volume Preview */}
            {weeklyMuscleSets.length > 0 && (
              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400">
                    Week 1 Starting Direct Sets Preview
                  </span>
                  {onSaveCustomTemplate && (
                    <button
                      type="button"
                      onClick={handleSaveAsTemplate}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/12 px-2 py-0.5 text-[10px] font-bold text-sky-200"
                    >
                      <BookmarkPlus className="h-3 w-3" />
                      {savedToast ? 'Saved to Templates!' : 'Save as Reusable Template'}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {weeklyMuscleSets.map(([m, sets]) => (
                    <span
                      key={m}
                      className="rounded-full border border-slate-700 bg-[#141923] px-2.5 py-0.5 text-[11px] text-slate-200 tabular-nums"
                    >
                      {MUSCLE_LABELS[m]}: <strong className="text-emerald-300">{sets}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="border-t border-[#1E2635] p-4">
          {step === 1 ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl border border-emerald-500/45 bg-emerald-500/12 text-xs font-bold text-emerald-300"
              >
                <SlidersHorizontal className="h-4 w-4" />
                Customize Days
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={totalExercisesCount === 0}
                onClick={handleSubmit}
                className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 text-sm font-bold text-slate-950 disabled:opacity-40"
              >
                <Check className="h-4 w-4" />
                Create Block
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="flex h-12 items-center justify-center gap-1 rounded-2xl border border-slate-700 bg-[#0B0E14] px-4 text-xs font-bold text-slate-200"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                disabled={totalExercisesCount === 0}
                onClick={handleSubmit}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-500 text-sm font-bold text-slate-950 disabled:opacity-40"
              >
                <Check className="h-4 w-4" />
                Create Custom Mesocycle
              </button>
            </div>
          )}
        </div>
      </div>

      {pickerTarget && (
        <ExercisePickerModal
          allExercises={allExercises}
          profile={profile}
          painHistory={painHistory}
          existingIds={
            customDays[pickerTarget.dayIdx]?.slots.map((s) => s.exerciseId) ?? []
          }
          subtitle={
            pickerTarget.mode === 'add'
              ? `Day ${pickerTarget.dayIdx + 1} Builder`
              : `Replace Slot in Day ${pickerTarget.dayIdx + 1}`
          }
          title={pickerTarget.mode === 'add' ? 'Add Exercise' : 'Swap Exercise'}
          onSelect={handlePickerSelect}
          onClose={() => setPickerTarget(null)}
        />
      )}
    </div>
  );
}
