import { ALL_JOINTS, ALL_MUSCLES, JOINT_LABELS, MUSCLE_LABELS } from '../data/constants';
import {
  AgeTier,
  AthleteProfile,
  BodyweightEntry,
  ExerciseDefinition,
  JointRegion,
  JointStatus,
  Mesocycle,
  MuscleGroup,
  PainEvent,
  ReadinessLevel,
  SessionExercise,
  SessionReadiness,
  SetLog,
  VolumeLandmarks,
  WeightUnit,
  WorkoutSession,
} from '../types/models';
import { getAdaptedLandmarks } from './landmarks';
import { roundToIncrement } from './progression';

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

export interface EffectiveVolumeRow {
  muscle: MuscleGroup;
  directSets: number;
  indirectSets: number;
  effectiveSets: number;
  landmarks: VolumeLandmarks;
  status: 'below_mev' | 'optimal' | 'near_mrv' | 'over_mrv';
}

export interface StimulusQualityReport {
  totalCompletedSets: number;
  stimulatingSets: number;
  effectiveStimulusUnits: number;
  efficiencyPct: number;
  avgRir: number | null;
  techniqueCounts: {
    myoRep: number;
    lengthenedPartial: number;
    dropSet: number;
  };
}

export interface JointGraduationSuggestion {
  joint: JointRegion;
  currentStatus: JointStatus;
  suggestedStatus: JointStatus;
  painFreeSessions: number;
  rationale: string;
}

export interface BodyweightTrendReport {
  latestWeight: number | null;
  sevenDayAvg: number | null;
  weeklyPctChange: number | null;
  paceStatus:
    | 'insufficient'
    | 'lean_bulk'
    | 'fast_gain'
    | 'maintenance'
    | 'optimal_cut'
    | 'rapid_cut';
  paceLabel: string;
  points: { label: string; value: number }[];
}

export interface ConsistencyDayCell {
  date: string;
  status: 'empty' | 'rest_earned' | 'missed' | 'completed' | 'deload' | 'pr';
  sessionCount: number;
}

export interface ConsistencyCalendarReport {
  days: ConsistencyDayCell[];
  totalWorkouts: number;
  activeWeeksStreak: number;
  workoutsLast30Days: number;
  guiltFreeDaysStreak: number;
  earnedRestDays30d: number;
  missedScheduledDays30d: number;
  scheduleAdherencePct: number | null;
  guiltFreeSummary: string;
}

export interface ReadinessEvaluation {
  score: number;
  level: 'primed' | 'normal' | 'low';
  label: string;
  recommendation: string;
  recommendStiffMode: boolean;
  recommendRecoveryDay: boolean;
}

export interface SupersetPairCheck {
  goodPair: boolean;
  label: string;
  note: string;
}

export interface MesoExerciseGain {
  exerciseId: string;
  exerciseName: string;
  startE1RM: number;
  peakE1RM: number;
  deltaUnits: number;
  deltaPct: number;
}

export interface MesoProgressSummary {
  completedSessions: number;
  totalGeneratedSessions: number;
  completedWorkingSets: number;
  totalTonnage: number;
  avgPainScore: number;
  topGains: MesoExerciseGain[];
}

export interface IntraSessionCoachHint {
  prTargetText: string | null;
  repDropAlert: string | null;
}

/**
 * Returns YYYY-MM-DD in the user's LOCAL timezone (avoids UTC next-day drift for late-evening logs).
 */
export function getLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Converts a stored ISO timestamp (e.g. UTC completedAt/startedAt) to local YYYY-MM-DD
 * so late-evening sessions stay on the user's local calendar day. Preserves bare YYYY-MM-DD strings.
 */
export function isoTimestampToLocalDate(rawIso?: string | null): string {
  if (!rawIso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawIso)) return rawIso;
  const d = new Date(rawIso);
  if (!Number.isFinite(d.getTime())) return rawIso.slice(0, 10);
  return getLocalIsoDate(d);
}

/**
 * Formats elapsed workout minutes cleanly (e.g. "45m", "2h 15m"); returns null for stale >=12h sessions.
 */
export function formatElapsedMinutes(minutes: number): string | null {
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes >= 720) return null;
  if (minutes < 120) return `${Math.round(minutes)}m`;
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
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
  barWeight?: number,
  customPlates?: number[]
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

  const defaultList = unit === 'lb' ? [45, 35, 25, 10, 5, 2.5] : [20, 15, 10, 5, 2.5, 1.25];
  const plates =
    customPlates && customPlates.length > 0
      ? Array.from(new Set(customPlates.filter((p) => Number.isFinite(p) && p > 0))).sort(
          (a, b) => b - a
        )
      : defaultList;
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
  excludeSessionId?: string,
  excludeRecoveryAndDeload = false
): ExerciseHistoryEntry[] {
  const entries: ExerciseHistoryEntry[] = [];

  for (const meso of mesocycles) {
    for (const sess of meso.sessions) {
      if (excludeSessionId && sess.id === excludeSessionId) continue;
      if (excludeRecoveryAndDeload && (sess.isDeload || sess.isRecoverySession)) continue;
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
    const aMs = new Date(a.date).getTime();
    const bMs = new Date(b.date).getTime();
    const dt = (Number.isFinite(aMs) ? aMs : 0) - (Number.isFinite(bMs) ? bMs : 0);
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
 * Looks up the athlete's most recent completed working weight for an exercise across
 * all saved mesocycles and computes a rounded starting target weight (e.g. 90% for Week 1 3-RIR ramp,
 * or 100% when adding/swapping mid-block).
 */
export function getSeedWeightFromHistory(
  exerciseId: string,
  mesocycles: Mesocycle[],
  increment: number,
  ratio = 0.9
): { weight: number; sourceLabel: string } | null {
  if (!mesocycles || mesocycles.length === 0) return null;
  const history = getExerciseHistory(exerciseId, mesocycles, undefined, true);
  const latest = history[history.length - 1];
  if (!latest || latest.topWeight <= 0) return null;
  const seeded = roundToIncrement(latest.topWeight * ratio, increment);
  if (seeded <= 0) return null;
  return {
    weight: seeded,
    sourceLabel: `${latest.topWeight} × ${latest.topReps}`,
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

  const rawStartMs = session.startedAt ? new Date(session.startedAt).getTime() : Date.now();
  const rawEndMs = session.completedAt ? new Date(session.completedAt).getTime() : Date.now();
  const startMs = Number.isFinite(rawStartMs) ? rawStartMs : Date.now();
  const endMs = Number.isFinite(rawEndMs) ? rawEndMs : Date.now();
  let durationMinutes = Math.max(1, Math.round(Math.max(0, endMs - startMs) / 60000));

  // If startedAt was left open from a previous day (>= 12h span), recover true gym duration from set completion timestamps when available
  if (durationMinutes >= 720) {
    const setTimes: number[] = [];
    for (const ex of session.exercises) {
      for (const st of ex.sets) {
        if (st.completed && st.completedAt) {
          const ms = new Date(st.completedAt).getTime();
          if (Number.isFinite(ms)) setTimes.push(ms);
        }
      }
    }
    if (setTimes.length >= 2) {
      const spanMin = Math.max(
        1,
        Math.round((Math.max(...setTimes) - Math.min(...setTimes)) / 60000)
      );
      if (spanMin < 720) durationMinutes = spanMin;
    } else if (setTimes.length === 1) {
      const spanMin = Math.max(1, Math.round(Math.abs(endMs - setTimes[0]) / 60000));
      if (spanMin < 720) durationMinutes = spanMin;
    }
  }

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
        if (sess.status === 'skipped') continue;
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
    if (sess.status === 'skipped') continue;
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
  const raw = value === null || value === undefined ? '' : String(value);
  const str = typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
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
      const dateStr = isoTimestampToLocalDate(sess.completedAt ?? sess.startedAt ?? meso.createdAt);
      for (const ex of sess.exercises) {
        const def = byId.get(ex.exerciseId);
        const exName = def?.name ?? ex.exerciseId;
        const muscleLabel = MUSCLE_LABELS[ex.muscle] ?? ex.muscle;

        for (const set of ex.sets) {
          if (!set.completed || set.isWarmup) continue;
          const w = set.weight ?? 0;
          const r = set.reps ?? 0;
          const e1rm = calculateE1RM(w, r);
          const setTypeLabel =
            set.technique === 'myo_rep'
              ? 'MyoRep'
              : set.technique === 'lengthened_partial'
                ? 'LengthenedPartial'
                : set.technique === 'drop_set' || set.isDownSet
                  ? 'DropSet'
                  : 'Working';
          rows.push(
            [
              dateStr,
              meso.name,
              sess.weekNumber,
              sess.dayName,
              exName,
              muscleLabel,
              set.setNumber,
              setTypeLabel,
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

/**
 * Pelland / Schoenfeld / RP Fractional Volume Model:
 * Primary muscle receives 1.0 set per working set; each synergist muscle receives 0.5 fractional set.
 */
export function calculateWeeklyEffectiveVolume(
  sessions: WorkoutSession[],
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile
): EffectiveVolumeRow[] {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const direct = new Map<MuscleGroup, number>();
  const indirect = new Map<MuscleGroup, number>();

  for (const sess of sessions) {
    if (sess.status === 'skipped') continue;
    for (const ex of sess.exercises) {
      direct.set(ex.muscle, (direct.get(ex.muscle) ?? 0) + ex.numSets);
      const def = byId.get(ex.exerciseId);
      if (def) {
        for (const sec of def.secondaryMuscles) {
          if (sec !== ex.muscle) {
            indirect.set(sec, (indirect.get(sec) ?? 0) + ex.numSets * 0.5);
          }
        }
      }
    }
  }

  const rows: EffectiveVolumeRow[] = [];
  for (const muscle of ALL_MUSCLES) {
    const d = direct.get(muscle) ?? 0;
    const ind = Number((indirect.get(muscle) ?? 0).toFixed(1));
    if (d === 0 && ind === 0) continue;

    const eff = Number((d + ind).toFixed(1));
    const landmarks = getAdaptedLandmarks(muscle, profile);

    let status: EffectiveVolumeRow['status'] = 'optimal';
    if (eff > landmarks.mrv) status = 'over_mrv';
    else if (eff >= landmarks.mrv - 1.5) status = 'near_mrv';
    else if (eff < landmarks.mev) status = 'below_mev';

    rows.push({
      muscle,
      directSets: d,
      indirectSets: ind,
      effectiveSets: eff,
      landmarks,
      status,
    });
  }

  return rows;
}

/**
 * Robinson et al. (2024) Proximity-to-Failure Stimulus Efficiency Model:
 * Scores completed working sets by RIR proximity (0-1 RIR = 1.0, 2 RIR = 0.92, 3 RIR = 0.82,
 * 4 RIR = 0.55, 5+ RIR = 0.35), highlighting how many sets truly drove hypertrophy.
 */
export function calculateStimulusQuality(
  sessions: WorkoutSession[]
): StimulusQualityReport {
  let totalCompletedSets = 0;
  let stimulatingSets = 0;
  let effectiveUnits = 0;
  let rirSum = 0;
  let rirCount = 0;
  let myoRep = 0;
  let lengthenedPartial = 0;
  let dropSet = 0;

  for (const sess of sessions) {
    if (sess.status === 'skipped') continue;
    for (const ex of sess.exercises) {
      for (const s of ex.sets) {
        if (s.isWarmup || !s.completed) continue;
        totalCompletedSets += 1;

        const rir = s.rir ?? s.targetRir;
        rirSum += rir;
        rirCount += 1;

        if (rir <= 3) stimulatingSets += 1;

        let weight =
          rir <= 1 ? 1.0 : rir === 2 ? 0.92 : rir === 3 ? 0.82 : rir === 4 ? 0.55 : 0.35;

        if (s.technique === 'myo_rep') {
          myoRep += 1;
          weight = Math.min(1.0, weight + 0.08);
        } else if (s.technique === 'lengthened_partial') {
          lengthenedPartial += 1;
          weight = Math.min(1.0, weight + 0.06);
        } else if (s.technique === 'drop_set' || s.isDownSet) {
          dropSet += 1;
        }

        effectiveUnits += weight;
      }
    }
  }

  return {
    totalCompletedSets,
    stimulatingSets,
    effectiveStimulusUnits: Number(effectiveUnits.toFixed(1)),
    efficiencyPct:
      totalCompletedSets > 0
        ? Math.round((effectiveUnits / totalCompletedSets) * 100)
        : 0,
    avgRir: rirCount > 0 ? Number((rirSum / rirCount).toFixed(1)) : null,
    techniqueCounts: {
      myoRep,
      lengthenedPartial,
      dropSet,
    },
  };
}

const GRADUATION_NEXT: Partial<Record<JointStatus, JointStatus>> = {
  avoid: 'recovering',
  recovering: 'sensitive',
  sensitive: 'healthy',
};

/**
 * Return-to-Training Rehab Ladder:
 * Suggests graduating a flagged joint down one severity tier when the athlete logs
 * >= 3 recent completed sessions loading that joint cleanly (<= 1/10 pain, no 24h flare-ups).
 */
export function getJointGraduationCandidates(
  profile: AthleteProfile,
  mesocycles: Mesocycle[],
  allExercises: ExerciseDefinition[],
  painHistory: PainEvent[] = []
): JointGraduationSuggestion[] {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const suggestions: JointGraduationSuggestion[] = [];

  const completedSessions = mesocycles
    .flatMap((m) => m.sessions)
    .filter((s) => s.status === 'completed' && !s.isDeload)
    .sort(
      (a, b) =>
        new Date(a.completedAt ?? a.startedAt ?? 0).getTime() -
        new Date(b.completedAt ?? b.startedAt ?? 0).getTime()
    );

  const anchorMs =
    completedSessions.length > 0
      ? completedSessions.reduce((latest, s) => {
          const ts = new Date(s.completedAt ?? s.startedAt ?? 0).getTime();
          return Number.isFinite(ts) && ts > latest ? ts : latest;
        }, 0) || Date.now()
      : Date.now();
  const fourteenDaysBeforeAnchor = anchorMs - 14 * 24 * 3600000;

  for (const joint of ALL_JOINTS) {
    const entry = profile.joints[joint];
    if (!entry || entry.status === 'healthy') continue;
    const nextStatus = GRADUATION_NEXT[entry.status];
    if (!nextStatus) continue;

    // Only recent high pain events (within 14 days of the latest completed session) block graduation
    const recentPain = painHistory.filter((ev) => {
      if (ev.joint !== joint || ev.painScore < 3) return false;
      const evMs = new Date(ev.timestamp).getTime();
      return !Number.isFinite(evMs) || evMs >= fourteenDaysBeforeAnchor;
    });

    let streak = 0;
    for (let i = completedSessions.length - 1; i >= 0; i--) {
      const sess = completedSessions[i];
      let loadedJoint = false;
      let hadPain = false;

      for (const ex of sess.exercises) {
        const def = byId.get(ex.exerciseId);
        const stress = def?.jointStress[joint] ?? 0;
        if (stress >= 1) {
          loadedJoint = true;
          if (ex.sets.some((s) => !s.isWarmup && s.completed && s.painScore >= 2)) {
            hadPain = true;
          }
        }
      }

      const fbFlared = Object.values(sess.feedback).some(
        (fb) =>
          fb.painJoint === joint &&
          (fb.jointPainMax >= 2 || fb.settledWithin24h === false)
      );

      if (hadPain || fbFlared) break;
      if (loadedJoint) streak += 1;
    }

    if (streak >= 3 && recentPain.length === 0) {
      suggestions.push({
        joint,
        currentStatus: entry.status,
        suggestedStatus: nextStatus,
        painFreeSessions: streak,
        rationale: `${JOINT_LABELS[joint]} completed ${streak} consecutive pain-free sessions (0–1/10, no 24h flares). Ready to progress from ${entry.status} → ${nextStatus}.`,
      });
    }
  }

  return suggestions;
}

/**
 * Converts bodyweight entries to the active unit, computes 7-day rolling average
 * and weekly % rate of change for lean hypertrophy bulk / cut pacing.
 */
export function analyzeBodyweightTrend(
  entries: BodyweightEntry[],
  targetUnit: WeightUnit
): BodyweightTrendReport {
  if (!entries || entries.length === 0) {
    return {
      latestWeight: null,
      sevenDayAvg: null,
      weeklyPctChange: null,
      paceStatus: 'insufficient',
      paceLabel: 'Log 2+ weigh-ins to track weekly rate of change',
      points: [],
    };
  }

  const normalized = entries
    .filter((e) => Number.isFinite(e.weight) && e.weight > 0)
    .map((e) => {
      const converted =
        e.unit === targetUnit
          ? e.weight
          : e.unit === 'lb'
            ? e.weight / 2.20462262
            : e.weight * 2.20462262;
      return {
        date: e.date,
        ms: new Date(e.date).getTime(),
        weight: Number(converted.toFixed(1)),
      };
    })
    .filter((e) => Number.isFinite(e.ms))
    .sort((a, b) => a.ms - b.ms);

  if (normalized.length === 0) {
    return {
      latestWeight: null,
      sevenDayAvg: null,
      weeklyPctChange: null,
      paceStatus: 'insufficient',
      paceLabel: 'Log 2+ weigh-ins to track weekly rate of change',
      points: [],
    };
  }

  const latest = normalized[normalized.length - 1];
  const sevenDaysMs = 7 * 24 * 3600000;
  // Strictly < 7 days gives a true 7-day rolling window (days 0..6) disjoint from >= 7 days prior
  const recent7 = normalized.filter((e) => latest.ms - e.ms < sevenDaysMs);
  const sevenDayAvg = Number(
    (recent7.reduce((sum, e) => sum + e.weight, 0) / recent7.length).toFixed(1)
  );

  // Compare latest 7-day average against a disjoint prior baseline (>= 7 days earlier)
  const priorWindow = normalized.filter((e) => latest.ms - e.ms >= sevenDaysMs);
  let weeklyPctChange: number | null = null;
  if (priorWindow.length > 0) {
    const baseline = priorWindow[priorWindow.length - 1];
    const weeksSpan = Math.max(0.5, (latest.ms - baseline.ms) / sevenDaysMs);
    const pct = ((sevenDayAvg - baseline.weight) / baseline.weight) * 100;
    weeklyPctChange = Number((pct / weeksSpan).toFixed(2));
  } else if (normalized.length >= 2) {
    const first = normalized[0];
    const spanDays = Math.max(1, (latest.ms - first.ms) / (24 * 3600000));
    const weeksSpan = Math.max(0.5, spanDays / 7);
    const pct = ((latest.weight - first.weight) / first.weight) * 100;
    weeklyPctChange = Number((pct / weeksSpan).toFixed(2));
  }

  let paceStatus: BodyweightTrendReport['paceStatus'] = 'insufficient';
  let paceLabel = 'Log weigh-ins across 1–2 weeks to calibrate pace';

  if (weeklyPctChange !== null) {
    if (weeklyPctChange > 0.6) {
      paceStatus = 'fast_gain';
      paceLabel = `+${weeklyPctChange}%/wk — Fast surplus (consider trimming ~150 kcal to keep gains lean)`;
    } else if (weeklyPctChange >= 0.2) {
      paceStatus = 'lean_bulk';
      paceLabel = `+${weeklyPctChange}%/wk — Ideal lean hypertrophy surplus (0.2–0.5%/wk)`;
    } else if (weeklyPctChange > -0.25) {
      paceStatus = 'maintenance';
      paceLabel = `${weeklyPctChange >= 0 ? '+' : ''}${weeklyPctChange}%/wk — Maintenance / Recomposition zone`;
    } else if (weeklyPctChange >= -0.85) {
      paceStatus = 'optimal_cut';
      paceLabel = `${weeklyPctChange}%/wk — Muscle-sparing fat loss pace (-0.25 to -0.8%/wk)`;
    } else {
      paceStatus = 'rapid_cut';
      paceLabel = `${weeklyPctChange}%/wk — Rapid deficit (protect recovery & joints, keep protein high)`;
    }
  }

  const points = normalized.slice(-12).map((e) => ({
    label: e.date.slice(5), // MM-DD
    value: e.weight,
  }));

  return {
    latestWeight: latest.weight,
    sevenDayAvg,
    weeklyPctChange,
    paceStatus,
    paceLabel,
    points,
  };
}

/**
 * Builds an 8-week (56-day) training consistency heatmap calendar with guilt-free
 * recovery-aware streaks (planned rest days up to 3 days between workouts count!).
 */
export function getTrainingConsistencyCalendar(
  mesocycles: Mesocycle[],
  weeksBack = 8,
  nowMs: number = Date.now(),
  dailyRecoveryDates: string[] = []
): ConsistencyCalendarReport {
  const totalDays = Math.max(14, weeksBack * 7);
  const byDate = new Map<string, { completed: number; deload: number; pr: boolean }>();
  const recoverySet = new Set(dailyRecoveryDates);

  const completedSessions = mesocycles
    .flatMap((m) => m.sessions)
    .filter((s) => s.status === 'completed');

  // Collect dates of unrecovered skipped/missed scheduled workouts for accurate calendar & adherence
  const missedScheduledDates = new Set<string>();
  for (const m of mesocycles) {
    const shiftedKeys = new Set(
      m.sessions
        .filter((s) => s.rescheduledFromDayIndex !== undefined)
        .map((s) => `${s.weekNumber}:${s.rescheduledFromDayIndex}`)
    );
    for (const s of m.sessions) {
      if (
        s.status === 'skipped' &&
        s.scheduledDate &&
        s.skipReason !== 'rescheduled_shift' &&
        s.skipReason !== 'rescheduled_compress' &&
        !shiftedKeys.has(`${s.weekNumber}:${s.dayIndex}`)
      ) {
        missedScheduledDates.add(s.scheduledDate);
      }
    }
  }

  // Track chronological best e1RM per exercise to highlight PR sessions
  const sortedChron = [...completedSessions].sort(
    (a, b) =>
      new Date(a.completedAt ?? a.startedAt ?? 0).getTime() -
      new Date(b.completedAt ?? b.startedAt ?? 0).getTime()
  );
  const runningBest = new Map<string, number>();

  for (const sess of sortedChron) {
    const rawIso = sess.completedAt ?? sess.startedAt;
    if (!rawIso) continue;
    const dateKey = isoTimestampToLocalDate(rawIso);
    if (!dateKey) continue;
    const cur = byDate.get(dateKey) ?? { completed: 0, deload: 0, pr: false };

    let hitPr = false;
    for (const ex of sess.exercises) {
      let bestHere = 0;
      for (const s of ex.sets) {
        if (!s.isWarmup && s.completed && s.weight && s.reps) {
          const e1 = calculateE1RM(s.weight, s.reps);
          if (e1 > bestHere) bestHere = e1;
        }
      }
      if (bestHere > 0) {
        const prev = runningBest.get(ex.exerciseId) ?? 0;
        if (prev > 0 && bestHere > prev) {
          hitPr = true;
        }
        if (bestHere > prev) {
          runningBest.set(ex.exerciseId, bestHere);
        }
      }
    }

    if (sess.isDeload || sess.isRecoverySession) cur.deload += 1;
    else cur.completed += 1;
    if (hitPr) cur.pr = true;
    byDate.set(dateKey, cur);
  }

  const endDay = new Date(nowMs);
  endDay.setHours(12, 0, 0, 0);
  const days: ConsistencyDayCell[] = [];
  let workoutsLast30Days = 0;
  let earnedRestDays30d = 0;
  let missedScheduledDays30d = 0;
  let daysSinceLastWorkout = 999;

  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(endDay.getTime() - i * 24 * 3600000);
    const dateStr = getLocalIsoDate(d);
    const info = byDate.get(dateStr);
    const count = info ? info.completed + info.deload : 0;
    if (i < 30) workoutsLast30Days += count;

    let status: ConsistencyDayCell['status'] = 'empty';
    if (info) {
      if (info.pr) status = 'pr';
      else if (info.completed > 0) status = 'completed';
      else if (info.deload > 0) status = 'deload';
      daysSinceLastWorkout = 0;
    } else if (missedScheduledDates.has(dateStr)) {
      status = 'missed';
      daysSinceLastWorkout += 1;
      if (i < 30) missedScheduledDays30d += 1;
    } else {
      daysSinceLastWorkout += 1;
      // Planned recovery days (up to 3 days post-workout) or logged recovery pillar days earn rest credit
      if (daysSinceLastWorkout <= 3 || recoverySet.has(dateStr)) {
        status = 'rest_earned';
        if (i < 30) earnedRestDays30d += 1;
      }
    }
    days.push({ date: dateStr, status, sessionCount: count });
  }

  const totalScheduled30d = workoutsLast30Days + missedScheduledDays30d;
  const scheduleAdherencePct =
    totalScheduled30d > 0
      ? Math.round((workoutsLast30Days / totalScheduled30d) * 100)
      : null;

  // Count consecutive 7-day rolling weeks with >= 1 completed session
  let activeWeeksStreak = 0;
  for (let w = 0; w < weeksBack; w++) {
    const sliceEnd = days.length - w * 7;
    const sliceStart = Math.max(0, sliceEnd - 7);
    const hasSession = days.slice(sliceStart, sliceEnd).some((c) => c.sessionCount > 0);
    if (hasSession) {
      activeWeeksStreak += 1;
    } else if (w > 0) {
      break;
    }
  }

  // Guilt-free streak: consecutive days on schedule where workouts AND earned rest days count
  // (auto-detected missed workouts pause the streak cleanly so accuracy stays honest)
  let guiltFreeDaysStreak = 0;
  let startIdx = days.length - 1;
  // Allow today to still be empty before today's session if yesterday was active/rest_earned
  if (
    startIdx > 0 &&
    days[startIdx].status === 'empty' &&
    days[startIdx - 1].status !== 'empty' &&
    days[startIdx - 1].status !== 'missed'
  ) {
    startIdx -= 1;
  }
  for (let idx = startIdx; idx >= 0; idx--) {
    if (days[idx].status !== 'empty' && days[idx].status !== 'missed') {
      guiltFreeDaysStreak += 1;
    } else {
      break;
    }
  }

  const guiltFreeSummary =
    guiltFreeDaysStreak > 0
      ? `${guiltFreeDaysStreak}-day guilt-free streak (${earnedRestDays30d} earned rest${
          missedScheduledDays30d > 0 ? `, ${missedScheduledDays30d} skipped` : ''
        } in 30d)${scheduleAdherencePct !== null ? ` • ${scheduleAdherencePct}% adherence` : ''} — planned rest counts, missed days stay honest.`
      : missedScheduledDays30d > 0
        ? `${missedScheduledDays30d} scheduled day${missedScheduledDays30d === 1 ? '' : 's'} skipped in 30d — log your next session or make up a missed day to restart your streak.`
        : 'Complete your first workout to start a guilt-free streak — planned rest & recovery days never break it.';

  return {
    days,
    totalWorkouts: completedSessions.length,
    activeWeeksStreak,
    workoutsLast30Days,
    guiltFreeDaysStreak,
    earnedRestDays30d,
    missedScheduledDays30d,
    scheduleAdherencePct,
    guiltFreeSummary,
  };
}

const READINESS_POINTS: Record<ReadinessLevel, number> = {
  great: 2,
  normal: 1,
  low: 0,
};

export function scoreReadiness(
  sleep: ReadinessLevel,
  energy: ReadinessLevel,
  joints: ReadinessLevel
): SessionReadiness {
  return {
    sleep,
    energy,
    joints,
    score: READINESS_POINTS[sleep] + READINESS_POINTS[energy] + READINESS_POINTS[joints],
  };
}

export function evaluateReadiness(readiness: SessionReadiness): ReadinessEvaluation {
  const { score, joints } = readiness;
  if (score <= 1) {
    return {
      score,
      level: 'low',
      label: 'Beat Up — Recovery Priority',
      recommendation:
        'Very low readiness today. Switch to a Recovery Day (50% sets, 70% load @ 4 RIR) or enable +1 RIR buffer to protect joints.',
      recommendStiffMode: true,
      recommendRecoveryDay: true,
    };
  }
  if (score <= 2 || joints === 'low') {
    return {
      score,
      level: 'low',
      label: 'Stiff / Fatigued (+1 RIR Recommended)',
      recommendation:
        'Joints or energy feel sluggish. Enable Stiff Today (+1 RIR) — you keep ~95% hypertrophy stimulus while cutting tendon strain.',
      recommendStiffMode: true,
      recommendRecoveryDay: false,
    };
  }
  if (score >= 5) {
    return {
      score,
      level: 'primed',
      label: 'Primed — Full Green Light',
      recommendation:
        'Sleep, energy, and joints feel crisp. Great day to push clean technique and chase rep/load progression.',
      recommendStiffMode: false,
      recommendRecoveryDay: false,
    };
  }
  return {
    score,
    level: 'normal',
    label: 'Normal Readiness',
    recommendation: 'Train as prescribed at your target RIR with controlled eccentrics.',
    recommendStiffMode: false,
    recommendRecoveryDay: false,
  };
}

const ANTAGONIST_PAIRS: [MuscleGroup, MuscleGroup][] = [
  ['chest', 'back_lats'],
  ['chest', 'back_upper'],
  ['chest', 'rear_delts'],
  ['front_delts', 'back_lats'],
  ['front_delts', 'back_upper'],
  ['biceps', 'triceps'],
  ['quads', 'hamstrings'],
  ['quads', 'calves'],
  ['hamstrings', 'calves'],
  ['side_delts', 'calves'],
  ['side_delts', 'abs'],
  ['biceps', 'calves'],
  ['triceps', 'abs'],
];

/**
 * Evaluates whether pairing two exercises in a superset is antagonist / non-competing
 * (saves 25-35% session time without sacrificing hypertrophy stimulus).
 */
export function areExercisesAntagonistSafe(
  a: Pick<ExerciseDefinition, 'primaryMuscle' | 'secondaryMuscles' | 'axialLoad'>,
  b: Pick<ExerciseDefinition, 'primaryMuscle' | 'secondaryMuscles' | 'axialLoad'>
): SupersetPairCheck {
  if (a.primaryMuscle === b.primaryMuscle) {
    return {
      goodPair: false,
      label: 'Same Muscle (Compound Set)',
      note: 'Both target the same muscle — expect heavy local fatigue and rep drop-off vs. antagonist pairing.',
    };
  }
  if (a.axialLoad === 'high' && b.axialLoad === 'high') {
    return {
      goodPair: false,
      label: 'High Axial Overlap',
      note: 'Pairing two heavy spinal-loading lifts taxes the lower back and cardiovascular system.',
    };
  }

  const isAntagonist = ANTAGONIST_PAIRS.some(
    ([m1, m2]) =>
      (a.primaryMuscle === m1 && b.primaryMuscle === m2) ||
      (a.primaryMuscle === m2 && b.primaryMuscle === m1)
  );
  if (isAntagonist) {
    return {
      goodPair: true,
      label: 'Ideal Antagonist Pair',
      note: 'Non-competing muscles let one side recover while you train the other — cuts workout time ~30% with full growth.',
    };
  }

  const sharesSynergist =
    a.secondaryMuscles.includes(b.primaryMuscle) ||
    b.secondaryMuscles.includes(a.primaryMuscle);
  if (sharesSynergist) {
    return {
      goodPair: false,
      label: 'Synergist Overlap',
      note: 'One exercise pre-fatigues a synergist of the other — keep rest slightly longer if grip or arms tire.',
    };
  }

  return {
    goodPair: true,
    label: 'Non-Competing Pair',
    note: 'Independent muscle groups — efficient time-saving superset with minimal fatigue crossover.',
  };
}

/**
 * Summarizes block-wide hypertrophy progress (session adherence, working sets, tonnage,
 * average joint pain, and multi-week e1RM strength gains) across a mesocycle.
 */
export function summarizeMesoProgress(
  meso: Mesocycle,
  allExercises: ExerciseDefinition[]
): MesoProgressSummary {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  let completedSessions = 0;
  let completedWorkingSets = 0;
  let totalTonnage = 0;
  let painSum = 0;
  let painCount = 0;

  // Map exerciseId -> chronological week e1RM entries (excluding deload)
  const e1rmByEx = new Map<string, { week: number; e1rm: number }[]>();

  const sortedSessions = [...meso.sessions].sort(
    (a, b) => a.weekNumber - b.weekNumber || a.dayIndex - b.dayIndex
  );

  for (const sess of sortedSessions) {
    if (sess.status === 'completed') {
      completedSessions += 1;
    }
    for (const ex of sess.exercises) {
      let sessionBestE1 = 0;
      for (const s of ex.sets) {
        if (s.isWarmup || !s.completed) continue;
        completedWorkingSets += 1;
        const w = s.weight ?? 0;
        const r = s.reps ?? 0;
        totalTonnage += w * r;
        painSum += s.painScore ?? 0;
        painCount += 1;
        if (!sess.isDeload && w > 0 && r > 0) {
          const e1 = calculateE1RM(w, r);
          if (e1 > sessionBestE1) sessionBestE1 = e1;
        }
      }
      if (sessionBestE1 > 0 && !sess.isDeload) {
        const list = e1rmByEx.get(ex.exerciseId) ?? [];
        list.push({ week: sess.weekNumber, e1rm: sessionBestE1 });
        e1rmByEx.set(ex.exerciseId, list);
      }
    }
  }

  const topGains: MesoExerciseGain[] = [];
  for (const [exerciseId, entries] of e1rmByEx.entries()) {
    if (entries.length < 2) continue;
    const startE1RM = entries[0].e1rm;
    const peakE1RM = Math.max(...entries.slice(1).map((e) => e.e1rm));
    const deltaUnits = peakE1RM - startE1RM;
    if (startE1RM > 0 && deltaUnits !== 0) {
      const deltaPct = Number(((deltaUnits / startE1RM) * 100).toFixed(1));
      topGains.push({
        exerciseId,
        exerciseName: byId.get(exerciseId)?.name ?? exerciseId,
        startE1RM,
        peakE1RM,
        deltaUnits,
        deltaPct,
      });
    }
  }

  topGains.sort((a, b) => b.deltaPct - a.deltaPct);

  return {
    completedSessions,
    totalGeneratedSessions: meso.sessions.length,
    completedWorkingSets,
    totalTonnage: Math.round(totalTonnage),
    avgPainScore: painCount > 0 ? Number((painSum / painCount).toFixed(2)) : 0,
    topGains: topGains.slice(0, 5),
  };
}

/**
 * Live Intra-Session Coach:
 * 1) Computes exact weight/rep target to beat last session's e1RM (PR target pill).
 * 2) Detects sharp mid-workout rep drop-offs (>=30% drop at equal weight between consecutive sets)
 *    to recommend +60s rest or a 10% load adjustment immediately.
 */
export function evaluateIntraSessionSet(
  exercise: SessionExercise,
  workingSets: SetLog[],
  allMesocycles: Mesocycle[],
  activeSessionId: string,
  unit: WeightUnit
): IntraSessionCoachHint {
  const prs = getExercisePRs(exercise.exerciseId, allMesocycles, activeSessionId);

  let prTargetText: string | null = null;
  if (prs.bestE1RM > 0) {
    const refWeight =
      workingSets[0]?.weight ??
      (workingSets[0]?.targetWeight > 0
        ? workingSets[0].targetWeight
        : prs.lastSession?.topWeight ?? 0);

    if (refWeight > 0) {
      let neededReps = 0;
      for (let r = 1; r <= 35; r++) {
        if (calculateE1RM(refWeight, r) > prs.bestE1RM) {
          neededReps = r;
          break;
        }
      }
      if (neededReps > 0 && neededReps <= Math.max(exercise.targetMaxReps + 3, 25)) {
        prTargetText = `PR Target: ${refWeight} ${unit} × ${neededReps} reps beats e1RM ${prs.bestE1RM}`;
      } else {
        const bumped = roundToIncrement(refWeight + exercise.increment, exercise.increment);
        prTargetText = `PR Target: bump to ${bumped} ${unit} × ${exercise.targetMinReps} reps`;
      }
    }
  }

  let repDropAlert: string | null = null;
  const completed = workingSets.filter(
    (s) => !s.isDownSet && s.completed && s.weight !== null && s.reps !== null && s.reps > 0
  );
  if (completed.length >= 2) {
    const prev = completed[completed.length - 2];
    const curr = completed[completed.length - 1];
    if (
      prev.weight !== null &&
      curr.weight !== null &&
      curr.weight <= prev.weight &&
      prev.reps !== null &&
      curr.reps !== null &&
      prev.reps >= 6
    ) {
      const dropRatio = (prev.reps - curr.reps) / prev.reps;
      if (dropRatio >= 0.3) {
        const dropPct = Math.round(dropRatio * 100);
        const dropWeight = roundToIncrement(curr.weight * 0.9, exercise.increment);
        repDropAlert = `Coach Intra-Set Cue: Reps dropped -${dropPct}% (${prev.reps} → ${curr.reps}). Rest +60s longer or drop to ${dropWeight} ${unit} on your next set to preserve high-tension reps.`;
      }
    }
  }

  return { prTargetText, repDropAlert };
}

/**
 * Returns the completed working sets from the most recent prior session of `exerciseId`
 * (excluding `excludeSessionId`) so each set row can show an inline "Last Week Ghost" reference.
 */
export function getPreviousSessionWorkingSets(
  exerciseId: string,
  mesocycles: Mesocycle[],
  excludeSessionId?: string
): SetLog[] {
  const history = getExerciseHistory(exerciseId, mesocycles, excludeSessionId, true);
  if (history.length === 0) return [];
  const latest = history[history.length - 1];
  return latest.sets
    .filter((s) => !s.isWarmup && !s.isDownSet && s.completed)
    .sort((a, b) => a.setNumber - b.setNumber);
}

export interface UnilateralStrengthGapReport {
  weakerSide: 'left' | 'right';
  avgGap: number;
  alert: string;
}

/**
 * Detects consistent left-vs-right unilateral rep asymmetry (>=2 reps average gap)
 * from split L/R rep logs to guide post-injury rehab and symmetry work.
 */
export function analyzeUnilateralStrengthGap(
  sets: SetLog[]
): UnilateralStrengthGapReport | null {
  const splitSets = sets.filter(
    (s) =>
      !s.isWarmup &&
      s.completed &&
      typeof s.leftReps === 'number' &&
      typeof s.rightReps === 'number' &&
      s.leftReps > 0 &&
      s.rightReps > 0
  );
  if (splitSets.length === 0) return null;

  const totalDiff = splitSets.reduce(
    (sum, s) => sum + ((s.leftReps as number) - (s.rightReps as number)),
    0
  );
  const avgDiff = totalDiff / splitSets.length;
  if (Math.abs(avgDiff) < 2) return null;

  const weakerSide: 'left' | 'right' = avgDiff < 0 ? 'left' : 'right';
  const avgGap = Number(Math.abs(avgDiff).toFixed(1));
  return {
    weakerSide,
    avgGap,
    alert: `Unilateral Strength Gap (${avgGap} reps weaker on ${weakerSide} side): Start every unilateral set with your ${weakerSide} side first and cap the stronger side at matching reps.`,
  };
}

export interface EquivalentRepHint {
  direction: 'lighter' | 'heavier';
  minReps: number;
  maxReps: number;
  summary: string;
}

/**
 * When a lifter grabs a different weight than prescribed (e.g. target dumbbells are taken
 * or cable stack jump is large, >=8% difference), computes an Epley-matched equivalent rep range
 * to preserve hypertrophy stimulus at the same RIR.
 */
export function computeEquivalentRepRange(
  targetWeight: number,
  actualWeight: number,
  targetMinReps: number,
  targetMaxReps: number
): EquivalentRepHint | null {
  if (
    !Number.isFinite(targetWeight) ||
    !Number.isFinite(actualWeight) ||
    targetWeight <= 0 ||
    actualWeight <= 0
  ) {
    return null;
  }
  const diffRatio = Math.abs(actualWeight - targetWeight) / targetWeight;
  if (diffRatio < 0.08) return null;

  const solveReps = (baseReps: number): number => {
    const refE1rm = targetWeight * (1 + baseReps / 30);
    const equiv = Math.round(((refE1rm / actualWeight) - 1) * 30);
    return Math.max(4, Math.min(35, equiv));
  };

  const eqMin = solveReps(targetMinReps);
  const eqMax = Math.max(eqMin, solveReps(targetMaxReps));
  if (eqMin === targetMinReps && eqMax === targetMaxReps) return null;

  const direction: 'lighter' | 'heavier' = actualWeight < targetWeight ? 'lighter' : 'heavier';
  const rangeStr = eqMin === eqMax ? `${eqMin}` : `${eqMin}–${eqMax}`;
  return {
    direction,
    minReps: eqMin,
    maxReps: eqMax,
    summary:
      direction === 'lighter'
        ? `Lighter load → aim ~${rangeStr} reps to match tension`
        : `Heavier load → aim ~${rangeStr} reps (keep joint-safe RIR)`,
  };
}
