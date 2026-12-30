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
import { analyzeStructuralBalance, areExercisesAntagonistSafe } from './analytics';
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
  | { type: 'pair_supersets' };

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
 * Scans the active workout in context of the entire week right on the Workout screen
 * so lifters immediately see regional/fiber gaps, stretch upgrades, joint-warming order,
 * structural balance fixes, and time-saving antagonist supersets with 1-tap fixes.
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

  // 1. Dormant Functional Fiber Divisions for muscles trained TODAY (catches e.g. missing Costal / Lower Pec!)
  const divisions = analyzeIntraMuscularDivisions(weekSessions, allExercises);
  for (const row of divisions) {
    if (!todayMuscles.has(row.muscle)) continue;
    const dormantDivs = row.divisions.filter((d) => d.status === 'dormant');
    for (const div of dormantDivs.slice(0, 2)) {
      const bestAdd = pickBestSafeForDivision(row.muscle, div.id);
      if (!bestAdd) continue;
      // Check if an uncompleted exercise of the same muscle today can be swapped instead
      const swappableSlot = activeSession.exercises.find(
        (ex) =>
          ex.muscle === row.muscle &&
          !ex.sets.some((s) => !s.isWarmup && s.completed)
      );
      const swappableDef = swappableSlot ? byId.get(swappableSlot.exerciseId) : undefined;
      items.push({
        id: `gap-${row.muscle}-${div.id}`,
        severity: 'warning',
        badge: `${row.muscleLabel} Gap`,
        title: `${div.label} has 0 sets this week`,
        detail: `Today trains ${row.muscleLabel}, but ${div.label} isn't hit anywhere this week. Add 2 high-SFR sets of ${bestAdd.name} or swap a ${row.muscleLabel.toLowerCase()} lift to cover it.`,
        primaryAction: {
          label: `+ Add ${bestAdd.name} (2 sets)`,
          action: {
            type: 'add_exercise',
            exercise: bestAdd,
            sets: 2,
            reason: `Workout Coach: covers missing ${div.label} fiber division.`,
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

  // 4. Structural Balance Quick-Fix (Push-Heavy Upper or Quad-Dominant Lower)
  const balance = analyzeStructuralBalance(weekSessions, allExercises);
  const isUpperDay =
    todayMuscles.has('chest') ||
    todayMuscles.has('front_delts') ||
    todayMuscles.has('back_upper');
  const isLowerDay = todayMuscles.has('quads') || todayMuscles.has('hamstrings');

  if (balance.pushPullStatus === 'push_heavy' && isUpperDay && activeSession.exercises.length < 8) {
    const facePull =
      allExercises.find(
        (e) =>
          (e.id === 'cable_face_pull' || e.id === 'rear_delt_pec_deck' || e.id === 'band_pull_apart') &&
          !existingIds.has(e.id) &&
          equipSet.has(e.equipment)
      ) ??
      allExercises.find(
        (e) => e.primaryMuscle === 'rear_delts' && !existingIds.has(e.id) && equipSet.has(e.equipment)
      );
    if (facePull) {
      items.push({
        id: 'balance-push-pull',
        severity: 'upgrade',
        badge: 'Posture Balance',
        title: `Pull:Push Ratio is ${balance.pullToPushRatio}:1 (Aim ≥ 1.2:1)`,
        detail: `Add 2 quick sets of ${facePull.name} today to protect older rotator cuffs and balance pressing volume.`,
        primaryAction: {
          label: `+ Add ${facePull.name} (2 sets)`,
          action: {
            type: 'add_exercise',
            exercise: facePull,
            sets: 2,
            reason: 'Workout Coach: restores ≥ 1.2:1 Pull:Push shoulder balance.',
          },
        },
      });
    }
  } else if (balance.legBalanceStatus === 'quad_dominant' && isLowerDay && activeSession.exercises.length < 8) {
    const hamCurl = allExercises.find(
      (e) =>
        e.primaryMuscle === 'hamstrings' &&
        !existingIds.has(e.id) &&
        equipSet.has(e.equipment) &&
        assessExerciseSafety(e, profile, painHistory).level !== 'avoid'
    );
    if (hamCurl) {
      items.push({
        id: 'balance-legs',
        severity: 'upgrade',
        badge: 'Knee Balance',
        title: `Posterior:Quad Ratio is ${balance.posteriorToQuadRatio}:1 (Aim ≥ 0.85:1)`,
        detail: `Add 2 sets of ${hamCurl.name} today to cushion knee tracking and posterior-chain strength.`,
        primaryAction: {
          label: `+ Add ${hamCurl.name} (2 sets)`,
          action: {
            type: 'add_exercise',
            exercise: hamCurl,
            sets: 2,
            reason: 'Workout Coach: restores ≥ 0.85:1 Posterior:Quad balance.',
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

  // Sort warnings ahead of upgrades and cap to top 4 crisp, gym-friendly cards
  return items
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'warning' ? -1 : 1))
    .slice(0, 4);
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
