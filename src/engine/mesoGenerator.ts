import {
  AthleteProfile,
  ExerciseDefinition,
  JointRegion,
  Mesocycle,
  MesoPhaseType,
  MesoTemplate,
  MuscleGroup,
  MusclePriority,
  PainEvent,
  SessionExercise,
  SetLog,
  WorkoutSession,
} from '../types/models';
import {
  getLocalIsoDate,
  getSeedWeightFromHistory,
  isoTimestampToLocalDate,
} from './analytics';
import { buildDeloadSession } from './deload';
import { assessExerciseSafety, recommendJointFriendlySwaps } from './injuryAdvisor';
import { getMaxSessionSetsPerMuscle, getMaxSetsPerExercise } from './landmarks';
import {
  calculateNextExercisePrescription,
  generateWarmupSets,
  getEffectiveExerciseIncrement,
  NextExercisePrescription,
  roundToIncrement,
} from './progression';
import { getAgeAdjustedRepRange, getWeekTargetRir, isDeloadWeek } from './rirAndMeso';
import { addLocalDays, assignScheduledDatesToWeek } from './scheduleCoach';

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export interface CreateMesoOptions {
  name?: string;
  totalWeeks?: number;
  musclePriorities?: Partial<Record<MuscleGroup, MusclePriority>>;
  phaseType?: MesoPhaseType;
}

/**
 * Generates a brand-new Mesocycle (Week 1 sessions) from a template, automatically
 * adapting rep ranges for age tier and auto-swapping any 'avoid' or unavailable-equipment
 * exercises to the highest-SFR joint-friendly alternative.
 */
export function createMesocycleFromTemplate(
  template: MesoTemplate,
  options: CreateMesoOptions,
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  painHistory: PainEvent[] = [],
  existingMesocycles: Mesocycle[] = []
): Mesocycle {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const totalWeeks = Math.max(4, Math.min(8, options.totalWeeks ?? template.recommendedWeeks));
  const mesoId = makeId('meso');
  const week1Rir = getWeekTargetRir(1, totalWeeks, profile);
  const priorities = { ...template.defaultPriorities, ...(options.musclePriorities ?? {}) };

  const sessions: WorkoutSession[] = template.days.map((day, dayIndex) => {
    const exercises: SessionExercise[] = [];

    for (const slot of day.slots) {
      const originalDef = byId.get(slot.exerciseId);
      if (!originalDef) continue;

      let chosenDef = originalDef;
      let swappedFromId: string | undefined;
      let swapReason: string | undefined;

      const originalSafety = assessExerciseSafety(originalDef, profile, painHistory);
      const hasEquipment = profile.equipment.includes(originalDef.equipment);

      if (originalSafety.level === 'avoid' || !hasEquipment) {
        const swaps = recommendJointFriendlySwaps(
          originalDef,
          allExercises,
          profile,
          originalSafety.affectedJoints[0],
          1,
          painHistory
        );
        if (swaps[0]) {
          chosenDef = swaps[0].exercise;
          swappedFromId = originalDef.id;
          swapReason = !hasEquipment
            ? `Auto-swapped for equipment (${originalDef.name} → ${chosenDef.name}).`
            : `Joint guard auto-swapped ${originalDef.name} → ${chosenDef.name} (${swaps[0].rationale}).`;
        }
      }

      const chosenSafety = assessExerciseSafety(chosenDef, profile, painHistory);
      const baseRange = slot.repRange ?? chosenDef.defaultRepRange;
      const adjRange = getAgeAdjustedRepRange(baseRange, profile.ageTier, chosenSafety.level);
      const increment = getEffectiveExerciseIncrement(chosenDef, profile);

      const historicalSeed = getSeedWeightFromHistory(
        chosenDef.id,
        existingMesocycles,
        increment,
        0.9
      );
      const seedWeight = historicalSeed?.weight ?? 0;

      const sets: SetLog[] = Array.from({ length: slot.sets }, (_, idx) => ({
        id: makeId('set'),
        setNumber: idx + 1,
        side: chosenDef.unilateral ? 'both' : 'both',
        targetWeight: seedWeight,
        targetRepsMin: adjRange.min,
        targetRepsMax: adjRange.max,
        targetRir: week1Rir,
        weight: seedWeight > 0 ? seedWeight : null,
        reps: null,
        rir: null,
        painScore: 0,
        completed: false,
      }));

      exercises.push({
        id: makeId('ex'),
        exerciseId: chosenDef.id,
        muscle: chosenDef.primaryMuscle,
        progressionType: slot.progressionType,
        targetMinReps: adjRange.min,
        targetMaxReps: adjRange.max,
        increment,
        startNumSets: slot.sets,
        numSets: slot.sets,
        lastWeight: seedWeight > 0 ? seedWeight : null,
        weightIncreasedThisWeek: false,
        sets,
        swappedFromId,
        swapReason,
        supersetGroup: slot.supersetGroup,
        eccentricOverride: chosenSafety.level !== 'safe' ? chosenSafety.tempoCue : undefined,
        coachNote:
          swapReason ??
          (historicalSeed
            ? `Auto-seeded at 90% of your prior log (${historicalSeed.sourceLabel}) for Week 1 @ ${week1Rir} RIR.`
            : chosenSafety.reasons[0] ||
              `Week 1 baseline: find comfortable weight for ${adjRange.min}-${adjRange.max} reps @ ${week1Rir} RIR.`),
      });
    }

    return {
      id: makeId('sess'),
      mesoId,
      weekNumber: 1,
      dayIndex,
      dayName: day.dayName,
      isDeload: false,
      isRecoverySession: false,
      targetRir: week1Rir,
      status: 'planned',
      exercises,
      feedback: {},
    };
  });

  const scheduledSessions = assignScheduledDatesToWeek(
    sessions,
    profile.trainingWeekdays,
    getLocalIsoDate(),
    true
  );

  return {
    id: mesoId,
    name: options.name?.trim() || template.name,
    templateId: template.id,
    totalWeeks,
    currentWeek: 1,
    createdAt: new Date().toISOString(),
    status: 'active',
    phaseType: options.phaseType ?? template.phaseType ?? 'accumulation',
    musclePriorities: priorities,
    sessions: scheduledSessions,
  };
}

/**
 * Generates the next week of sessions (accumulation or scheduled deload)
 * from the current week's completed workouts and feedback ratings.
 */
export function advanceToNextWeek(
  meso: Mesocycle,
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  forceDeload = false
): Mesocycle {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const nextWeek = forceDeload ? meso.totalWeeks : Math.min(meso.totalWeeks, meso.currentWeek + 1);
  // Prevent duplicating an already-generated Deload week
  if (
    meso.currentWeek >= meso.totalWeeks ||
    (forceDeload &&
      meso.sessions.some((s) => s.weekNumber === meso.totalWeeks && s.isDeload))
  ) {
    return meso;
  }
  const deload = forceDeload || isDeloadWeek(nextWeek, meso.totalWeeks);
  const nextTargetRir = getWeekTargetRir(nextWeek, meso.totalWeeks, profile);

  // Grab the latest session per canonical dayIndex from the current week (or latest prior week),
  // preferring non-skipped / rescheduled sessions over skipped placeholders of the same week.
  const latestByDay = new Map<number, WorkoutSession>();
  for (const sess of meso.sessions) {
    if (sess.weekNumber <= meso.currentWeek) {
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
  }

  // If a session used a temporary adapter (Today-Only Gym Mode, Express, Recovery, or Compressed Week),
  // restore its original exercise lineup & base set counts so temporary changes never leak into next week.
  // Also strip same-day `isOneOffBonus` quick-add exercises so they never permanently bloat Week 2+.
  const stripOneOffBonuses = (list: SessionExercise[]): SessionExercise[] => {
    const core = list.filter((ex) => !ex.isOneOffBonus);
    return core.length > 0 ? core : list;
  };

  const refSessions = Array.from(latestByDay.entries())
    .sort(([dayA], [dayB]) => dayA - dayB)
    .map(([canonicalDay, sess]) => {
      const normalizedBase: WorkoutSession = {
        ...sess,
        dayIndex: canonicalDay,
        dayName: sess.dayName.replace(/^Rescheduled:\s*/i, ''),
        rescheduledFromDayIndex: undefined,
      };
      if (!sess.preAdapterExercises || sess.preAdapterExercises.length === 0) {
        return {
          ...normalizedBase,
          exercises: stripOneOffBonuses(normalizedBase.exercises),
        };
      }
      const completedByExId = new Map<string, SetLog[]>();
      if (!sess.isRecoverySession) {
        for (const ex of sess.exercises) {
          const done = ex.sets.filter((s) => !s.isWarmup && !s.isDownSet && s.completed);
          if (done.length > 0) {
            completedByExId.set(ex.exerciseId, done);
          }
        }
      }
      const restoredExercises: SessionExercise[] = stripOneOffBonuses(
        sess.preAdapterExercises
      ).map((origEx) => {
        const logged = completedByExId.get(origEx.exerciseId);
        if (!logged || logged.length === 0) return origEx;
        return {
          ...origEx,
          sets: origEx.sets.map((s) => {
            if (s.isWarmup) return s;
            const match = logged.find((l) => l.setNumber === s.setNumber);
            return match ? { ...s, ...match } : s;
          }),
        };
      });
      return {
        ...normalizedBase,
        exercises: restoredExercises,
        isRecoverySession: false,
        isExpressSession: false,
        expressMinutes: undefined,
        gymModeLabel: undefined,
        preAdapterExercises: undefined,
        preAdapterTargetRir: undefined,
        preAdapterStiffToday: undefined,
      };
    });

  const todayIso = getLocalIsoDate();
  const latestCurDate = meso.sessions
    .filter((s) => s.weekNumber === meso.currentWeek)
    .reduce<string | null>((latest, s) => {
      const candidate =
        s.status === 'completed'
          ? isoTimestampToLocalDate(s.completedAt ?? s.startedAt) || s.scheduledDate || null
          : s.scheduledDate || null;
      if (!candidate) return latest;
      return !latest || candidate > latest ? candidate : latest;
    }, null);
  const afterLatest = latestCurDate ? addLocalDays(latestCurDate, 1) : todayIso;
  const nextWeekAnchor = afterLatest > todayIso ? afterLatest : todayIso;

  if (deload) {
    const deloadSessions = assignScheduledDatesToWeek(
      refSessions.map((refSession) =>
        buildDeloadSession(refSession, profile, meso, allExercises)
      ),
      profile.trainingWeekdays,
      nextWeekAnchor,
      true
    );
    return {
      ...meso,
      currentWeek: nextWeek,
      sessions: [...meso.sessions, ...deloadSessions],
    };
  }

  const maxSessionSets = getMaxSessionSetsPerMuscle(profile);
  const maxPerEx = getMaxSetsPerExercise(profile);

  interface DraftSlot {
    sessionIdx: number;
    exIdx: number;
    prevEx: SessionExercise;
    def: ExerciseDefinition | undefined;
    prescription: NextExercisePrescription;
    safetyScore: number;
  }

  // Feedback across the week determines weekly sets budget; preserve conservative cuts if any
  // session flagged pain (>=4/10) or severe fatigue (v4Rating <= -2) so a later pain-free session
  // cannot silently overwrite an injury volume reduction.
  const muscleBudget = new Map<MuscleGroup, number>();
  const muscleProtected = new Set<MuscleGroup>();
  for (const sess of refSessions) {
    if (sess.status === 'skipped') continue;
    for (const [muscleKey, fb] of Object.entries(sess.feedback)) {
      if (!fb) continue;
      const muscle = muscleKey as MuscleGroup;
      const isProtective = fb.jointPainMax >= 4 || fb.v4Rating <= -2 || fb.setsModifier < 0;
      if (isProtective) {
        muscleProtected.add(muscle);
        const prev = muscleBudget.get(muscle);
        muscleBudget.set(
          muscle,
          prev === undefined ? fb.setsModifier : Math.min(prev, fb.setsModifier)
        );
      } else if (!muscleProtected.has(muscle)) {
        muscleBudget.set(muscle, fb.setsModifier);
      }
    }
  }

  // First pass: calculate baseline weight/rep progressions & pain guardrails without multiplying weekly setsModifier
  const draftsBySession: DraftSlot[][] = refSessions.map((refSession, sessionIdx) => {
    const skippedSession = refSession.status === 'skipped';
    return refSession.exercises.map((prevEx, exIdx) => {
      const def = byId.get(prevEx.exerciseId);
      const fb = refSession.feedback[prevEx.muscle];
      const neutralFb = fb ? { ...fb, setsModifier: 0 } : undefined;
      const prescription = calculateNextExercisePrescription(
        prevEx,
        neutralFb,
        nextTargetRir,
        profile,
        def
      );
      if (skippedSession) {
        prescription.coachNote =
          'Skipped last week — holding weight & volume steady so joints re-acclimate cleanly.';
      }

      // Active Joint Flare-Up 2-Week Return-to-Load Ramp (75% -> 90% -> 100%)
      if (def) {
        const loadedRampingJoints = (Object.keys(def.jointStress) as JointRegion[]).filter(
          (j) =>
            (def.jointStress[j] ?? 0) >= 1 &&
            (profile.joints[j]?.returnRampWeeksRemaining ?? 0) > 0
        );
        if (loadedRampingJoints.length > 0) {
          const maxRampRem = Math.max(
            ...loadedRampingJoints.map((j) => profile.joints[j]?.returnRampWeeksRemaining ?? 0)
          );
          const completedWorking = prevEx.sets.filter((s) => !s.isWarmup && !s.isDownSet && s.completed);
          const maxPain = completedWorking.reduce((m, s) => Math.max(m, s.painScore || 0), 0);
          if (
            maxRampRem >= 2 &&
            completedWorking.length > 0 &&
            maxPain <= 2 &&
            prescription.targetWeight > 0
          ) {
            const stepped = roundToIncrement(
              prescription.targetWeight * 1.15,
              prevEx.increment
            );
            prescription.targetWeight = Math.max(prescription.targetWeight, stepped);
            prescription.eccentricOverride = '3s controlled eccentric (90% return ramp)';
            prescription.coachNote =
              '90% Return-to-Load Ramp (Week 2 of flare-up recovery — smooth step back toward full load @ +1 RIR).';
          } else if (maxRampRem === 1 && completedWorking.length > 0 && maxPain <= 2) {
            prescription.coachNote +=
              ' Return-to-Load Ramp complete — cleared for normal 100% progression!';
          }
        }
      }
      const painReduction = Math.max(0, prevEx.numSets - prescription.numSets);
      if (painReduction > 0) {
        const curBudget = muscleBudget.get(prevEx.muscle) ?? 0;
        if (curBudget < 0) {
          muscleBudget.set(prevEx.muscle, Math.min(0, curBudget + painReduction));
        }
      }
      const safety = def ? assessExerciseSafety(def, profile) : undefined;
      return {
        sessionIdx,
        exIdx,
        prevEx,
        def,
        prescription,
        safetyScore: safety?.score ?? 80,
      };
    });
  });

  // Enforce per-session junk-volume cap per muscle before distributing weekly feedback budget
  for (const sessionDrafts of draftsBySession) {
    const byMuscle = new Map<MuscleGroup, DraftSlot[]>();
    for (const slot of sessionDrafts) {
      const list = byMuscle.get(slot.prevEx.muscle) ?? [];
      list.push(slot);
      byMuscle.set(slot.prevEx.muscle, list);
    }
    for (const [, slots] of byMuscle) {
      let sum = slots.reduce((acc, s) => acc + s.prescription.numSets, 0);
      if (sum > maxSessionSets) {
        const trimOrder = [...slots].sort(
          (a, b) => (a.def?.sfrScore ?? 8) - (b.def?.sfrScore ?? 8)
        );
        while (sum > maxSessionSets) {
          const target = trimOrder.find((s) => s.prescription.numSets > 1);
          if (!target) break;
          target.prescription.numSets -= 1;
          sum -= 1;
        }
      }
    }
  }

  const getSessionMuscleSets = (sessionIdx: number, muscle: MuscleGroup): number =>
    draftsBySession[sessionIdx]
      .filter((s) => s.prevEx.muscle === muscle)
      .reduce((acc, s) => acc + s.prescription.numSets, 0);

  // Second pass: distribute each muscle's weekly setsModifier budget once across the week
  const allDrafts = draftsBySession.flat();
  for (const [muscle, initialBudget] of muscleBudget.entries()) {
    let budget = initialBudget;
    const muscleSlots = allDrafts.filter((s) => s.prevEx.muscle === muscle);

    if (budget > 0) {
      let addedAny = false;
      while (budget > 0) {
        const eligible = muscleSlots
          .filter(
            (s) =>
              refSessions[s.sessionIdx]?.status !== 'skipped' &&
              !s.prescription.weightIncreasedThisWeek &&
              s.prescription.numSets < maxPerEx &&
              getSessionMuscleSets(s.sessionIdx, muscle) < maxSessionSets
          )
          .sort((a, b) => {
            const sfrDiff = (b.def?.sfrScore ?? 8) - (a.def?.sfrScore ?? 8);
            if (Math.abs(sfrDiff) > 0.01) return sfrDiff;
            return a.prescription.numSets - b.prescription.numSets;
          });

        if (eligible.length === 0) break;
        const best = eligible[0];
        best.prescription.numSets += 1;
        best.prescription.coachNote +=
          ' Added +1 set from recovery feedback (prioritized highest-SFR movement).';
        addedAny = true;
        budget -= 1;
      }

      if (!addedAny && muscleSlots.some((s) => s.prescription.weightIncreasedThisWeek)) {
        const bumped = muscleSlots.find((s) => s.prescription.weightIncreasedThisWeek);
        if (bumped) {
          bumped.prescription.coachNote +=
            ' Volume addition deferred because weight bumped this week.';
        }
      }
    } else if (budget < 0) {
      while (budget < 0) {
        const trimmable = muscleSlots
          .filter((s) => s.prescription.numSets > 1)
          .sort((a, b) => {
            const safetyDiff = a.safetyScore - b.safetyScore;
            if (safetyDiff !== 0) return safetyDiff;
            return (a.def?.sfrScore ?? 8) - (b.def?.sfrScore ?? 8);
          });

        if (trimmable.length === 0) break;
        const target = trimmable[0];
        target.prescription.numSets -= 1;
        target.prescription.coachNote +=
          ' Trimmed 1 set from workload/recovery feedback.';
        budget += 1;
      }
    }
  }

  // Third pass: materialize next week's sessions
  const newWeekSessions: WorkoutSession[] = refSessions.map((refSession, sessionIdx) => {
    const exercises: SessionExercise[] = draftsBySession[sessionIdx].map(
      ({ prevEx, def, prescription }) => {
        const warmups =
          def && prescription.targetWeight > 0
            ? generateWarmupSets(prescription.targetWeight, prevEx.increment, def, profile)
            : [];

        const workingSets: SetLog[] = Array.from(
          { length: prescription.numSets },
          (_, idx) => ({
            id: makeId('set'),
            setNumber: idx + 1,
            side: def?.unilateral ? 'both' : 'both',
            targetWeight: prescription.targetWeight,
            targetRepsMin: prescription.targetMinReps,
            targetRepsMax: prescription.targetMaxReps,
            targetRir: nextTargetRir,
            weight: prescription.targetWeight > 0 ? prescription.targetWeight : null,
            reps: null,
            rir: null,
            painScore: 0,
            completed: false,
          })
        );

        return {
          ...prevEx,
          id: makeId('ex'),
          targetMinReps: prescription.targetMinReps,
          targetMaxReps: prescription.targetMaxReps,
          numSets: prescription.numSets,
          lastWeight:
            prescription.targetWeight > 0 ? prescription.targetWeight : prevEx.lastWeight,
          weightIncreasedThisWeek: prescription.weightIncreasedThisWeek,
          sets: [...warmups, ...workingSets],
          isOneOffBonus: undefined,
          eccentricOverride: prescription.eccentricOverride,
          coachNote: prescription.coachNote,
        };
      }
    );

    return {
      id: makeId('sess'),
      mesoId: meso.id,
      weekNumber: nextWeek,
      dayIndex: refSession.dayIndex,
      dayName: refSession.dayName.replace(/\s*\(Deload\)$/, ''),
      isDeload: false,
      isRecoverySession: false,
      targetRir: nextTargetRir,
      status: 'planned',
      exercises,
      feedback: {},
    };
  });

  const scheduledNewWeek = assignScheduledDatesToWeek(
    newWeekSessions,
    profile.trainingWeekdays,
    nextWeekAnchor,
    true
  );

  return {
    ...meso,
    currentWeek: nextWeek,
    sessions: [...meso.sessions, ...scheduledNewWeek],
  };
}
