import {
  ChevronRight,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ExerciseGuideModal } from '../components/ExerciseGuideModal';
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
import {
  classifyExerciseBiomechanics,
  ResistanceProfile,
} from '../engine/hypertrophyScience';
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
  presetFilter?: {
    muscle?: MuscleGroup | 'all';
    profile?: ResistanceProfile | 'all';
    query?: string;
    nonce: number;
  } | null;
  onConsumePresetFilter?: () => void;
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
  presetFilter,
  onConsumePresetFilter,
  onUpdateExerciseNote,
  onAddCustomExercise,
  onUpdateCustomExercise,
  onDeleteCustomExercise,
  onAddToWorkout,
}: LibraryScreenProps) {
  const [query, setQuery] = useState(presetFilter?.query ?? '');
  const [muscleFilter, setMuscleFilter] = useState<MuscleGroup | 'all'>(
    presetFilter?.muscle ?? 'all'
  );
  const [equipFilter, setEquipFilter] = useState<EquipmentType | 'all'>('all');
  const [profileFilter, setProfileFilter] = useState<ResistanceProfile | 'all'>(
    presetFilter?.profile ?? 'all'
  );
  const [safeOnly, setSafeOnly] = useState(false);

  useEffect(() => {
    if (!presetFilter) return;
    if (presetFilter.muscle) setMuscleFilter(presetFilter.muscle);
    if (presetFilter.profile) setProfileFilter(presetFilter.profile);
    setQuery(presetFilter.query ?? '');
    setEquipFilter('all');
    onConsumePresetFilter?.();
  }, [presetFilter?.nonce]);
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
  const [customIncrement, setCustomIncrement] = useState(
    profile.unit === 'kg' ? 2.5 : 5
  );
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
    setCustomIncrement(profile.unit === 'kg' ? 2.5 : 5);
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
    setCustomIncrement(
      profile.unit === 'kg' ? ex.defaultIncrementKg : ex.defaultIncrementLb
    );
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
        bio: classifyExerciseBiomechanics(ex),
      }))
      .filter(({ ex, safety, bio }) => {
        if (q) {
          const haystack = [
            ex.name,
            MUSCLE_LABELS[ex.primaryMuscle],
            EQUIPMENT_LABELS[ex.equipment],
            bio.profileLabel,
            bio.regionTag,
            ...ex.secondaryMuscles.map((m) => MUSCLE_LABELS[m]),
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        if (muscleFilter !== 'all' && ex.primaryMuscle !== muscleFilter) return false;
        if (equipFilter !== 'all' && ex.equipment !== equipFilter) return false;
        if (profileFilter !== 'all' && bio.profile !== profileFilter) return false;
        if (safeOnly && (safety.level === 'avoid' || safety.level === 'caution')) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.ex.sfrScore - a.ex.sfrScore);
  }, [allExercises, profile, painHistory, query, muscleFilter, equipFilter, profileFilter, safeOnly]);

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

    const safeMin = Number.isFinite(customMinReps) ? Math.max(4, Math.min(25, Math.round(customMinReps))) : 10;
    const safeMax = Number.isFinite(customMaxReps)
      ? Math.max(safeMin + 1, Math.min(35, Math.round(customMaxReps)))
      : Math.max(safeMin + 2, 15);
    const safeInc = Number.isFinite(customIncrement)
      ? Math.max(0.5, customIncrement)
      : profile.unit === 'kg'
        ? 2.5
        : 5;
    const defaultIncrementLb =
      profile.unit === 'kg'
        ? Number(Math.max(1, safeInc * 2).toFixed(2))
        : safeInc;
    const defaultIncrementKg =
      profile.unit === 'kg'
        ? safeInc
        : Number(Math.max(0.5, safeInc / 2).toFixed(2));

    const def: ExerciseDefinition = {
      id: editingCustomId ?? `custom_${Date.now()}`,
      name: customName.trim(),
      primaryMuscle: customMuscle,
      secondaryMuscles: cleanedSecondaries,
      equipment: customEquip,
      unilateral: customUnilateral,
      defaultRepRange: {
        min: safeMin,
        max: safeMax,
      },
      defaultIncrementLb,
      defaultIncrementKg,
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
            className="flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950"
          >
            <Plus className="h-4 w-4 shrink-0" />
            Add Custom
          </button>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Search exercise, muscle, stretch, long head..."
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

          <select
            value={profileFilter}
            onChange={(e) => setProfileFilter(e.target.value as ResistanceProfile | 'all')}
            aria-label="Filter by resistance profile"
            className="h-9 rounded-xl border border-slate-700 bg-[#0B0E14] px-2.5 text-xs font-medium text-slate-200"
          >
            <option value="all">All Profiles</option>
            <option value="lengthened">Stretch-Biased</option>
            <option value="mid_range">Mid-Range</option>
            <option value="shortened">Peak / Shortened</option>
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
        {filtered.map(({ ex, safety, bio }) => {
          const jointTags = (Object.keys(ex.jointStress) as JointRegion[]).filter(
            (j) => (ex.jointStress[j] ?? 0) >= 2
          );
          const bioTone =
            bio.profile === 'lengthened'
              ? 'border-violet-400/25 bg-violet-500/12 text-violet-200'
              : bio.profile === 'shortened'
                ? 'border-amber-400/25 bg-amber-500/12 text-amber-200'
                : 'border-slate-700 bg-[#0B0E14] text-slate-300';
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
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${bioTone}`}
                >
                  {bio.regionTag}
                </span>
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

      {/* Shared Exercise Biomechanics Guide Modal */}
      {detailEx && detailSafety && detailPrs && (
        <ExerciseGuideModal
          exercise={detailEx}
          safety={detailSafety}
          prs={detailPrs}
          unit={profile.unit}
          anthropometry={profile.anthropometry}
          setupNote={exerciseNotes[detailEx.id] ?? ''}
          onSaveSetupNote={(note) => onUpdateExerciseNote(detailEx.id, note)}
          onAddToWorkout={hasActiveMeso ? onAddToWorkout : undefined}
          onEditCustom={detailEx.isCustom ? openEditModal : undefined}
          onDeleteCustom={detailEx.isCustom ? onDeleteCustomExercise : undefined}
          onClose={() => setDetailEx(null)}
        />
      )}

      {/* Create / Edit Custom Exercise Modal */}
      {showCustomModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCustomModal(false);
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
        >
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
                  <label className="mb-1 block text-xs text-slate-400">
                    Inc ({profile.unit})
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={customIncrement}
                    onChange={(e) => setCustomIncrement(Number(e.target.value))}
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
