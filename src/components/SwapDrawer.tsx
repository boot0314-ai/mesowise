import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ALL_EQUIPMENT,
  EQUIPMENT_LABELS,
  JOINT_LABELS,
  MUSCLE_LABELS,
} from '../data/constants';
import { classifyExerciseBiomechanics } from '../engine/hypertrophyScience';
import {
  RankedSwapCandidate,
  rankSwapsWithImpact,
  SwapImpactReport,
} from '../engine/swapImpact';
import {
  AthleteProfile,
  EquipmentType,
  ExerciseDefinition,
  JointRegion,
  PainEvent,
  WorkoutSession,
} from '../types/models';
import { SafetyBadge, SfrBadge } from './SafetyBadge';

export type SwapScope = 'session' | 'week';

interface SwapDrawerProps {
  currentExercise: ExerciseDefinition;
  allExercises: ExerciseDefinition[];
  profile: AthleteProfile;
  painHistory: PainEvent[];
  weekSessions?: WorkoutSession[];
  activeSessionId?: string;
  sessionExerciseId?: string;
  initialPainJoint?: JointRegion;
  initialQuery?: string;
  onSelectSwap: (
    replacement: ExerciseDefinition,
    reason: string,
    scope: SwapScope,
    impact?: SwapImpactReport
  ) => void;
  onClose: () => void;
}

export function SwapDrawer({
  currentExercise,
  allExercises,
  profile,
  painHistory,
  weekSessions = [],
  activeSessionId = '',
  sessionExerciseId = '',
  initialPainJoint,
  initialQuery = '',
  onSelectSwap,
  onClose,
}: SwapDrawerProps) {
  const [focusJoint, setFocusJoint] = useState<JointRegion | undefined>(initialPainJoint);
  const [scope, setScope] = useState<SwapScope>('session');
  const [equipFilter, setEquipFilter] = useState<EquipmentType | 'all'>('all');
  const [query, setQuery] = useState(initialQuery);
  const [matchRegionOnly, setMatchRegionOnly] = useState<boolean>(false);
  const [pendingWarningSwap, setPendingWarningSwap] =
    useState<RankedSwapCandidate | null>(null);

  const flaggedJoints = (Object.keys(profile.joints) as JointRegion[]).filter(
    (j) => profile.joints[j].status !== 'healthy'
  );

  const { candidates: displayedCandidates, bestExactMatch, currentDivisions } = useMemo(
    () =>
      rankSwapsWithImpact({
        currentExercise,
        allExercises,
        weekSessions,
        activeSessionId,
        sessionExerciseId,
        scope,
        profile,
        painHistory,
        focusJoint,
        equipFilter,
        query,
        matchRegionOnly,
      }),
    [
      currentExercise,
      allExercises,
      weekSessions,
      activeSessionId,
      sessionExerciseId,
      scope,
      profile,
      painHistory,
      focusJoint,
      equipFilter,
      query,
      matchRegionOnly,
    ]
  );

  const handleCandidateTap = (cand: RankedSwapCandidate) => {
    const needsWarning =
      cand.impact.verdict === 'coverage_warning' ||
      cand.impact.verdict === 'joint_warning';
    if (needsWarning && weekSessions.length > 0) {
      setPendingWarningSwap(cand);
      return;
    }
    onSelectSwap(cand.exercise, cand.rationale, scope, cand.impact);
  };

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
              Smart Coach Exercise Swap
            </div>
            <h3 className="mt-1 text-base font-bold text-white">
              Replace {currentExercise.name}
            </h3>
            {currentDivisions.length > 0 ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-400">Preserving:</span>
                {currentDivisions.map((d) => (
                  <span
                    key={d.id}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-bold text-emerald-200"
                  >
                    <Target className="h-3 w-3 text-emerald-400" />
                    {d.label}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Ranked by region preservation, joint safety &amp; SFR.
              </p>
            )}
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

        {/* Interactive Pre-Swap Coach Warning Confirmation */}
        {pendingWarningSwap && (
          <div className="border-b border-amber-500/40 bg-amber-500/12 px-4 py-3.5 space-y-2.5">
            <div className="flex items-start gap-2 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div className="space-y-1">
                <div className="font-bold text-amber-100">
                  Coach Heads-Up Before Swapping to {pendingWarningSwap.exercise.name}
                </div>
                {pendingWarningSwap.impact.warnings.map((w, i) => (
                  <p key={i} className="text-amber-100/90 leading-relaxed">
                    • {w}
                  </p>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {bestExactMatch &&
                bestExactMatch.exercise.id !== pendingWarningSwap.exercise.id && (
                  <button
                    type="button"
                    onClick={() =>
                      onSelectSwap(
                        bestExactMatch.exercise,
                        bestExactMatch.rationale,
                        scope,
                        bestExactMatch.impact
                      )
                    }
                    className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      Use Exact Match: {bestExactMatch.exercise.name}
                    </span>
                  </button>
                )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onSelectSwap(
                      pendingWarningSwap.exercise,
                      pendingWarningSwap.rationale,
                      scope,
                      pendingWarningSwap.impact
                    )
                  }
                  className="flex h-11 items-center justify-center rounded-xl border border-amber-400/50 bg-[#0B0E14] px-3 text-xs font-bold text-amber-200"
                >
                  Swap Anyway
                </button>
                <button
                  type="button"
                  onClick={() => setPendingWarningSwap(null)}
                  className="flex h-11 items-center justify-center rounded-xl border border-slate-700 bg-[#141923] px-3 text-xs font-semibold text-slate-200"
                >
                  Pick Another
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Swap Scope + Search + Region Filter */}
        <div className="space-y-2.5 border-b border-[#1E2635] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-400">Apply Swap To:</span>
            <div className="flex rounded-xl border border-slate-800 bg-[#0B0E14] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setScope('session');
                  setPendingWarningSwap(null);
                }}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  scope === 'session'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300'
                }`}
              >
                This Day Only
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope('week');
                  setPendingWarningSwap(null);
                }}
                className={`rounded-lg px-2.5 py-1.5 transition ${
                  scope === 'week'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300'
                }`}
              >
                Entire Active Week
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search 143+ lifts, region, or gear..."
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPendingWarningSwap(null);
                }}
                aria-label="Search replacement exercise"
                className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] pl-9 pr-3 text-xs text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            {currentDivisions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMatchRegionOnly((v) => !v);
                  setPendingWarningSwap(null);
                }}
                className={`flex h-10 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold transition ${
                  matchRegionOnly
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-[#0B0E14] text-slate-300'
                }`}
              >
                <Target className="h-3.5 w-3.5 text-emerald-400" />
                Exact Region
              </button>
            )}
          </div>

          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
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
            <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-4 text-center text-sm text-slate-300 space-y-2">
              <p>No matching replacements found with current filters.</p>
              {matchRegionOnly && (
                <button
                  type="button"
                  onClick={() => setMatchRegionOnly(false)}
                  className="inline-flex h-10 items-center rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950"
                >
                  Show All {MUSCLE_LABELS[currentExercise.primaryMuscle]} Options
                </button>
              )}
            </div>
          ) : (
            displayedCandidates.map((cand) => {
              const bio = classifyExerciseBiomechanics(cand.exercise);
              const isWarn =
                cand.impact.verdict === 'coverage_warning' ||
                cand.impact.verdict === 'joint_warning';
              const isUpgrade = cand.impact.verdict === 'upgrade';
              const cardBorder =
                cand.impact.verdict === 'joint_warning'
                  ? 'border-rose-500/40 hover:border-rose-400/60'
                  : cand.impact.verdict === 'coverage_warning'
                    ? 'border-amber-500/35 hover:border-amber-400/60'
                    : isUpgrade
                      ? 'border-emerald-500/40 hover:border-emerald-400/70'
                      : 'border-[#1E2635] hover:border-emerald-500/45';

              return (
                <button
                  key={cand.exercise.id}
                  type="button"
                  onClick={() => handleCandidateTap(cand)}
                  className={`w-full rounded-2xl border bg-[#0B0E14] p-3.5 text-left transition active:scale-[0.99] ${cardBorder}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-white">{cand.exercise.name}</div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {MUSCLE_LABELS[cand.exercise.primaryMuscle]} •{' '}
                        {EQUIPMENT_LABELS[cand.exercise.equipment]} •{' '}
                        {cand.exercise.defaultRepRange.min}-{cand.exercise.defaultRepRange.max}{' '}
                        base reps
                      </div>
                    </div>
                    <SfrBadge score={cand.exercise.sfrScore} />
                  </div>

                  {/* Live Swap-Impact Verdict Row */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
                        cand.impact.verdict === 'joint_warning'
                          ? 'border-rose-500/45 bg-rose-500/15 text-rose-200'
                          : cand.impact.verdict === 'coverage_warning'
                            ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                            : isUpgrade
                              ? 'border-emerald-400/45 bg-emerald-500/18 text-emerald-200'
                              : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                      }`}
                    >
                      {isWarn ? (
                        <AlertTriangle className="h-3 w-3" />
                      ) : isUpgrade ? (
                        <Sparkles className="h-3 w-3" />
                      ) : (
                        <CheckCircle2 className="h-3 w-3" />
                      )}
                      {cand.impact.badgeLabel}
                    </span>

                    <SafetyBadge level={cand.safety.level} />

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

                    {cand.exercise.axialLoad === 'none' && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] text-emerald-300">
                        <ShieldCheck className="h-3 w-3" />
                        Zero Axial
                      </span>
                    )}
                  </div>

                  {cand.impact.warnings.length > 0 && (
                    <div className="mt-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-100">
                      {cand.impact.warnings[0]}
                    </div>
                  )}

                  {cand.impact.positives.length > 0 && cand.impact.warnings.length === 0 && (
                    <p className="mt-2 text-xs text-emerald-200/90">
                      {cand.impact.positives.slice(0, 2).join(' • ')}
                    </p>
                  )}

                  <p className="mt-1 text-[11px] text-slate-400">
                    Tempo cue: {cand.exercise.eccentricCue}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
