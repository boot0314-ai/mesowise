import { EQUIPMENT_LABELS, JOINT_LABELS, MUSCLE_LABELS } from '../data/constants';
import {
  AthleteProfile,
  EquipmentType,
  ExerciseDefinition,
  JointRegion,
  MuscleGroup,
  PainEvent,
  SafetyAssessment,
  WorkoutSession,
} from '../types/models';
import {
  analyzeStructuralBalance,
  areExercisesAntagonistSafe,
  calculateWeeklyEffectiveVolume,
} from './analytics';
import {
  analyzeIntraMuscularDivisions,
  assessAnthropometryFit,
  getExerciseFunctionalDivisions,
} from './biomechanicsLab';
import {
  analyzeRegionalCoverage,
  classifyExerciseBiomechanics,
} from './hypertrophyScience';
import {
  assessExerciseSafety,
  needsJointWarmingReorder,
  recommendJointFriendlySwaps,
} from './injuryAdvisor';
import { getAdaptedLandmarks, getSessionVolumeBudget } from './landmarks';

export interface DivisionTag {
  muscle: MuscleGroup;
  id: string;
  label: string;
  filterQuery: string;
}

export interface SwapImpactReport {
  verdict: 'upgrade' | 'exact_match' | 'coverage_warning' | 'joint_warning';
  badgeLabel: string;
  summary: string;
  exactDivisionMatch: boolean;
  muscleMismatch: boolean;
  sfrDelta: number;
  lostDivisions: DivisionTag[];
  gainedDivisions: DivisionTag[];
  preservedDivisions: DivisionTag[];
  warnings: string[];
  positives: string[];
}

export interface RankedSwapCandidate {
  exercise: ExerciseDefinition;
  safety: SafetyAssessment;
  impact: SwapImpactReport;
  rankScore: number;
  rationale: string;
}

function simulateSwappedWeek(
  weekSessions: WorkoutSession[],
  activeSessionId: string,
  sessionExerciseId: string,
  currentExerciseId: string,
  replacement: ExerciseDefinition,
  scope: 'session' | 'week'
): WorkoutSession[] {
  return weekSessions.map((sess) => {
    if (sess.status === 'skipped') return sess;
    if (scope === 'session' && sess.id !== activeSessionId) return sess;
    if (scope === 'week' && sess.status === 'completed') return sess;

    let touched = false;
    const nextExercises = sess.exercises.map((ex) => {
      const shouldSwap =
        scope === 'week'
          ? ex.exerciseId === currentExerciseId
          : ex.id === sessionExerciseId;
      if (!shouldSwap) return ex;
      touched = true;
      return {
        ...ex,
        exerciseId: replacement.id,
        muscle: replacement.primaryMuscle,
      };
    });
    return touched ? { ...sess, exercises: nextExercises } : sess;
  });
}

/**
 * Simulates swapping `currentExercise` -> `candidate` in the active week and reports
 * exact fiber-division coverage losses/gains, stretch-curve impact, SFR delta, and joint changes.
 */
export function evaluateSwapImpact(
  currentExercise: ExerciseDefinition,
  candidate: ExerciseDefinition,
  weekSessions: WorkoutSession[],
  activeSessionId: string,
  sessionExerciseId: string,
  scope: 'session' | 'week',
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  painHistory: PainEvent[] = [],
  focusJoint?: JointRegion
): SwapImpactReport {
  const beforeDivs = analyzeIntraMuscularDivisions(weekSessions, allExercises);
  const simulatedWeek = simulateSwappedWeek(
    weekSessions,
    activeSessionId,
    sessionExerciseId,
    currentExercise.id,
    candidate,
    scope
  );
  const afterDivs = analyzeIntraMuscularDivisions(simulatedWeek, allExercises);

  const beforeMap = new Map<string, number>();
  for (const row of beforeDivs) {
    for (const d of row.divisions) {
      beforeMap.set(`${row.muscle}:${d.id}`, d.sets);
    }
  }

  const lostDivisions: DivisionTag[] = [];
  const gainedDivisions: DivisionTag[] = [];
  for (const row of afterDivs) {
    for (const d of row.divisions) {
      const key = `${row.muscle}:${d.id}`;
      const prev = beforeMap.get(key) ?? 0;
      if (prev > 0 && d.sets === 0) {
        lostDivisions.push({
          muscle: row.muscle,
          id: d.id,
          label: d.label,
          filterQuery: d.filterQuery,
        });
      } else if (prev === 0 && d.sets > 0) {
        gainedDivisions.push({
          muscle: row.muscle,
          id: d.id,
          label: d.label,
          filterQuery: d.filterQuery,
        });
      }
    }
  }

  const curDivs = getExerciseFunctionalDivisions(currentExercise);
  const candDivs = getExerciseFunctionalDivisions(candidate);
  const candDivIds = new Set(candDivs.map((d) => d.id));
  const preservedDivisions: DivisionTag[] = curDivs
    .filter((d) => candDivIds.has(d.id))
    .map((d) => ({
      muscle: currentExercise.primaryMuscle,
      id: d.id,
      label: d.label,
      filterQuery: d.filterQuery,
    }));

  const muscleMismatch = candidate.primaryMuscle !== currentExercise.primaryMuscle;
  const exactDivisionMatch =
    !muscleMismatch &&
    lostDivisions.length === 0 &&
    (curDivs.length === 0 || curDivs.every((d) => candDivIds.has(d.id)));

  const warnings: string[] = [];
  const positives: string[] = [];

  if (muscleMismatch) {
    warnings.push(
      `Switches target muscle from ${MUSCLE_LABELS[currentExercise.primaryMuscle]} to ${MUSCLE_LABELS[candidate.primaryMuscle]}.`
    );
  }
  if (lostDivisions.length > 0) {
    const names = lostDivisions.map((d) => d.label).join(', ');
    warnings.push(
      `Leaves ${names} at 0 sets this week — Coach will flag a dormant region.`
    );
  } else if (exactDivisionMatch && curDivs.length > 0) {
    positives.push(
      `Exact region match: keeps ${curDivs.map((d) => d.label).join(' + ')} covered.`
    );
  }

  if (gainedDivisions.length > 0) {
    positives.push(
      `Fills dormant weekly gap: activates ${gainedDivisions.map((d) => d.label).join(', ')}.`
    );
  }

  // Stretch-bias check
  const curBio = classifyExerciseBiomechanics(currentExercise);
  const candBio = classifyExerciseBiomechanics(candidate);
  if (curBio.profile === 'lengthened' && candBio.profile !== 'lengthened') {
    const afterRegional = analyzeRegionalCoverage(simulatedWeek, allExercises);
    if (afterRegional.lengthenedPct < 45) {
      warnings.push(
        `Drops weekly stretch-biased balance to ${afterRegional.lengthenedPct}% (aim ≥ 45% for maximal growth).`
      );
    }
  } else if (curBio.profile !== 'lengthened' && candBio.profile === 'lengthened') {
    positives.push('Upgrades resistance curve to stretch-biased (lengthened) tension.');
  }

  // Joint stress & safety comparison
  const candSafety = assessExerciseSafety(candidate, profile, painHistory);
  const jointsToCheck = Array.from(
    new Set([
      ...(focusJoint ? [focusJoint] : []),
      ...(Object.keys(profile.joints) as JointRegion[]).filter(
        (j) => profile.joints[j].status !== 'healthy'
      ),
    ])
  );
  let hasJointIncreaseOnFlagged = false;
  for (const j of jointsToCheck) {
    const beforeStress = currentExercise.jointStress[j] ?? 0;
    const afterStress = candidate.jointStress[j] ?? 0;
    if (afterStress > beforeStress && afterStress >= 2) {
      hasJointIncreaseOnFlagged = true;
      warnings.push(
        `Higher ${JOINT_LABELS[j].toLowerCase()} load (${beforeStress}/3 → ${afterStress}/3).`
      );
    } else if (afterStress < beforeStress) {
      positives.push(
        `Unloads ${JOINT_LABELS[j].toLowerCase()} (${beforeStress}/3 → ${afterStress}/3).`
      );
    }
  }
  if (candSafety.level === 'avoid' || candSafety.level === 'caution') {
    hasJointIncreaseOnFlagged = true;
    warnings.push(candSafety.reasons[0] || `Flagged ${candSafety.level} for your joint profile.`);
  }

  const sfrDelta = Number((candidate.sfrScore - currentExercise.sfrScore).toFixed(1));
  if (sfrDelta >= 0.5) {
    positives.push(`Higher stimulus-to-fatigue ratio (+${sfrDelta} SFR).`);
  }

  let verdict: SwapImpactReport['verdict'] = 'exact_match';
  let badgeLabel = 'Exact Region Match ✓';
  if (candSafety.level === 'avoid' || hasJointIncreaseOnFlagged) {
    verdict = 'joint_warning';
    badgeLabel = '⚠ Joint Load Warning';
  } else if (lostDivisions.length > 0 || muscleMismatch) {
    verdict = 'coverage_warning';
    badgeLabel =
      lostDivisions.length > 0
        ? `⚠ Leaves ${lostDivisions[0].label} at 0 Sets`
        : `⚠ Different Muscle (${MUSCLE_LABELS[candidate.primaryMuscle]})`;
  } else if (
    gainedDivisions.length > 0 ||
    sfrDelta >= 0.5 ||
    (curBio.profile !== 'lengthened' && candBio.profile === 'lengthened')
  ) {
    verdict = 'upgrade';
    badgeLabel =
      gainedDivisions.length > 0
        ? `Upgrade • Fills ${gainedDivisions[0].label}`
        : 'Smart Upgrade ✓';
  } else if (!exactDivisionMatch && warnings.length > 0) {
    verdict = 'coverage_warning';
    badgeLabel = '⚠ Stretch Balance Shift';
  }

  const summary =
    warnings[0] ??
    positives[0] ??
    `Preserves ${MUSCLE_LABELS[candidate.primaryMuscle]} coverage cleanly (SFR ${candidate.sfrScore.toFixed(1)}/10).`;

  return {
    verdict,
    badgeLabel,
    summary,
    exactDivisionMatch,
    muscleMismatch,
    sfrDelta,
    lostDivisions,
    gainedDivisions,
    preservedDivisions,
    warnings,
    positives,
  };
}

export interface RankSwapsOptions {
  currentExercise: ExerciseDefinition;
  allExercises: ExerciseDefinition[];
  weekSessions: WorkoutSession[];
  activeSessionId: string;
  sessionExerciseId: string;
  scope: 'session' | 'week';
  profile: AthleteProfile;
  painHistory: PainEvent[];
  focusJoint?: JointRegion;
  equipFilter?: EquipmentType | 'all';
  query?: string;
  matchRegionOnly?: boolean;
}

/**
 * Ranks swap candidates inside SwapDrawer by combining joint safety, SFR, anthropometry,
 * AND live weekly fiber-division preservation so exact-region replacements always surface first.
 */
export function rankSwapsWithImpact({
  currentExercise,
  allExercises,
  weekSessions,
  activeSessionId,
  sessionExerciseId,
  scope,
  profile,
  painHistory,
  focusJoint,
  equipFilter = 'all',
  query = '',
  matchRegionOnly = false,
}: RankSwapsOptions): {
  candidates: RankedSwapCandidate[];
  bestExactMatch: RankedSwapCandidate | null;
  currentDivisions: ReturnType<typeof getExerciseFunctionalDivisions>;
} {
  const currentDivisions = getExerciseFunctionalDivisions(currentExercise);
  const q = query.trim().toLowerCase();
  const equipSet = new Set(profile.equipment);

  const pool = allExercises.filter((ex) => {
    if (ex.id === currentExercise.id) return false;
    if (equipFilter !== 'all' && ex.equipment !== equipFilter) return false;
    if (q) {
      const bio = classifyExerciseBiomechanics(ex);
      const divs = getExerciseFunctionalDivisions(ex)
        .map((d) => d.label)
        .join(' ');
      return (
        ex.name.toLowerCase().includes(q) ||
        MUSCLE_LABELS[ex.primaryMuscle].toLowerCase().includes(q) ||
        EQUIPMENT_LABELS[ex.equipment].toLowerCase().includes(q) ||
        bio.regionTag.toLowerCase().includes(q) ||
        bio.profileLabel.toLowerCase().includes(q) ||
        divs.toLowerCase().includes(q)
      );
    }
    return ex.primaryMuscle === currentExercise.primaryMuscle;
  });

  const evaluatePool = (list: ExerciseDefinition[]): RankedSwapCandidate[] =>
    list
      .map((ex) => {
        const safety = assessExerciseSafety(ex, profile, painHistory);
        const impact = evaluateSwapImpact(
          currentExercise,
          ex,
          weekSessions,
          activeSessionId,
          sessionExerciseId,
          scope,
          allExercises,
          profile,
          painHistory,
          focusJoint
        );
        const anthro = assessAnthropometryFit(ex, profile.anthropometry);

        let score = ex.sfrScore * 6 + anthro.delta * 6;
        if (equipSet.has(ex.equipment)) score += 28;
        else if (ex.equipment === 'bodyweight') score += 8;
        else score -= 35;

        if (safety.level === 'safe') score += 32;
        else if (safety.level === 'modify') score += 14;
        else if (safety.level === 'caution') score -= 12;
        else score -= 75;

        if (ex.swapGroup === currentExercise.swapGroup) score += 14;
        if (impact.exactDivisionMatch) score += 45;
        if (impact.gainedDivisions.length > 0) score += 24;
        if (impact.lostDivisions.length > 0) score -= 42 * impact.lostDivisions.length;
        if (impact.muscleMismatch) score -= 35;

        if (focusJoint) {
          const targetStress = ex.jointStress[focusJoint] ?? 0;
          const curStress = currentExercise.jointStress[focusJoint] ?? 0;
          score += (3 - targetStress) * 16;
          if (targetStress < curStress) score += 12;
        }

        if (ex.axialLoad === 'none') score += 10;
        else if (ex.axialLoad === 'low') score += 6;
        else if (ex.axialLoad === 'high') score -= 10;

        return {
          exercise: ex,
          safety,
          impact,
          rankScore: Math.round(score),
          rationale: impact.summary,
        };
      })
      .sort((a, b) => b.rankScore - a.rankScore);

  const evaluated = evaluatePool(pool);

  // Always find the #1 exact-region alternative across all same-muscle exercises (even while user is searching)
  const exactSearchPool =
    q || equipFilter !== 'all'
      ? evaluatePool(
          allExercises.filter(
            (ex) =>
              ex.id !== currentExercise.id &&
              ex.primaryMuscle === currentExercise.primaryMuscle
          )
        )
      : evaluated;

  const bestExactMatch =
    exactSearchPool.find(
      (c) =>
        c.safety.level !== 'avoid' &&
        c.impact.lostDivisions.length === 0 &&
        c.impact.exactDivisionMatch &&
        (equipSet.has(c.exercise.equipment) || c.exercise.equipment === 'bodyweight')
    ) ??
    exactSearchPool.find(
      (c) => c.safety.level !== 'avoid' && c.impact.lostDivisions.length === 0
    ) ??
    null;

  const filtered = matchRegionOnly
    ? evaluated.filter(
        (c) =>
          c.impact.exactDivisionMatch ||
          (c.impact.lostDivisions.length === 0 && !c.impact.muscleMismatch)
      )
    : evaluated;

  // When browsing unfiltered (no search & all gear), filter out 'avoid' unless no alternatives exist
  const finalList =
    !q && equipFilter === 'all'
      ? filtered.filter((c) => c.safety.level !== 'avoid').slice(0, 16)
      : filtered.slice(0, 24);

  return {
    candidates: finalList.length > 0 ? finalList : filtered.slice(0, 16),
    bestExactMatch,
    currentDivisions,
  };
}

/**
 * Returns a Map of dormant weekly functional divisions (`muscle:divisionId` -> label)
 * so ExercisePickerModal can badge & filter exercises that fill active weekly gaps.
 */
export function getDormantDivisionsMap(
  weekSessions: WorkoutSession[],
  allExercises: ExerciseDefinition[]
): Map<string, { muscle: MuscleGroup; id: string; label: string }> {
  const rows = analyzeIntraMuscularDivisions(weekSessions, allExercises);
  const map = new Map<string, { muscle: MuscleGroup; id: string; label: string }>();
  for (const row of rows) {
    for (const d of row.divisions) {
      if (d.status === 'dormant') {
        map.set(`${row.muscle}:${d.id}`, {
          muscle: row.muscle,
          id: d.id,
          label: d.label,
        });
      }
    }
  }
  return map;
}

/**
 * Checks which dormant weekly fiber division(s) adding `exercise` would immediately activate.
 */
export function getExerciseDormantMatches(
  exercise: ExerciseDefinition,
  dormantMap: Map<string, { muscle: MuscleGroup; id: string; label: string }>
): string[] {
  const divs = getExerciseFunctionalDivisions(exercise);
  const matched: string[] = [];
  for (const d of divs) {
    const hit = dormantMap.get(`${exercise.primaryMuscle}:${d.id}`);
    if (hit) matched.push(hit.label);
  }
  return matched;
}

// ==================== LIVE WORKOUT-PAGE IMPROVEMENT SCANNER ====================

export type WorkoutImprovementAction =
  | {
      type: 'add_exercise';
      exercise: ExerciseDefinition;
      sets: number;
      reason: string;
      isOneOffBonus?: boolean;
    }
  | {
      type: 'swap_slot';
      sessionExerciseId: string;
      replacement: ExerciseDefinition;
      reason: string;
    }
  | {
      type: 'open_swap_filtered';
      sessionExerciseId: string;
      exercise: ExerciseDefinition;
      filterQuery: string;
    }
  | { type: 'reorder_joints' }
  | { type: 'pair_supersets' }
  | { type: 'trim_excess_volume' };

export interface WorkoutImprovementItem {
  id: string;
  severity: 'warning' | 'upgrade';
  badge: string;
  title: string;
  detail: string;
  primaryAction: { label: string; action: WorkoutImprovementAction };
  secondaryAction?: { label: string; action: WorkoutImprovementAction };
}

/**
 * Computes current working-set load vs. age- & duration-adapted productive session caps.
 */
export function getSessionVolumeStatus(
  session: WorkoutSession,
  profile: Pick<AthleteProfile, 'ageTier' | 'targetSessionMinutes'>
): {
  exerciseCount: number;
  totalWorkingSets: number;
  setsByMuscle: Map<MuscleGroup, number>;
  budget: ReturnType<typeof getSessionVolumeBudget>;
  overloadedMuscles: { muscle: MuscleGroup; sets: number; cap: number }[];
  isOverExerciseCap: boolean;
  isOverSetCap: boolean;
  isOverBudget: boolean;
} {
  const budget = getSessionVolumeBudget(profile);
  const setsByMuscle = new Map<MuscleGroup, number>();
  let totalWorkingSets = 0;

  for (const ex of session.exercises) {
    const workingCount =
      ex.sets.filter((s) => !s.isWarmup && !s.isDownSet).length || ex.numSets;
    totalWorkingSets += workingCount;
    setsByMuscle.set(ex.muscle, (setsByMuscle.get(ex.muscle) ?? 0) + workingCount);
  }

  const overloadedMuscles: { muscle: MuscleGroup; sets: number; cap: number }[] = [];
  for (const [muscle, sets] of setsByMuscle.entries()) {
    if (sets > budget.maxSetsPerMuscle) {
      overloadedMuscles.push({ muscle, sets, cap: budget.maxSetsPerMuscle });
    }
  }

  const exerciseCount = session.exercises.length;
  const isOverExerciseCap = exerciseCount > budget.maxExercises;
  const isOverSetCap = totalWorkingSets > budget.maxTotalWorkingSets;
  const isOverBudget =
    isOverExerciseCap || isOverSetCap || overloadedMuscles.length > 0;

  return {
    exerciseCount,
    totalWorkingSets,
    setsByMuscle,
    budget,
    overloadedMuscles,
    isOverExerciseCap,
    isOverSetCap,
    isOverBudget,
  };
}

/**
 * Science-aligned Junk-Volume Trimmer:
 * Trims uncompleted excess sets (or uncompleted one-off bonus exercises first, then lowest-SFR
 * uncompleted sets down to 2 sets) to bring a bloated workout back within Pelland / Masters caps
 * with full 1-tap Undo via `preAdapterExercises`.
 */
export function trimExcessSessionVolume(
  session: WorkoutSession,
  allExercises: ExerciseDefinition[],
  profile: Pick<AthleteProfile, 'ageTier' | 'targetSessionMinutes'>
): { session: WorkoutSession; setsTrimmed: number; removedBonusCount: number } {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const budget = getSessionVolumeBudget(profile);

  let workingList = session.exercises.map((ex) => ({
    ...ex,
    sets: ex.sets.map((s) => ({ ...s })),
  }));
  let setsTrimmed = 0;
  let removedBonusCount = 0;

  const getWorkingCount = (ex: WorkoutSession['exercises'][number]) =>
    ex.sets.filter((s) => !s.isWarmup && !s.isDownSet).length;
  const getTotalWorking = () =>
    workingList.reduce((acc, ex) => acc + getWorkingCount(ex), 0);
  const getMuscleWorking = (m: MuscleGroup) =>
    workingList
      .filter((ex) => ex.muscle === m)
      .reduce((acc, ex) => acc + getWorkingCount(ex), 0);

  // 1. Remove uncompleted one-off bonus exercises while over exercise or total set cap
  for (let i = workingList.length - 1; i >= 0; i--) {
    const ex = workingList[i];
    const muscleOver = getMuscleWorking(ex.muscle) > budget.maxSetsPerMuscle;
    const totalOver =
      workingList.length > budget.maxExercises ||
      getTotalWorking() > budget.maxTotalWorkingSets;
    if (!muscleOver && !totalOver) break;
    const hasCompleted = ex.sets.some((s) => !s.isWarmup && s.completed);
    if (ex.isOneOffBonus && !hasCompleted) {
      setsTrimmed += getWorkingCount(ex);
      removedBonusCount += 1;
      workingList.splice(i, 1);
    }
  }

  // Helper to trim 1 uncompleted working set from an exercise (keeping >= minSets)
  const trimOneSetFrom = (idx: number, minSets: number): boolean => {
    const ex = workingList[idx];
    const warmups = ex.sets.filter((s) => s.isWarmup);
    const working = ex.sets.filter((s) => !s.isWarmup && !s.isDownSet);
    const downSets = ex.sets.filter((s) => !s.isWarmup && s.isDownSet);
    if (working.length <= minSets) return false;
    const revIdx = [...working].reverse().findIndex((s) => !s.completed);
    if (revIdx === -1) return false;
    const removeIdx = working.length - 1 - revIdx;
    const nextWorking = working
      .filter((_, i) => i !== removeIdx)
      .map((s, i) => ({ ...s, setNumber: i + 1 }));
    workingList[idx] = {
      ...ex,
      numSets: nextWorking.length,
      coachNote:
        'Coach Volume Guard: trimmed excess set to stay in optimal hypertrophy sweet spot.',
      sets: [...warmups, ...nextWorking, ...downSets],
    };
    setsTrimmed += 1;
    return true;
  };

  // 2. Trim over-cap muscles first (lowest SFR / later slots first, min 2 sets/lift)
  const muscles = Array.from(new Set(workingList.map((e) => e.muscle)));
  for (const m of muscles) {
    let guard = 20;
    while (getMuscleWorking(m) > budget.maxSetsPerMuscle && guard-- > 0) {
      const candidateIndices = workingList
        .map((ex, idx) => ({ ex, idx }))
        .filter(({ ex }) => ex.muscle === m && getWorkingCount(ex) > 2)
        .sort(
          (a, b) =>
            (byId.get(a.ex.exerciseId)?.sfrScore ?? 8) -
            (byId.get(b.ex.exerciseId)?.sfrScore ?? 8)
        );
      const picked = candidateIndices.find(({ idx }) => trimOneSetFrom(idx, 2));
      if (!picked) break;
    }
  }

  // 3. Trim remaining total session working sets down to budget.maxTotalWorkingSets (min 2 sets/lift)
  let totalGuard = 25;
  while (getTotalWorking() > budget.maxTotalWorkingSets && totalGuard-- > 0) {
    const candidateIndices = workingList
      .map((ex, idx) => ({ ex, idx }))
      .filter(({ ex }) => getWorkingCount(ex) > 2)
      .sort((a, b) => {
        const sfrDiff =
          (byId.get(a.ex.exerciseId)?.sfrScore ?? 8) -
          (byId.get(b.ex.exerciseId)?.sfrScore ?? 8);
        if (Math.abs(sfrDiff) > 0.01) return sfrDiff;
        return b.idx - a.idx;
      });
    const picked = candidateIndices.find(({ idx }) => trimOneSetFrom(idx, 2));
    if (!picked) break;
  }

  if (setsTrimmed === 0 && removedBonusCount === 0) {
    return { session, setsTrimmed: 0, removedBonusCount: 0 };
  }

  const snapshot =
    session.preAdapterExercises ??
    session.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s })),
    }));

  return {
    session: {
      ...session,
      preAdapterExercises: snapshot,
      preAdapterTargetRir: session.preAdapterTargetRir ?? session.targetRir,
      preAdapterStiffToday: session.preAdapterStiffToday ?? Boolean(session.stiffToday),
      gymModeLabel: 'Coach Volume Guard',
      exercises: workingList,
    },
    setsTrimmed,
    removedBonusCount,
  };
}

/**
 * Finds a zero-extra-set, zero-coverage-loss 1-for-1 SWAP among `activeSession`'s
 * uncompleted lifts that activates `divisionId` without leaving any other division dormant.
 */
export function findZeroLossSwapForDivision(
  activeSession: WorkoutSession,
  weekSessions: WorkoutSession[],
  muscle: MuscleGroup,
  divisionId: string,
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  painHistory: PainEvent[] = []
): {
  slotId: string;
  oldExerciseId: string;
  oldName: string;
  replacement: ExerciseDefinition;
} | null {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const equipSet = new Set(profile.equipment);
  const existingIds = new Set(activeSession.exercises.map((e) => e.exerciseId));

  const openSlots = activeSession.exercises.filter(
    (ex) =>
      ex.muscle === muscle && !ex.sets.some((s) => !s.isWarmup && s.completed)
  );
  if (openSlots.length === 0) return null;

  const divCandidates = allExercises
    .filter((e) => {
      if (e.primaryMuscle !== muscle || existingIds.has(e.id)) return false;
      if (!equipSet.has(e.equipment) && e.equipment !== 'bodyweight') return false;
      const safety = assessExerciseSafety(e, profile, painHistory);
      if (safety.level === 'avoid' || safety.level === 'caution') return false;
      return getExerciseFunctionalDivisions(e).some((d) => d.id === divisionId);
    })
    .sort((a, b) => b.sfrScore - a.sfrScore)
    .slice(0, 6);

  for (const slot of openSlots) {
    const origDef = byId.get(slot.exerciseId);
    if (!origDef) continue;
    for (const cand of divCandidates) {
      const impact = evaluateSwapImpact(
        origDef,
        cand,
        weekSessions,
        activeSession.id,
        slot.id,
        'session',
        allExercises,
        profile,
        painHistory
      );
      if (
        impact.lostDivisions.length === 0 &&
        impact.verdict !== 'joint_warning' &&
        impact.gainedDivisions.some((g) => g.id === divisionId)
      ) {
        return {
          slotId: slot.id,
          oldExerciseId: origDef.id,
          oldName: origDef.name,
          replacement: cand,
        };
      }
    }
  }
  return null;
}

/**
 * Scans the active workout in context of the entire week right on the Workout screen.
 * Strictly aligned with Pelland et al. (2024/2025) diminishing returns & RP/Masters volume caps:
 * - Surfaces a Junk-Volume Guard & 1-tap trim if the session is overloaded.
 * - Prefers zero-extra-set 1-for-1 SWAPS to fill missing functional divisions before ever recommending +Add.
 * - Enforces single-session exercise cap, total working-set cap, per-muscle cap, and weekly MRV cap.
 */
export function analyzeWorkoutImprovements(
  activeSession: WorkoutSession,
  weekSessions: WorkoutSession[],
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  painHistory: PainEvent[] = []
): WorkoutImprovementItem[] {
  if (
    activeSession.status === 'completed' ||
    activeSession.status === 'skipped' ||
    activeSession.isDeload ||
    activeSession.isRecoverySession
  ) {
    return [];
  }

  const items: WorkoutImprovementItem[] = [];
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const equipSet = new Set(profile.equipment);
  const existingIds = new Set(activeSession.exercises.map((e) => e.exerciseId));
  const todayMuscles = new Set(activeSession.exercises.map((e) => e.muscle));

  const volStatus = getSessionVolumeStatus(activeSession, profile);
  const { budget } = volStatus;
  const weeklyEffective = calculateWeeklyEffectiveVolume(
    weekSessions,
    allExercises,
    profile
  );
  const weeklyEffByMuscle = new Map(
    weeklyEffective.map((r) => [r.muscle, r.effectiveSets])
  );

  // Strict 4-gate science check before EVER recommending adding another exercise today
  let addSuggestionsEmitted = 0;
  const canSafelyAddSets = (muscle: MuscleGroup, setsToAdd: number): boolean => {
    if (volStatus.isOverBudget) return false;
    if (addSuggestionsEmitted >= 1) return false; // Never stack multiple +Add suggestions in one session
    if (volStatus.exerciseCount + 1 > budget.maxExercises) return false;
    if (volStatus.totalWorkingSets + setsToAdd > budget.maxTotalWorkingSets) return false;
    const curMuscleSessionSets = volStatus.setsByMuscle.get(muscle) ?? 0;
    if (curMuscleSessionSets + setsToAdd > budget.maxSetsPerMuscle) return false;
    const landmarks = getAdaptedLandmarks(muscle, profile);
    const curWeeklyEff = weeklyEffByMuscle.get(muscle) ?? 0;
    if (curWeeklyEff + setsToAdd > landmarks.mrv) return false;
    return true;
  };

  // 0. Live Junk-Volume / Session Overload Guard (Pelland et al. 2024/2025 + Masters recovery)
  if (volStatus.isOverBudget) {
    const trimPreview = trimExcessSessionVolume(activeSession, allExercises, profile);
    const hasTrimmable =
      trimPreview.setsTrimmed > 0 || trimPreview.removedBonusCount > 0;
    if (hasTrimmable) {
      const headline =
        volStatus.overloadedMuscles.length > 0
          ? `${MUSCLE_LABELS[volStatus.overloadedMuscles[0].muscle]} Over Single-Day Cap (${volStatus.overloadedMuscles[0].sets}/${budget.maxSetsPerMuscle} sets)`
          : volStatus.isOverSetCap
            ? `Session Volume Cap Reached (${volStatus.totalWorkingSets}/${budget.maxTotalWorkingSets} sets)`
            : `Too Many Exercises Today (${volStatus.exerciseCount}/${budget.maxExercises} lifts)`;
      items.push({
        id: 'junk-volume-guard',
        severity: 'warning',
        badge: 'Junk-Volume Guard',
        title: headline,
        detail: `Pelland et al. (2024/2025) shows steep diminishing returns past ~${budget.maxSetsPerMuscle} sets/muscle, ${budget.maxExercises} exercises, or ${budget.maxTotalWorkingSets} total sets in one session for your recovery tier. Trim excess uncompleted sets to protect stimulus-to-fatigue.`,
        primaryAction: {
          label: `Trim ${trimPreview.setsTrimmed} Excess Set${trimPreview.setsTrimmed === 1 ? '' : 's'} to Cap`,
          action: { type: 'trim_excess_volume' },
        },
      });
    }
  }

  const pickBestSafeForDivision = (
    muscle: MuscleGroup,
    divisionId: string
  ): ExerciseDefinition | null => {
    const scored = allExercises
      .filter((e) => {
        if (e.primaryMuscle !== muscle || existingIds.has(e.id)) return false;
        const divs = getExerciseFunctionalDivisions(e);
        return divs.some((d) => d.id === divisionId);
      })
      .map((ex) => {
        const safety = assessExerciseSafety(ex, profile, painHistory);
        const anthro = assessAnthropometryFit(ex, profile.anthropometry);
        const score =
          ex.sfrScore * 5 +
          anthro.delta * 4 +
          (equipSet.has(ex.equipment) ? 35 : ex.equipment === 'bodyweight' ? 10 : -45) +
          (safety.level === 'safe' ? 30 : safety.level === 'modify' ? 12 : -70);
        return { ex, safety, score };
      })
      .filter((c) => c.safety.level !== 'avoid')
      .sort((a, b) => b.score - a.score);
    return scored[0]?.ex ?? null;
  };

  // 1. Swap-First Dormant Functional Fiber Divisions (max 1 card per muscle!)
  const divisions = analyzeIntraMuscularDivisions(weekSessions, allExercises);
  for (const row of divisions) {
    if (!todayMuscles.has(row.muscle)) continue;
    const dormantDivs = row.divisions.filter((d) => d.status === 'dormant');
    if (dormantDivs.length === 0) continue;

    // Only emit at most ONE coverage card per muscle so we never spam 2+ adds for the same muscle
    let emittedForMuscle = false;
    for (const div of dormantDivs) {
      if (emittedForMuscle) break;

      // Priority A: Zero-extra-set, zero-loss 1-for-1 Swap (best hypertrophy science — zero junk volume!)
      const zeroLossSwap = findZeroLossSwapForDivision(
        activeSession,
        weekSessions,
        row.muscle,
        div.id,
        allExercises,
        profile,
        painHistory
      );
      if (zeroLossSwap) {
        const canAlsoAdd = canSafelyAddSets(row.muscle, 2);
        const bestAdd = canAlsoAdd ? pickBestSafeForDivision(row.muscle, div.id) : null;
        if (bestAdd && canAlsoAdd) {
          addSuggestionsEmitted += 1;
        }
        items.push({
          id: `gap-${row.muscle}-${div.id}`,
          severity: 'warning',
          badge: `${row.muscleLabel} Gap • Swap First`,
          title: `${div.label} has 0 sets this week`,
          detail: `Swap ${zeroLossSwap.oldName} → ${zeroLossSwap.replacement.name} to activate ${div.label} with zero extra sets or junk volume.`,
          primaryAction: {
            label: `Swap → ${zeroLossSwap.replacement.name} (0 extra sets)`,
            action: {
              type: 'swap_slot',
              sessionExerciseId: zeroLossSwap.slotId,
              replacement: zeroLossSwap.replacement,
              reason: `Swap-First Coach: activates ${div.label} without adding session fatigue.`,
            },
          },
          secondaryAction:
            bestAdd && canAlsoAdd
              ? {
                  label: `+ Add Bonus (2 sets)`,
                  action: {
                    type: 'add_exercise',
                    exercise: bestAdd,
                    sets: 2,
                    isOneOffBonus: true,
                    reason: `Today Bonus: covers missing ${div.label} fiber division.`,
                  },
                }
              : undefined,
        });
        emittedForMuscle = true;
        continue;
      }

      // Priority B: Safe 2-set Today Bonus Add ONLY when ALL 4 volume/MRV caps pass
      const swappableSlot = activeSession.exercises.find(
        (ex) =>
          ex.muscle === row.muscle &&
          !ex.sets.some((s) => !s.isWarmup && s.completed)
      );
      const swappableDef = swappableSlot ? byId.get(swappableSlot.exerciseId) : undefined;
      const bestAdd = pickBestSafeForDivision(row.muscle, div.id);

      if (bestAdd && canSafelyAddSets(row.muscle, 2)) {
        addSuggestionsEmitted += 1;
        items.push({
          id: `gap-${row.muscle}-${div.id}`,
          severity: 'warning',
          badge: `${row.muscleLabel} Gap • Today Bonus`,
          title: `${div.label} has 0 sets this week`,
          detail: `Session has volume headroom (${volStatus.totalWorkingSets}/${budget.maxTotalWorkingSets} sets). Add 2 bonus sets of ${bestAdd.name} (today only — won't bloat next week) or swap a lift.`,
          primaryAction: {
            label: `+ Add ${bestAdd.name} (2 sets · Today Only)`,
            action: {
              type: 'add_exercise',
              exercise: bestAdd,
              sets: 2,
              isOneOffBonus: true,
              reason: `Today Bonus: covers missing ${div.label} fiber division.`,
            },
          },
          secondaryAction:
            swappableSlot && swappableDef
              ? {
                  label: `Swap ${row.muscleLabel} Lift`,
                  action: {
                    type: 'open_swap_filtered',
                    sessionExerciseId: swappableSlot.id,
                    exercise: swappableDef,
                    filterQuery: div.filterQuery,
                  },
                }
              : undefined,
        });
        emittedForMuscle = true;
      } else if (swappableSlot && swappableDef) {
        // Session or muscle is already at productive volume cap -> Swap ONLY (never encourage junk volume!)
        const curMuscleSets = volStatus.setsByMuscle.get(row.muscle) ?? 0;
        const landmarks = getAdaptedLandmarks(row.muscle, profile);
        const curWeeklyEff = weeklyEffByMuscle.get(row.muscle) ?? 0;
        const capReason =
          curMuscleSets + 2 > budget.maxSetsPerMuscle
            ? `${row.muscleLabel} already has ${curMuscleSets}/${budget.maxSetsPerMuscle} sets today`
            : curWeeklyEff + 2 > landmarks.mrv
              ? `${row.muscleLabel} is near weekly MRV (${curWeeklyEff}/${landmarks.mrv} eff. sets)`
              : volStatus.exerciseCount + 1 > budget.maxExercises
                ? `Today is at your ${budget.maxExercises}-exercise session cap`
                : volStatus.totalWorkingSets + 2 > budget.maxTotalWorkingSets ||
                    volStatus.isOverBudget
                  ? `Today is near your optimal session cap (${volStatus.totalWorkingSets}/${budget.maxTotalWorkingSets} sets)`
                  : `Coach limits bonus adds to 1 per workout to prevent fatigue creep`;
        items.push({
          id: `gap-${row.muscle}-${div.id}`,
          severity: 'upgrade',
          badge: `${row.muscleLabel} Cap Protected`,
          title: `${div.label} at 0 sets — Swap Instead of Adding`,
          detail: `${capReason}. Swap an open ${row.muscleLabel.toLowerCase()} lift instead of adding more exercises.`,
          primaryAction: {
            label: `Browse ${div.label} Swaps`,
            action: {
              type: 'open_swap_filtered',
              sessionExerciseId: swappableSlot.id,
              exercise: swappableDef,
              filterQuery: div.filterQuery,
            },
          },
        });
        emittedForMuscle = true;
      }
    }
  }

  // 2. Joint-Warming Exercise Order Optimization
  const reorderHint = needsJointWarmingReorder(activeSession, allExercises, profile);
  if (reorderHint.recommended) {
    items.push({
      id: 'reorder-joints',
      severity: 'upgrade',
      badge: 'Joint Pre-Warm',
      title: 'Warm Flagged Joints Before Compounds',
      detail: reorderHint.summary,
      primaryAction: {
        label: 'Reorder Today’s Lifts',
        action: { type: 'reorder_joints' },
      },
    });
  }

  // 3. Joint-Caution / Avoid Lift Upgrade on Today's Uncompleted Lifts
  for (const slot of activeSession.exercises) {
    if (slot.sets.some((s) => !s.isWarmup && s.completed)) continue;
    const def = byId.get(slot.exerciseId);
    if (!def) continue;
    const safety = assessExerciseSafety(def, profile, painHistory);
    if (safety.level === 'avoid' || safety.level === 'caution') {
      const topSwap = recommendJointFriendlySwaps(
        def,
        allExercises,
        profile,
        safety.affectedJoints[0],
        1,
        painHistory
      )[0];
      if (topSwap) {
        items.push({
          id: `safety-upgrade-${slot.id}`,
          severity: 'warning',
          badge: 'Joint Safety Upgrade',
          title: `Swap ${def.name} → ${topSwap.exercise.name}`,
          detail: `${safety.reasons[0] ?? 'Flagged for your joint profile.'} ${topSwap.rationale}.`,
          primaryAction: {
            label: `Swap to ${topSwap.exercise.name}`,
            action: {
              type: 'swap_slot',
              sessionExerciseId: slot.id,
              replacement: topSwap.exercise,
              reason: `Workout Coach Joint Upgrade: ${topSwap.rationale}`,
            },
          },
        });
        break;
      }
    }
  }

  // 4. Structural Balance Quick-Fix (ONLY if session & muscle volume caps have headroom!)
  const balance = analyzeStructuralBalance(weekSessions, allExercises);
  const isUpperDay =
    todayMuscles.has('chest') ||
    todayMuscles.has('front_delts') ||
    todayMuscles.has('back_upper');
  const isLowerDay = todayMuscles.has('quads') || todayMuscles.has('hamstrings');

  if (
    balance.pushPullStatus === 'push_heavy' &&
    isUpperDay &&
    canSafelyAddSets('rear_delts', 2)
  ) {
    const facePull =
      allExercises.find(
        (e) =>
          (e.id === 'cable_face_pull' ||
            e.id === 'rear_delt_pec_deck' ||
            e.id === 'band_pull_apart') &&
          !existingIds.has(e.id) &&
          equipSet.has(e.equipment)
      ) ??
      allExercises.find(
        (e) =>
          e.primaryMuscle === 'rear_delts' &&
          !existingIds.has(e.id) &&
          equipSet.has(e.equipment)
      );
    if (facePull) {
      addSuggestionsEmitted += 1;
      items.push({
        id: 'balance-push-pull',
        severity: 'upgrade',
        badge: 'Posture Balance',
        title: `Pull:Push Ratio is ${balance.pullToPushRatio}:1 (Aim ≥ 1.2:1)`,
        detail: `Add 2 quick bonus sets of ${facePull.name} today (today only) to protect older rotator cuffs without overloading the week.`,
        primaryAction: {
          label: `+ Add ${facePull.name} (2 sets · Today Only)`,
          action: {
            type: 'add_exercise',
            exercise: facePull,
            sets: 2,
            isOneOffBonus: true,
            reason: 'Today Bonus: restores ≥ 1.2:1 Pull:Push shoulder balance.',
          },
        },
      });
    }
  } else if (
    balance.legBalanceStatus === 'quad_dominant' &&
    isLowerDay &&
    canSafelyAddSets('hamstrings', 2)
  ) {
    const hamCurl = allExercises.find(
      (e) =>
        e.primaryMuscle === 'hamstrings' &&
        !existingIds.has(e.id) &&
        equipSet.has(e.equipment) &&
        assessExerciseSafety(e, profile, painHistory).level !== 'avoid'
    );
    if (hamCurl) {
      addSuggestionsEmitted += 1;
      items.push({
        id: 'balance-legs',
        severity: 'upgrade',
        badge: 'Knee Balance',
        title: `Posterior:Quad Ratio is ${balance.posteriorToQuadRatio}:1 (Aim ≥ 0.85:1)`,
        detail: `Add 2 bonus sets of ${hamCurl.name} today to cushion knee tracking and posterior-chain balance.`,
        primaryAction: {
          label: `+ Add ${hamCurl.name} (2 sets · Today Only)`,
          action: {
            type: 'add_exercise',
            exercise: hamCurl,
            sets: 2,
            isOneOffBonus: true,
            reason: 'Today Bonus: restores ≥ 0.85:1 Posterior:Quad balance.',
          },
        },
      });
    }
  }

  // 5. Smart Time-Saving Antagonist Superset Suggestion
  const unpairedOpen = activeSession.exercises.filter(
    (ex) => !ex.supersetGroup && ex.sets.some((s) => !s.isWarmup && !s.completed)
  );
  if (unpairedOpen.length >= 4) {
    let pairFound: [string, string] | null = null;
    for (let i = 0; i < unpairedOpen.length - 1 && !pairFound; i++) {
      const defA = byId.get(unpairedOpen[i].exerciseId);
      if (!defA) continue;
      for (let j = i + 1; j < unpairedOpen.length; j++) {
        const defB = byId.get(unpairedOpen[j].exerciseId);
        if (defB && areExercisesAntagonistSafe(defA, defB).goodPair) {
          pairFound = [defA.name, defB.name];
          break;
        }
      }
    }
    if (pairFound) {
      items.push({
        id: 'pair-supersets',
        severity: 'upgrade',
        badge: 'Save ~10 Min',
        title: 'Antagonist Superset Opportunity',
        detail: `Pair non-competing lifts like ${pairFound[0]} + ${pairFound[1]} to cut gym time ~25% with zero hypertrophy loss.`,
        primaryAction: {
          label: 'Auto-Pair Supersets',
          action: { type: 'pair_supersets' },
        },
      });
    }
  }

  // Sort warnings ahead of upgrades and cap to top 3 crisp cards (zero decision fatigue!)
  return items
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'warning' ? -1 : 1))
    .slice(0, 3);
}

/**
 * Pairs compatible unpaired open lifts in a session into adjacent antagonist supersets
 * (A, B, C...) without trimming any sets, preserving 1-tap Undo via `preAdapterExercises`.
 */
export function autoPairAntagonistSupersets(
  session: WorkoutSession,
  allExercises: ExerciseDefinition[]
): { session: WorkoutSession; pairsCreated: number } {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const usedLetters = new Set(
    session.exercises
      .map((e) => e.supersetGroup)
      .filter((g): g is string => typeof g === 'string' && g.length > 0)
  );
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const nextLetter = (): string => {
    for (const ch of alphabet) {
      if (!usedLetters.has(ch)) {
        usedLetters.add(ch);
        return ch;
      }
    }
    const fb = `S${usedLetters.size + 1}`;
    usedLetters.add(fb);
    return fb;
  };

  const ordered = session.exercises.map((ex) => ({
    ...ex,
    sets: ex.sets.map((s) => ({ ...s })),
  }));
  const hasOpen = (ex: WorkoutSession['exercises'][number]) =>
    ex.sets.some((s) => !s.isWarmup && !s.isDownSet && !s.completed);

  let pairsCreated = 0;
  for (let i = 0; i < ordered.length - 1; i++) {
    const cur = ordered[i];
    if (cur.supersetGroup || !hasOpen(cur)) continue;
    const defA = byId.get(cur.exerciseId);
    if (!defA) continue;

    let partnerIdx = -1;
    for (let j = i + 1; j < ordered.length; j++) {
      const cand = ordered[j];
      if (cand.supersetGroup || !hasOpen(cand)) continue;
      const defB = byId.get(cand.exerciseId);
      if (defB && areExercisesAntagonistSafe(defA, defB).goodPair) {
        partnerIdx = j;
        break;
      }
    }

    if (partnerIdx !== -1) {
      const grp = nextLetter();
      const [partner] = ordered.splice(partnerIdx, 1);
      ordered[i] = { ...ordered[i], supersetGroup: grp };
      ordered.splice(i + 1, 0, { ...partner, supersetGroup: grp });
      pairsCreated += 1;
      i += 1;
    }
  }

  if (pairsCreated === 0) {
    return { session, pairsCreated: 0 };
  }

  const snapshot =
    session.preAdapterExercises ??
    session.exercises.map((ex) => ({
      ...ex,
      sets: ex.sets.map((s) => ({ ...s })),
    }));

  return {
    session: {
      ...session,
      preAdapterExercises: snapshot,
      preAdapterTargetRir: session.preAdapterTargetRir ?? session.targetRir,
      preAdapterStiffToday: session.preAdapterStiffToday ?? Boolean(session.stiffToday),
      gymModeLabel: session.gymModeLabel ?? 'Coach Supersets',
      exercises: ordered,
    },
    pairsCreated,
  };
}
