import { AlertTriangle, Plus, Search, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ALL_EQUIPMENT,
  ALL_MUSCLES,
  EQUIPMENT_LABELS,
  MUSCLE_LABELS,
} from '../data/constants';
import {
  classifyExerciseBiomechanics,
  ResistanceProfile,
} from '../engine/hypertrophyScience';
import { assessExerciseSafety } from '../engine/injuryAdvisor';
import {
  getDormantDivisionsMap,
  getExerciseDormantMatches,
  getSessionVolumeStatus,
} from '../engine/swapImpact';
import {
  AthleteProfile,
  EquipmentType,
  ExerciseDefinition,
  MuscleGroup,
  PainEvent,
  WorkoutSession,
} from '../types/models';
import { SafetyBadge, SfrBadge } from './SafetyBadge';

interface ExercisePickerModalProps {
  allExercises: ExerciseDefinition[];
  profile: AthleteProfile;
  painHistory: PainEvent[];
  weekSessions?: WorkoutSession[];
  currentSession?: WorkoutSession;
  existingIds?: string[];
  title?: string;
  subtitle?: string;
  onSelect: (exercise: ExerciseDefinition) => void;
  onClose: () => void;
}

export function ExercisePickerModal({
  allExercises,
  profile,
  painHistory,
  weekSessions = [],
  currentSession,
  existingIds = [],
  title = 'Choose Exercise',
  subtitle = 'Add To Active Session',
  onSelect,
  onClose,
}: ExercisePickerModalProps) {
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleGroup | 'all'>('all');
  const [equip, setEquip] = useState<EquipmentType | 'all'>('all');
  const [bioProfile, setBioProfile] = useState<ResistanceProfile | 'all'>('all');
  const [safeOnly, setSafeOnly] = useState(true);
  const [fillsGapsOnly, setFillsGapsOnly] = useState(false);

  const dormantMap = useMemo(
    () => getDormantDivisionsMap(weekSessions, allExercises),
    [weekSessions, allExercises]
  );
  const sessionVolStatus = useMemo(
    () => (currentSession ? getSessionVolumeStatus(currentSession, profile) : null),
    [currentSession, profile]
  );
  const existingExerciseIds = useMemo(
    () =>
      new Set([
        ...(currentSession?.exercises.map((e) => e.exerciseId) ?? []),
        ...existingIds,
      ]),
    [currentSession, existingIds]
  );
  const nearOrOverCap =
    sessionVolStatus !== null &&
    (sessionVolStatus.isOverBudget ||
      sessionVolStatus.exerciseCount >= sessionVolStatus.budget.maxExercises ||
      sessionVolStatus.totalWorkingSets + 3 >
        sessionVolStatus.budget.maxTotalWorkingSets);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allExercises
      .map((ex) => ({
        ex,
        safety: assessExerciseSafety(ex, profile, painHistory),
        bio: classifyExerciseBiomechanics(ex),
        filledGaps: getExerciseDormantMatches(ex, dormantMap),
      }))
      .filter(({ ex, safety, bio, filledGaps }) => {
        if (q) {
          const hay = [
            ex.name,
            MUSCLE_LABELS[ex.primaryMuscle],
            EQUIPMENT_LABELS[ex.equipment],
            bio.regionTag,
            bio.profileLabel,
            ...filledGaps,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (muscle !== 'all' && ex.primaryMuscle !== muscle) return false;
        if (equip !== 'all' && ex.equipment !== equip) return false;
        if (bioProfile !== 'all' && bio.profile !== bioProfile) return false;
        if (safeOnly && (safety.level === 'avoid' || safety.level === 'caution')) return false;
        if (fillsGapsOnly && filledGaps.length === 0) return false;
        return true;
      })
      .sort((a, b) => {
        const gapDiff = b.filledGaps.length - a.filledGaps.length;
        if (fillsGapsOnly && gapDiff !== 0) return gapDiff;
        return b.ex.sfrScore - a.ex.sfrScore;
      });
  }, [
    allExercises,
    profile,
    painHistory,
    query,
    muscle,
    equip,
    bioProfile,
    safeOnly,
    fillsGapsOnly,
    dormantMap,
  ]);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
    >
      <div className="flex max-h-[88vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#1E2635] px-5 py-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {subtitle}
            </div>
            <h3 className="text-base font-bold text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close exercise picker"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2.5 border-b border-[#1E2635] p-4">
          {nearOrOverCap && sessionVolStatus && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-[11px] text-amber-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                <strong>Volume Cap Heads-Up:</strong> Today already has{' '}
                {sessionVolStatus.exerciseCount} exercises (
                {sessionVolStatus.totalWorkingSets}/
                {sessionVolStatus.budget.maxTotalWorkingSets} optimal sets). Adding more may
                trigger diminishing returns — consider <strong>Swapping</strong> an existing
                lift instead.
              </span>
            </div>
          )}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search exercise, muscle, stretch, long head..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <select
              value={muscle}
              onChange={(e) => setMuscle(e.target.value as MuscleGroup | 'all')}
              className="h-9 rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-xs text-slate-200"
            >
              <option value="all">All Muscles</option>
              {ALL_MUSCLES.map((m) => (
                <option key={m} value={m}>
                  {MUSCLE_LABELS[m]}
                </option>
              ))}
            </select>
            <select
              value={equip}
              onChange={(e) => setEquip(e.target.value as EquipmentType | 'all')}
              className="h-9 rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-xs text-slate-200"
            >
              <option value="all">All Gear</option>
              {ALL_EQUIPMENT.map((e) => (
                <option key={e} value={e}>
                  {EQUIPMENT_LABELS[e]}
                </option>
              ))}
            </select>
            <select
              value={bioProfile}
              onChange={(e) => setBioProfile(e.target.value as ResistanceProfile | 'all')}
              aria-label="Filter by resistance profile"
              className="h-9 rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-xs text-slate-200"
            >
              <option value="all">All Profiles</option>
              <option value="lengthened">Stretch-Biased</option>
              <option value="mid_range">Mid-Range</option>
              <option value="shortened">Peak</option>
            </select>
            <button
              type="button"
              onClick={() => setSafeOnly((s) => !s)}
              className={`flex h-9 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold ${
                safeOnly
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-700 bg-[#0B0E14] text-slate-300'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Joint Safe
            </button>
            {dormantMap.size > 0 && (
              <button
                type="button"
                onClick={() => setFillsGapsOnly((v) => !v)}
                className={`flex h-9 items-center gap-1 rounded-xl border px-2.5 text-xs font-bold ${
                  fillsGapsOnly
                    ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                    : 'border-slate-700 bg-[#0B0E14] text-slate-300'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                Fills Gaps ({dormantMap.size})
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {results.map(({ ex, safety, bio, filledGaps }) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => onSelect(ex)}
              className={`w-full rounded-2xl border bg-[#0B0E14] p-3 text-left transition hover:border-emerald-500/45 ${
                filledGaps.length > 0 ? 'border-violet-500/35' : 'border-[#1E2635]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-white">{ex.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {MUSCLE_LABELS[ex.primaryMuscle]} • {EQUIPMENT_LABELS[ex.equipment]}
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <Plus className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {existingExerciseIds.has(ex.id) && (
                  <span className="inline-flex items-center rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                    {currentSession ? "In Today's Workout" : 'Already on Day'}
                  </span>
                )}
                {filledGaps.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/18 px-2 py-0.5 text-[10px] font-bold text-violet-200">
                    <Sparkles className="h-3 w-3" />
                    Fills {filledGaps[0]} ✓
                  </span>
                )}
                <SfrBadge score={ex.sfrScore} />
                <SafetyBadge level={safety.level} />
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    bio.profile === 'lengthened'
                      ? 'border-violet-400/25 bg-violet-500/12 text-violet-200'
                      : bio.profile === 'shortened'
                        ? 'border-amber-400/25 bg-amber-500/12 text-amber-200'
                        : 'border-slate-700 bg-[#141923] text-slate-300'
                  }`}
                >
                  {bio.regionTag}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
