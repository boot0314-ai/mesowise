import { describe, expect, it } from 'vitest';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import {
  createInitialAppState,
  exportPartnerSnapshotCode,
  parsePartnerSnapshotCode,
} from '../../storage/db';
import { Mesocycle, PartnerSnapshot, SessionExercise, WorkoutSession } from '../../types/models';
import {
  getLocalIsoDate,
  getTrainingConsistencyCalendar,
  isoTimestampToLocalDate,
} from '../analytics';
import { restoreOriginalSession } from '../deload';
import { advanceToNextWeek } from '../mesoGenerator';
import {
  answerCoachQuestion,
  autoRescheduleWeek,
  buildTimedExpressSession,
  estimateSessionMinutes,
  explainExerciseTarget,
  formatEffortLabel,
  generateSmartPlan,
  parseHealthSyncImport,
  parseVoiceSetCommand,
  exportHealthWorkoutsCsv,
} from '../coachingSuite';

function makeSlot(id: string, exerciseId: string, muscle: SessionExercise['muscle'], sets = 3): SessionExercise {
  return {
    id,
    exerciseId,
    muscle,
    progressionType: 'double',
    targetMinReps: 8,
    targetMaxReps: 15,
    increment: 5,
    startNumSets: sets,
    numSets: sets,
    lastWeight: 135,
    weightIncreasedThisWeek: false,
    sets: Array.from({ length: sets }, (_, i) => ({
      id: `${id}-s${i + 1}`,
      setNumber: i + 1,
      side: 'both' as const,
      targetWeight: 135,
      targetRepsMin: 8,
      targetRepsMax: 15,
      targetRir: 2,
      weight: 135,
      reps: null,
      rir: null,
      painScore: 0,
      completed: false,
    })),
  };
}

function makePlannedSession(id: string, dayIndex: number, dayName: string, exercises: SessionExercise[]): WorkoutSession {
  return {
    id,
    mesoId: 'm1',
    weekNumber: 1,
    dayIndex,
    dayName,
    isDeload: false,
    isRecoverySession: false,
    targetRir: 2,
    status: 'planned',
    exercises,
    feedback: {},
  };
}

describe('MesoWise v15 Complete Coaching, Focus, Voice & Accessibility Suite', () => {
  it('generates personalized Smart Plans by experience, schedule, session length, and gear', () => {
    const profile = createInitialAppState().profile;
    profile.equipment = ['dumbbell', 'cable', 'bodyweight'];
    profile.joints.lower_back = { status: 'avoid', notes: 'disc', painBaseline: 4 };

    const shortBeginner = generateSmartPlan({
      experienceLevel: 'beginner',
      daysPerWeek: 3,
      sessionMinutes: 30,
      profile,
      allExercises: BUILTIN_EXERCISES,
    });
    expect(shortBeginner.days).toHaveLength(3);
    expect(shortBeginner.days[0].slots.length).toBeLessThanOrEqual(4);
    expect(shortBeginner.recommendedWeeks).toBe(4);

    const longAdvanced = generateSmartPlan({
      experienceLevel: 'advanced',
      daysPerWeek: 5,
      sessionMinutes: 60,
      profile,
      allExercises: BUILTIN_EXERCISES,
    });
    expect(longAdvanced.days).toHaveLength(5);
    expect(longAdvanced.days[0].slots.length).toBeGreaterThanOrEqual(5);
  });

  it('shortens sessions cleanly for 20m and 30m time budgets while preserving undo', () => {
    const profile = createInitialAppState().profile;
    const fullSess = makePlannedSession('s1', 1, 'Upper A', [
      makeSlot('e1', 'machine_chest_press', 'chest', 4),
      makeSlot('e2', 'chest_supported_row', 'back_upper', 4),
      makeSlot('e3', 'cable_lateral_raise', 'side_delts', 3),
      makeSlot('e4', 'incline_dumbbell_curl', 'biceps', 3),
      makeSlot('e5', 'overhead_cable_triceps_extension', 'triceps', 3),
      makeSlot('e6', 'face_pull', 'rear_delts', 3),
    ]);
    const fullMin = estimateSessionMinutes(fullSess, profile);
    const express30 = buildTimedExpressSession(fullSess, 30, BUILTIN_EXERCISES);
    const express20 = buildTimedExpressSession(fullSess, 20, BUILTIN_EXERCISES);

    expect(express30.isExpressSession).toBe(true);
    expect(express30.expressMinutes).toBe(30);
    expect(express30.preAdapterExercises).toHaveLength(6);
    expect(express30.exercises.length).toBeLessThanOrEqual(5);
    expect(express20.expressMinutes).toBe(20);
    expect(express20.exercises.length).toBeLessThanOrEqual(4);
    expect(estimateSessionMinutes(express20, profile)).toBeLessThan(fullMin);
    const restored = restoreOriginalSession(express30);
    expect(restored.isExpressSession).toBe(false);
    expect(restored.expressMinutes).toBeUndefined();
  });

  it('auto-reschedules missed days via compress and shift without penalty', () => {
    const s1 = makePlannedSession('d1', 1, 'Upper A', [
      makeSlot('u1', 'machine_chest_press', 'chest', 3),
      makeSlot('u2', 'chest_supported_row', 'back_upper', 3),
    ]);
    const s2 = makePlannedSession('d2', 2, 'Lower A', [
      makeSlot('l1', 'hack_squat_machine', 'quads', 3),
    ]);
    const meso: Mesocycle = {
      id: 'm1',
      name: 'Reschedule Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: { chest: 'grow' },
      sessions: [s1, s2],
    };

    const compressed = autoRescheduleWeek(meso, 'compress', BUILTIN_EXERCISES);
    expect(compressed.meso.sessions[0].status).toBe('skipped');
    expect(compressed.meso.sessions[1].exercises.length).toBeGreaterThan(1);

    const shifted = autoRescheduleWeek(meso, 'shift', BUILTIN_EXERCISES);
    expect(shifted.meso.sessions).toHaveLength(3);
    expect(shifted.meso.sessions[2].dayName).toContain('Rescheduled:');
  });

  it('explains exercise targets transparently ("Why this target?") and formats RIR/RPE', () => {
    const profile = createInitialAppState().profile;
    profile.joints.shoulder = { status: 'sensitive', notes: '', painBaseline: 2 };
    const def = BUILTIN_EXERCISES.find((e) => e.id === 'machine_chest_press')!;
    const slot = makeSlot('e1', def.id, 'chest', 3);
    slot.weightIncreasedThisWeek = true;
    const sess = makePlannedSession('s1', 1, 'Upper A', [slot]);
    const meso: Mesocycle = {
      id: 'm1',
      name: 'Explain Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 5,
      currentWeek: 2,
      status: 'active',
      musclePriorities: {},
      sessions: [sess],
    };

    const exp = explainExerciseTarget(slot, def, sess, meso, profile, [], [meso]);
    expect(exp.headline).toContain('135 lb');
    expect(exp.reasons.some((r) => r.category === 'Load')).toBe(true);
    expect(exp.reasons.some((r) => r.category === 'Effort')).toBe(true);
    expect(formatEffortLabel(2, 'rir')).toBe('2 RIR');
    expect(formatEffortLabel(2, 'rpe')).toBe('RPE 8');
    expect(formatEffortLabel(2, 'both')).toBe('2 RIR / RPE 8');
  });

  it('parses natural gym voice logging commands (weight/reps/RIR, RPE, bodyweight, rest, pain)', () => {
    const r1 = parseVoiceSetCommand('185 for 10 at 2 RIR', 'lb', 175);
    expect(r1.ok).toBe(true);
    expect(r1.action).toBe('log_set');
    expect(r1.weight).toBe(185);
    expect(r1.reps).toBe(10);
    expect(r1.rir).toBe(2);

    const r2 = parseVoiceSetCommand('100 kg 12 reps RPE 8', 'kg', 95);
    expect(r2.ok).toBe(true);
    expect(r2.weight).toBe(100);
    expect(r2.reps).toBe(12);
    expect(r2.rir).toBe(2);

    const r3 = parseVoiceSetCommand('bodyweight for 15', 'lb', null);
    expect(r3.ok).toBe(true);
    expect(r3.weight).toBe(0);
    expect(r3.reps).toBe(15);

    const r4 = parseVoiceSetCommand('rest 90', 'lb', null);
    expect(r4.ok).toBe(true);
    expect(r4.action).toBe('start_rest');
    expect(r4.restSeconds).toBe(90);

    const r5 = parseVoiceSetCommand('pain 4 shoulder', 'lb', null);
    expect(r5.ok).toBe(true);
    expect(r5.action).toBe('log_pain');
    expect(r5.painScore).toBe(4);
    expect(r5.painJoint).toBe('shoulder');

    // Regression: RIR/RPE clause must never collide with reps or weight
    const r6 = parseVoiceSetCommand('10 reps 2 RIR', 'lb', 150);
    expect(r6.ok).toBe(true);
    expect(r6.weight).toBe(150);
    expect(r6.reps).toBe(10);
    expect(r6.rir).toBe(2);

    const r7 = parseVoiceSetCommand('2 RIR bodyweight for 15', 'lb', null);
    expect(r7.ok).toBe(true);
    expect(r7.weight).toBe(0);
    expect(r7.reps).toBe(15);
    expect(r7.rir).toBe(2);
  });

  it('answers log-aware AI Coach questions deterministically offline', () => {
    const state = createInitialAppState();
    const today = getLocalIsoDate();
    const ans = answerCoachQuestion('What should I eat today?', {
      meso: null,
      allMesocycles: [],
      profile: state.profile,
      allExercises: BUILTIN_EXERCISES,
      painHistory: [],
      bodyweightLog: [],
      physiqueLog: [],
      dailyRecoveryLog: [],
      dailySorenessLog: [],
      velocityLogs: [],
      dailyNutritionLog: [{ date: today, proteinG: 90, calories: 1200 }],
    });
    expect(ans.suggestedTab).toBe('fuel');
    expect(ans.bullets[0]).toContain('90g protein');
  });

  it('counts earned rest days in guilt-free streaks without breaking the streak', () => {
    const now = new Date('2026-06-10T12:00:00.000Z').getTime();
    const completedSess: WorkoutSession = {
      ...makePlannedSession('c1', 1, 'Upper A', []),
      status: 'completed',
      completedAt: '2026-06-08T10:00:00.000Z',
    };
    const meso: Mesocycle = {
      id: 'm1',
      name: 'Streak Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [completedSess],
    };
    const cal = getTrainingConsistencyCalendar([meso], 4, now, []);
    // June 8 = completed, June 9 = rest_earned, June 10 = rest_earned => 3-day guilt-free streak!
    expect(cal.guiltFreeDaysStreak).toBe(3);
    expect(cal.earnedRestDays30d).toBe(2);
    expect(cal.guiltFreeSummary).toContain('guilt-free streak');
  });

  it('parses Health Sync CSV imports, exports workouts CSV, and roundtrips partner codes', () => {
    const csv = 'date,weight,steps,sleep_hours\n2026-06-08,184.5,8400,7.5\n2026-06-09,184.2,5200,6.0';
    const imported = parseHealthSyncImport(csv, 'lb');
    expect(imported.bodyweightEntries).toHaveLength(2);
    expect(imported.recoveryUpdates[0].sleep7h).toBe(true);
    expect(imported.recoveryUpdates[0].steps7k).toBe(true);
    expect(imported.recoveryUpdates[1].sleep7h).toBe(false);

    const exportedCsv = exportHealthWorkoutsCsv([], 'lb');
    expect(exportedCsv).toContain('ActivityType,TotalSets');

    const snap: PartnerSnapshot = {
      id: 'p1',
      displayName: 'Alex',
      exportedAt: '2026-06-10T00:00:00.000Z',
      guiltFreeStreakDays: 14,
      adherencePct: 92,
      workoutsLast30d: 12,
      avgStimulusPct: 95,
      topGainLabel: 'Hack Squat +8%',
      activeMesoName: 'Upper/Lower',
    };
    const code = exportPartnerSnapshotCode(snap);
    expect(code.startsWith('MESOWISE_PARTNER:')).toBe(true);
    const decoded = parsePartnerSnapshotCode(code);
    expect(decoded.displayName).toBe('Alex');
    expect(decoded.guiltFreeStreakDays).toBe(14);
  });

  it('preserves canonical day count & exercise count in Week 2 after shift or compress reschedule', () => {
    const profile = createInitialAppState().profile;
    const s1 = makePlannedSession('d1', 1, 'Upper A', [
      makeSlot('u1', 'machine_chest_press', 'chest', 3),
      makeSlot('u2', 'chest_supported_row', 'back_upper', 3),
    ]);
    const s2 = makePlannedSession('d2', 2, 'Lower A', [
      makeSlot('l1', 'hack_squat_machine', 'quads', 3),
    ]);
    const baseMeso: Mesocycle = {
      id: 'm-resch',
      name: 'Reschedule Week 2 Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: { chest: 'grow' },
      sessions: [s1, s2],
    };

    // 1. Shift mode: complete shifted Day 1 at 145 lb and advance to Week 2
    const shifted = autoRescheduleWeek(baseMeso, 'shift', BUILTIN_EXERCISES);
    const shiftedWithLogs: Mesocycle = {
      ...shifted.meso,
      sessions: shifted.meso.sessions.map((s) =>
        s.rescheduledFromDayIndex === 1
          ? {
              ...s,
              status: 'completed' as const,
              exercises: s.exercises.map((ex, idx) =>
                idx === 0
                  ? {
                      ...ex,
                      lastWeight: 145,
                      sets: ex.sets.map((st) => ({
                        ...st,
                        weight: 145,
                        reps: 15,
                        rir: 2,
                        completed: true,
                      })),
                    }
                  : ex
              ),
            }
          : s
      ),
    };
    const week2Shift = advanceToNextWeek(shiftedWithLogs, BUILTIN_EXERCISES, profile);
    const w2ShiftSessions = week2Shift.sessions.filter((s) => s.weekNumber === 2);
    expect(w2ShiftSessions).toHaveLength(2);
    expect(w2ShiftSessions[0].dayIndex).toBe(1);
    expect(w2ShiftSessions[0].dayName).toBe('Upper A');
    expect(w2ShiftSessions[0].rescheduledFromDayIndex).toBeUndefined();
    expect(w2ShiftSessions[0].exercises[0].lastWeight).toBeGreaterThanOrEqual(145);

    // 2. Compress mode: Day 2 temporarily gains merged lifts, but Week 2 restores Day 2 to its original 1 lift
    const compressed = autoRescheduleWeek(baseMeso, 'compress', BUILTIN_EXERCISES);
    expect(compressed.meso.sessions[1].preAdapterExercises).toHaveLength(1);
    expect(compressed.meso.sessions[1].gymModeLabel).toBe('Compressed Week');
    const week2Compress = advanceToNextWeek(compressed.meso, BUILTIN_EXERCISES, profile);
    const w2CompressSessions = week2Compress.sessions.filter((s) => s.weekNumber === 2);
    expect(w2CompressSessions).toHaveLength(2);
    expect(w2CompressSessions[1].exercises).toHaveLength(1);
    expect(w2CompressSessions[1].gymModeLabel).toBeUndefined();
  });

  it('never duplicates the same exercise on the same day in generateSmartPlan even on bodyweight-only gear', () => {
    const profile = createInitialAppState().profile;
    profile.equipment = ['bodyweight'];

    const plan = generateSmartPlan({
      experienceLevel: 'advanced',
      daysPerWeek: 6,
      sessionMinutes: 75,
      profile,
      allExercises: BUILTIN_EXERCISES,
    });
    expect(plan.days).toHaveLength(6);
    for (const day of plan.days) {
      const ids = day.slots.map((s) => s.exerciseId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('converts stored ISO timestamps to local calendar dates without UTC next-day drift', () => {
    // Late evening local date (23:30 local time) serialized to UTC ISO
    const lateEveningLocal = new Date(2026, 5, 10, 23, 30, 0);
    const utcIso = lateEveningLocal.toISOString();
    expect(isoTimestampToLocalDate(utcIso)).toBe('2026-06-10');
    // Bare YYYY-MM-DD strings must be preserved verbatim
    expect(isoTimestampToLocalDate('2026-06-10')).toBe('2026-06-10');
    expect(isoTimestampToLocalDate(undefined)).toBe('');
  });
});
