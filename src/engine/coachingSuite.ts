import { JOINT_LABELS, MUSCLE_LABELS } from '../data/constants';
import {
  AthleteProfile,
  BodyweightEntry,
  DailyNutritionEntry,
  DailyRecoveryEntry,
  DailySorenessEntry,
  EffortDisplayMode,
  ExerciseDefinition,
  ExperienceLevel,
  JointRegion,
  LengthUnit,
  Mesocycle,
  MesoTemplate,
  MuscleGroup,
  MusclePriority,
  PainEvent,
  PhysiqueEntry,
  SessionExercise,
  TemplateDay,
  VelocityLogEntry,
  WeightUnit,
  WorkoutSession,
} from '../types/models';
import {
  analyzeBodyweightTrend,
  getExercisePRs,
  getLocalIsoDate,
  getTrainingConsistencyCalendar,
  isoTimestampToLocalDate,
  summarizeMesoProgress,
} from './analytics';
import {
  analyzeGrowthAttribution,
  analyzeIntraMuscularDivisions,
  analyzePersonalSfrCurves,
  assessAnthropometryFit,
  fitMuscleRecoveryCurves,
  forecastAutoDeload,
} from './biomechanicsLab';
import { buildExpressSession } from './deload';
import { analyzeRegionalCoverage } from './hypertrophyScience';
import { assessExerciseSafety } from './injuryAdvisor';
import {
  auditWeeklyJointLoad,
  calculatePeriodizedMacros,
  detectStaleOrPainfulExercises,
} from './proCoach';
import {
  addLocalDays,
  formatShortScheduleDate,
  type CoachExecutableAction,
} from './scheduleCoach';

// ==================== EFFORT DISPLAY HELPER (RIR / RPE) ====================

export function formatEffortLabel(
  rir: number,
  mode: EffortDisplayMode = 'rir'
): string {
  const safeRir = Math.max(0, Math.min(5, Math.round(rir)));
  const rpe = Math.max(5, Math.min(10, 10 - safeRir));
  if (mode === 'rpe') return `RPE ${rpe}`;
  if (mode === 'both') return `${safeRir} RIR / RPE ${rpe}`;
  return `${safeRir} RIR`;
}

// ==================== 1. SMART PLAN GENERATOR ====================

export interface SmartPlanOptions {
  experienceLevel: ExperienceLevel;
  daysPerWeek: 2 | 3 | 4 | 5 | 6;
  sessionMinutes: 30 | 45 | 60 | 75;
  profile: AthleteProfile;
  allExercises: ExerciseDefinition[];
  painHistory?: PainEvent[];
}

const SPLIT_BLUEPRINTS: Record<
  2 | 3 | 4 | 5 | 6,
  { name: string; days: { dayName: string; muscles: MuscleGroup[] }[] }
> = {
  2: {
    name: 'Smart 2-Day Full Body',
    days: [
      {
        dayName: 'Day 1 — Full Body A',
        muscles: ['quads', 'chest', 'back_lats', 'side_delts', 'hamstrings', 'biceps', 'abs'],
      },
      {
        dayName: 'Day 2 — Full Body B',
        muscles: ['hamstrings', 'back_upper', 'chest', 'quads', 'triceps', 'calves', 'rear_delts'],
      },
    ],
  },
  3: {
    name: 'Smart 3-Day Full Body',
    days: [
      {
        dayName: 'Day 1 — Full Body Push Focus',
        muscles: ['chest', 'quads', 'back_lats', 'side_delts', 'triceps', 'calves', 'abs'],
      },
      {
        dayName: 'Day 2 — Full Body Pull Focus',
        muscles: ['back_upper', 'hamstrings', 'chest', 'biceps', 'rear_delts', 'glutes', 'abs'],
      },
      {
        dayName: 'Day 3 — Full Body Balanced',
        muscles: ['quads', 'back_lats', 'side_delts', 'hamstrings', 'triceps', 'biceps', 'calves'],
      },
    ],
  },
  4: {
    name: 'Smart 4-Day Upper / Lower',
    days: [
      {
        dayName: 'Day 1 — Upper A (Press & Lats)',
        muscles: ['chest', 'back_lats', 'side_delts', 'back_upper', 'triceps', 'biceps', 'rear_delts'],
      },
      {
        dayName: 'Day 2 — Lower A (Quads & Hinge)',
        muscles: ['quads', 'hamstrings', 'glutes', 'calves', 'abs', 'quads', 'hamstrings'],
      },
      {
        dayName: 'Day 3 — Upper B (Incline & Rows)',
        muscles: ['back_upper', 'chest', 'back_lats', 'side_delts', 'biceps', 'triceps', 'rear_delts'],
      },
      {
        dayName: 'Day 4 — Lower B (Posterior & Quads)',
        muscles: ['hamstrings', 'quads', 'glutes', 'calves', 'abs', 'quads', 'calves'],
      },
    ],
  },
  5: {
    name: 'Smart 5-Day Upper / Lower / PPL',
    days: [
      {
        dayName: 'Day 1 — Upper Strength & Width',
        muscles: ['chest', 'back_lats', 'side_delts', 'back_upper', 'triceps', 'biceps', 'rear_delts'],
      },
      {
        dayName: 'Day 2 — Lower Quad Focus',
        muscles: ['quads', 'hamstrings', 'glutes', 'calves', 'abs', 'quads', 'calves'],
      },
      {
        dayName: 'Day 3 — Push (Chest, Delts, Tris)',
        muscles: ['chest', 'chest', 'side_delts', 'triceps', 'front_delts', 'triceps', 'abs'],
      },
      {
        dayName: 'Day 4 — Pull (Lats, Upper Back, Bis)',
        muscles: ['back_lats', 'back_upper', 'rear_delts', 'biceps', 'back_lats', 'biceps', 'abs'],
      },
      {
        dayName: 'Day 5 — Legs (Hams, Quads, Calves)',
        muscles: ['hamstrings', 'quads', 'glutes', 'calves', 'hamstrings', 'abs', 'calves'],
      },
    ],
  },
  6: {
    name: 'Smart 6-Day Push / Pull / Legs',
    days: [
      {
        dayName: 'Day 1 — Push A',
        muscles: ['chest', 'chest', 'side_delts', 'triceps', 'front_delts', 'triceps', 'abs'],
      },
      {
        dayName: 'Day 2 — Pull A',
        muscles: ['back_lats', 'back_upper', 'rear_delts', 'biceps', 'back_lats', 'biceps', 'abs'],
      },
      {
        dayName: 'Day 3 — Legs A',
        muscles: ['quads', 'hamstrings', 'glutes', 'calves', 'quads', 'abs', 'calves'],
      },
      {
        dayName: 'Day 4 — Push B',
        muscles: ['chest', 'side_delts', 'chest', 'triceps', 'side_delts', 'triceps', 'abs'],
      },
      {
        dayName: 'Day 5 — Pull B',
        muscles: ['back_upper', 'back_lats', 'rear_delts', 'biceps', 'back_upper', 'biceps', 'abs'],
      },
      {
        dayName: 'Day 6 — Legs B',
        muscles: ['hamstrings', 'quads', 'glutes', 'calves', 'hamstrings', 'abs', 'calves'],
      },
    ],
  },
};

export function generateSmartPlan({
  experienceLevel,
  daysPerWeek,
  sessionMinutes,
  profile,
  allExercises,
  painHistory = [],
}: SmartPlanOptions): MesoTemplate {
  const blueprint = SPLIT_BLUEPRINTS[daysPerWeek];
  const maxSlotsPerDay =
    sessionMinutes <= 30 ? 4 : sessionMinutes <= 45 ? 5 : sessionMinutes <= 60 ? 6 : 7;
  const baseSetsPerSlot =
    experienceLevel === 'beginner'
      ? 2
      : sessionMinutes <= 30
        ? 2
        : experienceLevel === 'advanced' && sessionMinutes >= 60
          ? 4
          : 3;

  const equipSet = new Set(profile.equipment);
  const usedAcrossWeek = new Map<MuscleGroup, Set<string>>();

  const pickBestForMuscle = (
    muscle: MuscleGroup,
    usedInDay: Set<string>
  ): ExerciseDefinition | null => {
    const used = usedAcrossWeek.get(muscle) ?? new Set<string>();
    const candidates = allExercises
      .filter((e) => e.primaryMuscle === muscle && !usedInDay.has(e.id))
      .map((ex) => {
        const safety = assessExerciseSafety(ex, profile, painHistory);
        const hasEquip = equipSet.has(ex.equipment);
        const anthro = assessAnthropometryFit(ex, profile.anthropometry);
        const freshness = used.has(ex.id) ? -12 : 8;
        const safetyScore =
          safety.level === 'safe'
            ? 20
            : safety.level === 'modify'
              ? 8
              : safety.level === 'caution'
                ? -5
                : -60;
        const equipScore = hasEquip ? 30 : ex.equipment === 'bodyweight' ? 10 : -40;
        const rank =
          ex.sfrScore * 3 + safetyScore + equipScore + anthro.delta * 4 + freshness;
        return { ex, rank };
      })
      .sort((a, b) => b.rank - a.rank);

    const best = candidates[0]?.ex ?? null;
    if (best) {
      used.add(best.id);
      usedAcrossWeek.set(muscle, used);
    }
    return best;
  };

  const days: TemplateDay[] = blueprint.days.map((d) => {
    const chosenMuscles = d.muscles.slice(0, maxSlotsPerDay);
    const usedInDay = new Set<string>();
    const slots: TemplateDay['slots'] = [];
    chosenMuscles.forEach((muscle, idx) => {
      const ex = pickBestForMuscle(muscle, usedInDay);
      if (!ex) {
        const existingSlot = slots.find((s) => s.muscle === muscle);
        if (existingSlot) {
          existingSlot.sets = Math.min(5, existingSlot.sets + 1);
        }
        return;
      }
      usedInDay.add(ex.id);
      const sets =
        idx < 2 && sessionMinutes >= 45
          ? Math.min(4, baseSetsPerSlot)
          : Math.max(2, Math.min(3, baseSetsPerSlot));
      slots.push({
        exerciseId: ex.id,
        muscle,
        sets,
        progressionType: 'double' as const,
      });
    });

    return {
      dayName: d.dayName,
      focusSummary: `${slots.length} exercises • ~${sessionMinutes} min`,
      slots,
    };
  });

  const defaultPriorities: Partial<Record<MuscleGroup, MusclePriority>> = {
    chest: 'grow',
    back_lats: 'grow',
    back_upper: 'grow',
    quads: 'grow',
    hamstrings: 'grow',
    side_delts: 'grow',
    biceps: 'maintain',
    triceps: 'maintain',
    calves: 'maintain',
  };

  return {
    id: `smart-${daysPerWeek}d-${sessionMinutes}m-${Date.now()}`,
    name: `${blueprint.name} (${sessionMinutes}m)`,
    subtitle: `${experienceLevel.charAt(0).toUpperCase() + experienceLevel.slice(1)} • ${daysPerWeek}d/wk • ~${sessionMinutes} min`,
    daysPerWeek,
    recommendedWeeks: experienceLevel === 'beginner' ? 4 : 5,
    olderLifterFriendly: true,
    description: `Auto-generated for ${experienceLevel} recovery, ${daysPerWeek} days/week, ~${sessionMinutes}-min sessions, and your exact joints & equipment.`,
    defaultPriorities,
    days,
  };
}

// ==================== 2. TIMED EXPRESS SHORTENER (20m / 30m / 45m) ====================

export function estimateSessionMinutes(
  session: WorkoutSession,
  profile: AthleteProfile
): number {
  const restSec = Math.max(45, profile.defaultRestSec || 120);
  let totalSec = 180; // 3-min warm-up/setup baseline
  for (const ex of session.exercises) {
    const warmups = ex.sets.filter((s) => s.isWarmup).length;
    const working = ex.sets.filter((s) => !s.isWarmup).length;
    const restFactor = ex.supersetGroup ? 0.62 : 1.0;
    totalSec += warmups * 55 + working * (45 + restSec * restFactor);
  }
  return Math.max(12, Math.round(totalSec / 60));
}

export function buildTimedExpressSession(
  session: WorkoutSession,
  targetMinutes: 20 | 30 | 45,
  allExercises: ExerciseDefinition[]
): WorkoutSession {
  const baseExpress = buildExpressSession(session, allExercises);
  if (targetMinutes >= 45) {
    return {
      ...baseExpress,
      expressMinutes: targetMinutes,
    };
  }

  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const maxExercises = targetMinutes <= 20 ? 4 : 5;
  const maxWorkingSets = targetMinutes <= 20 ? 2 : 2;

  // Always preserve exercises that already have completed sets; rank others by SFR & order
  const ranked = baseExpress.exercises.map((ex, idx) => {
    const hasCompleted = ex.sets.some((s) => !s.isWarmup && s.completed);
    const def = byId.get(ex.exerciseId);
    const score = (hasCompleted ? 1000 : 0) + (def?.sfrScore ?? 7) * 5 - idx * 2;
    return { ex, idx, score };
  });

  const keepIndices = new Set(
    ranked
      .sort((a, b) => b.score - a.score)
      .slice(0, maxExercises)
      .map((r) => r.idx)
  );

  const trimmedExercises: SessionExercise[] = baseExpress.exercises
    .filter((_, idx) => keepIndices.has(idx))
    .map((ex) => {
      const warmups = ex.sets.filter((s) => s.isWarmup).slice(0, 1);
      const working = ex.sets.filter((s) => !s.isWarmup && !s.isDownSet);
      const completed = working.filter((s) => s.completed);
      const uncompleted = working.filter((s) => !s.completed);
      const allowedUncompleted = Math.max(0, maxWorkingSets - completed.length);
      const keptWorking = [
        ...completed,
        ...uncompleted.slice(0, allowedUncompleted),
      ].map((s, idx) => ({ ...s, setNumber: idx + 1 }));

      return {
        ...ex,
        numSets: Math.max(1, keptWorking.length),
        coachNote: `${targetMinutes}-Min Express: antagonist supersets + ${keptWorking.length} high-stimulus sets (60–75s rest).`,
        sets: [...warmups, ...keptWorking],
      };
    });

  return {
    ...baseExpress,
    isExpressSession: true,
    expressMinutes: targetMinutes,
    exercises: trimmedExercises,
  };
}

// ==================== 3. AUTO-RESCHEDULE AFTER MISSED DAYS ====================

export function autoRescheduleWeek(
  meso: Mesocycle,
  mode: 'compress' | 'shift',
  allExercises: ExerciseDefinition[],
  targetSessionId?: string
): { meso: Mesocycle; summary: string } {
  const weekSessions = meso.sessions
    .filter((s) => s.weekNumber === meso.currentWeek)
    .sort((a, b) => a.dayIndex - b.dayIndex);

  const openSessions = weekSessions.filter(
    (s) => s.status !== 'completed' && s.status !== 'skipped'
  );
  const explicitMissed = targetSessionId
    ? weekSessions.find((s) => s.id === targetSessionId && s.status !== 'completed')
    : undefined;
  const missed = explicitMissed ?? openSessions[0];
  if (!missed) {
    return {
      meso,
      summary: 'All sessions this week are already completed or skipped.',
    };
  }

  const remaining = openSessions.filter((s) => s.id !== missed.id);
  const byId = new Map(allExercises.map((e) => [e.id, e]));

  if (mode === 'shift' || remaining.length === 0) {
    const maxDayIndex = Math.max(...weekSessions.map((s) => s.dayIndex));
    const todayIso = getLocalIsoDate();
    const latestDate = weekSessions.reduce<string | null>((latest, s) => {
      const d = s.scheduledDate ?? null;
      if (!d) return latest;
      return !latest || d > latest ? d : latest;
    }, null);
    const nextShiftedDate =
      latestDate && addLocalDays(latestDate, 1) > todayIso
        ? addLocalDays(latestDate, 1)
        : todayIso;

    const baseExercises = missed.preAdapterExercises ?? missed.exercises;
    const shiftedCopy: WorkoutSession = {
      ...missed,
      id: `${missed.id}-shifted-${Date.now()}`,
      dayIndex: maxDayIndex + 1,
      rescheduledFromDayIndex: missed.rescheduledFromDayIndex ?? missed.dayIndex,
      scheduledDate: nextShiftedDate,
      skipReason: undefined,
      autoSkippedAt: undefined,
      madeUpOnDate: undefined,
      isRecoverySession: false,
      isExpressSession: false,
      expressMinutes: undefined,
      gymModeLabel: undefined,
      preAdapterExercises: undefined,
      preAdapterTargetRir: undefined,
      preAdapterStiffToday: undefined,
      dayName: missed.dayName.startsWith('Rescheduled:')
        ? missed.dayName
        : `Rescheduled: ${missed.dayName}`,
      status: 'planned',
      startedAt: undefined,
      completedAt: undefined,
      exercises: baseExercises.map((ex) => ({
        ...ex,
        id: `${ex.id}-sh`,
        sets: ex.sets.map((s) => ({ ...s, completed: false })),
      })),
    };
    const nextSessions = meso.sessions
      .map((s) =>
        s.id === missed.id
          ? {
              ...s,
              status: 'skipped' as const,
              skipReason: 'rescheduled_shift' as const,
              sessionNote: 'Shifted to end of week — zero penalty.',
            }
          : s
      )
      .concat(shiftedCopy);

    return {
      meso: { ...meso, sessions: nextSessions },
      summary: `Shifted "${missed.dayName}" to ${formatShortScheduleDate(nextShiftedDate, todayIso)} (end of Week ${meso.currentWeek}) with zero streak or volume penalty.`,
    };
  }

  // Compress mode: distribute up to 2 highest-priority exercises from `missed` into remaining days
  const priorityRank = (m: MuscleGroup) => {
    const p = meso.musclePriorities[m] ?? 'maintain';
    return p === 'grow' ? 3 : p === 'maintain' ? 2 : 1;
  };
  const prioritized = [...missed.exercises].sort((a, b) => {
    const diff = priorityRank(b.muscle) - priorityRank(a.muscle);
    if (diff !== 0) return diff;
    return (byId.get(b.exerciseId)?.sfrScore ?? 7) - (byId.get(a.exerciseId)?.sfrScore ?? 7);
  });

  const toCarry = prioritized.slice(0, Math.min(3, remaining.length * 2));
  const mergedByTargetId = new Map<string, SessionExercise[]>();
  toCarry.forEach((ex, i) => {
    const target = remaining[i % remaining.length];
    const existingIds = new Set(target.exercises.map((e) => e.exerciseId));
    if (existingIds.has(ex.exerciseId)) return;
    const list = mergedByTargetId.get(target.id) ?? [];
    const trimmedWorking = ex.sets
      .filter((s) => !s.isWarmup && !s.isDownSet)
      .slice(0, 2)
      .map((s, idx) => ({ ...s, id: `${s.id}-mg`, setNumber: idx + 1, completed: false }));
    list.push({
      ...ex,
      id: `${ex.id}-mg-${Date.now()}-${i}`,
      numSets: Math.max(1, trimmedWorking.length),
      coachNote: `Merged from ${missed.dayName} (compressed week).`,
      sets: trimmedWorking,
    });
    mergedByTargetId.set(target.id, list);
  });

  let carriedCount = 0;
  const nextSessions = meso.sessions.map((s) => {
    if (s.id === missed.id) {
      return {
        ...s,
        status: 'skipped' as const,
        skipReason: 'rescheduled_compress' as const,
        sessionNote: 'Compressed into remaining weekly sessions.',
      };
    }
    const extras = mergedByTargetId.get(s.id);
    if (extras && extras.length > 0) {
      carriedCount += extras.length;
      return {
        ...s,
        preAdapterExercises:
          s.preAdapterExercises ??
          s.exercises.map((ex) => ({
            ...ex,
            sets: ex.sets.map((st) => ({ ...st })),
          })),
        gymModeLabel: s.gymModeLabel ?? 'Compressed Week',
        exercises: [...s.exercises, ...extras],
      };
    }
    return s;
  });

  return {
    meso: { ...meso, sessions: nextSessions },
    summary: `Compressed "${missed.dayName}": carried ${carriedCount} priority lift${carriedCount === 1 ? '' : 's'} into your remaining ${remaining.length} session${remaining.length === 1 ? '' : 's'} this week.`,
  };
}

// ==================== 4. "WHY THIS TARGET?" EXPLAINER ====================

export interface TargetExplanation {
  headline: string;
  reasons: { category: 'Load' | 'Reps' | 'Effort' | 'Leverage' | 'Joints'; detail: string }[];
}

export function explainExerciseTarget(
  ex: SessionExercise,
  def: ExerciseDefinition,
  session: WorkoutSession,
  meso: Mesocycle,
  profile: AthleteProfile,
  painHistory: PainEvent[],
  allMesocycles: Mesocycle[]
): TargetExplanation {
  const reasons: TargetExplanation['reasons'] = [];
  const workingSet = ex.sets.find((s) => !s.isWarmup) ?? ex.sets[0];
  const targetWt = workingSet?.targetWeight ?? ex.lastWeight ?? 0;
  const targetRir = session.stiffToday
    ? Math.min(4, session.targetRir + 1)
    : session.targetRir;
  const rpe = Math.max(5, Math.min(10, 10 - targetRir));
  const prs = getExercisePRs(def.id, allMesocycles);
  const safety = assessExerciseSafety(def, profile, painHistory);
  const anthro = assessAnthropometryFit(def, profile.anthropometry);

  // 1. Load reason
  if (session.isDeload) {
    reasons.push({
      category: 'Load',
      detail: `Deload load (${Math.round(profile.deloadConfig.weightRatio * 100)}% of accumulation weight) clears systemic & tendon fatigue while maintaining motor patterns.`,
    });
  } else if (session.isRecoverySession) {
    reasons.push({
      category: 'Load',
      detail: 'Recovery Day scales weight to ~70% and cuts sets in half to promote blood flow without adding fatigue.',
    });
  } else if (ex.weightIncreasedThisWeek && targetWt > 0) {
    reasons.push({
      category: 'Load',
      detail: `Bumped +${ex.increment} ${profile.unit} to ${targetWt} ${profile.unit} via double progression after hitting your rep ceiling pain-free.`,
    });
  } else if (targetWt > 0 && prs.lastSession) {
    reasons.push({
      category: 'Load',
      detail: `Holding ${targetWt} ${profile.unit} (last: ${prs.lastSession.topWeight} ${profile.unit} × ${prs.lastSession.topReps}) to consolidate reps cleanly toward ${ex.targetMaxReps} before jumping load.`,
    });
  } else {
    reasons.push({
      category: 'Load',
      detail: `Baseline Week ${meso.currentWeek} calibration: pick a controlled load that lands in ${ex.targetMinReps}–${ex.targetMaxReps} reps with ${targetRir} RIR in the tank.`,
    });
  }

  // 2. Reps reason
  const repShifted =
    ex.targetMinReps > def.defaultRepRange.min || ex.targetMaxReps > def.defaultRepRange.max;
  reasons.push({
    category: 'Reps',
    detail: repShifted
      ? `${ex.targetMinReps}–${ex.targetMaxReps} reps (shifted higher from base ${def.defaultRepRange.min}–${def.defaultRepRange.max} for age-tier & tendon shear protection).`
      : `${ex.targetMinReps}–${ex.targetMaxReps} reps matches the optimal mechanical tension zone for ${MUSCLE_LABELS[def.primaryMuscle]}.`,
  });

  // 3. Effort reason
  reasons.push({
    category: 'Effort',
    detail: `Target ${targetRir} RIR (RPE ${rpe}) — Week ${meso.currentWeek}/${meso.totalWeeks} ramp${
      session.stiffToday ? ' with +1 RIR stiffness buffer' : ''
    }${profile.jointSafeRirFloor ? ' & 1 RIR joint-safe floor' : ''}.`,
  });

  // 4. Leverage / SFR reason
  reasons.push({
    category: 'Leverage',
    detail: `SFR ${def.sfrScore}/10 • Skeletal leverage ${anthro.leverageScore}/10 — ${anthro.momentArmNote}`,
  });

  // 5. Joints reason
  if (safety.level !== 'safe') {
    reasons.push({
      category: 'Joints',
      detail: `${safety.reasons[0] ?? 'Joint guard active.'} Use ${safety.tempoCue}.`,
    });
  }

  return {
    headline: `${targetWt > 0 ? `${targetWt} ${profile.unit} • ` : ''}${ex.targetMinReps}–${ex.targetMaxReps} reps @ ${targetRir} RIR (RPE ${rpe})`,
    reasons,
  };
}

// ==================== 5. VOICE SET LOGGING PARSER ====================

export interface ParsedVoiceCommand {
  ok: boolean;
  action: 'log_set' | 'start_rest' | 'log_pain' | 'unknown';
  weight?: number | null;
  reps?: number;
  rir?: number;
  restSeconds?: number;
  painScore?: number;
  painJoint?: JointRegion;
  summary: string;
}

const JOINT_KEYWORDS: { pattern: RegExp; joint: JointRegion }[] = [
  { pattern: /\b(shoulder|delt|rotator)\b/i, joint: 'shoulder' },
  { pattern: /\b(elbow|tricep tendon|golfer|tennis)\b/i, joint: 'elbow' },
  { pattern: /\b(wrist|hand|forearm)\b/i, joint: 'wrist' },
  { pattern: /\b(lower back|back|lumbar|spine)\b/i, joint: 'lower_back' },
  { pattern: /\b(hip|glute|groin)\b/i, joint: 'hip' },
  { pattern: /\b(knee|patella)\b/i, joint: 'knee' },
  { pattern: /\b(ankle|achilles|calf)\b/i, joint: 'ankle' },
  { pattern: /\b(neck|trap)\b/i, joint: 'neck' },
];

export function parseVoiceSetCommand(
  transcript: string,
  unit: WeightUnit,
  fallbackWeight: number | null = null
): ParsedVoiceCommand {
  const raw = transcript.trim();
  if (!raw) {
    return { ok: false, action: 'unknown', summary: 'Speak or type a set like "185 for 10 at 2 RIR".' };
  }
  const lower = raw.toLowerCase();

  // 1. Rest timer command: "rest 90", "rest 2 minutes", "timer 120"
  const restMinMatch = lower.match(/\b(?:rest|timer)\s+(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes)\b/);
  if (restMinMatch) {
    const sec = Math.max(15, Math.min(600, Math.round(Number(restMinMatch[1]) * 60)));
    return {
      ok: true,
      action: 'start_rest',
      restSeconds: sec,
      summary: `Start ${sec}s rest timer`,
    };
  }
  const restSecMatch = lower.match(/\b(?:rest|timer)\s+(\d+)\s*(?:s|sec|secs|seconds)?\b/);
  if (restSecMatch) {
    const sec = Math.max(15, Math.min(600, Math.round(Number(restSecMatch[1]))));
    return {
      ok: true,
      action: 'start_rest',
      restSeconds: sec,
      summary: `Start ${sec}s rest timer`,
    };
  }

  // 2. Pain command: "pain 4 shoulder", "knee pain 3"
  const painMatch =
    lower.match(/\bpain\s*(?:is|at|level)?\s*(\d{1,2})\b/) ??
    lower.match(/\b(\d{1,2})\s*(?:out of 10|\/10)?\s*pain\b/);
  if (painMatch) {
    const score = Math.max(0, Math.min(10, Number(painMatch[1])));
    const matchedJoint = JOINT_KEYWORDS.find((jk) => jk.pattern.test(lower))?.joint;
    return {
      ok: true,
      action: 'log_pain',
      painScore: score,
      painJoint: matchedJoint,
      summary: `Log pain ${score}/10${matchedJoint ? ` (${JOINT_LABELS[matchedJoint]})` : ''}`,
    };
  }

  // 3. Effort extraction (RIR or RPE) — strip matched effort clause so it never collides with weight/reps
  let rir: number | undefined;
  let cleaned = lower;
  const rirMatch =
    lower.match(/(?:\b(?:at|@)\s+)?\b(\d)\s*(?:rir|in reserve|reps? in reserve)\b/) ??
    lower.match(/(?:\b(?:at|@)\s+)?\brir\s*(?:of|at)?\s*(\d)\b/);
  if (rirMatch) {
    rir = Math.max(0, Math.min(4, Number(rirMatch[1])));
    cleaned = cleaned.replace(rirMatch[0], ' ').replace(/\s+/g, ' ').trim();
  } else {
    const rpeMatch =
      lower.match(/(?:\b(?:at|@)\s+)?\brpe\s*(?:of|at)?\s*(\d+(?:\.\d+)?)\b/) ??
      lower.match(/(?:\b(?:at|@)\s+)?\b(\d+(?:\.\d+)?)\s*rpe\b/);
    if (rpeMatch) {
      const rpeVal = Number(rpeMatch[1]);
      if (Number.isFinite(rpeVal) && rpeVal >= 5 && rpeVal <= 10) {
        rir = Math.max(0, Math.min(4, Math.round(10 - rpeVal)));
      }
      cleaned = cleaned.replace(rpeMatch[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }

  // 4. Bodyweight + reps: "bodyweight for 15" / "bw 12 reps"
  if (/\b(?:bodyweight|body weight|bw)\b/.test(cleaned)) {
    const bwReps = cleaned.match(/(?:for|x|×|times)?\s*(\d{1,2})\s*(?:reps?)?\b/);
    if (bwReps) {
      const reps = Math.max(1, Math.min(60, Number(bwReps[1])));
      return {
        ok: true,
        action: 'log_set',
        weight: 0,
        reps,
        rir,
        summary: `Bodyweight × ${reps}${rir !== undefined ? ` @ ${rir} RIR` : ''}`,
      };
    }
  }

  // 5. Weight + Reps: "185 for 10", "185 pounds 10 reps", "185 x 10", "100 kg 12"
  const wtRepMatch = cleaned.match(
    /\b(\d+(?:\.\d+)?)\s*(?:lb|lbs|pound|pounds|kg|kgs|kilo|kilos)?\s*(?:for|x|×|times|by|\s)\s*(\d{1,2})\s*(?:reps?|rep)?\b/
  );
  if (wtRepMatch) {
    const weight = Number(wtRepMatch[1]);
    const reps = Number(wtRepMatch[2]);
    if (Number.isFinite(weight) && Number.isFinite(reps) && reps >= 1 && reps <= 60) {
      return {
        ok: true,
        action: 'log_set',
        weight,
        reps,
        rir,
        summary: `${weight} ${unit} × ${reps}${rir !== undefined ? ` @ ${rir} RIR` : ''}`,
      };
    }
  }

  // 6. Reps only (uses fallbackWeight): "12 reps", "did 12"
  const repsOnlyMatch =
    cleaned.match(/\b(\d{1,2})\s*reps?\b/) ?? cleaned.match(/\b(?:did|got|hit)\s+(\d{1,2})\b/);
  if (repsOnlyMatch) {
    const reps = Math.max(1, Math.min(60, Number(repsOnlyMatch[1])));
    return {
      ok: true,
      action: 'log_set',
      weight: fallbackWeight,
      reps,
      rir,
      summary: `${fallbackWeight !== null && fallbackWeight > 0 ? `${fallbackWeight} ${unit} × ` : ''}${reps} reps${rir !== undefined ? ` @ ${rir} RIR` : ''}`,
    };
  }

  return {
    ok: false,
    action: 'unknown',
    summary: `Couldn't parse "${raw}". Try "185 for 10 at 2 RIR", "12 reps RPE 8", or "rest 90".`,
  };
}

// ==================== 6. LOG-AWARE AI COACH Q&A ====================

export interface CoachQuestionContext {
  meso: Mesocycle | null;
  allMesocycles: Mesocycle[];
  profile: AthleteProfile;
  allExercises: ExerciseDefinition[];
  painHistory: PainEvent[];
  bodyweightLog: BodyweightEntry[];
  physiqueLog: PhysiqueEntry[];
  dailyRecoveryLog: DailyRecoveryEntry[];
  dailySorenessLog: DailySorenessEntry[];
  velocityLogs: VelocityLogEntry[];
  dailyNutritionLog: DailyNutritionEntry[];
}

export interface CoachAnswer {
  title: string;
  answer: string;
  bullets: string[];
  suggestedTab?: 'overview' | 'volume' | 'fuel' | 'joints';
  quickAction?: {
    label: string;
    action: CoachExecutableAction;
  };
}

export function answerCoachQuestion(
  question: string,
  ctx: CoachQuestionContext
): CoachAnswer {
  const q = question.trim().toLowerCase();
  const {
    meso,
    allMesocycles,
    profile,
    allExercises,
    painHistory,
    bodyweightLog,
    physiqueLog,
    dailyRecoveryLog,
    dailySorenessLog,
    dailyNutritionLog,
  } = ctx;

  const currentSessions = meso
    ? meso.sessions.filter((s) => s.weekNumber === meso.currentWeek)
    : [];
  const lengthUnit: LengthUnit = profile.unit === 'lb' ? 'in' : 'cm';
  const todayIso = getLocalIsoDate();

  // 0. Missed Day / Schedule / Reschedule / Layoff
  if (/\b(miss|skip|reschedule|behind|schedule|late|layoff|break)\b/.test(q)) {
    const shiftedSources = new Set(
      currentSessions
        .filter((s) => s.rescheduledFromDayIndex !== undefined)
        .map((s) => s.rescheduledFromDayIndex!)
    );
    const autoMissed = currentSessions.filter(
      (s) =>
        s.status === 'skipped' &&
        s.skipReason === 'auto_missed' &&
        !shiftedSources.has(s.dayIndex)
    );
    const openNext = currentSessions.find(
      (s) => s.status !== 'completed' && s.status !== 'skipped'
    );
    if (autoMissed.length > 0) {
      const target = autoMissed[0];
      return {
        title: `Auto-Detected ${autoMissed.length} Missed Session${autoMissed.length > 1 ? 's' : ''}`,
        answer: `${target.dayName} (scheduled ${formatShortScheduleDate(target.scheduledDate, todayIso) || 'earlier'}) was automatically marked skipped so your volume & progression stay accurate.`,
        bullets: [
          'Tap "Make Up Today" to train it right now, or shift/compress it in Week settings.',
          'Skipping a session never crashes your progression — next week automatically holds load & sets steady.',
        ],
        suggestedTab: 'overview',
        quickAction: {
          label: `Make Up ${target.dayName} Today`,
          action: { type: 'makeup_missed', sessionId: target.id },
        },
      };
    }
    return {
      title: 'Schedule On Track — Zero Unhandled Skips',
      answer: openNext
        ? `You're right on schedule! Next up is ${openNext.dayName}${openNext.scheduledDate ? ` (${formatShortScheduleDate(openNext.scheduledDate, todayIso)})` : ''}.`
        : 'All sessions this week are logged or accounted for!',
      bullets: [
        'MesoWise automatically watches your scheduled training days and marks overdue untouched workouts missed.',
        'Customize your exact training weekdays anytime in Meso or Profile.',
      ],
      suggestedTab: 'overview',
      quickAction: openNext
        ? {
            label: `Shift ${openNext.dayName} to End of Week`,
            action: { type: 'shift_missed', sessionId: openNext.id },
          }
        : undefined,
    };
  }

  // 1. Deload / Fatigue / Overtraining
  if (/\b(deload|tired|fatigue|crash|burnout|overtrain)\b/.test(q)) {
    const jointAudit = meso ? auditWeeklyJointLoad(meso, allExercises, profile) : null;
    const warnings = jointAudit?.metrics.filter((m) => m.status === 'spike_warning').length ?? 0;
    const acwrs = (jointAudit?.metrics ?? [])
      .map((m) => m.acwr)
      .filter((v): v is number => v !== null);
    const maxAcwr = acwrs.length > 0 ? Math.max(...acwrs) : null;
    const forecast = forecastAutoDeload(
      meso,
      allMesocycles,
      allExercises,
      profile,
      dailyRecoveryLog,
      dailySorenessLog,
      warnings,
      maxAcwr
    );
    return {
      title: `Deload Forecast: ${forecast.badge} (Risk ${forecast.riskScore}/100)`,
      answer: forecast.recommendation,
      bullets: forecast.signals.map((s) => `${s.label}: ${s.detail}`),
      suggestedTab: 'overview',
      quickAction:
        meso && meso.currentWeek < meso.totalWeeks && forecast.weeksUntilDeload === 0
          ? {
              label: 'Start Proactive Deload Now',
              action: { type: 'start_early_deload' },
            }
          : meso && forecast.status !== 'green'
            ? {
                label: 'Switch Today to Recovery Day',
                action: { type: 'switch_recovery_day' },
              }
            : undefined,
    };
  }

  // 2. Nutrition / Protein / Calories / Bulk / Cut
  if (/\b(eat|protein|calori|macro|diet|bulk|cut|food|fuel)\b/.test(q)) {
    const bw = profile.bodyweight ?? (profile.unit === 'lb' ? 185 : 84);
    const bwTrend = analyzeBodyweightTrend(bodyweightLog, profile.unit);
    const macros = calculatePeriodizedMacros(
      bw,
      profile.unit,
      profile.ageTier,
      profile.nutritionGoal ?? 'recomp',
      bwTrend
    );
    const todayLog = dailyNutritionLog.find((n) => n.date === todayIso);
    const trainedToday = allMesocycles.some((m) =>
      m.sessions.some(
        (s) =>
          s.status !== 'skipped' &&
          (s.scheduledDate === todayIso ||
            (s.status === 'completed' &&
              isoTimestampToLocalDate(s.completedAt ?? s.startedAt) === todayIso))
      )
    );
    const activeTarget = trainedToday ? macros.trainingDay : macros.restDay;
    const remP = todayLog ? Math.max(0, activeTarget.proteinG - todayLog.proteinG) : activeTarget.proteinG;
    const remKcal = todayLog ? Math.max(0, activeTarget.calories - todayLog.calories) : activeTarget.calories;
    return {
      title: 'Today’s Precision Nutrition Plan',
      answer: `Training Day target: ${macros.trainingDay.calories} kcal (${macros.trainingDay.proteinG}g P / ${macros.trainingDay.carbsG}g C / ${macros.trainingDay.fatG}g F). Rest Day: ${macros.restDay.calories} kcal.`,
      bullets: [
        todayLog
          ? `Logged today: ${todayLog.proteinG}g protein & ${todayLog.calories} kcal (${remP}g P & ${remKcal} kcal remaining vs ${trainedToday ? 'training' : 'rest'} target).`
          : `Split protein into 4 meals of ~${macros.perMealProteinG}g each to clear Masters leucine thresholds.`,
        macros.adaptiveCoachNote,
      ],
      suggestedTab: 'fuel',
    };
  }

  // 3. Joints / Pain / Tendons / ACWR
  if (/\b(joint|pain|hurt|tendon|ache|shoulder|knee|elbow|back|acwr)\b/.test(q)) {
    const flagged = (Object.keys(profile.joints) as JointRegion[]).filter(
      (j) => profile.joints[j].status !== 'healthy'
    );
    const audit = meso ? auditWeeklyJointLoad(meso, allExercises, profile) : null;
    const spikes = audit?.metrics.filter((m) => m.status !== 'safe') ?? [];
    return {
      title: 'Joint & Tendon Load Audit',
      answer:
        flagged.length > 0
          ? `You currently have ${flagged.length} flagged joint${flagged.length === 1 ? '' : 's'} (${flagged.map((j) => JOINT_LABELS[j]).join(', ')}) and ${painHistory.length} logged pain events.`
          : `All joints are currently marked Healthy (${painHistory.length} historical pain events logged).`,
      bullets:
        spikes.length > 0
          ? spikes.slice(0, 3).map(
              (s) =>
                `${JOINT_LABELS[s.joint]}: ${s.currentWeekLoad} torque units${s.acwr ? ` (${s.acwr.toFixed(2)}× ACWR)` : ''} — ${s.note}`
            )
          : ['No tendon ACWR spikes detected this week. Keep 3s controlled eccentrics and 1–2 RIR buffers.'],
      suggestedTab: 'joints',
    };
  }

  // 4. Growth Attribution / Best Exercises
  if (/\b(grow|best exercise|work best|attribute|tape|pump)\b/.test(q)) {
    const attr = analyzeGrowthAttribution(allMesocycles, physiqueLog, allExercises, lengthUnit);
    return {
      title: 'n-of-1 Growth Attribution Insights',
      answer: attr.ready
        ? `Top measured grower: ${attr.items[0].exerciseName} (${attr.items[0].summary})`
        : attr.pumpCorrelationNote,
      bullets: attr.ready
        ? attr.items.slice(0, 3).map((it) => `${it.exerciseName} (${it.siteLabel}): ${it.summary}`)
        : ['Log 2+ tape check-ins in Coach → Fuel and tap Pump (1–5) on completed lifts to unlock per-exercise growth verdicts.'],
      suggestedTab: 'fuel',
    };
  }

  // 5. Plateau / Stall / Stale / Swap
  if (/\b(stall|plateau|stale|retire|swap|stuck)\b/.test(q)) {
    const stale = meso
      ? detectStaleOrPainfulExercises(meso, allMesocycles, allExercises, profile, painHistory)
      : [];
    const sfrAlerts = analyzePersonalSfrCurves(meso, allMesocycles, allExercises);
    const progress = meso ? summarizeMesoProgress(meso, allExercises) : null;
    const bullets: string[] = [
      ...stale.slice(0, 2).map((s) => `${s.exerciseName}: ${s.detail}`),
      ...sfrAlerts.slice(0, 2).map((a) => `${a.exerciseName} (Net SFR ${a.latestNetSfr}): ${a.reason}`),
    ];
    if (bullets.length === 0 && progress && progress.topGains.length > 0) {
      bullets.push(
        `Top mover this block: ${progress.topGains[0].exerciseName} (${progress.topGains[0].startE1RM} → ${progress.topGains[0].peakE1RM} ${profile.unit}).`
      );
    }
    const topSwapCandidate = stale.find((s) => Boolean(s.recommendedSwap));
    return {
      title:
        stale.length + sfrAlerts.length > 0
          ? `${stale.length + sfrAlerts.length} Plateau / Stale SFR Alert(s)`
          : 'No Stalls Detected — Progression On Track',
      answer:
        stale.length + sfrAlerts.length > 0
          ? 'Rotating stale or high-wear movements restores stimulus while protecting connective tissue.'
          : 'Your tracked lifts are progressing cleanly with no repeated pain or negative Net SFR curves.',
      bullets:
        bullets.length > 0
          ? bullets
          : ['Keep logging sets + Pump/Wear taps so MesoWise can spot plateaus early.'],
      suggestedTab: 'overview',
      quickAction:
        topSwapCandidate && topSwapCandidate.recommendedSwap
          ? {
              label: `Swap ${topSwapCandidate.exerciseName} → ${topSwapCandidate.recommendedSwap.name}`,
              action: {
                type: 'swap_exercise',
                oldExerciseId: topSwapCandidate.exerciseId,
                replacement: topSwapCandidate.recommendedSwap,
                reason: `AI Coach swap: ${topSwapCandidate.detail}`,
              },
            }
          : undefined,
    };
  }

  // 6. Recovery / Readiness / Soreness
  if (/\b(recover|sore|ready|sleep|frequency|beat up|exhausted)\b/.test(q)) {
    const curves = fitMuscleRecoveryCurves(allMesocycles, dailySorenessLog, profile);
    const todaySore = dailySorenessLog.find((e) => e.date === todayIso)?.ratings ?? {};
    const soreNow = (Object.entries(todaySore) as [MuscleGroup, number][]).filter(([, v]) => v >= 2);
    const learned = curves.filter((c) => c.confidence === 'learned');
    return {
      title: 'Personal Muscle Recovery Readiness',
      answer:
        soreNow.length > 0
          ? `Currently sore/recovering: ${soreNow.map(([m]) => MUSCLE_LABELS[m]).join(', ')}. Consider training fresh muscle groups or using +1 RIR buffer.`
          : 'No muscles are flagged sore today — green light for full progressive overload.',
      bullets:
        learned.length > 0
          ? learned.slice(0, 3).map((c) => `${MUSCLE_LABELS[c.muscle]}: ~${c.estimatedHours}h (${c.recommendedFrequency})`)
          : ['Tap your daily soreness tiles in Coach → Joints to calibrate your personal recovery hours per muscle.'],
      suggestedTab: 'joints',
      quickAction:
        soreNow.length > 0
          ? {
              label: `Trim 1 Set on ${MUSCLE_LABELS[soreNow[0][0]]}`,
              action: {
                type: 'trim_sore_sets',
                muscles: soreNow.map(([m]) => m),
              },
            }
          : /\b(beat up|exhausted)\b/.test(q)
            ? {
                label: 'Switch Today to Recovery Day',
                action: { type: 'switch_recovery_day' },
              }
            : {
                label: 'Enable +1 RIR Buffer Today',
                action: { type: 'enable_stiff_buffer' },
              },
    };
  }

  // 7. Volume / Regional / Dormant Fibers
  if (/\b(volume|gap|weak|dormant|lat|chest|quad|hamstring|tricep|bicep|region)\b/.test(q)) {
    const regional = analyzeRegionalCoverage(currentSessions, allExercises);
    const divisions = analyzeIntraMuscularDivisions(currentSessions, allExercises);
    const dormant = divisions.flatMap((row) =>
      row.divisions
        .filter((d) => d.status === 'dormant')
        .map((d) => `${row.muscleLabel}: ${d.label} (0 sets)`)
    );
    return {
      title: `Regional & Fiber-Division Audit (${regional.lengthenedPct}% Stretch-Biased)`,
      answer:
        dormant.length > 0
          ? `Found ${dormant.length} dormant fiber division${dormant.length === 1 ? '' : 's'} this week. Jump to Coach → Volume to target them with 1 tap.`
          : 'All 17 tracked intra-muscular divisions are actively stimulated this week!',
      bullets: dormant.slice(0, 4),
      suggestedTab: 'volume',
    };
  }

  // Default executive snapshot
  const consistency = getTrainingConsistencyCalendar(
    allMesocycles,
    8,
    Date.now(),
    dailyRecoveryLog.map((d) => d.date)
  );
  const progress = meso ? summarizeMesoProgress(meso, allExercises) : null;
  return {
    title: meso ? `Block Snapshot: ${meso.name} (Week ${meso.currentWeek}/${meso.totalWeeks})` : 'MesoWise Coach Briefing',
    answer: consistency.guiltFreeSummary,
    bullets: [
      progress
        ? `Completed ${progress.completedWorkingSets} working sets (${progress.totalTonnage.toLocaleString()} ${profile.unit} tonnage, avg pain ${progress.avgPainScore}/10).`
        : 'Start or continue a mesocycle to track block progression.',
      'Ask me about stalls, deload timing, joint pain, recovery readiness, nutrition, or dormant muscle fibers.',
    ],
    suggestedTab: 'overview',
  };
}

// ==================== 7. HEALTH CONNECT / APPLE HEALTH SYNC BRIDGE ====================

export interface HealthImportResult {
  bodyweightEntries: BodyweightEntry[];
  recoveryUpdates: DailyRecoveryEntry[];
  importedCount: number;
}

/**
 * Parses Health Connect / Apple Health / wearable CSV or JSON exports containing
 * date, weight, steps, and/or sleep_hours into MesoWise bodyweight & recovery logs.
 */
export function parseHealthSyncImport(
  rawText: string,
  unit: WeightUnit
): HealthImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Health export file is empty.');
  }

  const bodyweightEntries: BodyweightEntry[] = [];
  const recoveryUpdates: DailyRecoveryEntry[] = [];

  const pushRecord = (rec: {
    date?: string;
    weight?: number;
    steps?: number;
    sleepHours?: number;
  }) => {
    const rawDate = (rec.date ?? '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return;

    if (rec.weight !== undefined && Number.isFinite(rec.weight) && rec.weight > 20) {
      bodyweightEntries.push({
        id: `bw-health-${rawDate}`,
        date: rawDate,
        weight: Number(rec.weight.toFixed(1)),
        unit,
      });
    }
    if (
      (rec.steps !== undefined && Number.isFinite(rec.steps)) ||
      (rec.sleepHours !== undefined && Number.isFinite(rec.sleepHours))
    ) {
      recoveryUpdates.push({
        date: rawDate,
        sleep7h: (rec.sleepHours ?? 0) >= 7,
        proteinBoluses: false,
        creatine: false,
        hydration: false,
        steps7k: (rec.steps ?? 0) >= 7000,
      });
    }
  };

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as unknown;
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && 'records' in parsed && Array.isArray((parsed as { records: unknown[] }).records)
        ? (parsed as { records: unknown[] }).records
        : [parsed];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      pushRecord({
        date: String(obj.date ?? obj.day ?? obj.timestamp ?? ''),
        weight: obj.weight !== undefined ? Number(obj.weight) : undefined,
        steps: obj.steps !== undefined ? Number(obj.steps) : undefined,
        sleepHours:
          obj.sleepHours !== undefined
            ? Number(obj.sleepHours)
            : obj.sleep_hours !== undefined
              ? Number(obj.sleep_hours)
              : undefined,
      });
    }
  } else {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new Error('CSV must contain a header row and at least one data row.');
    }
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const dateIdx = headers.findIndex((h) => h.includes('date') || h.includes('day'));
    const wtIdx = headers.findIndex((h) => h.includes('weight') || h.includes('mass'));
    const stepsIdx = headers.findIndex((h) => h.includes('step'));
    const sleepIdx = headers.findIndex((h) => h.includes('sleep'));
    if (dateIdx === -1) {
      throw new Error('CSV header must include a "date" column (YYYY-MM-DD).');
    }

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim());
      pushRecord({
        date: cols[dateIdx],
        weight: wtIdx >= 0 && cols[wtIdx] ? Number(cols[wtIdx]) : undefined,
        steps: stepsIdx >= 0 && cols[stepsIdx] ? Number(cols[stepsIdx]) : undefined,
        sleepHours: sleepIdx >= 0 && cols[sleepIdx] ? Number(cols[sleepIdx]) : undefined,
      });
    }
  }

  return {
    bodyweightEntries,
    recoveryUpdates,
    importedCount: bodyweightEntries.length + recoveryUpdates.length,
  };
}

export function exportHealthWorkoutsCsv(
  mesocycles: Mesocycle[],
  unit: WeightUnit
): string {
  const rows: string[] = [
    'Date,WorkoutName,DurationMin,ActivityType,TotalSets,TotalTonnage,Unit,EstimatedKcal',
  ];
  for (const m of mesocycles) {
    for (const s of m.sessions) {
      if (s.status !== 'completed') continue;
      const date = isoTimestampToLocalDate(s.completedAt ?? s.startedAt) || getLocalIsoDate();
      const startMs = s.startedAt ? new Date(s.startedAt).getTime() : 0;
      const endMs = s.completedAt ? new Date(s.completedAt).getTime() : 0;
      const durationMin =
        startMs > 0 && endMs > startMs
          ? Math.max(10, Math.min(180, Math.round((endMs - startMs) / 60000)))
          : 45;
      let totalSets = 0;
      let totalTonnage = 0;
      for (const ex of s.exercises) {
        for (const st of ex.sets) {
          if (!st.isWarmup && st.completed) {
            totalSets += 1;
            totalTonnage += (st.weight ?? 0) * (st.reps ?? 0);
          }
        }
      }
      const estKcal = Math.round(durationMin * 5.2 + totalSets * 4);
      const safeName = `"${s.dayName.replace(/"/g, '""')}"`;
      rows.push(
        `${date},${safeName},${durationMin},Strength Training,${totalSets},${Math.round(totalTonnage)},${unit},${estKcal}`
      );
    }
  }
  return rows.join('\n');
}
