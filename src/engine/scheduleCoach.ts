import { JOINT_LABELS, MUSCLE_LABELS } from '../data/constants';
import {
  AthleteProfile,
  DailyRecoveryEntry,
  DailySorenessEntry,
  ExerciseDefinition,
  JointRegion,
  Mesocycle,
  MuscleGroup,
  PainEvent,
  ReadinessLevel,
  SessionExercise,
  WorkoutSession,
} from '../types/models';
import {
  calculateWeeklyEffectiveVolume,
  getLocalIsoDate,
  getSeedWeightFromHistory,
  isoTimestampToLocalDate,
  scoreReadiness,
} from './analytics';
import {
  analyzeIntraMuscularDivisions,
  analyzePersonalSfrCurves,
  forecastAutoDeload,
  getExerciseFunctionalDivisions,
} from './biomechanicsLab';
import { buildTimedExpressSession } from './coachingSuite';
import { buildRecoverySession } from './deload';
import { checkMuscleRecoverySpacing, shouldSuggestDeloadOrRecovery } from './feedback';
import { assessExerciseSafety, recommendJointFriendlySwaps } from './injuryAdvisor';
import { getAdaptedLandmarks } from './landmarks';
import { auditWeeklyJointLoad, detectStaleOrPainfulExercises } from './proCoach';
import {
  generateWarmupSets,
  getEffectiveExerciseIncrement,
  roundToIncrement,
} from './progression';
import { getAgeAdjustedRepRange } from './rirAndMeso';
import {
  findZeroLossSwapForDivision,
  getSessionVolumeStatus,
} from './swapImpact';

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Sensible default weekly training weekdays (0=Sun..6=Sat) by split frequency.
 */
export function getDefaultWeekdaysForCount(daysCount: number): number[] {
  const clamped = Math.max(1, Math.min(7, Math.round(daysCount)));
  switch (clamped) {
    case 1:
      return [1];
    case 2:
      return [1, 4];
    case 3:
      return [1, 3, 5];
    case 4:
      return [1, 2, 4, 5];
    case 5:
      return [1, 2, 3, 5, 6];
    case 6:
      return [1, 2, 3, 4, 5, 6];
    default:
      return [0, 1, 2, 3, 4, 5, 6];
  }
}

function parseLocalNoon(isoDate: string): Date {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  }
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
}

/**
 * Adds whole calendar days to a local YYYY-MM-DD date string safely across DST boundaries.
 */
export function addLocalDays(isoDate: string, days: number): string {
  const d = parseLocalNoon(isoDate);
  d.setDate(d.getDate() + days);
  return getLocalIsoDate(d);
}

/**
 * Whole calendar days elapsed from `fromIso` to `toIso` (positive when `toIso` is later).
 */
export function diffLocalDays(fromIso: string, toIso: string): number {
  const a = parseLocalNoon(fromIso).getTime();
  const b = parseLocalNoon(toIso).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * Returns local weekday index (0=Sun..6=Sat) for a YYYY-MM-DD string.
 */
export function getWeekdayForIso(isoDate: string): number {
  return parseLocalNoon(isoDate).getDay();
}

/**
 * Compact gym-floor date pill label ("Today", "Yesterday", "Mon 12/28", etc.).
 */
export function formatShortScheduleDate(
  isoDate?: string,
  todayIso: string = getLocalIsoDate()
): string {
  if (!isoDate) return '';
  const diff = diffLocalDays(todayIso, isoDate);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  const d = parseLocalNoon(isoDate);
  return `${WEEKDAY_SHORT[d.getDay()]} ${d.getMonth() + 1}/${d.getDate()}`;
}

/**
 * Returns a sorted, unique weekday list sized to match `neededCount` sessions/week.
 */
export function resolveWeekdaysForCount(
  preferred: number[] | undefined,
  neededCount: number
): number[] {
  const safeCount = Math.max(1, Math.min(7, neededCount));
  const clean = Array.from(
    new Set(
      (preferred ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    )
  ).sort((a, b) => a - b);

  if (clean.length === safeCount) return clean;
  if (clean.length > safeCount) return clean.slice(0, safeCount);

  // Fill remaining slots from the default spread without duplicating existing choices
  const defaults = getDefaultWeekdaysForCount(safeCount);
  const merged = new Set(clean);
  for (const wd of defaults) {
    if (merged.size >= safeCount) break;
    merged.add(wd);
  }
  for (let wd = 1; wd <= 7 && merged.size < safeCount; wd++) {
    merged.add(wd % 7);
  }
  return Array.from(merged).sort((a, b) => a - b);
}

/**
 * Finds the next local YYYY-MM-DD date strictly on or after `startIso` whose weekday is in `allowedWeekdays`.
 */
function findNextMatchingDate(startIso: string, allowedWeekdays: Set<number>): string {
  let cursor = startIso;
  for (let i = 0; i < 14; i++) {
    if (allowedWeekdays.has(getWeekdayForIso(cursor))) {
      return cursor;
    }
    cursor = addLocalDays(cursor, 1);
  }
  return startIso;
}

/**
 * Assigns chronological local `YYYY-MM-DD` `scheduledDate` values to a week's sessions
 * using the athlete's preferred weekdays.
 */
export function assignScheduledDatesToWeek(
  sessions: WorkoutSession[],
  preferredWeekdays: number[] | undefined,
  anchorIso: string,
  forceRemap = false
): WorkoutSession[] {
  if (sessions.length === 0) return sessions;
  const canonicalCount =
    sessions.filter((s) => s.rescheduledFromDayIndex === undefined).length ||
    sessions.length;
  const explicitWeekdays = Array.from(
    new Set(
      (preferredWeekdays ?? []).filter(
        (d) => Number.isInteger(d) && d >= 0 && d <= 6
      )
    )
  ).sort((a, b) => a - b);
  const weekdays =
    explicitWeekdays.length > 0
      ? explicitWeekdays
      : getDefaultWeekdaysForCount(canonicalCount);
  const allowed = new Set(weekdays);

  const sorted = [...sessions].sort((a, b) => a.dayIndex - b.dayIndex);
  const assignedById = new Map<string, string>();
  let cursor = anchorIso;

  for (const sess of sorted) {
    // Completed or already-skipped sessions keep their real/recorded date unless missing
    if (sess.status === 'completed') {
      const realDate =
        isoTimestampToLocalDate(sess.completedAt ?? sess.startedAt) ||
        sess.scheduledDate ||
        cursor;
      assignedById.set(sess.id, realDate);
      const nextDay = addLocalDays(realDate, 1);
      if (diffLocalDays(cursor, nextDay) > 0) cursor = nextDay;
      continue;
    }

    if (sess.status === 'skipped' && sess.scheduledDate) {
      assignedById.set(sess.id, sess.scheduledDate);
      const nextDay = addLocalDays(sess.scheduledDate, 1);
      if (diffLocalDays(cursor, nextDay) > 0) cursor = nextDay;
      continue;
    }

    if (!forceRemap && sess.scheduledDate) {
      assignedById.set(sess.id, sess.scheduledDate);
      const nextDay = addLocalDays(sess.scheduledDate, 1);
      if (diffLocalDays(cursor, nextDay) > 0) cursor = nextDay;
      continue;
    }

    const picked = findNextMatchingDate(cursor, allowed);
    assignedById.set(sess.id, picked);
    cursor = addLocalDays(picked, 1);
  }

  return sessions.map((s) => {
    const nextDate = assignedById.get(s.id);
    if (!nextDate || nextDate === s.scheduledDate) return s;
    return { ...s, scheduledDate: nextDate };
  });
}

export interface ScheduleReconcileResult {
  meso: Mesocycle;
  changed: boolean;
  /** Sessions newly auto-marked as missed during this reconciliation pass */
  newlyAutoSkipped: WorkoutSession[];
  /** All auto-missed sessions in the current week that have not been shifted/compressed/made up yet */
  unrecoveredMissed: WorkoutSession[];
  /** Whole days since the athlete's most recent completed workout across all mesocycles (null if none yet) */
  daysSinceLastWorkout: number | null;
  /** True if today has a non-skipped session scheduled or completed */
  isTrainingDayToday: boolean;
  /** Next open planned/in-progress session in the current week */
  nextOpenSession: WorkoutSession | null;
}

function hasAnyCompletedWorkingSet(session: WorkoutSession): boolean {
  return session.exercises.some((ex) =>
    ex.sets.some((st) => !st.isWarmup && st.completed)
  );
}

/**
 * Automatically ensures the active week has accurate local calendar dates and
 * detects any overdue or out-of-order skipped workouts without ever touching
 * sessions that have logged working sets.
 */
export function reconcileMesocycleSchedule(
  meso: Mesocycle,
  allMesocycles: Mesocycle[],
  profile: AthleteProfile,
  todayIso: string = getLocalIsoDate(),
  nowIso: string = new Date().toISOString()
): ScheduleReconcileResult {
  let changed = false;
  const currentWeekSessions = meso.sessions
    .filter((s) => s.weekNumber === meso.currentWeek)
    .sort((a, b) => a.dayIndex - b.dayIndex);

  // 1. Backfill missing scheduledDate smoothly on current week (upgrade-safe: open sessions anchor at todayIso)
  const missingDates = currentWeekSessions.some((s) => !s.scheduledDate);
  let workingSessions = meso.sessions;
  if (missingDates && currentWeekSessions.length > 0) {
    const datedWeek = assignScheduledDatesToWeek(
      currentWeekSessions,
      profile.trainingWeekdays,
      todayIso,
      false
    );
    const byId = new Map(datedWeek.map((s) => [s.id, s]));
    workingSessions = meso.sessions.map((s) => {
      const updated = byId.get(s.id);
      if (updated && updated.scheduledDate !== s.scheduledDate) {
        changed = true;
        return updated;
      }
      return s;
    });
  }

  // 2. Automatic Missed-Day Detection (calendar overdue + out-of-order skip)
  const autoSkipEnabled = profile.autoSkipMissedDays !== false;
  const graceDays = profile.autoSkipGraceDays ?? 1;
  const newlyAutoSkipped: WorkoutSession[] = [];

  const curWeekUpdated = workingSessions
    .filter((s) => s.weekNumber === meso.currentWeek)
    .sort((a, b) => a.dayIndex - b.dayIndex);

  const highestCompletedCanonicalDay = curWeekUpdated.reduce((maxDay, s) => {
    if (s.status === 'completed' && s.rescheduledFromDayIndex === undefined) {
      return Math.max(maxDay, s.dayIndex);
    }
    return maxDay;
  }, -1);

  if (autoSkipEnabled && curWeekUpdated.length > 0) {
    const toAutoSkipIds = new Set<string>();

    for (const s of curWeekUpdated) {
      if (s.status === 'completed' || s.status === 'skipped') continue;
      if (hasAnyCompletedWorkingSet(s)) continue;

      const isOverdueByCalendar =
        Boolean(s.scheduledDate) &&
        diffLocalDays(s.scheduledDate!, todayIso) >= graceDays;

      const isPassedOutOfOrder =
        s.rescheduledFromDayIndex === undefined &&
        s.madeUpOnDate !== todayIso &&
        highestCompletedCanonicalDay > s.dayIndex &&
        (!s.scheduledDate || diffLocalDays(s.scheduledDate, todayIso) >= 0);

      if (isOverdueByCalendar || isPassedOutOfOrder) {
        toAutoSkipIds.add(s.id);
      }
    }

    if (toAutoSkipIds.size > 0) {
      changed = true;
      workingSessions = workingSessions.map((s) => {
        if (!toAutoSkipIds.has(s.id)) return s;
        const skippedSess: WorkoutSession = {
          ...s,
          status: 'skipped',
          skipReason: 'auto_missed',
          autoSkippedAt: nowIso,
          sessionNote:
            s.sessionNote ||
            `Auto-detected missed workout (scheduled ${formatShortScheduleDate(s.scheduledDate, todayIso)}).`,
        };
        newlyAutoSkipped.push(skippedSess);
        return skippedSess;
      });
    }
  }

  const finalMeso: Mesocycle = changed ? { ...meso, sessions: workingSessions } : meso;
  const finalWeek = finalMeso.sessions
    .filter((s) => s.weekNumber === finalMeso.currentWeek)
    .sort((a, b) => a.dayIndex - b.dayIndex);

  // An auto-missed session is "unrecovered" if it hasn't been shifted to a later copy this week
  const shiftedSources = new Set(
    finalWeek
      .filter((s) => s.rescheduledFromDayIndex !== undefined)
      .map((s) => s.rescheduledFromDayIndex!)
  );
  const unrecoveredMissed = finalWeek.filter(
    (s) =>
      s.status === 'skipped' &&
      s.skipReason === 'auto_missed' &&
      !shiftedSources.has(s.dayIndex)
  );

  // Days since last completed workout across all mesocycles
  let latestCompletedDate: string | null = null;
  for (const m of allMesocycles) {
    const sessList = m.id === finalMeso.id ? finalMeso.sessions : m.sessions;
    for (const s of sessList) {
      if (s.status !== 'completed') continue;
      const d = isoTimestampToLocalDate(s.completedAt ?? s.startedAt);
      if (d && (!latestCompletedDate || d > latestCompletedDate)) {
        latestCompletedDate = d;
      }
    }
  }
  const daysSinceLastWorkout = latestCompletedDate
    ? Math.max(0, diffLocalDays(latestCompletedDate, todayIso))
    : null;

  const isTrainingDayToday = finalWeek.some(
    (s) =>
      s.status !== 'skipped' &&
      (s.scheduledDate === todayIso ||
        isoTimestampToLocalDate(s.completedAt ?? s.startedAt) === todayIso)
  );

  const nextOpenSession =
    finalWeek.find((s) => s.status !== 'completed' && s.status !== 'skipped') ?? null;

  return {
    meso: finalMeso,
    changed,
    newlyAutoSkipped,
    unrecoveredMissed,
    daysSinceLastWorkout,
    isTrainingDayToday,
    nextOpenSession,
  };
}

/**
 * Re-maps future open sessions in the active week when the athlete updates their training weekdays.
 */
export function remapActiveWeekSchedule(
  meso: Mesocycle,
  weekdays: number[],
  todayIso: string = getLocalIsoDate()
): Mesocycle {
  const currentWeek = meso.sessions
    .filter((s) => s.weekNumber === meso.currentWeek)
    .sort((a, b) => a.dayIndex - b.dayIndex);
  if (currentWeek.length === 0) return meso;

  const remapped = assignScheduledDatesToWeek(currentWeek, weekdays, todayIso, true);
  const byId = new Map(remapped.map((s) => [s.id, s]));
  return {
    ...meso,
    sessions: meso.sessions.map((s) => byId.get(s.id) ?? s),
  };
}

/**
 * Restores a skipped (auto-missed or manual) session so the lifter can make it up today.
 */
export function unskipAndMakeUpSession(
  meso: Mesocycle,
  sessionId: string,
  todayIso: string = getLocalIsoDate()
): Mesocycle {
  return {
    ...meso,
    sessions: meso.sessions.map((s) =>
      s.id !== sessionId
        ? s
        : {
            ...s,
            status: 'planned',
            scheduledDate: todayIso,
            madeUpOnDate: todayIso,
            skipReason: undefined,
            autoSkippedAt: undefined,
            sessionNote: s.sessionNote?.startsWith('Auto-detected missed workout')
              ? undefined
              : s.sessionNote,
          }
    ),
  };
}

/**
 * Marks an auto-missed session as acknowledged/manual skip so Coach stops prompting to make it up.
 */
export function acknowledgeSkippedSession(
  meso: Mesocycle,
  sessionId: string
): Mesocycle {
  return {
    ...meso,
    sessions: meso.sessions.map((s) =>
      s.id !== sessionId
        ? s
        : {
            ...s,
            status: 'skipped',
            skipReason: 'manual',
          }
    ),
  };
}

function cloneSessionExercises(exercises: SessionExercise[]): SessionExercise[] {
  return exercises.map((ex) => ({
    ...ex,
    sets: ex.sets.map((st) => ({ ...st })),
  }));
}

/**
 * Hands-On Coach Re-Entry Buffer after a >= 6-day layoff:
 * Scales uncompleted working loads by 90% and adds +1 RIR stiffness buffer (both flag and set targets) with 1-tap Undo.
 */
export function applyCoachReEntryBuffer(session: WorkoutSession): WorkoutSession {
  const snapshot = session.preAdapterExercises ?? cloneSessionExercises(session.exercises);
  const bufferedRir = Math.min(4, session.targetRir + 1);
  const scaledExercises: SessionExercise[] = session.exercises.map((ex) => ({
    ...ex,
    coachNote: 'Coach Re-Entry Buffer (-10% load, +1 RIR) to protect tendons after time off.',
    sets: ex.sets.map((st) => {
      if (st.isWarmup || st.completed) return st;
      const baseW = st.weight ?? st.targetWeight ?? 0;
      const nextW = baseW > 0 ? roundToIncrement(baseW * 0.9, ex.increment) : baseW;
      return {
        ...st,
        targetWeight: nextW,
        weight: nextW > 0 ? nextW : st.weight,
        targetRir: Math.max(st.targetRir, bufferedRir),
      };
    }),
  }));

  return {
    ...session,
    preAdapterExercises: snapshot,
    preAdapterTargetRir: session.preAdapterTargetRir ?? session.targetRir,
    preAdapterStiffToday: session.preAdapterStiffToday ?? Boolean(session.stiffToday),
    stiffToday: true,
    gymModeLabel: 'Coach Re-Entry (-10% / +1 RIR)',
    exercises: scaledExercises,
  };
}

/**
 * Hands-On Coach Soreness Trim:
 * Trims 1 uncompleted working set (min 2) on exercises targeting sore/under-recovered muscles,
 * preserving 1-tap Undo via `preAdapterExercises`.
 */
export function applyCoachTrimSoreMuscles(
  session: WorkoutSession,
  soreMuscles: MuscleGroup[]
): WorkoutSession {
  const soreSet = new Set(soreMuscles);
  if (soreSet.size === 0) return session;
  const snapshot = session.preAdapterExercises ?? cloneSessionExercises(session.exercises);

  let trimmedCount = 0;
  const trimmed: SessionExercise[] = session.exercises.map((ex) => {
    if (!soreSet.has(ex.muscle)) return ex;
    const warmups = ex.sets.filter((s) => s.isWarmup);
    const working = ex.sets.filter((s) => !s.isWarmup && !s.isDownSet);
    const downSets = ex.sets.filter((s) => !s.isWarmup && s.isDownSet);
    if (working.length <= 2) return ex;
    const lastUncompletedIdx = [...working].reverse().findIndex((s) => !s.completed);
    if (lastUncompletedIdx === -1) return ex;
    trimmedCount += 1;
    const removeIdx = working.length - 1 - lastUncompletedIdx;
    const nextWorking = working
      .filter((_, idx) => idx !== removeIdx)
      .map((s, idx) => ({ ...s, setNumber: idx + 1 }));
    return {
      ...ex,
      numSets: nextWorking.length,
      coachNote: `Coach trimmed 1 set (${MUSCLE_LABELS[ex.muscle]} sore/recovering) — keep crisp form.`,
      sets: [...warmups, ...nextWorking, ...downSets],
    };
  });

  if (trimmedCount === 0) return session;

  return {
    ...session,
    preAdapterExercises: snapshot,
    preAdapterTargetRir: session.preAdapterTargetRir ?? session.targetRir,
    preAdapterStiffToday: session.preAdapterStiffToday ?? Boolean(session.stiffToday),
    gymModeLabel: 'Coach Soreness Trim',
    exercises: trimmed,
  };
}

export interface CoachCheckInInput {
  session: WorkoutSession;
  feeling: 'primed' | 'normal' | 'beat_up';
  timeBudget: 'full' | 30 | 20;
  flareJoint: JointRegion | null;
  allExercises: ExerciseDefinition[];
  profile: AthleteProfile;
  painHistory: PainEvent[];
  allMesocycles?: Mesocycle[];
}

export interface CoachCheckInResult {
  session: WorkoutSession;
  summary: string;
  changesCount: number;
}

/**
 * Interactive 10-Second Hands-On Coach Check-In:
 * Immediately tailors today's workout to readiness, time budget, and any acute joint flare-up.
 */
export function applyCoachDailyCheckInPlan({
  session,
  feeling,
  timeBudget,
  flareJoint,
  allExercises,
  profile,
  painHistory,
  allMesocycles = [],
}: CoachCheckInInput): CoachCheckInResult {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const levelMap: Record<CoachCheckInInput['feeling'], ReadinessLevel> = {
    primed: 'great',
    normal: 'normal',
    beat_up: 'low',
  };
  const readiness = scoreReadiness(
    levelMap[feeling],
    levelMap[feeling],
    flareJoint ? 'low' : levelMap[feeling]
  );

  const originalStiff = session.preAdapterStiffToday ?? Boolean(session.stiffToday);
  let updated: WorkoutSession = {
    ...session,
    readiness,
  };
  const notes: string[] = [];
  let changesCount = 0;

  // 1. Acute joint flare-up auto-swaps (highest priority for safety)
  if (flareJoint) {
    const snapshot = updated.preAdapterExercises ?? cloneSessionExercises(updated.exercises);
    let swapped = 0;
    const nextExercises = updated.exercises.map((slot) => {
      const def = byId.get(slot.exerciseId);
      if (!def || (def.jointStress[flareJoint] ?? 0) < 2) return slot;
      if (slot.sets.some((s) => !s.isWarmup && s.completed)) return slot;
      const swaps = recommendJointFriendlySwaps(
        def,
        allExercises,
        profile,
        flareJoint,
        1,
        painHistory
      );
      const best = swaps[0];
      if (!best) return slot;
      swapped += 1;
      const repSafety = assessExerciseSafety(best.exercise, profile, painHistory);
      const adjRange = getAgeAdjustedRepRange(
        best.exercise.defaultRepRange,
        profile.ageTier,
        repSafety.level
      );
      const newInc = getEffectiveExerciseIncrement(best.exercise, profile);
      const histSeed = getSeedWeightFromHistory(
        best.exercise.id,
        allMesocycles,
        newInc,
        1.0
      );
      const seedWt = histSeed?.weight ?? 0;
      const keptWorking = slot.sets
        .filter((s) => !s.isWarmup && !s.isDownSet)
        .map((s, idx) => ({
          ...s,
          setNumber: idx + 1,
          side: 'both' as const,
          targetWeight: seedWt,
          weight: seedWt > 0 ? seedWt : null,
          targetRepsMin: adjRange.min,
          targetRepsMax: adjRange.max,
          painScore: 0,
          leftReps: undefined,
          rightReps: undefined,
          technique: undefined,
        }));
      const warmups =
        seedWt > 0
          ? generateWarmupSets(seedWt, newInc, best.exercise, profile)
          : [];
      return {
        ...slot,
        exerciseId: best.exercise.id,
        muscle: best.exercise.primaryMuscle,
        targetMinReps: adjRange.min,
        targetMaxReps: adjRange.max,
        increment: newInc,
        numSets: Math.max(1, keptWorking.length),
        lastWeight: seedWt > 0 ? seedWt : null,
        swappedFromId: def.id,
        swapReason: `Coach Check-In ${JOINT_LABELS[flareJoint]} guard: ${best.rationale}`,
        eccentricOverride: '3s controlled eccentric (joint check-in guard)',
        coachNote: histSeed
          ? `Coach swapped ${def.name} → ${best.exercise.name} (seeded from ${histSeed.sourceLabel}) to protect your ${JOINT_LABELS[flareJoint].toLowerCase()} today.`
          : `Coach swapped ${def.name} → ${best.exercise.name} to protect your ${JOINT_LABELS[flareJoint].toLowerCase()} today — start light & controlled.`,
        sets: [...warmups, ...keptWorking],
      };
    });
    if (swapped > 0) {
      updated = {
        ...updated,
        preAdapterExercises: snapshot,
        preAdapterTargetRir: updated.preAdapterTargetRir ?? updated.targetRir,
        preAdapterStiffToday: originalStiff,
        gymModeLabel: `Coach ${JOINT_LABELS[flareJoint]} Guard`,
        exercises: nextExercises,
      };
      notes.push(`swapped ${swapped} ${JOINT_LABELS[flareJoint].toLowerCase()}-heavy lift${swapped > 1 ? 's' : ''}`);
      changesCount += swapped;
    }
    if (!updated.stiffToday) {
      const bufferedRir = Math.min(4, updated.targetRir + 1);
      updated = {
        ...updated,
        preAdapterExercises: updated.preAdapterExercises ?? snapshot,
        preAdapterTargetRir: updated.preAdapterTargetRir ?? updated.targetRir,
        preAdapterStiffToday: originalStiff,
        gymModeLabel: updated.gymModeLabel ?? `Coach ${JOINT_LABELS[flareJoint]} Guard`,
        stiffToday: true,
        exercises: updated.exercises.map((ex) => ({
          ...ex,
          sets: ex.sets.map((st) =>
            st.isWarmup || st.completed
              ? st
              : { ...st, targetRir: Math.max(st.targetRir, bufferedRir) }
          ),
        })),
      };
      notes.push('added +1 RIR joint buffer');
      changesCount += 1;
    }
  }

  // 2. Beat-up readiness -> Recovery Day or Express shortener
  if (feeling === 'beat_up') {
    updated = {
      ...buildRecoverySession(updated, allExercises),
      preAdapterStiffToday: originalStiff,
    };
    notes.push('switched to Recovery Day (50% sets / 70% load @ 4 RIR)');
    changesCount += 1;
  } else if (timeBudget === 20 || timeBudget === 30) {
    updated = {
      ...buildTimedExpressSession(updated, timeBudget, allExercises),
      preAdapterStiffToday: originalStiff,
    };
    notes.push(`shortened workout to ${timeBudget}-min Express supersets`);
    changesCount += 1;
  }

  const summary =
    notes.length > 0
      ? `Coach Game Plan applied: ${notes.join(', ')}. (1-tap Undo available anytime.)`
      : feeling === 'primed'
        ? 'Green light! You feel primed — push clean technique and chase rep/load PRs today.'
        : 'Readiness logged — train as prescribed with controlled 2–3s eccentrics.';

  return { session: updated, summary, changesCount };
}

// ==================== HANDS-ON EXECUTABLE COACH DIRECTIVES ====================

export type CoachExecutableAction =
  | { type: 'makeup_missed'; sessionId: string }
  | { type: 'shift_missed'; sessionId: string }
  | { type: 'compress_missed'; sessionId: string }
  | { type: 'dismiss_missed'; sessionId: string }
  | { type: 'apply_reentry' }
  | { type: 'trim_sore_sets'; muscles: MuscleGroup[] }
  | { type: 'enable_stiff_buffer' }
  | { type: 'switch_recovery_day' }
  | { type: 'apply_express'; minutes: 20 | 30 }
  | {
      type: 'swap_exercise';
      oldExerciseId: string;
      replacement: ExerciseDefinition;
      reason: string;
    }
  | {
      type: 'add_exercise_today';
      exercise: ExerciseDefinition;
      sets: number;
      reason: string;
    }
  | { type: 'start_early_deload' }
  | { type: 'advance_week' };

export interface HandsOnCoachDirective {
  id: string;
  priority: 'urgent' | 'high' | 'medium' | 'positive';
  badge: string;
  title: string;
  message: string;
  primaryButton?: { label: string; action: CoachExecutableAction };
  secondaryButton?: { label: string; action: CoachExecutableAction };
  tertiaryButton?: { label: string; action: CoachExecutableAction };
}

export interface BuildDirectivesInput {
  meso: Mesocycle | null;
  activeSession: WorkoutSession | null;
  allMesocycles: Mesocycle[];
  profile: AthleteProfile;
  allExercises: ExerciseDefinition[];
  painHistory: PainEvent[];
  dailyRecoveryLog: DailyRecoveryEntry[];
  dailySorenessLog: DailySorenessEntry[];
  scheduleStatus: ScheduleReconcileResult | null;
  todayIso?: string;
}

/**
 * Synthesizes real-time schedule, layoff gap, soreness, joint pain, SFR decay,
 * fatigue risk, and dormant muscle divisions into concrete 1-tap Coach Actions.
 */
export function buildHandsOnCoachDirectives({
  meso,
  activeSession,
  allMesocycles,
  profile,
  allExercises,
  painHistory,
  dailyRecoveryLog,
  dailySorenessLog,
  scheduleStatus,
  todayIso = getLocalIsoDate(),
}: BuildDirectivesInput): HandsOnCoachDirective[] {
  const directives: HandsOnCoachDirective[] = [];
  if (!meso) return directives;

  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const currentWeekSessions = meso.sessions
    .filter((s) => s.weekNumber === meso.currentWeek)
    .sort((a, b) => a.dayIndex - b.dayIndex);

  // 1. Auto-Detected Missed / Skipped Day Recovery (Highest Priority)
  const missed = scheduleStatus?.unrecoveredMissed[0];
  if (missed) {
    const whenLabel = formatShortScheduleDate(missed.scheduledDate, todayIso);
    const hasOpenRemaining = currentWeekSessions.some(
      (s) => s.id !== missed.id && s.status !== 'completed' && s.status !== 'skipped'
    );
    directives.push({
      id: `missed-${missed.id}`,
      priority: 'urgent',
      badge: 'Auto-Detected Skip',
      title: `Missed ${missed.dayName} (${whenLabel || 'earlier'})`,
      message: `I automatically marked ${missed.dayName} as skipped so your weekly volume & progression stay accurate. Want to make it up today, move it to the end of the week, or keep moving forward?`,
      primaryButton: {
        label: 'Make Up Today',
        action: { type: 'makeup_missed', sessionId: missed.id },
      },
      secondaryButton: {
        label: hasOpenRemaining ? 'Compress Priority' : 'Shift to End of Week',
        action: hasOpenRemaining
          ? { type: 'compress_missed', sessionId: missed.id }
          : { type: 'shift_missed', sessionId: missed.id },
      },
      tertiaryButton: {
        label: 'Keep Skipped',
        action: { type: 'dismiss_missed', sessionId: missed.id },
      },
    });
  }

  // 2. Return-From-Layoff Protection (>= 6 days since last completed workout)
  if (
    scheduleStatus?.daysSinceLastWorkout !== null &&
    scheduleStatus !== null &&
    scheduleStatus.daysSinceLastWorkout >= 6 &&
    activeSession &&
    activeSession.status !== 'completed' &&
    activeSession.status !== 'skipped' &&
    !activeSession.isDeload &&
    !activeSession.isRecoverySession &&
    !activeSession.gymModeLabel?.includes('Re-Entry')
  ) {
    directives.push({
      id: 'layoff-reentry',
      priority: 'high',
      badge: `${scheduleStatus.daysSinceLastWorkout}d Layoff Guard`,
      title: 'Welcome Back — Protect Tendons Today',
      message: `It's been ${scheduleStatus.daysSinceLastWorkout} days since your last logged workout. Let me apply a 1-tap Re-Entry Buffer (-10% load, +1 RIR) so you spark growth without severe soreness or joint flare-ups.`,
      primaryButton: {
        label: 'Apply Re-Entry (-10% / +1 RIR)',
        action: { type: 'apply_reentry' },
      },
      secondaryButton: {
        label: 'Just +1 RIR Buffer',
        action: { type: 'enable_stiff_buffer' },
      },
    });
  }

  // 3. Proactive Deload Trigger
  const jointAudit = auditWeeklyJointLoad(meso, allExercises, profile);
  const spikeCount = jointAudit.metrics.filter((m) => m.status === 'spike_warning').length;
  const acwrs = jointAudit.metrics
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
    spikeCount,
    maxAcwr
  );
  const deloadPrompt = shouldSuggestDeloadOrRecovery(meso, profile);
  if (
    meso.currentWeek < meso.totalWeeks &&
    (forecast.weeksUntilDeload === 0 || deloadPrompt?.type === 'early_deload')
  ) {
    directives.push({
      id: 'proactive-deload',
      priority: 'urgent',
      badge: `Fatigue Risk ${forecast.riskScore}/100`,
      title: 'Coach Call: Pull Your Deload Forward',
      message: forecast.recommendation,
      primaryButton: {
        label: 'Start Proactive Deload Now',
        action: { type: 'start_early_deload' },
      },
      secondaryButton:
        activeSession &&
        !activeSession.isRecoverySession &&
        activeSession.status !== 'completed' &&
        activeSession.status !== 'skipped'
          ? {
              label: 'Switch Today to Recovery Day',
              action: { type: 'switch_recovery_day' },
            }
          : undefined,
    });
  }

  // 4. Painful / Stale / Negative-SFR Lift -> 1-Tap Coach Auto-Swap
  const staleAlerts = detectStaleOrPainfulExercises(
    meso,
    allMesocycles,
    allExercises,
    profile,
    painHistory
  );
  const sfrAlerts = analyzePersonalSfrCurves(meso, allMesocycles, allExercises);
  const topStale = staleAlerts.find((s) => Boolean(s.recommendedSwap));
  if (topStale && topStale.recommendedSwap) {
    directives.push({
      id: `swap-${topStale.exerciseId}`,
      priority: topStale.reason === 'repeated_pain' ? 'urgent' : 'high',
      badge: topStale.reason === 'repeated_pain' ? 'Joint Protection Swap' : 'Plateau Fix',
      title: `Swap ${topStale.exerciseName} → ${topStale.recommendedSwap.name}`,
      message: `${topStale.detail} Ready to swap across this week in 1 tap.`,
      primaryButton: {
        label: `Swap to ${topStale.recommendedSwap.name}`,
        action: {
          type: 'swap_exercise',
          oldExerciseId: topStale.exerciseId,
          replacement: topStale.recommendedSwap,
          reason: `Hands-On Coach swap: ${topStale.detail}`,
        },
      },
    });
  } else if (sfrAlerts.length > 0) {
    const topSfr = sfrAlerts[0];
    const origDef = byId.get(topSfr.exerciseId);
    const swap = origDef
      ? recommendJointFriendlySwaps(origDef, allExercises, profile, undefined, 1, painHistory)[0]
      : undefined;
    if (origDef && swap) {
      directives.push({
        id: `sfr-retire-${origDef.id}`,
        priority: 'high',
        badge: 'SFR Retirement',
        title: `Retire Stale Lift: ${origDef.name}`,
        message: `${topSfr.reason} Swap to ${swap.exercise.name} (SFR ${swap.exercise.sfrScore}/10) for fresh stimulus.`,
        primaryButton: {
          label: `Swap to ${swap.exercise.name}`,
          action: {
            type: 'swap_exercise',
            oldExerciseId: origDef.id,
            replacement: swap.exercise,
            reason: `Coach SFR Retirement: ${topSfr.reason}`,
          },
        },
      });
    }
  }

  // 5. Sore / Under-Recovered Muscles in Today's Workout -> 1-Tap Volume Trim
  if (
    activeSession &&
    activeSession.status !== 'completed' &&
    activeSession.status !== 'skipped' &&
    !activeSession.isDeload &&
    !activeSession.isRecoverySession &&
    activeSession.gymModeLabel !== 'Coach Soreness Trim'
  ) {
    const todaySoreRatings =
      dailySorenessLog.find((e) => e.date === todayIso)?.ratings ?? {};
    const spacingAlerts = checkMuscleRecoverySpacing(
      activeSession,
      meso,
      profile,
      Date.now(),
      dailySorenessLog
    );
    const sessionMuscles = new Set(activeSession.exercises.map((e) => e.muscle));
    const soreInSession = new Set<MuscleGroup>();
    for (const [m, rating] of Object.entries(todaySoreRatings) as [MuscleGroup, number][]) {
      if (rating >= 2 && sessionMuscles.has(m)) soreInSession.add(m);
    }
    for (const al of spacingAlerts) {
      if (sessionMuscles.has(al.muscle)) soreInSession.add(al.muscle);
    }
    const soreList = Array.from(soreInSession);
    const hasTrimmableSets = activeSession.exercises.some(
      (ex) =>
        soreInSession.has(ex.muscle) &&
        ex.sets.filter((s) => !s.isWarmup && !s.isDownSet).length >= 3
    );
    if (soreList.length > 0 && (hasTrimmableSets || !activeSession.stiffToday)) {
      const names = soreList.map((m) => MUSCLE_LABELS[m]).join(', ');
      directives.push({
        id: `sore-${soreList.join('-')}`,
        priority: 'high',
        badge: 'Live Recovery Auto-Reg',
        title: `${names} Still Recovering Today`,
        message: `You logged soreness or <48h turnaround on ${names}. Let me trim 1 set on those lifts or add a +1 RIR buffer so you grow instead of digging a recovery hole.`,
        primaryButton: hasTrimmableSets
          ? {
              label: `Trim 1 Set on ${soreList.length === 1 ? MUSCLE_LABELS[soreList[0]] : 'Sore Muscles'}`,
              action: { type: 'trim_sore_sets', muscles: soreList },
            }
          : {
              label: 'Apply +1 RIR Buffer',
              action: { type: 'enable_stiff_buffer' },
            },
        secondaryButton:
          hasTrimmableSets && !activeSession.stiffToday
            ? {
                label: '+1 RIR Buffer Instead',
                action: { type: 'enable_stiff_buffer' },
              }
            : undefined,
      });
    }
  }

  // 6. Dormant Intra-Muscular Fiber Division -> Swap-First, then Volume- & Fractional-MRV-Guarded Same-Split Quick-Fix
  if (
    activeSession &&
    activeSession.status !== 'completed' &&
    activeSession.status !== 'skipped' &&
    !activeSession.isDeload &&
    !activeSession.isRecoverySession
  ) {
    const volStatus = getSessionVolumeStatus(activeSession, profile);
    const { budget } = volStatus;
    const divisions = analyzeIntraMuscularDivisions(currentWeekSessions, allExercises);
    const weeklyEffective = calculateWeeklyEffectiveVolume(
      currentWeekSessions,
      allExercises,
      profile
    );
    const weeklyEffByMuscle = new Map(
      weeklyEffective.map((r) => [r.muscle, r.effectiveSets])
    );
    const existingIds = new Set(activeSession.exercises.map((e) => e.exerciseId));
    const equipSet = new Set(profile.equipment);
    // Strictly match muscles already scheduled TODAY so we never violate 48-72h split recovery spacing
    const todayMuscles = new Set(activeSession.exercises.map((e) => e.muscle));

    const todayDormantList = divisions
      .filter((row) => todayMuscles.has(row.muscle))
      .flatMap((row) =>
        row.divisions
          .filter((d) => d.status === 'dormant')
          .map((div) => ({ row, div }))
      );

    let emittedDormant = false;
    // Priority A: Zero-extra-set, zero-loss 1-for-1 Swap (safe even when at session volume cap!)
    for (const { row, div } of todayDormantList) {
      const zeroLossSwap = findZeroLossSwapForDivision(
        activeSession,
        currentWeekSessions,
        row.muscle,
        div.id,
        allExercises,
        profile,
        painHistory
      );
      if (zeroLossSwap) {
        directives.push({
          id: `dormant-${div.id}`,
          priority: 'medium',
          badge: 'Swap First • 0 Extra Sets',
          title: `Target Dormant ${div.label}`,
          message: `${row.muscleLabel} (${div.label}) has 0 sets this week. Swap ${zeroLossSwap.oldName} → ${zeroLossSwap.replacement.name} to activate it with zero extra sets or junk volume.`,
          primaryButton: {
            label: `Swap → ${zeroLossSwap.replacement.name} (0 extra sets)`,
            action: {
              type: 'swap_exercise',
              oldExerciseId: zeroLossSwap.oldExerciseId,
              replacement: zeroLossSwap.replacement,
              reason: `Swap-First Coach: targets dormant ${div.label} with zero extra fatigue.`,
            },
          },
        });
        emittedDormant = true;
        break;
      }
    }

    // Priority B: Today Bonus Add ONLY when ALL 4 volume & fractional MRV caps pass
    const hasSessionHeadroom =
      !volStatus.isOverBudget &&
      volStatus.exerciseCount < budget.maxExercises &&
      volStatus.totalWorkingSets + 2 <= budget.maxTotalWorkingSets;

    if (!emittedDormant && hasSessionHeadroom) {
      const dormantCandidate = todayDormantList.find(({ row }) => {
        const todaySetsForMuscle = volStatus.setsByMuscle.get(row.muscle) ?? 0;
        const lm = getAdaptedLandmarks(row.muscle, profile);
        const curWeeklyEff = weeklyEffByMuscle.get(row.muscle) ?? 0;
        return (
          todaySetsForMuscle + 2 <= budget.maxSetsPerMuscle &&
          curWeeklyEff + 2 <= lm.mrv
        );
      });

      if (dormantCandidate) {
        const matchedEx = allExercises
          .filter((e) => {
            if (e.primaryMuscle !== dormantCandidate.row.muscle || existingIds.has(e.id)) {
              return false;
            }
            return getExerciseFunctionalDivisions(e).some(
              (d) => d.id === dormantCandidate.div.id
            );
          })
          .map((ex) => {
            const safety = assessExerciseSafety(ex, profile, painHistory);
            const score =
              ex.sfrScore * 5 +
              (equipSet.has(ex.equipment) ? 30 : -30) +
              (safety.level === 'safe' ? 25 : safety.level === 'modify' ? 10 : -50);
            return { ex, score, safety };
          })
          .filter((c) => c.safety.level !== 'avoid')
          .sort((a, b) => b.score - a.score)[0];

        if (matchedEx) {
          directives.push({
            id: `dormant-${dormantCandidate.div.id}`,
            priority: 'medium',
            badge: 'Today Bonus • Cap Safe',
            title: `Target Dormant ${dormantCandidate.div.label}`,
            message: `${dormantCandidate.row.muscleLabel} (${dormantCandidate.div.label}) has 0 sets this week and today has volume headroom (${volStatus.totalWorkingSets}/${budget.maxTotalWorkingSets} sets). Add 2 bonus sets of ${matchedEx.ex.name} (today only).`,
            primaryButton: {
              label: `+ Add ${matchedEx.ex.name} (2 sets · Today Only)`,
              action: {
                type: 'add_exercise_today',
                exercise: matchedEx.ex,
                sets: 2,
                reason: `Today Bonus: targets dormant ${dormantCandidate.div.label}.`,
              },
            },
          });
        }
      }
    }
  }

  // 7. All-Week Done -> Prompt Next Week Generation
  const allWeekClosed =
    currentWeekSessions.length > 0 &&
    currentWeekSessions.every((s) => s.status === 'completed' || s.status === 'skipped');
  if (allWeekClosed && meso.currentWeek < meso.totalWeeks) {
    directives.push({
      id: 'advance-next-week',
      priority: 'positive',
      badge: `Week ${meso.currentWeek} Complete`,
      title: `Ready to Prescribe Week ${meso.currentWeek + 1}`,
      message: `All Week ${meso.currentWeek} sessions are accounted for. Let me compute your Week ${meso.currentWeek + 1} weights, reps, and volume adjustments now.`,
      primaryButton: {
        label: `Generate Week ${meso.currentWeek + 1}`,
        action: { type: 'advance_week' },
      },
    });
  }

  return directives;
}
