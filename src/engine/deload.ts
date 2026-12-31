import {
  AthleteProfile,
  EquipmentType,
  ExerciseDefinition,
  JointRegion,
  Mesocycle,
  MesoTemplate,
  PainEvent,
  SessionExercise,
  SetLog,
  WorkoutSession,
} from '../types/models';
import {
  areExercisesAntagonistSafe,
  getLocalIsoDate,
  getSeedWeightFromHistory,
} from './analytics';
import { getAgeAdjustedRepRange, getWeekTargetRir } from './rirAndMeso';
import { assessExerciseSafety, recommendJointFriendlySwaps } from './injuryAdvisor';
import {
  generateWarmupSets,
  getEffectiveExerciseIncrement,
  roundToIncrement,
} from './progression';
import { assignScheduledDatesToWeek } from './scheduleCoach';

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

function cloneExercises(exercises: SessionExercise[]): SessionExercise[] {
  return exercises.map((ex) => ({
    ...ex,
    sets: ex.sets.map((s) => ({ ...s })),
  }));
}

function createWorkingSetsForPrescription(
  numSets: number,
  targetWeight: number,
  minReps: number,
  maxReps: number,
  targetRir: number,
  unilateral: boolean
): SetLog[] {
  const sets: SetLog[] = [];
  for (let i = 0; i < numSets; i++) {
    sets.push({
      id: makeId('set'),
      setNumber: i + 1,
      side: unilateral ? 'both' : 'both',
      targetWeight,
      targetRepsMin: minReps,
      targetRepsMax: maxReps,
      targetRir,
      weight: targetWeight > 0 ? targetWeight : null,
      reps: null,
      rir: null,
      painScore: 0,
      completed: false,
    });
  }
  return sets;
}

/**
 * Generates a structured Deload session from the latest reference session using
 * Liftosaur v4.1 / RP deload ratios (weightRatio, repsRatio, setsRatio, dropLowPriority).
 */
export function buildDeloadSession(
  referenceSession: WorkoutSession,
  profile: AthleteProfile,
  meso: Pick<Mesocycle, 'id' | 'totalWeeks' | 'musclePriorities'>,
  allExercises: ExerciseDefinition[]
): WorkoutSession {
  const { weightRatio, repsRatio, setsRatio, dropLowPriority } = profile.deloadConfig;
  const byId = new Map(allExercises.map((e) => [e.id, e]));

  let filteredExercises = referenceSession.exercises;
  if (dropLowPriority) {
    const kept = referenceSession.exercises.filter(
      (ex) => meso.musclePriorities[ex.muscle] !== 'low'
    );
    if (kept.length >= 2) {
      filteredExercises = kept;
    }
  }

  const deloadExercises: SessionExercise[] = filteredExercises.map((ex) => {
    const def = byId.get(ex.exerciseId);
    const completedWorking = ex.sets.filter((s) => !s.isWarmup && !s.isDownSet && s.completed);
    const baseWeight =
      completedWorking[0]?.weight ??
      ex.lastWeight ??
      ex.sets.find((s) => !s.isWarmup)?.targetWeight ??
      0;

    const deloadWeight = roundToIncrement(baseWeight * weightRatio, ex.increment);
    const deloadSets = Math.max(1, Math.round(ex.numSets * setsRatio));
    const deloadMinReps = Math.max(5, Math.round(ex.targetMinReps * repsRatio));
    const deloadMaxReps = Math.max(deloadMinReps + 2, Math.round(ex.targetMaxReps * repsRatio));

    const working = createWorkingSetsForPrescription(
      deloadSets,
      deloadWeight,
      deloadMinReps,
      deloadMaxReps,
      4,
      def?.unilateral ?? false
    );

    const warmups =
      def && deloadWeight > 0
        ? generateWarmupSets(deloadWeight, ex.increment, def, {
            ...profile,
            includeWarmups: false, // Deload loads are already light
          })
        : [];

    return {
      ...ex,
      id: makeId('ex'),
      targetMinReps: deloadMinReps,
      targetMaxReps: deloadMaxReps,
      numSets: deloadSets,
      weightIncreasedThisWeek: false,
      sets: [...warmups, ...working],
      coachNote: `Deload (${Math.round(weightRatio * 100)}% load, ${Math.round(setsRatio * 100)}% sets @ 4 RIR) — focus on smooth movement & recovery.`,
    };
  });

  return {
    id: makeId('sess'),
    mesoId: meso.id,
    weekNumber: meso.totalWeeks,
    dayIndex: referenceSession.dayIndex,
    dayName: `${referenceSession.dayName} (Deload)`,
    isDeload: true,
    isRecoverySession: false,
    targetRir: 4,
    status: 'planned',
    exercises: deloadExercises,
    feedback: {},
  };
}

/**
 * Converts a session into a Liftosaur v4.1 Recovery Session on demand:
 * 50% sets, 70% working weight, 4 RIR.
 */
export function buildRecoverySession(
  session: WorkoutSession,
  allExercises: ExerciseDefinition[]
): WorkoutSession {
  const byId = new Map(allExercises.map((e) => [e.id, e]));

  const updatedExercises: SessionExercise[] = session.exercises.map((ex) => {
    const def = byId.get(ex.exerciseId);
    const baseWeight =
      ex.lastWeight ?? ex.sets.find((s) => !s.isWarmup)?.targetWeight ?? 0;
    const recoveryWeight = roundToIncrement(baseWeight * 0.7, ex.increment);
    const recoverySetsCount = Math.max(1, Math.round(ex.numSets * 0.5));
    const working = createWorkingSetsForPrescription(
      recoverySetsCount,
      recoveryWeight,
      ex.targetMinReps,
      ex.targetMaxReps,
      4,
      def?.unilateral ?? false
    );

    return {
      ...ex,
      numSets: recoverySetsCount,
      sets: working,
      coachNote: 'Recovery Session: 70% load, 50% sets, crisp technique at 4 RIR.',
    };
  });

  return {
    ...session,
    preAdapterExercises: session.preAdapterExercises ?? cloneExercises(session.exercises),
    preAdapterTargetRir: session.preAdapterTargetRir ?? session.targetRir,
    isRecoverySession: true,
    isExpressSession: false,
    gymModeLabel: undefined,
    targetRir: 4,
    status: 'in_progress',
    exercises: updatedExercises,
  };
}

/**
 * Converts an active/planned session into a "Short on Time" Express 35-Minute Workout:
 * 1. Auto-pairs compatible uncompleted lifts into non-competing Antagonist Supersets (A, B, C...).
 * 2. Trims 1 uncompleted straight set on exercises with >=3 working sets (minimum 2 sets, preserving completed sets).
 * 3. Tags the final uncompleted working set of joint-safe low/zero-axial machine, cable, band, or DB lifts
 *    as a `myo_rep` cluster finisher to preserve ~90%+ hypertrophy stimulus in ~35 minutes.
 */
export function buildExpressSession(
  session: WorkoutSession,
  allExercises: ExerciseDefinition[]
): WorkoutSession {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const usedLetters = new Set(
    session.exercises
      .map((e) => e.supersetGroup)
      .filter((g): g is string => typeof g === 'string' && g.length > 0)
  );
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const nextGroupLetter = (): string => {
    for (const ch of alphabet) {
      if (!usedLetters.has(ch)) {
        usedLetters.add(ch);
        return ch;
      }
    }
    const fallback = `S${usedLetters.size + 1}`;
    usedLetters.add(fallback);
    return fallback;
  };

  // Clone exercise list so we can reorder into adjacent antagonist superset pairs cleanly
  const ordered: SessionExercise[] = session.exercises.map((ex) => ({
    ...ex,
    sets: ex.sets.map((s) => ({ ...s })),
  }));

  const hasUncompletedWorking = (ex: SessionExercise) =>
    ex.sets.some((s) => !s.isWarmup && !s.isDownSet && !s.completed);

  for (let i = 0; i < ordered.length - 1; i++) {
    const cur = ordered[i];
    if (cur.supersetGroup || !hasUncompletedWorking(cur)) continue;
    const defA = byId.get(cur.exerciseId);
    if (!defA) continue;

    // Prefer pairing with immediate neighbor if antagonist-safe; otherwise look ahead
    let partnerIdx = -1;
    for (let j = i + 1; j < ordered.length; j++) {
      const cand = ordered[j];
      if (cand.supersetGroup || !hasUncompletedWorking(cand)) continue;
      const defB = byId.get(cand.exerciseId);
      if (defB && areExercisesAntagonistSafe(defA, defB).goodPair) {
        partnerIdx = j;
        break;
      }
    }

    if (partnerIdx !== -1) {
      const group = nextGroupLetter();
      const [partner] = ordered.splice(partnerIdx, 1);
      ordered[i] = { ...ordered[i], supersetGroup: group };
      ordered.splice(i + 1, 0, { ...partner, supersetGroup: group });
      i += 1; // Skip past the newly placed partner
    }
  }

  const expressExercises: SessionExercise[] = ordered.map((ex) => {
    const def = byId.get(ex.exerciseId);
    const warmups = ex.sets.filter((s) => s.isWarmup);
    const working = ex.sets.filter((s) => !s.isWarmup && !s.isDownSet);
    const downSets = ex.sets.filter((s) => !s.isWarmup && s.isDownSet);

    const completedWorkingCount = working.filter((s) => s.completed).length;
    let nextWorking = [...working];

    if (nextWorking.length >= 3 && nextWorking.length > Math.max(2, completedWorkingCount)) {
      // Remove the last uncompleted working set
      let removeIdx = -1;
      for (let idx = nextWorking.length - 1; idx >= 0; idx--) {
        if (!nextWorking[idx].completed) {
          removeIdx = idx;
          break;
        }
      }
      if (removeIdx !== -1) {
        nextWorking.splice(removeIdx, 1);
      }
    }

    // Renumber working sets sequentially
    nextWorking = nextWorking.map((s, idx) => ({ ...s, setNumber: idx + 1 }));

    const safeForMyo = def
      ? def.axialLoad === 'none' ||
        (def.axialLoad === 'low' &&
          (def.equipment === 'cable' ||
            def.equipment === 'machine' ||
            def.equipment === 'bands' ||
            def.equipment === 'dumbbell'))
      : false;

    let taggedMyo = false;
    if (safeForMyo) {
      for (let idx = nextWorking.length - 1; idx >= 0; idx--) {
        if (!nextWorking[idx].completed) {
          nextWorking[idx] = { ...nextWorking[idx], technique: 'myo_rep' };
          taggedMyo = true;
          break;
        }
      }
    }

    return {
      ...ex,
      numSets: Math.max(1, nextWorking.length),
      sets: [...warmups, ...nextWorking, ...downSets],
      coachNote: taggedMyo
        ? 'Express 35m Mode: paired antagonist supersets + final Myo-Rep cluster set (~90%+ stimulus in ~35 min).'
        : 'Express 35m Mode: condensed straight sets — maintain strict eccentric control.',
    };
  });

  return {
    ...session,
    preAdapterExercises: session.preAdapterExercises ?? cloneExercises(session.exercises),
    preAdapterTargetRir: session.preAdapterTargetRir ?? session.targetRir,
    isExpressSession: true,
    status: session.status === 'planned' ? 'in_progress' : session.status,
    startedAt: session.startedAt ?? new Date().toISOString(),
    exercises: expressExercises,
  };
}

/**
 * Restores a session back to its pre-adapter exercises & RIR snapshot
 * (undoing Recovery Day, Express 35m, or Today-Only Gym Mode).
 */
export function restoreOriginalSession(session: WorkoutSession): WorkoutSession {
  if (!session.preAdapterExercises) return session;
  const resetStiff = Boolean(
    session.gymModeLabel?.startsWith('Coach Re-Entry') ||
      session.gymModeLabel?.startsWith('Coach ')
  );
  return {
    ...session,
    exercises: cloneExercises(session.preAdapterExercises),
    targetRir: session.preAdapterTargetRir ?? session.targetRir,
    isRecoverySession: false,
    isExpressSession: false,
    expressMinutes: undefined,
    stiffToday:
      session.preAdapterStiffToday !== undefined
        ? session.preAdapterStiffToday
        : resetStiff
          ? false
          : session.stiffToday,
    gymModeLabel: undefined,
    preAdapterExercises: undefined,
    preAdapterTargetRir: undefined,
    preAdapterStiffToday: undefined,
  };
}

/**
 * Adapts uncompleted exercises in a single session on the fly to match an alternate
 * gym equipment preset (e.g. Home Dumbbells & Bench, Hotel/Travel) without altering
 * next week's commercial-gym plan.
 */
export function adaptSessionForEquipment(
  session: WorkoutSession,
  availableEquipment: EquipmentType[],
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  presetLabel: string,
  painHistory: PainEvent[] = [],
  allMesocycles: Mesocycle[] = []
): { session: WorkoutSession; swappedCount: number } {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const equipSet = new Set(availableEquipment);
  const tempProfile: AthleteProfile = { ...profile, equipment: availableEquipment };
  let swappedCount = 0;

  const updatedExercises = session.exercises.map((ex) => {
    const def = byId.get(ex.exerciseId);
    if (!def || equipSet.has(def.equipment)) return ex;
    const allDone = ex.sets
      .filter((s) => !s.isWarmup && !s.isDownSet)
      .every((s) => s.completed);
    if (allDone) return ex;

    const swaps = recommendJointFriendlySwaps(
      def,
      allExercises,
      tempProfile,
      undefined,
      1,
      painHistory
    );
    const chosen = swaps[0]?.exercise;
    if (!chosen || !equipSet.has(chosen.equipment)) return ex;

    swappedCount += 1;
    const safety = assessExerciseSafety(chosen, tempProfile, painHistory);
    const adjRange = getAgeAdjustedRepRange(
      chosen.defaultRepRange,
      profile.ageTier,
      safety.level
    );
    const newInc = getEffectiveExerciseIncrement(chosen, profile);
    const seed =
      allMesocycles.length > 0
        ? getSeedWeightFromHistory(chosen.id, allMesocycles, newInc, 1.0)
        : null;
    const seedWt = seed?.weight ?? 0;

    return {
      ...ex,
      exerciseId: chosen.id,
      muscle: chosen.primaryMuscle,
      targetMinReps: adjRange.min,
      targetMaxReps: adjRange.max,
      increment: newInc,
      lastWeight: seedWt > 0 ? seedWt : null,
      swappedFromId: def.id,
      swapReason: `Gym Mode (${presetLabel}): adapted from ${def.name} for today only.`,
      coachNote: seed
        ? `Gym Mode (${presetLabel}): swapped to ${chosen.name} (auto-seeded from prior ${seed.sourceLabel}).`
        : `Gym Mode (${presetLabel}): swapped from ${def.name} to ${chosen.name} for today's workout.`,
      sets: ex.sets.map((s) =>
        s.completed
          ? s
          : {
              ...s,
              targetWeight: seedWt,
              weight: seedWt > 0 ? seedWt : null,
              targetRepsMin: adjRange.min,
              targetRepsMax: adjRange.max,
              leftReps: undefined,
              rightReps: undefined,
              technique: undefined,
            }
      ),
    };
  });

  return {
    session:
      swappedCount > 0
        ? {
            ...session,
            preAdapterExercises:
              session.preAdapterExercises ?? cloneExercises(session.exercises),
            preAdapterTargetRir: session.preAdapterTargetRir ?? session.targetRir,
            gymModeLabel: presetLabel,
            exercises: updatedExercises,
          }
        : session,
    swappedCount,
  };
}

/**
 * Applies a guided Joint Flare-Up protocol across remaining uncompleted sessions in the active week:
 * - Auto-swaps any exercise now rated 'avoid' under the updated joint status.
 * - Scales remaining uncompleted exercises that load `joint` to a 75% Return-to-Load Ramp + +1 RIR buffer.
 */
export function applyJointFlareUpToWeek(
  meso: Mesocycle,
  joint: JointRegion,
  allExercises: ExerciseDefinition[],
  updatedProfile: AthleteProfile,
  painHistory: PainEvent[],
  allMesocycles: Mesocycle[] = []
): { meso: Mesocycle; swappedCount: number; rampedCount: number } {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  let swappedCount = 0;
  let rampedCount = 0;

  const sessions = meso.sessions.map((sess) => {
    if (
      sess.weekNumber !== meso.currentWeek ||
      sess.status === 'completed' ||
      sess.status === 'skipped' ||
      sess.isDeload
    ) {
      return sess;
    }

    const updatedExercises = sess.exercises.map((ex) => {
      const allDone = ex.sets
        .filter((s) => !s.isWarmup && !s.isDownSet)
        .every((s) => s.completed);
      if (allDone) return ex;

      const def = byId.get(ex.exerciseId);
      if (!def) return ex;

      const safety = assessExerciseSafety(def, updatedProfile, painHistory);
      if (safety.level === 'avoid') {
        const swaps = recommendJointFriendlySwaps(
          def,
          allExercises,
          updatedProfile,
          joint,
          1,
          painHistory
        );
        if (swaps[0]) {
          const rep = swaps[0].exercise;
          swappedCount += 1;
          const adjRange = getAgeAdjustedRepRange(
            rep.defaultRepRange,
            updatedProfile.ageTier,
            swaps[0].safety.level
          );
          const inc = getEffectiveExerciseIncrement(rep, updatedProfile);
          const seed =
            allMesocycles.length > 0
              ? getSeedWeightFromHistory(rep.id, allMesocycles, inc, 0.75)
              : null;
          const seedWt = seed?.weight ?? 0;
          return {
            ...ex,
            exerciseId: rep.id,
            muscle: rep.primaryMuscle,
            targetMinReps: adjRange.min,
            targetMaxReps: adjRange.max,
            increment: inc,
            lastWeight: seedWt > 0 ? seedWt : null,
            swappedFromId: def.id,
            swapReason: `Flare-Up Guard (${joint.replace('_', ' ')}): swapped from ${def.name}.`,
            eccentricOverride: '3s controlled eccentric (flare-up protection)',
            coachNote: seed
              ? `Flare-Up Guard: auto-swapped to ${rep.name} at 75% of prior load (${seedWt} ${updatedProfile.unit}) to offload ${joint.replace('_', ' ')}.`
              : `Flare-Up Guard: auto-swapped to ${rep.name} to offload ${joint.replace('_', ' ')}.`,
            sets: ex.sets.map((s) =>
              s.completed
                ? s
                : {
                    ...s,
                    targetWeight: seedWt,
                    weight: seedWt > 0 ? seedWt : null,
                    targetRepsMin: adjRange.min,
                    targetRepsMax: adjRange.max,
                    targetRir: Math.min(4, s.targetRir + 1),
                    leftReps: undefined,
                    rightReps: undefined,
                    technique: undefined,
                  }
            ),
          };
        }
      }

      if ((def.jointStress[joint] ?? 0) >= 1) {
        // Guard against double-ramping (0.75 * 0.75 = 56%) when wizard runs for multiple joints
        if (ex.eccentricOverride?.includes('75% flare-up return ramp')) {
          return ex;
        }
        rampedCount += 1;
        return {
          ...ex,
          eccentricOverride: '3s controlled eccentric (75% flare-up return ramp)',
          coachNote: `75% Flare-Up Return Ramp active for ${joint.replace('_', ' ')} — crisp pain-free reps @ +1 RIR.`,
          sets: ex.sets.map((s) => {
            if (s.completed || s.isWarmup) return s;
            const base = s.weight ?? s.targetWeight;
            const ramped = base > 0 ? roundToIncrement(base * 0.75, ex.increment) : 0;
            return {
              ...s,
              targetWeight: ramped,
              weight: ramped > 0 ? ramped : null,
              targetRir: Math.min(4, s.targetRir + 1),
            };
          }),
        };
      }

      return ex;
    });

    return {
      ...sess,
      exercises: updatedExercises,
    };
  });

  return {
    meso: { ...meso, sessions },
    swappedCount,
    rampedCount,
  };
}

/**
 * Generates a fresh Mesocycle seeded from a completed Mesocycle:
 * - Preserves user's chosen joint-friendly exercise swaps per dayIndex/slot.
 * - Seeds Week 1 starting weights at 87.5% of peak accumulation working weights
 *   so Week 1 naturally lands around 3 RIR.
 */
export function generateNextMesocycle(
  completedMeso: Mesocycle,
  template: MesoTemplate,
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  rotateExerciseIds: string[] = [],
  painHistory: PainEvent[] = [],
  allMesocycles: Mesocycle[] = []
): Mesocycle {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const rotateSet = new Set(rotateExerciseIds);

  // Find peak accumulation weight achieved per exerciseId
  const peakWeights = new Map<string, number>();
  for (const sess of completedMeso.sessions) {
    if (sess.isDeload || sess.isRecoverySession) continue;
    for (const ex of sess.exercises) {
      for (const set of ex.sets) {
        if (set.isWarmup || set.isDownSet || !set.completed) continue;
        if (set.weight !== null && set.weight > 0) {
          const prevPeak = peakWeights.get(ex.exerciseId) ?? 0;
          if (set.weight > prevPeak) {
            peakWeights.set(ex.exerciseId, set.weight);
          }
        }
      }
    }
  }

  // Extract latest exercise lineup per canonical dayIndex from last accumulation week
  const latestByDay = new Map<number, WorkoutSession>();
  for (const sess of completedMeso.sessions) {
    if (sess.isDeload) continue;
    if (sess.isRecoverySession && (!sess.preAdapterExercises || sess.preAdapterExercises.length === 0)) {
      continue;
    }
    const canonicalDay = sess.rescheduledFromDayIndex ?? sess.dayIndex;
    const prev = latestByDay.get(canonicalDay);
    const shouldReplace =
      !prev ||
      sess.weekNumber > prev.weekNumber ||
      (sess.weekNumber === prev.weekNumber &&
        ((prev.status === 'skipped' && sess.status !== 'skipped') ||
          (sess.rescheduledFromDayIndex !== undefined &&
            prev.rescheduledFromDayIndex === undefined &&
            sess.status !== 'skipped')));
    if (shouldReplace) {
      latestByDay.set(canonicalDay, sess);
    }
  }

  const mesoId = makeId('meso');
  const week1Rir = getWeekTargetRir(1, completedMeso.totalWeeks, profile);

  const daySessions: WorkoutSession[] = Array.from(latestByDay.entries())
    .sort(([dayA], [dayB]) => dayA - dayB)
    .map(([canonicalDay, refSess]) => {
      const rawBaseExercises =
        refSess.preAdapterExercises && refSess.preAdapterExercises.length > 0
          ? refSess.preAdapterExercises
          : refSess.exercises;
      const nonBonus = rawBaseExercises.filter((e) => !e.isOneOffBonus);
      const baseExercises = nonBonus.length > 0 ? nonBonus : rawBaseExercises;
      const exercises: SessionExercise[] = baseExercises.map((prevEx) => {
        let def = byId.get(prevEx.exerciseId);
        let swappedFromId: string | undefined;
        let swapReason: string | undefined;

        if (def) {
          const safety = assessExerciseSafety(def, profile, painHistory);
          const shouldRotate = rotateSet.has(def.id);
          if (safety.level === 'avoid' || shouldRotate) {
            const swaps = recommendJointFriendlySwaps(
              def,
              allExercises,
              profile,
              safety.affectedJoints[0],
              1,
              painHistory
            );
            if (swaps[0]) {
              swappedFromId = def.id;
              swapReason = shouldRotate
                ? `Pro Coach fresh-stimulus rotation from ${def.name}: ${swaps[0].rationale}`
                : `Auto-swapped from ${def.name}: ${swaps[0].rationale}`;
              def = swaps[0].exercise;
            }
          }
        }

        const fallbackRange = def?.defaultRepRange ?? {
          min: prevEx.targetMinReps,
          max: prevEx.targetMaxReps,
        };
        const safety = def ? assessExerciseSafety(def, profile) : undefined;
        const adjRange = getAgeAdjustedRepRange(
          fallbackRange,
          profile.ageTier,
          safety?.level ?? 'safe'
        );

        const increment = def
          ? getEffectiveExerciseIncrement(def, profile)
          : prevEx.increment;

        const peak = peakWeights.get(def?.id ?? prevEx.exerciseId) ?? 0;
        const histSeed =
          peak === 0 && allMesocycles.length > 0
            ? getSeedWeightFromHistory(
                def?.id ?? prevEx.exerciseId,
                allMesocycles,
                increment,
                0.875
              )
            : null;
        const seededWeight =
          peak > 0
            ? roundToIncrement(peak * 0.875, increment)
            : (histSeed?.weight ?? 0);

        const numSets = Math.max(2, prevEx.startNumSets);
        const warmups =
          def && seededWeight > 0
            ? generateWarmupSets(seededWeight, increment, def, profile)
            : [];
        const working = createWorkingSetsForPrescription(
          numSets,
          seededWeight,
          adjRange.min,
          adjRange.max,
          week1Rir,
          def?.unilateral ?? false
        );

        return {
          id: makeId('ex'),
          exerciseId: def?.id ?? prevEx.exerciseId,
          muscle: def?.primaryMuscle ?? prevEx.muscle,
          progressionType: prevEx.progressionType,
          targetMinReps: adjRange.min,
          targetMaxReps: adjRange.max,
          increment,
          startNumSets: numSets,
          numSets,
          lastWeight: seededWeight > 0 ? seededWeight : null,
          weightIncreasedThisWeek: false,
          sets: [...warmups, ...working],
          swappedFromId,
          swapReason,
          supersetGroup: prevEx.supersetGroup,
          coachNote:
            seededWeight > 0
              ? `New meso Week 1 seeded at 87.5% of previous peak (${seededWeight} ${profile.unit}) @ ${week1Rir} RIR.`
              : `Establish starting weight at ${week1Rir} RIR.`,
        };
      });

      return {
        id: makeId('sess'),
        mesoId,
        weekNumber: 1,
        dayIndex: canonicalDay,
        dayName: refSess.dayName
          .replace(/^Rescheduled:\s*/i, '')
          .replace(/\s*\(Deload\)$/, ''),
        isDeload: false,
        isRecoverySession: false,
        targetRir: week1Rir,
        status: 'planned',
        exercises,
        feedback: {},
      };
    });

  const blockMatch = completedMeso.name.match(/Block\s+(\d+)/i);
  const nextBlockNum = blockMatch ? Number(blockMatch[1]) + 1 : 2;
  const baseName = completedMeso.name.replace(/\s*[—-]\s*Block\s+\d+$/i, '').trim() || template.name;

  const scheduledDaySessions = assignScheduledDatesToWeek(
    daySessions,
    profile.trainingWeekdays,
    getLocalIsoDate(),
    true
  );

  return {
    id: mesoId,
    name: `${baseName} — Block ${nextBlockNum}`,
    templateId: completedMeso.templateId,
    totalWeeks: completedMeso.totalWeeks,
    currentWeek: 1,
    createdAt: new Date().toISOString(),
    status: 'active',
    musclePriorities: { ...completedMeso.musclePriorities },
    sessions: scheduledDaySessions,
  };
}
