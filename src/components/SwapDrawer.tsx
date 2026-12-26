import { ArrowRightLeft, Search, ShieldCheck, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ALL_EQUIPMENT, EQUIPMENT_LABELS, JOINT_LABELS, MUSCLE_LABELS } from '../data/constants';
import { classifyExerciseBiomechanics } from '../engine/hypertrophyScience';
import { assessExerciseSafety, recommendJointFriendlySwaps } from '../engine/injuryAdvisor';
import {
  AthleteProfile,
  EquipmentType,
  ExerciseDefinition,
  JointRegion,
  PainEvent,
} from '../types/models';
import { SafetyBadge, SfrBadge } from './SafetyBadge';

export type SwapScope = 'session' | 'week';

interface SwapDrawerProps {
  currentExercise: ExerciseDefinition;
  allExercises: ExerciseDefinition[];
  profile: AthleteProfile;
  painHistory: PainEvent[];
  initialPainJoint?: JointRegion;
  onSelectSwap: (replacement: ExerciseDefinition, reason: string, scope: SwapScope) => void;
  onClose: () => void;
}

export function SwapDrawer({
  currentExercise,
  allExercises,
  profile,
  painHistory,
  initialPainJoint,
  onSelectSwap,
  onClose,
}: SwapDrawerProps) {
  const [focusJoint, setFocusJoint] = useState<JointRegion | undefined>(initialPainJoint);
  const [scope, setScope] = useState<SwapScope>('session');
  const [equipFilter, setEquipFilter] = useState<EquipmentType | 'all'>('all');
  const [query, setQuery] = useState('');

  const flaggedJoints = (Object.keys(profile.joints) as JointRegion[]).filter(
    (j) => profile.joints[j].status !== 'healthy'
  );

  const recommendedCandidates = useMemo(
    () =>
      recommendJointFriendlySwaps(
        currentExercise,
        allExercises,
        profile,
        focusJoint,
        8,
        painHistory
      ),
    [currentExercise, allExercises, profile, focusJoint, painHistory]
  );

  const displayedCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q && equipFilter === 'all') return recommendedCandidates;

    return allExercises
      .filter((ex) => {
        if (ex.id === currentExercise.id) return false;
        if (equipFilter !== 'all' && ex.equipment !== equipFilter) return false;
        if (q) {
          const bio = classifyExerciseBiomechanics(ex);
          return (
            ex.name.toLowerCase().includes(q) ||
            MUSCLE_LABELS[ex.primaryMuscle].toLowerCase().includes(q) ||
            EQUIPMENT_LABELS[ex.equipment].toLowerCase().includes(q) ||
            bio.regionTag.toLowerCase().includes(q) ||
            bio.profileLabel.toLowerCase().includes(q)
          );
        }
        return ex.primaryMuscle === currentExercise.primaryMuscle;
      })
      .map((ex) => {
        const safety = assessExerciseSafety(ex, profile, painHistory);
        const safetyBonus =
          safety.level === 'safe'
            ? 30
            : safety.level === 'modify'
              ? 15
              : safety.level === 'caution'
                ? 0
                : -40;
        const groupBonus = ex.swapGroup === currentExercise.swapGroup ? 10 : 0;
        return {
          exercise: ex,
          safety,
          score: ex.sfrScore * 10 + safetyBonus + groupBonus,
          rationale:
            ex.primaryMuscle === currentExercise.primaryMuscle
              ? `Direct ${MUSCLE_LABELS[ex.primaryMuscle]} ${EQUIPMENT_LABELS[ex.equipment]} option (SFR ${ex.sfrScore}/10).`
              : `Custom library swap (${MUSCLE_LABELS[ex.primaryMuscle]}, SFR ${ex.sfrScore}/10).`,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 24);
  }, [query, equipFilter, recommendedCandidates, allExercises, currentExercise, profile, painHistory]);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-xs sm:items-center"
    >
      <div className="flex max-h-[88vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between border-b border-[#1E2635] px-5 py-4">
          <div className="pr-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Smart High-SFR Exercise Swap
            </div>
            <h3 className="mt-1 text-base font-bold text-white">
              Replace {currentExercise.name}
            </h3>
            <p className="text-xs text-slate-400">
              Ranked by joint safety &amp; SFR — or search any exercise in your library.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
            aria-label="Close swap drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Swap Scope + Search */}
        <div className="space-y-2.5 border-b border-[#1E2635] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-400">Apply Swap To:</span>
            <div className="flex rounded-xl border border-slate-800 bg-[#0B0E14] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setScope('session')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  scope === 'session'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400'
                }`}
              >
                This Day Only
              </button>
              <button
                type="button"
                onClick={() => setScope('week')}
                className={`rounded-lg px-2.5 py-1 transition ${
                  scope === 'week'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400'
                }`}
              >
                Entire Active Week
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search all 142+ exercises or gear..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search replacement exercise"
              className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] pl-9 pr-3 text-xs text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setEquipFilter('all')}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                equipFilter === 'all'
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-[#0B0E14] text-slate-300'
              }`}
            >
              All Gear
            </button>
            {ALL_EQUIPMENT.map((eq) => (
              <button
                key={eq}
                type="button"
                onClick={() => setEquipFilter(eq)}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  equipFilter === eq
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-[#0B0E14] text-slate-300'
                }`}
              >
                {EQUIPMENT_LABELS[eq]}
              </button>
            ))}
          </div>

          {!query.trim() && (flaggedJoints.length > 0 || initialPainJoint) && (
            <div>
              <div className="mb-1 text-[11px] font-medium text-slate-400">
                Prioritize relieving joint:
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFocusJoint(undefined)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    !focusJoint
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-800/70 text-slate-300'
                  }`}
                >
                  All Joints
                </button>
                {Array.from(
                  new Set([
                    ...(initialPainJoint ? [initialPainJoint] : []),
                    ...flaggedJoints,
                  ])
                ).map((joint) => (
                  <button
                    key={joint}
                    type="button"
                    onClick={() => setFocusJoint(joint)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                      focusJoint === joint
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-800/70 text-slate-300'
                    }`}
                  >
                    {JOINT_LABELS[joint]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {displayedCandidates.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-4 text-center text-sm text-slate-400">
              No matching exercises found. Try clearing your search or enabling more equipment in Profile.
            </div>
          ) : (
            displayedCandidates.map((cand) => (
              <button
                key={cand.exercise.id}
                type="button"
                onClick={() => onSelectSwap(cand.exercise, cand.rationale, scope)}
                className="w-full rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3.5 text-left transition hover:border-emerald-500/45 active:scale-[0.99]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">{cand.exercise.name}</div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {MUSCLE_LABELS[cand.exercise.primaryMuscle]} •{' '}
                      {EQUIPMENT_LABELS[cand.exercise.equipment]} •{' '}
                      {cand.exercise.defaultRepRange.min}-{cand.exercise.defaultRepRange.max} base reps
                    </div>
                  </div>
                  <SfrBadge score={cand.exercise.sfrScore} />
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <SafetyBadge level={cand.safety.level} />
                  {(() => {
                    const bio = classifyExerciseBiomechanics(cand.exercise);
                    return (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                          bio.profile === 'lengthened'
                            ? 'border-violet-400/25 bg-violet-500/12 text-violet-200'
                            : bio.profile === 'shortened'
                              ? 'border-amber-400/25 bg-amber-500/12 text-amber-200'
                              : 'border-slate-700 bg-[#141923] text-slate-300'
                        }`}
                      >
                        {bio.regionTag}
                      </span>
                    );
                  })()}
                  {cand.exercise.axialLoad === 'none' && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                      <ShieldCheck className="h-3 w-3" />
                      Zero Axial Load
                    </span>
                  )}
                </div>

                <p className="mt-2 text-xs text-slate-300">{cand.rationale}</p>
                <p className="mt-1 text-[11px] text-slate-400">
                  Tempo cue: {cand.exercise.eccentricCue}
                </p>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
