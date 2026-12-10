import { MUSCLE_LABELS } from '../data/constants';
import {
  AgeTier,
  ExerciseDefinition,
  Mesocycle,
  MuscleGroup,
  SetLog,
  WeightUnit,
  WorkoutSession,
} from '../types/models';

export interface PlateBreakdown {
  barWeight: number;
  perSide: number[];
  remainder: number;
  achievableWeight: number;
}

export interface ExerciseHistoryEntry {
  sessionId: string;
  date: string;
  mesoName: string;
  weekNumber: number;
  dayName: string;
  topWeight: number;
  topReps: number;
  topRir: number | null;
  bestE1RM: number;
  totalVolume: number;
  maxPain: number;
  setsSummary: string;
  sets: SetLog[];
}

export interface ExercisePRStats {
  bestE1RM: number;
  heaviestWeight: number;
  bestSetLabel: string;
  lastSession: ExerciseHistoryEntry | null;
  totalSessions: number;
}

export interface SessionSummaryStats {
  completedSets: number;
  totalPlannedSets: number;
  totalVolume: number;
  durationMinutes: number;
  avgSfr: number;
  prsHit: { exerciseId: string; exerciseName: string; detail: string }[];
  unratedMuscles: MuscleGroup[];
}

export interface WeeklyTrendPoint {
  week: number;
  label: string;
  totalSets: number;
  totalVolume: number;
  avgRating: number | null;
  isDeload: boolean;
}

export interface StructuralBalanceReport {
  pushSets: number;
  pullSets: number;
  pullToPushRatio: number | null;
  quadSets: number;
  posteriorSets: number;
  posteriorToQuadRatio: number | null;
  pushPullStatus: 'balanced' | 'push_heavy' | 'insufficient_data';
  legBalanceStatus: 'balanced' | 'quad_dominant' | 'insufficient_data';
  advice: string[];
}

export interface MastersNutritionTargets {
  weightKg: number;
  dailyProteinMinG: number;
  dailyProteinMaxG: number;
  perMealProteinMinG: number;
  perMealProteinMaxG: number;
  mealsPerDay: number;
  hydrationLiters: number;
  creatineNote: string;
  anabolicNote: string;
}

/**
 * Epley estimated 1RM formula (rounded to nearest integer).
 */
export function calculateE1RM(weight: number, reps: number): number {
  if (!Number.isFinite(weight) || !Number.isFinite(reps) || weight <= 0 || reps <= 0) {
    return 0;
  }
  if (reps === 1) return Math.round(weight);
  return Math.round(weight * (1 + reps / 30));
}

/**
 * Computes standard gym plates per side for a target weight and bar/sled weight.
 * Supports `barWeight = 0` for plate-loaded machines/sleds.
 */
export function calculatePlatesPerSide(
  targetWeight: number,
  unit: WeightUnit,
  barWeight?: number
): PlateBreakdown {
  const defaultBar = unit === 'lb' ? 45 : 20;
  const bar = barWeight !== undefined && Number.isFinite(barWeight) && barWeight >= 0
    ? barWeight
    : defaultBar;

  if (!Number.isFinite(targetWeight) || targetWeight <= bar) {
    return {
      barWeight: bar,
      perSide: [],
      remainder: 0,
      achievableWeight: bar,
    };
  }

  const plates = unit === 'lb' ? [45, 35, 25, 10, 5, 2.5] : [20, 15, 10, 5, 2.5, 1.25];
  let remainingPerSide = (targetWeight - bar) / 2;
  const perSide: number[] = [];

  for (const plate of plates) {
    while (remainingPerSide + 1e-6 >= plate) {
      perSide.push(plate);
      remainingPerSide = Number((remainingPerSide - plate).toFixed(4));
    }
  }

  const sideSum = perSide.reduce((sum, p) => sum + p, 0);
  const achievableWeight = Number((bar + sideSum * 2).toFixed(2));
  const remainder = Number(Math.max(0, targetWeight - achievableWeight).toFixed(2));

  return {
    barWeight: bar,
    perSide,
    remainder,
    achievableWeight,
  };
}

/**
 * Returns chronological completed history for a specific exercise across all mesocycles.
 */
export function getExerciseHistory(
  exerciseId: string,
  mesocycles: Mesocycle[],
  excludeSessionId?: string
): ExerciseHistoryEntry[] {
  const entries: ExerciseHistoryEntry[] = [];

  for (const meso of mesocycles) {
    for (const sess of meso.sessions) {
      if (excludeSessionId && sess.id === excludeSessionId) continue;
      const matchingEx = sess.exercises.find((e) => e.exerciseId === exerciseId);
      if (!matchingEx) continue;

      const completedWorking = matchingEx.sets.filter(
        (s) => !s.isWarmup && s.completed && s.weight !== null && s.reps !== null && s.reps > 0
      );
      if (completedWorking.length === 0) continue;

      let bestE1RM = 0;
      let topWeight = 0;
      let topReps = 0;
      let topRir: number | null = null;
      let totalVolume = 0;
      let maxPain = 0;

      for (const s of completedWorking) {
        const w = s.weight ?? 0;
        const r = s.reps ?? 0;
        const e1 = calculateE1RM(w, r);
        totalVolume += w * r;
        if ((s.painScore ?? 0) > maxPain) maxPain = s.painScore ?? 0;
        if (e1 > bestE1RM || (e1 === bestE1RM && w > topWeight)) {
          bestE1RM = e1;
          topWeight = w;
          topReps = r;
          topRir = s.rir;
        }
      }

      const setsSummary = completedWorking
        .map((s) => `${s.weight ?? 0}×${s.reps ?? 0}`)
        .join(', ');

      entries.push({
        sessionId: sess.id,
        date: sess.completedAt ?? sess.startedAt ?? meso.createdAt,
        mesoName: meso.name,
        weekNumber: sess.weekNumber,
        dayName: sess.dayName,
        topWeight,
        topReps,
        topRir,
        bestE1RM,
        totalVolume: Math.round(totalVolume),
        maxPain,
        setsSummary,
        sets: completedWorking,
      });
    }
  }

  entries.sort((a, b) => {
    const dt = new Date(a.date).getTime() - new Date(b.date).getTime();
    if (dt !== 0) return dt;
    return a.weekNumber - b.weekNumber;
  });

  return entries;
}

/**
 * Computes all-time PRs and most recent performance for inline workout display.
 */
export function getExercisePRs(
  exerciseId: string,
  mesocycles: Mesocycle[],
  excludeSessionId?: string
): ExercisePRStats {
  const history = getExerciseHistory(exerciseId, mesocycles, excludeSessionId);
  if (history.length === 0) {
    return {
      bestE1RM: 0,
      heaviestWeight: 0,
      bestSetLabel: '',
      lastSession: null,
      totalSessions: 0,
    };
  }

  let bestE1RM = 0;
  let heaviestWeight = 0;
  let bestSetLabel = '';

  for (const h of history) {
    if (h.bestE1RM > bestE1RM) {
      bestE1RM = h.bestE1RM;
      bestSetLabel = `${h.topWeight} × ${h.topReps}`;
    }
    for (const s of h.sets) {
      if ((s.weight ?? 0) > heaviestWeight) {
        heaviestWeight = s.weight ?? 0;
      }
    }
  }

  return {
    bestE1RM,
    heaviestWeight,
    bestSetLabel,
    lastSession: history[history.length - 1],
    totalSessions: history.length,
  };
}

/**
 * Summarizes an active or completed workout session, detecting new e1RM PRs and unrated muscle groups.
 */
export function getSessionSummaryStats(
  session: WorkoutSession,
  allExercises: ExerciseDefinition[],
  mesocycles: Mesocycle[]
): SessionSummaryStats {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  let completedSets = 0;
  let totalPlannedSets = 0;
  let totalVolume = 0;
  let sfrSum = 0;
  let sfrCount = 0;
  const prsHit: { exerciseId: string; exerciseName: string; detail: string }[] = [];
  const trainedMuscles = new Set<MuscleGroup>();

  for (const ex of session.exercises) {
    trainedMuscles.add(ex.muscle);
    const def = byId.get(ex.exerciseId);
    if (def) {
      sfrSum += def.sfrScore;
      sfrCount += 1;
    }

    const working = ex.sets.filter((s) => !s.isWarmup);
    totalPlannedSets += working.length;

    let sessionBestE1RM = 0;
    let sessionBestLabel = '';

    for (const s of working) {
      if (s.completed) {
        completedSets += 1;
        const w = s.weight ?? 0;
        const r = s.reps ?? 0;
        totalVolume += w * r;
        const e1 = calculateE1RM(w, r);
        if (e1 > sessionBestE1RM) {
          sessionBestE1RM = e1;
          sessionBestLabel = `${w} × ${r} (e1RM ${e1})`;
        }
      }
    }

    if (sessionBestE1RM > 0) {
      const priorPrs = getExercisePRs(ex.exerciseId, mesocycles, session.id);
      if (priorPrs.totalSessions > 0 && sessionBestE1RM > priorPrs.bestE1RM) {
        prsHit.push({
          exerciseId: ex.exerciseId,
          exerciseName: def?.name ?? ex.exerciseId,
          detail: `${sessionBestLabel} — beat prior e1RM ${priorPrs.bestE1RM}`,
        });
      }
    }
  }

  const startMs = session.startedAt ? new Date(session.startedAt).getTime() : Date.now();
  const endMs = session.completedAt ? new Date(session.completedAt).getTime() : Date.now();
  const durationMinutes = Math.max(1, Math.round(Math.max(0, endMs - startMs) / 60000));

  const unratedMuscles = Array.from(trainedMuscles).filter(
    (m) => !session.feedback[m]
  );

  return {
    completedSets,
    totalPlannedSets,
    totalVolume: Math.round(totalVolume),
    durationMinutes,
    avgSfr: sfrCount > 0 ? Number((sfrSum / sfrCount).toFixed(1)) : 0,
    prsHit,
    unratedMuscles,
  };
}

/**
 * Aggregates weekly working sets, tonnage, and average v4.1 recovery rating across a mesocycle.
 */
export function getWeeklyMesoTrend(meso: Mesocycle): WeeklyTrendPoint[] {
  const byWeek = new Map<number, WorkoutSession[]>();
  for (const sess of meso.sessions) {
    const list = byWeek.get(sess.weekNumber) ?? [];
    list.push(sess);
    byWeek.set(sess.weekNumber, list);
  }

  return Array.from(byWeek.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([week, sessions]) => {
      let totalSets = 0;
      let totalVolume = 0;
      let ratingSum = 0;
      let ratingCount = 0;
      const isDeload = sessions.some((s) => s.isDeload);

      for (const sess of sessions) {
        for (const ex of sess.exercises) {
          const working = ex.sets.filter((s) => !s.isWarmup);
          const completed = working.filter((s) => s.completed);
          totalSets += completed.length > 0 ? completed.length : ex.numSets;
          for (const s of completed) {
            totalVolume += (s.weight ?? 0) * (s.reps ?? 0);
          }
        }
        for (const fb of Object.values(sess.feedback)) {
          ratingSum += fb.v4Rating;
          ratingCount += 1;
        }
      }

      return {
        week,
        label: isDeload ? 'DL' : `W${week}`,
        totalSets,
        totalVolume: Math.round(totalVolume),
        avgRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(1)) : null,
        isDeload,
      };
    });
}

/**
 * Audits Push:Pull and Quad:Posterior structural balance across a week's sessions.
 * Masters lifters benefit from >= 1.2:1 Pull-to-Push (including rear delts) for shoulder posture
 * and >= 0.85:1 Posterior-to-Quad ratio for knee/hip balance.
 */
export function analyzeStructuralBalance(
  sessions: WorkoutSession[],
  _allExercises: ExerciseDefinition[] = []
): StructuralBalanceReport {
  let pushSets = 0;
  let pullSets = 0;
  let quadSets = 0;
  let posteriorSets = 0;

  for (const sess of sessions) {
    for (const ex of sess.exercises) {
      if (ex.muscle === 'chest' || ex.muscle === 'front_delts') {
        pushSets += ex.numSets;
      } else if (
        ex.muscle === 'back_lats' ||
        ex.muscle === 'back_upper' ||
        ex.muscle === 'rear_delts'
      ) {
        pullSets += ex.numSets;
      } else if (ex.muscle === 'quads') {
        quadSets += ex.numSets;
      } else if (ex.muscle === 'hamstrings' || ex.muscle === 'glutes') {
        posteriorSets += ex.numSets;
      }
    }
  }

  const pullToPushRatio =
    pushSets > 0 ? Number((pullSets / pushSets).toFixed(2)) : null;
  const posteriorToQuadRatio =
    quadSets > 0 ? Number((posteriorSets / quadSets).toFixed(2)) : null;

  const pushPullStatus: StructuralBalanceReport['pushPullStatus'] =
    pushSets === 0 && pullSets === 0
      ? 'insufficient_data'
      : pullToPushRatio !== null && pullToPushRatio < 1.2
        ? 'push_heavy'
        : 'balanced';

  const legBalanceStatus: StructuralBalanceReport['legBalanceStatus'] =
    quadSets === 0 && posteriorSets === 0
      ? 'insufficient_data'
      : posteriorToQuadRatio !== null && posteriorToQuadRatio < 0.85
        ? 'quad_dominant'
        : 'balanced';

  const advice: string[] = [];
  if (pushPullStatus === 'push_heavy') {
    advice.push(
      `Pull-to-Push ratio is ${pullToPushRatio}:1 (target ≥ 1.2:1). Add 2–3 sets of Face Pulls, Reverse Pec Deck, or Chest-Supported Rows to protect older rotator cuffs.`
    );
  } else if (pushPullStatus === 'balanced') {
    advice.push(
      `Strong upper-body posture balance (${pullToPushRatio ?? pullSets}:1 Pull-to-Push) supporting shoulder joint longevity.`
    );
  }

  if (legBalanceStatus === 'quad_dominant') {
    advice.push(
      `Posterior-to-Quad ratio is ${posteriorToQuadRatio}:1 (target ≥ 0.85:1). Add 2 sets of Seated Leg Curls or Hip Thrusts to balance knee tracking.`
    );
  } else if (legBalanceStatus === 'balanced') {
    advice.push(
      `Healthy lower-body balance (${posteriorToQuadRatio ?? posteriorSets}:1 Posterior-to-Quad) cushioning knee & hip mechanics.`
    );
  }

  return {
    pushSets,
    pullSets,
    pullToPushRatio,
    quadSets,
    posteriorSets,
    posteriorToQuadRatio,
    pushPullStatus,
    legBalanceStatus,
    advice,
  };
}

/**
 * Calculates evidence-based hypertrophy protein & recovery targets adjusted for older lifters'
 * anabolic resistance (higher per-meal leucine threshold of ~0.40-0.50 g/kg).
 */
export function calculateMastersNutritionTargets(
  bodyweight: number,
  unit: WeightUnit,
  ageTier: AgeTier
): MastersNutritionTargets {
  const safeBw = Math.max(40, bodyweight);
  const weightKg = unit === 'lb' ? Number((safeBw / 2.20462262).toFixed(1)) : Number(safeBw.toFixed(1));
  const isOlder = ageTier === '50_64' || ageTier === '65_plus';

  const dailyProteinMinG = Math.round(weightKg * (isOlder ? 1.8 : 1.6));
  const dailyProteinMaxG = Math.round(weightKg * 2.2);
  const perMealFactorMin = isOlder ? 0.42 : 0.35;
  const perMealFactorMax = isOlder ? 0.5 : 0.42;

  return {
    weightKg,
    dailyProteinMinG,
    dailyProteinMaxG,
    perMealProteinMinG: Math.round(weightKg * perMealFactorMin),
    perMealProteinMaxG: Math.round(weightKg * perMealFactorMax),
    mealsPerDay: 4,
    hydrationLiters: Number((weightKg * 0.038).toFixed(1)),
    creatineNote:
      '5 g/day Creatine Monohydrate supports lean mass retention, strength output, and Masters cognitive health.',
    anabolicNote: isOlder
      ? 'Aging muscle has higher anabolic resistance — hit your per-meal leucine threshold across 3–4 evenly spaced feedings rather than grazing.'
      : 'Distribute daily protein evenly across 3–5 meals to maximize muscle protein synthesis.',
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports all completed sets across all mesocycles into RFC-4180 CSV format for spreadsheets.
 */
export function exportWorkoutsToCsv(
  mesocycles: Mesocycle[],
  allExercises: ExerciseDefinition[],
  unit: WeightUnit
): string {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const headers = [
    'Date',
    'Mesocycle',
    'Week',
    'Day',
    'Exercise',
    'Muscle',
    'Set',
    'Type',
    'Weight',
    'Unit',
    'Reps',
    'RIR',
    'e1RM',
    'Pain',
    'PainJoint',
  ];

  const rows: string[] = [headers.join(',')];

  for (const meso of mesocycles) {
    for (const sess of meso.sessions) {
      const dateStr = (sess.completedAt ?? sess.startedAt ?? meso.createdAt).slice(0, 10);
      for (const ex of sess.exercises) {
        const def = byId.get(ex.exerciseId);
        const exName = def?.name ?? ex.exerciseId;
        const muscleLabel = MUSCLE_LABELS[ex.muscle] ?? ex.muscle;

        for (const set of ex.sets) {
          if (!set.completed || set.isWarmup) continue;
          const w = set.weight ?? 0;
          const r = set.reps ?? 0;
          const e1rm = calculateE1RM(w, r);
          rows.push(
            [
              dateStr,
              meso.name,
              sess.weekNumber,
              sess.dayName,
              exName,
              muscleLabel,
              set.setNumber,
              set.isDownSet ? 'DownSet' : 'Working',
              w,
              unit,
              r,
              set.rir ?? '',
              e1rm,
              set.painScore,
              set.painJoint ?? '',
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
      }
    }
  }

  return rows.join('\n');
}
