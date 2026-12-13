import {
  ChevronRight,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  StickyNote,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { SafetyBadge, SfrBadge } from '../components/SafetyBadge';
import {
  ALL_EQUIPMENT,
  ALL_JOINTS,
  ALL_MUSCLES,
  EQUIPMENT_LABELS,
  JOINT_LABELS,
  MUSCLE_LABELS,
} from '../data/constants';
import { getExercisePRs } from '../engine/analytics';
import { assessExerciseSafety } from '../engine/injuryAdvisor';
import {
  AthleteProfile,
  AxialLoadLevel,
  EquipmentType,
  ExerciseDefinition,
  JointRegion,
  Mesocycle,
  MuscleGroup,
  PainEvent,
} from '../types/models';

interface LibraryScreenProps {
  allExercises: ExerciseDefinition[];
  allMesocycles: Mesocycle[];
  hasActiveMeso: boolean;
  profile: AthleteProfile;
  painHistory: PainEvent[];
  exerciseNotes: Record<string, string>;
  onUpdateExerciseNote: (exerciseId: string, note: string) => void;
  onAddCustomExercise: (exercise: ExerciseDefinition) => void;
  onUpdateCustomExercise: (exercise: ExerciseDefinition) => void;
  onDeleteCustomExercise: (exerciseId: string) => void;
  onAddToWorkout: (exercise: ExerciseDefinition) => void;
}

const AXIAL_OPTS: AxialLoadLevel[] = ['none', 'low', 'moderate', 'high'];

export function LibraryScreen({
  allExercises,
  allMesocycles,
  hasActiveMeso,
  profile,
  painHistory,
  exerciseNotes,
  onUpdateExerciseNote,
  onAddCustomExercise,
  onUpdateCustomExercise,
  onDeleteCustomExercise,
  onAddToWorkout,
}: LibraryScreenProps) {
  const [query, setQuery] = useState('');
  const [muscleFilter, setMuscleFilter] = useState<MuscleGroup | 'all'>('all');
  const [equipFilter, setEquipFilter] = useState<EquipmentType | 'all'>('all');
  const [safeOnly, setSafeOnly] = useState(false);
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [detailEx, setDetailEx] = useState<ExerciseDefinition | null>(null);

  // Custom exercise form state (Create + Edit)
  const [customName, setCustomName] = useState('');
  const [customMuscle, setCustomMuscle] = useState<MuscleGroup>('chest');
  const [customSecondaries, setCustomSecondaries] = useState<MuscleGroup[]>([]);
  const [customEquip, setCustomEquip] = useState<EquipmentType>('machine');
  const [customAxial, setCustomAxial] = useState<AxialLoadLevel>('none');
  const [customMinReps, setCustomMinReps] = useState(10);
  const [customMaxReps, setCustomMaxReps] = useState(15);
  const [customIncrementLb, setCustomIncrementLb] = useState(5);
  const [customUnilateral, setCustomUnilateral] = useState(false);
  const [customCue, setCustomCue] = useState('3s controlled eccentric, smooth contraction');
  const [customFormNotes, setCustomFormNotes] = useState('');
  const [customJointStress, setCustomJointStress] = useState<
    Partial<Record<JointRegion, 0 | 1 | 2 | 3>>
  >({});

  const openCreateModal = () => {
    setEditingCustomId(null);
    setCustomName('');
    setCustomMuscle('chest');
    setCustomSecondaries([]);
    setCustomEquip('machine');
    setCustomAxial('none');
    setCustomMinReps(10);
    setCustomMaxReps(15);
    setCustomIncrementLb(5);
    setCustomUnilateral(false);
    setCustomCue('3s controlled eccentric, smooth contraction');
    setCustomFormNotes('');
    setCustomJointStress({});
    setShowCustomModal(true);
  };

  const openEditModal = (ex: ExerciseDefinition) => {
    setEditingCustomId(ex.id);
    setCustomName(ex.name);
    setCustomMuscle(ex.primaryMuscle);
    setCustomSecondaries([...ex.secondaryMuscles]);
    setCustomEquip(ex.equipment);
    setCustomAxial(ex.axialLoad);
    setCustomMinReps(ex.defaultRepRange.min);
    setCustomMaxReps(ex.defaultRepRange.max);
    setCustomIncrementLb(ex.defaultIncrementLb);
    setCustomUnilateral(ex.unilateral);
    setCustomCue(ex.eccentricCue);
    setCustomFormNotes(ex.formNotes);
    setCustomJointStress({ ...ex.jointStress });
    setDetailEx(null);
    setShowCustomModal(true);
  };

  const toggleSecondaryMuscle = (m: MuscleGroup) => {
    if (m === customMuscle) return;
    setCustomSecondaries((prev) =>
      prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
    );
  };

  const cycleJointStress = (joint: JointRegion) => {
    setCustomJointStress((prev) => {
      const cur = prev[joint] ?? 0;
      const next = ((cur + 1) % 4) as 0 | 1 | 2 | 3;
      const copy = { ...prev };
      if (next === 0) delete copy[joint];
      else copy[joint] = next;
      return copy;
    });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allExercises
      .map((ex) => ({
        ex,
        safety: assessExerciseSafety(ex, profile, painHistory),
      }))
      .filter(({ ex, safety }) => {
        if (q && !ex.name.toLowerCase().includes(q)) return false;
        if (muscleFilter !== 'all' && ex.primaryMuscle !== muscleFilter) return false;
        if (equipFilter !== 'all' && ex.equipment !== equipFilter) return false;
        if (safeOnly && (safety.level === 'avoid' || safety.level === 'caution')) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.ex.sfrScore - a.ex.sfrScore);
  }, [allExercises, profile, painHistory, query, muscleFilter, equipFilter, safeOnly]);

  const handleSaveCustom = () => {
    if (!customName.trim()) return;
    const cleanedSecondaries = customSecondaries.filter((m) => m !== customMuscle);
    const contraindications = (Object.entries(customJointStress) as [JointRegion, number][])
      .filter(([, level]) => level >= 3)
      .map(([joint]) => joint);

    const sfrBase =
      customEquip === 'machine' || customEquip === 'cable'
        ? 9.1
        : customAxial === 'high'
          ? 7.5
          : 8.4;

    const def: ExerciseDefinition = {
      id: editingCustomId ?? `custom_${Date.now()}`,
      name: customName.trim(),
      primaryMuscle: customMuscle,
      secondaryMuscles: cleanedSecondaries,
      equipment: customEquip,
      unilateral: customUnilateral,
      defaultRepRange: {
        min: Math.max(4, customMinReps),
        max: Math.max(customMinReps + 2, customMaxReps),
      },
      defaultIncrementLb: Math.max(1, customIncrementLb),
      defaultIncrementKg: Number(Math.max(0.5, customIncrementLb / 2).toFixed(2)),
      sfrScore: sfrBase,
      axialLoad: customAxial,
      jointStress: customJointStress,
      contraindications,
      swapGroup: `custom_${customMuscle}`,
      eccentricCue: customCue.trim() || '3s controlled eccentric',
      formNotes: customFormNotes.trim() || 'Custom user exercise.',
      isCustom: true,
    };

    if (editingCustomId) {
      onUpdateCustomExercise(def);
    } else {
      onAddCustomExercise(def);
    }
    setShowCustomModal(false);
    setEditingCustomId(null);
  };

  const detailSafety = detailEx ? assessExerciseSafety(detailEx, profile, painHistory) : null;
  const detailPrs = detailEx ? getExercisePRs(detailEx.id, allMesocycles) : null;

  return (
    <div className="space-y-4 pb-40">
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold text-white">Exercise Library</h1>
            <p className="text-xs text-slate-400">
              {filtered.length} movements sorted by SFR • Tap any card for biomechanics
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="flex h-10 items-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950"
          >
            <Plus className="h-4 w-4" />
            Add Custom
          </button>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Search machines, cables, exercises..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-11 w-full rounded-xl border border-slate-700 bg-[#0B0E14] pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={muscleFilter}
            onChange={(e) => setMuscleFilter(e.target.value as MuscleGroup | 'all')}
            aria-label="Filter by muscle group"
            className="h-9 rounded-xl border border-slate-700 bg-[#0B0E14] px-2.5 text-xs font-medium text-slate-200"
          >
            <option value="all">All Muscles</option>
            {ALL_MUSCLES.map((m) => (
              <option key={m} value={m}>
                {MUSCLE_LABELS[m]}
              </option>
            ))}
          </select>

          <select
            value={equipFilter}
            onChange={(e) => setEquipFilter(e.target.value as EquipmentType | 'all')}
            aria-label="Filter by equipment"
            className="h-9 rounded-xl border border-slate-700 bg-[#0B0E14] px-2.5 text-xs font-medium text-slate-200"
          >
            <option value="all">All Gear</option>
            {ALL_EQUIPMENT.map((eq) => (
              <option key={eq} value={eq}>
                {EQUIPMENT_LABELS[eq]}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSafeOnly((s) => !s)}
            className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold ${
              safeOnly
                ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                : 'border-slate-700 bg-[#0B0E14] text-slate-300'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Safe for My Joints
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        {filtered.map(({ ex, safety }) => {
          const jointTags = (Object.keys(ex.jointStress) as JointRegion[]).filter(
            (j) => (ex.jointStress[j] ?? 0) >= 2
          );
          return (
            <button
              key={ex.id}
              type="button"
              onClick={() => setDetailEx(ex)}
              className="w-full rounded-2xl border border-[#1E2635] bg-[#141923] p-4 text-left transition hover:border-emerald-500/40"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                    {MUSCLE_LABELS[ex.primaryMuscle]} • {EQUIPMENT_LABELS[ex.equipment]}
                    {ex.isCustom ? ' • Custom' : ''}
                  </div>
                  <h2 className="mt-0.5 text-sm font-bold text-white">{ex.name}</h2>
                </div>
                <div className="flex items-center gap-1">
                  <SfrBadge score={ex.sfrScore} />
                  <ChevronRight className="h-4 w-4 text-slate-500" />
                </div>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                <SafetyBadge level={safety.level} />
                <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2 py-0.5 text-[11px] text-slate-300">
                  Axial: {ex.axialLoad}
                </span>
                {jointTags.map((j) => (
                  <span
                    key={j}
                    className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-300"
                  >
                    {JOINT_LABELS[j]} {ex.jointStress[j]}/3
                  </span>
                ))}
              </div>

              <p className="mt-2 text-xs text-slate-300">
                <span className="font-semibold text-slate-200">Cue:</span> {ex.eccentricCue}
              </p>
            </button>
          );
        })}
      </div>

      {/* Exercise Biomechanical Detail Sheet */}
      {detailEx && detailSafety && detailPrs && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center">
          <div className="flex max-h-[88vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between border-b border-[#1E2635] px-5 py-4">
              <div className="pr-3">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  {MUSCLE_LABELS[detailEx.primaryMuscle]} • {EQUIPMENT_LABELS[detailEx.equipment]}
                </div>
                <h3 className="mt-0.5 text-base font-bold text-white">{detailEx.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailEx(null)}
                aria-label="Close exercise details"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              <div className="flex flex-wrap gap-1.5">
                <SfrBadge score={detailEx.sfrScore} />
                <SafetyBadge level={detailSafety.level} />
                <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-0.5 text-[11px] text-slate-300">
                  Axial Load: {detailEx.axialLoad}
                </span>
                <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-0.5 text-[11px] text-slate-300 tabular-nums">
                  {detailEx.defaultRepRange.min}–{detailEx.defaultRepRange.max} base reps
                </span>
              </div>

              {detailEx.secondaryMuscles.length > 0 && (
                <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-slate-300">
                    Fractional Synergists (0.5×):
                  </span>{' '}
                  <span className="text-emerald-300">
                    {detailEx.secondaryMuscles.map((m) => MUSCLE_LABELS[m]).join(', ')}
                  </span>
                </div>
              )}

              {detailPrs.bestE1RM > 0 && (
                <div className="flex items-center justify-between rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs">
                  <span className="flex items-center gap-1.5 font-bold text-amber-300">
                    <Trophy className="h-4 w-4" />
                    Personal Best e1RM: {detailPrs.bestE1RM} {profile.unit}
                  </span>
                  <span className="text-slate-300 tabular-nums">{detailPrs.bestSetLabel}</span>
                </div>
              )}

              {/* Joint Stress Breakdown */}
              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5 space-y-2">
                <div className="text-xs font-bold text-white">Joint Stress Profile</div>
                {Object.keys(detailEx.jointStress).length === 0 ? (
                  <p className="text-xs text-emerald-300">Minimal joint stress across all regions.</p>
                ) : (
                  <div className="space-y-1.5">
                    {(Object.entries(detailEx.jointStress) as [JointRegion, number][]).map(
                      ([joint, val]) => (
                        <div key={joint} className="flex items-center justify-between text-xs">
                          <span className="text-slate-300">{JOINT_LABELS[joint]}</span>
                          <div className="flex items-center gap-1">
                            {[1, 2, 3].map((dot) => (
                              <span
                                key={dot}
                                className={`h-2 w-6 rounded-full ${
                                  dot <= val
                                    ? val >= 3
                                      ? 'bg-rose-500'
                                      : val === 2
                                        ? 'bg-amber-400'
                                        : 'bg-emerald-500'
                                    : 'bg-slate-800'
                                }`}
                              />
                            ))}
                            <span className="ml-1 w-6 text-right text-[11px] text-slate-400 tabular-nums">
                              {val}/3
                            </span>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Cues & Biomechanics */}
              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5 space-y-2 text-xs">
                <p className="text-slate-200">
                  <strong>Eccentric Tempo:</strong> {detailSafety.tempoCue}
                </p>
                {detailSafety.romGuidance && (
                  <p className="text-slate-300">
                    <strong>ROM Guidance:</strong> {detailSafety.romGuidance}
                  </p>
                )}
                <p className="text-slate-400">
                  <strong>Form Notes:</strong> {detailEx.formNotes}
                </p>
                {detailSafety.finisherTip && (
                  <p className="text-emerald-300">{detailSafety.finisherTip}</p>
                )}
              </div>

              {/* Persistent Machine Setup Note */}
              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5">
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <StickyNote className="h-3.5 w-3.5 text-emerald-400" />
                  Machine Setup / Seat Pin Note
                </label>
                <input
                  type="text"
                  defaultValue={exerciseNotes[detailEx.id] ?? ''}
                  onBlur={(e) => onUpdateExerciseNote(detailEx.id, e.target.value)}
                  placeholder="e.g. Seat pin 4, chest pad 2, neutral grip..."
                  className="h-10 w-full rounded-xl border border-slate-700 bg-[#141923] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex gap-2 border-t border-[#1E2635] p-4">
              {hasActiveMeso && (
                <button
                  type="button"
                  onClick={() => {
                    onAddToWorkout(detailEx);
                    setDetailEx(null);
                  }}
                  className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 text-xs font-bold text-slate-950"
                >
                  <Plus className="h-4 w-4" />
                  Add to Workout
                </button>
              )}
              {detailEx.isCustom && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditModal(detailEx)}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-sky-500/40 bg-sky-500/15 px-3.5 text-xs font-bold text-sky-300"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteCustomExercise(detailEx.id);
                      setDetailEx(null);
                    }}
                    aria-label={`Delete ${detailEx.name}`}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-rose-500/40 bg-rose-500/15 px-3.5 text-xs font-bold text-rose-300"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Custom Exercise Modal */}
      {showCustomModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center">
          <div className="flex max-h-[90vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-[#1E2635] px-5 py-4">
              <h3 className="text-base font-bold text-white">
                {editingCustomId ? 'Edit Custom Exercise' : 'Add Custom Exercise'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                aria-label="Close custom exercise modal"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
              <div>
                <label className="mb-1 block text-xs text-slate-400">Exercise Name</label>
                <input
                  type="text"
                  placeholder="e.g. Prime Plate-Loaded Chest Press"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Primary Muscle</label>
                  <select
                    value={customMuscle}
                    onChange={(e) => {
                      const next = e.target.value as MuscleGroup;
                      setCustomMuscle(next);
                      setCustomSecondaries((prev) => prev.filter((m) => m !== next));
                    }}
                    className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-2.5 text-xs text-white"
                  >
                    {ALL_MUSCLES.map((m) => (
                      <option key={m} value={m}>
                        {MUSCLE_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Equipment</label>
                  <select
                    value={customEquip}
                    onChange={(e) => setCustomEquip(e.target.value as EquipmentType)}
                    className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-2.5 text-xs text-white"
                  >
                    {ALL_EQUIPMENT.map((eq) => (
                      <option key={eq} value={eq}>
                        {EQUIPMENT_LABELS[eq]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Secondary Synergist Muscles (0.5x fractional volume) */}
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Secondary Synergists (counted 0.5× in Fractional Volume)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_MUSCLES.filter((m) => m !== customMuscle).map((m) => {
                    const selected = customSecondaries.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleSecondaryMuscle(m)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                          selected
                            ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300'
                            : 'border-slate-800 bg-[#0B0E14] text-slate-400'
                        }`}
                      >
                        {MUSCLE_LABELS[m]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Min Reps</label>
                  <input
                    type="number"
                    value={customMinReps}
                    onChange={(e) => setCustomMinReps(Number(e.target.value))}
                    className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-center text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Max Reps</label>
                  <input
                    type="number"
                    value={customMaxReps}
                    onChange={(e) => setCustomMaxReps(Number(e.target.value))}
                    className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-center text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Inc (lb)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={customIncrementLb}
                    onChange={(e) => setCustomIncrementLb(Number(e.target.value))}
                    className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-center text-sm text-white"
                  />
                </div>
              </div>

              {/* Axial Load */}
              <div>
                <label className="mb-1 block text-xs text-slate-400">Spinal / Axial Load</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {AXIAL_OPTS.map((ax) => (
                    <button
                      key={ax}
                      type="button"
                      onClick={() => setCustomAxial(ax)}
                      className={`h-9 rounded-xl border text-xs font-semibold capitalize ${
                        customAxial === ax
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-slate-800 bg-[#0B0E14] text-slate-400'
                      }`}
                    >
                      {ax}
                    </button>
                  ))}
                </div>
              </div>

              {/* Multi-Joint Stress 0-3 */}
              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Joint Stress Levels (tap joint to cycle 0 → 3)
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {ALL_JOINTS.map((j) => {
                    const lvl = customJointStress[j] ?? 0;
                    const tone =
                      lvl === 3
                        ? 'border-rose-500/60 bg-rose-500/15 text-rose-200'
                        : lvl === 2
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                          : lvl === 1
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                            : 'border-slate-800 bg-[#0B0E14] text-slate-400';
                    return (
                      <button
                        key={j}
                        type="button"
                        onClick={() => cycleJointStress(j)}
                        className={`flex h-9 items-center justify-between rounded-xl border px-2.5 text-xs font-semibold ${tone}`}
                      >
                        <span>{JOINT_LABELS[j]}</span>
                        <span className="tabular-nums">{lvl}/3</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">Eccentric Cue</label>
                <input
                  type="text"
                  value={customCue}
                  onChange={(e) => setCustomCue(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">Form Notes</label>
                <input
                  type="text"
                  placeholder="Optional cues, seat angle, grip notes..."
                  value={customFormNotes}
                  onChange={(e) => setCustomFormNotes(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs text-white"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={customUnilateral}
                  onChange={(e) => setCustomUnilateral(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                Unilateral (Left / Right tracking)
              </label>
            </div>

            <div className="border-t border-[#1E2635] p-4">
              <button
                type="button"
                onClick={handleSaveCustom}
                className="h-12 w-full rounded-2xl bg-emerald-500 text-sm font-bold text-slate-950"
              >
                {editingCustomId ? 'Save Changes' : 'Save Custom Exercise'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
