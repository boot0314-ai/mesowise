import { describe, expect, it } from 'vitest';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { createInitialAppState } from '../../storage/db';
import { Mesocycle, SessionExercise, WorkoutSession } from '../../types/models';
import { getTrainingConsistencyCalendar } from '../analytics';
import { answerCoachQuestion, autoRescheduleWeek } from '../coachingSuite';
import { restoreOriginalSession } from '../deload';
import { needsJointWarmingReorder, optimizeSessionOrderForJoints } from '../injuryAdvisor';
import { advanceToNextWeek } from '../mesoGenerator';
import {
  acknowledgeSkippedSession,
  applyCoachDailyCheckInPlan,
  applyCoachReEntryBuffer,
  applyCoachTrimSoreMuscles,
  assignScheduledDatesToWeek,
  buildHandsOnCoachDirectives,
  reconcileMesocycleSchedule,
  unskipAndMakeUpSession,
} from '../scheduleCoach';

function makeSlot(
  id: string,
  exerciseId: string,
  muscle: SessionExercise['muscle'],
  sets = 3,
  weight = 150
): SessionExercise {
  return {
    id,
    exerciseId,
    muscle,
    progressionType: 'double',
    targetMinReps: 8,
    targetMaxReps: 12,
    increment: 5,
    startNumSets: sets,
    numSets: sets,
    lastWeight: weight,
    weightIncreasedThisWeek: false,
    sets: Array.from({ length: sets }, (_, i) => ({
      id: `${id}-s${i + 1}`,
      setNumber: i + 1,
      side: 'both' as const,
      targetWeight: weight,
      targetRepsMin: 8,
      targetRepsMax: 12,
      targetRir: 2,
      weight,
      reps: null,
      rir: null,
      painScore: 0,
      completed: false,
    })),
  };
}

function makeSession(
  id: string,
  dayIndex: number,
  dayName: string,
  scheduledDate: string,
  exercises: SessionExercise[],
  overrides: Partial<WorkoutSession> = {}
): WorkoutSession {
  return {
    id,
    mesoId: 'm-sched',
    weekNumber: 1,
    dayIndex,
    dayName,
    scheduledDate,
    isDeload: false,
    isRecoverySession: false,
    targetRir: 2,
    status: 'planned',
    exercises,
    feedback: {},
    ...overrides,
  };
}

describe('MesoWise v17 Automatic Missed-Day Detection & Hands-On Coach', () => {
  it('assigns preferred weekdays chronologically and auto-detects overdue untouched days', () => {
    const profile = createInitialAppState().profile;
    profile.trainingWeekdays = [1, 3, 5]; // Mon, Wed, Fri
    profile.autoSkipMissedDays = true;
    profile.autoSkipGraceDays = 1;

    // Anchor on Monday 2026-06-01
    const baseSessions = [
      makeSession('d1', 0, 'Day 1 — Push', '', [makeSlot('e1', 'machine_chest_press', 'chest')]),
      makeSession('d2', 1, 'Day 2 — Pull', '', [makeSlot('e2', 'chest_supported_row', 'back_upper')]),
      makeSession('d3', 2, 'Day 3 — Legs', '', [makeSlot('e3', 'hack_squat_machine', 'quads')]),
    ];
    const dated = assignScheduledDatesToWeek(baseSessions, [1, 3, 5], '2026-06-01', true);
    expect(dated.map((s) => s.scheduledDate)).toEqual([
      '2026-06-01', // Mon
      '2026-06-03', // Wed
      '2026-06-05', // Fri
    ]);

    const meso: Mesocycle = {
      id: 'm-sched',
      name: 'Schedule Accuracy Meso',
      templateId: 'ppl_3',
      createdAt: '2026-06-01T12:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: { chest: 'grow' },
      sessions: dated,
    };

    // On Tuesday 2026-06-02 (1 day past Mon 2026-06-01), Day 1 is automatically detected as missed
    const rec = reconcileMesocycleSchedule(meso, [meso], profile, '2026-06-02', '2026-06-02T14:00:00.000Z');
    expect(rec.changed).toBe(true);
    expect(rec.newlyAutoSkipped).toHaveLength(1);
    expect(rec.newlyAutoSkipped[0].id).toBe('d1');
    expect(rec.meso.sessions[0].status).toBe('skipped');
    expect(rec.meso.sessions[0].skipReason).toBe('auto_missed');
    expect(rec.unrecoveredMissed).toHaveLength(1);
    expect(rec.meso.sessions[1].status).toBe('planned');

    // Respects 2-day grace window: on Tuesday 2026-06-02 with graceDays=2, Day 1 stays planned
    const grace2 = reconcileMesocycleSchedule(
      meso,
      [meso],
      { ...profile, autoSkipGraceDays: 2 },
      '2026-06-02'
    );
    expect(grace2.newlyAutoSkipped).toHaveLength(0);
    expect(grace2.meso.sessions[0].status).toBe('planned');
  });

  it('detects out-of-order skipped days while never overwriting sessions with logged sets', () => {
    const profile = createInitialAppState().profile;
    const d1Untouched = makeSession('d1', 0, 'Day 1 — Upper', '2026-06-01', [
      makeSlot('e1', 'machine_chest_press', 'chest'),
    ]);
    const d2Completed = makeSession(
      'd2',
      1,
      'Day 2 — Lower',
      '2026-06-02',
      [makeSlot('e2', 'hack_squat_machine', 'quads')],
      { status: 'completed', completedAt: '2026-06-02T17:00:00.000Z' }
    );
    const meso: Mesocycle = {
      id: 'm-ooo',
      name: 'Out of Order Test',
      templateId: 'ul',
      createdAt: '2026-06-01T12:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [d1Untouched, d2Completed],
    };

    // Even with graceDays = 2 on June 2, completing Day 2 means untouched Day 1 was skipped
    const rec = reconcileMesocycleSchedule(
      meso,
      [meso],
      { ...profile, autoSkipGraceDays: 2 },
      '2026-06-02'
    );
    expect(rec.meso.sessions[0].status).toBe('skipped');
    expect(rec.meso.sessions[0].skipReason).toBe('auto_missed');

    // If Day 1 has a logged set, it must NEVER be auto-skipped
    const d1Started = makeSession('d1-started', 0, 'Day 1 — Upper', '2026-06-01', [
      {
        ...makeSlot('e1', 'machine_chest_press', 'chest'),
        sets: [
          {
            ...makeSlot('e1', 'machine_chest_press', 'chest').sets[0],
            completed: true,
            reps: 10,
          },
        ],
      },
    ], { status: 'in_progress' });
    const mesoStarted = { ...meso, sessions: [d1Started, d2Completed] };
    const recStarted = reconcileMesocycleSchedule(mesoStarted, [mesoStarted], profile, '2026-06-05');
    expect(recStarted.meso.sessions[0].status).toBe('in_progress');
  });

  it('recovers auto-skipped sessions via Make Up / Shift / Acknowledge and holds progression accurately in Week 2', () => {
    const profile = createInitialAppState().profile;
    const d1 = makeSession('d1', 0, 'Day 1 — Upper', '2026-06-01', [
      makeSlot('e1', 'machine_chest_press', 'chest', 3, 160),
    ], { status: 'skipped', skipReason: 'auto_missed' });
    const d2 = makeSession('d2', 1, 'Day 2 — Lower', '2026-06-03', [
      makeSlot('e2', 'hack_squat_machine', 'quads', 3, 225),
    ], {
      status: 'completed',
      completedAt: '2026-06-03T16:00:00.000Z',
      feedback: {
        chest: {
          muscle: 'chest',
          soreness: 0,
          pump: 1,
          workload: 0,
          jointPainMax: 0,
          v4Rating: 2,
          setsModifier: 1,
          rationale: 'easy',
        },
      },
    });
    const meso: Mesocycle = {
      id: 'm-rec',
      name: 'Recovery Test',
      templateId: 'ul',
      createdAt: '2026-06-01T12:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [d1, d2],
    };

    // Make Up Today restores session to planned on todayIso
    const madeUp = unskipAndMakeUpSession(meso, 'd1', '2026-06-04');
    expect(madeUp.sessions[0].status).toBe('planned');
    expect(madeUp.sessions[0].scheduledDate).toBe('2026-06-04');
    expect(madeUp.sessions[0].skipReason).toBeUndefined();

    // Shift an already auto-skipped session cleanly by targetSessionId
    const shifted = autoRescheduleWeek(meso, 'shift', BUILTIN_EXERCISES, 'd1');
    expect(shifted.meso.sessions).toHaveLength(3);
    expect(shifted.meso.sessions[0].skipReason).toBe('rescheduled_shift');
    expect(shifted.meso.sessions[2].scheduledDate).toBeTruthy();

    // Acknowledge converts auto_missed to manual skip
    const acked = acknowledgeSkippedSession(meso, 'd1');
    expect(acked.sessions[0].skipReason).toBe('manual');

    // Advancing to Week 2 when Day 1 was skipped holds Day 1 weight & sets steady (no +1 set inflation!)
    const week2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    const w2d1 = week2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    expect(w2d1.exercises[0].numSets).toBe(3);
    expect(w2d1.exercises[0].lastWeight).toBe(160);
    expect(w2d1.exercises[0].coachNote).toContain('Skipped last week');
    expect(w2d1.scheduledDate).toBeTruthy();
  });

  it('tracks unrecovered skipped scheduled days honestly in the consistency calendar', () => {
    const now = new Date(2026, 5, 10, 14, 0, 0).getTime(); // June 10, 2026 local
    const sDone = makeSession('c1', 0, 'Day 1', '2026-06-08', [], {
      status: 'completed',
      completedAt: new Date(2026, 5, 8, 18, 0, 0).toISOString(),
    });
    const sMissed = makeSession('c2', 1, 'Day 2', '2026-06-09', [], {
      status: 'skipped',
      skipReason: 'auto_missed',
    });
    const meso: Mesocycle = {
      id: 'm-cal',
      name: 'Calendar Test',
      templateId: 'ul',
      createdAt: '2026-06-01T12:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [sDone, sMissed],
    };

    const cal = getTrainingConsistencyCalendar([meso], 4, now, []);
    const june9 = cal.days.find((d) => d.date === '2026-06-09');
    expect(june9?.status).toBe('missed');
    expect(cal.missedScheduledDays30d).toBe(1);
    expect(cal.scheduleAdherencePct).toBe(50);
  });

  it('executes Hands-On Coach interventions (Re-Entry, Soreness Trim, 10s Check-In, Directives & AI Quick Action)', () => {
    const profile = createInitialAppState().profile;
    const sess = makeSession('s1', 0, 'Upper A', '2026-06-10', [
      makeSlot('e1', 'barbell_bench_press', 'chest', 4, 200),
      makeSlot('e2', 'chest_supported_row', 'back_upper', 3, 140),
    ]);

    // 1. Re-Entry Buffer scales load to 90%, enables stiffToday, bumps uncompleted sets' targetRir (+1), and undoes cleanly
    const reentry = applyCoachReEntryBuffer(sess);
    expect(reentry.stiffToday).toBe(true);
    expect(reentry.exercises[0].sets[0].targetWeight).toBe(180);
    expect(reentry.exercises[0].sets[0].targetRir).toBe(3);
    const undone = restoreOriginalSession(reentry);
    expect(undone.stiffToday).toBe(false);
    expect(undone.exercises[0].sets[0].targetWeight).toBe(200);
    expect(undone.exercises[0].sets[0].targetRir).toBe(2);

    // 2. Soreness Trim cuts 1 set on sore muscle (min 2)
    const trimmed = applyCoachTrimSoreMuscles(sess, ['chest']);
    expect(trimmed.exercises[0].numSets).toBe(3);
    expect(trimmed.exercises[1].numSets).toBe(3);

    // 3. 10-Second Daily Check-In adapts for 30 min + shoulder flare
    const plan = applyCoachDailyCheckInPlan({
      session: sess,
      feeling: 'normal',
      timeBudget: 30,
      flareJoint: 'shoulder',
      allExercises: BUILTIN_EXERCISES,
      profile,
      painHistory: [],
    });
    expect(plan.session.stiffToday).toBe(true);
    expect(plan.session.isExpressSession).toBe(true);
    expect(plan.changesCount).toBeGreaterThanOrEqual(2);
    expect(restoreOriginalSession(plan.session).stiffToday).toBe(false);

    // 4. Directives & AI Coach quickAction surface auto-missed recovery directly
    const missedSess = makeSession('m-old', 0, 'Upper A', '2026-06-08', [
      makeSlot('e1', 'machine_chest_press', 'chest', 3, 150),
    ], { status: 'skipped', skipReason: 'auto_missed' });
    const meso: Mesocycle = {
      id: 'm-dir',
      name: 'Directives Meso',
      templateId: 'ul',
      createdAt: '2026-06-01T12:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [missedSess, sess],
    };
    const status = reconcileMesocycleSchedule(meso, [meso], profile, '2026-06-10');
    const dirs = buildHandsOnCoachDirectives({
      meso,
      activeSession: sess,
      allMesocycles: [meso],
      profile,
      allExercises: BUILTIN_EXERCISES,
      painHistory: [],
      dailyRecoveryLog: [],
      dailySorenessLog: [{ date: '2026-06-10', ratings: { chest: 3 } }],
      scheduleStatus: status,
      todayIso: '2026-06-10',
    });
    expect(dirs[0].id).toBe('missed-m-old');
    expect(dirs[0].primaryButton?.action.type).toBe('makeup_missed');
    expect(dirs.some((d) => d.primaryButton?.action.type === 'trim_sore_sets')).toBe(true);

    const aiAns = answerCoachQuestion('Did I miss a day?', {
      meso,
      allMesocycles: [meso],
      profile,
      allExercises: BUILTIN_EXERCISES,
      painHistory: [],
      bodyweightLog: [],
      physiqueLog: [],
      dailyRecoveryLog: [],
      dailySorenessLog: [],
      velocityLogs: [],
      dailyNutritionLog: [],
    });
    expect(aiAns.quickAction?.action.type).toBe('makeup_missed');
  });

  it('prevents same-day re-skip loops after Make Up Today on out-of-order weeks and re-detects next day if undone', () => {
    const profile = createInitialAppState().profile;
    const d1 = makeSession('d1', 0, 'Day 1 — Upper', '2026-06-01', [
      makeSlot('e1', 'machine_chest_press', 'chest'),
    ]);
    const d2Done = makeSession(
      'd2',
      1,
      'Day 2 — Lower',
      '2026-06-02',
      [makeSlot('e2', 'hack_squat_machine', 'quads')],
      { status: 'completed', completedAt: '2026-06-02T17:00:00.000Z' }
    );
    const meso: Mesocycle = {
      id: 'm-loop',
      name: 'Loop Guard',
      templateId: 'ul',
      createdAt: '2026-06-01T12:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [d1, d2Done],
    };

    // Auto-skipped on June 2 because Day 2 was completed
    const skippedMeso = reconcileMesocycleSchedule(meso, [meso], profile, '2026-06-02').meso;
    expect(skippedMeso.sessions[0].status).toBe('skipped');

    // User taps Make Up Today on June 2 -> must NOT immediately re-skip on June 2!
    const madeUpMeso = unskipAndMakeUpSession(skippedMeso, 'd1', '2026-06-02');
    const afterSameDayReconcile = reconcileMesocycleSchedule(
      madeUpMeso,
      [madeUpMeso],
      profile,
      '2026-06-02'
    );
    expect(afterSameDayReconcile.meso.sessions[0].status).toBe('planned');
    expect(afterSameDayReconcile.changed).toBe(false);

    // If STILL untouched by June 3, calendar overdue cleanly re-detects it
    const nextDayReconcile = reconcileMesocycleSchedule(
      madeUpMeso,
      [madeUpMeso],
      profile,
      '2026-06-03'
    );
    expect(nextDayReconcile.meso.sessions[0].status).toBe('skipped');
    expect(nextDayReconcile.meso.sessions[0].skipReason).toBe('auto_missed');
  });

  it('recomputes target weights/reps on flare-up Check-In swaps, skips no-op trims, and respects explicit weekdays', () => {
    const profile = createInitialAppState().profile;
    const benchSess = makeSession('s-bench', 0, 'Upper A', '2026-06-10', [
      makeSlot('e1', 'barbell_bench_press', 'chest', 3, 225),
    ]);

    // Flare-up swap from 225 lb Barbell Bench Press must NOT keep 225 lb on the replacement exercise
    const checkIn = applyCoachDailyCheckInPlan({
      session: benchSess,
      feeling: 'normal',
      timeBudget: 'full',
      flareJoint: 'shoulder',
      allExercises: BUILTIN_EXERCISES,
      profile,
      painHistory: [],
      allMesocycles: [],
    });
    expect(checkIn.session.exercises[0].exerciseId).not.toBe('barbell_bench_press');
    expect(checkIn.session.exercises[0].sets.find((s) => !s.isWarmup)?.targetWeight).toBe(0);
    expect(checkIn.session.preAdapterExercises).toBeDefined();
    expect(restoreOriginalSession(checkIn.session).exercises[0].exerciseId).toBe(
      'barbell_bench_press'
    );
    expect(restoreOriginalSession(checkIn.session).stiffToday).toBe(false);

    // Soreness trim on a 2-set exercise must be a true no-op (no fake gymModeLabel)
    const twoSetSess = makeSession('s-two', 0, 'Upper A', '2026-06-10', [
      makeSlot('e1', 'machine_chest_press', 'chest', 2, 140),
    ]);
    const trimResult = applyCoachTrimSoreMuscles(twoSetSess, ['chest']);
    expect(trimResult).toBe(twoSetSess);
    expect(trimResult.gymModeLabel).toBeUndefined();

    // Explicit weekday choice [1, 4, 5] (Mon, Thu, Fri) on a 4-day split must NOT re-add Tuesday (2)
    const fourDays = [0, 1, 2, 3].map((i) =>
      makeSession(`d${i}`, i, `Day ${i + 1}`, '', [])
    );
    const dated = assignScheduledDatesToWeek(fourDays, [1, 4, 5], '2026-06-01', true);
    expect(dated.map((s) => s.scheduledDate)).toEqual([
      '2026-06-01', // Mon
      '2026-06-04', // Thu
      '2026-06-05', // Fri
      '2026-06-08', // Next Mon
    ]);

    // Check-In flareJoint must sync set-level targetRir (+1) and Undo restores it cleanly
    const flareRirCheck = applyCoachDailyCheckInPlan({
      session: makeSession('s-flare-rir', 0, 'Upper A', '2026-06-10', [
        makeSlot('e1', 'machine_chest_press', 'chest', 3, 150),
      ]),
      feeling: 'normal',
      timeBudget: 'full',
      flareJoint: 'shoulder',
      allExercises: BUILTIN_EXERCISES,
      profile,
      painHistory: [],
    });
    expect(flareRirCheck.session.stiffToday).toBe(true);
    expect(
      flareRirCheck.session.exercises[0].sets.find((s) => !s.isWarmup)?.targetRir
    ).toBe(3);
    expect(
      restoreOriginalSession(flareRirCheck.session).exercises[0].sets.find((s) => !s.isWarmup)
        ?.targetRir
    ).toBe(2);

    // Joint-warming reorder must NOT break active superset pairs, move started lifts, or prompt on skipped/recovery sessions
    const supersetLegs = makeSession('s-ss-leg', 0, 'Lower', '2026-06-10', [
      { ...makeSlot('l1', 'hack_squat_machine', 'quads', 3, 200), supersetGroup: 'A' },
      { ...makeSlot('l2', 'seated_leg_curl', 'hamstrings', 3, 110), supersetGroup: 'A' },
    ]);
    expect(
      optimizeSessionOrderForJoints(supersetLegs.exercises, BUILTIN_EXERCISES, profile).changed
    ).toBe(false);
    const skippedLegs = makeSession(
      's-skip-leg',
      0,
      'Lower',
      '2026-06-10',
      [
        makeSlot('sl1', 'hack_squat_machine', 'quads', 3, 200),
        makeSlot('sl2', 'seated_leg_curl', 'hamstrings', 3, 110),
      ],
      { status: 'skipped' }
    );
    expect(needsJointWarmingReorder(skippedLegs, BUILTIN_EXERCISES, profile).recommended).toBe(
      false
    );
  });
});
