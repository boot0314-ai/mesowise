import { describe, expect, it } from 'vitest';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import {
  createInitialAppState,
  exportMesoToShareCode,
  parseTemplateFromShareCode,
} from '../../storage/db';
import { Mesocycle, SessionExercise, WorkoutSession } from '../../types/models';
import { restoreOriginalSession } from '../deload';
import { advanceToNextWeek } from '../mesoGenerator';
import { buildHandsOnCoachDirectives } from '../scheduleCoach';
import {
  analyzeWorkoutImprovements,
  autoPairAntagonistSupersets,
  evaluateSwapImpact,
  getDormantDivisionsMap,
  getExerciseDormantMatches,
  getSessionVolumeStatus,
  rankSwapsWithImpact,
  trimExcessSessionVolume,
} from '../swapImpact';

function makeSlot(
  id: string,
  exerciseId: string,
  muscle: SessionExercise['muscle'],
  sets = 3
): SessionExercise {
  return {
    id,
    exerciseId,
    muscle,
    progressionType: 'double',
    targetMinReps: 10,
    targetMaxReps: 15,
    increment: 5,
    startNumSets: sets,
    numSets: sets,
    lastWeight: 100,
    weightIncreasedThisWeek: false,
    sets: Array.from({ length: sets }, (_, i) => ({
      id: `${id}-s${i + 1}`,
      setNumber: i + 1,
      side: 'both' as const,
      targetWeight: 100,
      targetRepsMin: 10,
      targetRepsMax: 15,
      targetRir: 2,
      weight: 100,
      reps: null,
      rir: null,
      painScore: 0,
      completed: false,
    })),
  };
}

function makeSession(id: string, exercises: SessionExercise[]): WorkoutSession {
  return {
    id,
    mesoId: 'm1',
    weekNumber: 1,
    dayIndex: 0,
    dayName: 'Day 1 — Push',
    isDeload: false,
    isRecoverySession: false,
    targetRir: 2,
    status: 'planned',
    exercises,
    feedback: {},
  };
}

describe('MesoWise v18 Interactive Swap-Impact Intelligence & Workout Improvements', () => {
  const byId = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));

  it('warns BEFORE swapping when replacing Lower-Pec machine with a flat press leaves Costal (Lower Pec) at 0 sets', () => {
    const profile = createInitialAppState().profile;
    const declineMachine = byId.get('decline_machine_chest_press')!;
    const flatDb = byId.get('flat_db_bench_press')!;
    const highToLowCable = byId.get('high_to_low_cable_fly')!;

    const sess = makeSession('s1', [
      makeSlot('ex-inc', 'incline_db_press', 'chest', 3),
      makeSlot('ex-dec', declineMachine.id, 'chest', 3),
    ]);

    // Swapping Decline Machine -> Flat DB Bench loses Costal (Lower Pec)
    const badSwap = evaluateSwapImpact(
      declineMachine,
      flatDb,
      [sess],
      sess.id,
      'ex-dec',
      'session',
      BUILTIN_EXERCISES,
      profile
    );
    expect(badSwap.verdict).toBe('coverage_warning');
    expect(badSwap.exactDivisionMatch).toBe(false);
    expect(badSwap.lostDivisions.some((d) => d.id === 'costal_peak')).toBe(true);
    expect(badSwap.badgeLabel).toContain('Costal (Lower Pec)');

    // Swapping Decline Machine -> High-to-Low Cable Lower-Pec Fly preserves Costal (Lower Pec)!
    const goodSwap = evaluateSwapImpact(
      declineMachine,
      highToLowCable,
      [sess],
      sess.id,
      'ex-dec',
      'session',
      BUILTIN_EXERCISES,
      profile
    );
    expect(goodSwap.lostDivisions).toHaveLength(0);
    expect(goodSwap.exactDivisionMatch).toBe(true);
    expect(['exact_match', 'upgrade']).toContain(goodSwap.verdict);
  });

  it('ranks exact-region Lower-Pec replacements first and supports Match Exact Region filtering', () => {
    const profile = createInitialAppState().profile;
    const declineMachine = byId.get('decline_machine_chest_press')!;
    const sess = makeSession('s1', [
      makeSlot('ex-inc', 'incline_db_press', 'chest', 3),
      makeSlot('ex-dec', declineMachine.id, 'chest', 3),
    ]);

    const ranked = rankSwapsWithImpact({
      currentExercise: declineMachine,
      allExercises: BUILTIN_EXERCISES,
      weekSessions: [sess],
      activeSessionId: sess.id,
      sessionExerciseId: 'ex-dec',
      scope: 'session',
      profile,
      painHistory: [],
    });

    expect(ranked.currentDivisions.some((d) => d.id === 'costal_peak')).toBe(true);
    expect(ranked.bestExactMatch).not.toBeNull();
    expect(ranked.bestExactMatch!.impact.exactDivisionMatch).toBe(true);
    // Top ranked candidate must preserve Costal (Lower Pec) with zero lost divisions
    expect(ranked.candidates[0].impact.lostDivisions).toHaveLength(0);
    expect(ranked.candidates[0].impact.exactDivisionMatch).toBe(true);

    // matchRegionOnly filters strictly to zero-loss replacements
    const strict = rankSwapsWithImpact({
      currentExercise: declineMachine,
      allExercises: BUILTIN_EXERCISES,
      weekSessions: [sess],
      activeSessionId: sess.id,
      sessionExerciseId: 'ex-dec',
      scope: 'session',
      profile,
      painHistory: [],
      matchRegionOnly: true,
    });
    expect(strict.candidates.length).toBeGreaterThan(0);
    expect(strict.candidates.every((c) => c.impact.lostDivisions.length === 0)).toBe(true);

    // Even when searching for a non-matching lift ("Flat Dumbbell"), bestExactMatch still recommends a Lower-Pec replacement
    const searched = rankSwapsWithImpact({
      currentExercise: declineMachine,
      allExercises: BUILTIN_EXERCISES,
      weekSessions: [sess],
      activeSessionId: sess.id,
      sessionExerciseId: 'ex-dec',
      scope: 'session',
      profile,
      painHistory: [],
      query: 'Flat Dumbbell',
    });
    expect(searched.bestExactMatch).not.toBeNull();
    expect(searched.bestExactMatch!.impact.exactDivisionMatch).toBe(true);
  });

  it('identifies dormant weekly divisions for ExercisePicker gap badges and surfaces live Workout Improvements', () => {
    const profile = createInitialAppState().profile;
    // Session with Incline + Flat press (missing Costal / Lower Pec) plus Back + Arms
    // Kept under 50_64 budget (13 working sets, 4 exercises) so we test gap detection cleanly
    const sess = makeSession('s-imp', [
      makeSlot('e1', 'incline_db_press', 'chest', 3),
      makeSlot('e2', 'flat_db_bench_press', 'chest', 2),
      makeSlot('e3', 'chest_supported_machine_row', 'back_upper', 3),
      makeSlot('e4', 'incline_db_curl', 'biceps', 3),
    ]);

    const dormantMap = getDormantDivisionsMap([sess], BUILTIN_EXERCISES);
    expect(dormantMap.has('chest:costal_peak')).toBe(true);

    const cableLowerPec = byId.get('high_to_low_cable_fly')!;
    const matches = getExerciseDormantMatches(cableLowerPec, dormantMap);
    expect(matches).toContain('Costal (Lower Pec)');

    const improvements = analyzeWorkoutImprovements(
      sess,
      [sess],
      BUILTIN_EXERCISES,
      profile,
      []
    );
    const lowerPecGap = improvements.find((i) => i.id === 'gap-chest-costal_peak');
    expect(lowerPecGap).toBeDefined();
    expect(lowerPecGap!.severity).toBe('warning');
    // Swap-First OR Today Bonus Add (either way, zero-loss swap preferred if available!)
    expect(['swap_slot', 'add_exercise']).toContain(lowerPecGap!.primaryAction.action.type);

    // Auto-pair antagonist supersets pairs non-competing lifts cleanly with 1-tap Undo
    const paired = autoPairAntagonistSupersets(sess, BUILTIN_EXERCISES);
    expect(paired.pairsCreated).toBeGreaterThanOrEqual(1);
    expect(paired.session.gymModeLabel).toBe('Coach Supersets');
    const undone = restoreOriginalSession(paired.session);
    expect(undone.exercises.every((e) => !e.supersetGroup)).toBe(true);
  });

  it('enforces Swap-First when redundant lifts exist and blocks +Add when at Pelland/Masters session cap', () => {
    const profile = createInitialAppState().profile; // 50_64 -> max 6 exercises, 16 sets, 6 sets/muscle

    // 1. Two redundant mid-sternal presses + incline press -> Coach MUST recommend 1-for-1 Swap (0 extra sets) FIRST!
    const redundantChestSess = makeSession('s-swap-first', [
      makeSlot('e1', 'incline_db_press', 'chest', 2),
      makeSlot('e2', 'machine_chest_press', 'chest', 2),
      makeSlot('e3', 'flat_db_bench_press', 'chest', 2),
    ]);
    const swapFirstItems = analyzeWorkoutImprovements(
      redundantChestSess,
      [redundantChestSess],
      BUILTIN_EXERCISES,
      profile
    );
    const lowerPecCard = swapFirstItems.find((i) => i.id === 'gap-chest-costal_peak');
    expect(lowerPecCard).toBeDefined();
    expect(lowerPecCard!.primaryAction.action.type).toBe('swap_slot');
    expect(lowerPecCard!.badge).toContain('Swap First');

    // 2. Overloaded session (7 exercises, 20 sets, including an uncompleted Today Bonus)
    const bonusSlot: SessionExercise = {
      ...makeSlot('e-bonus', 'cable_face_pull', 'rear_delts', 2),
      isOneOffBonus: true,
    };
    const overloadedSess = makeSession('s-over', [
      makeSlot('o1', 'incline_db_press', 'chest', 3),
      makeSlot('o2', 'flat_db_bench_press', 'chest', 3),
      makeSlot('o3', 'chest_supported_machine_row', 'back_upper', 3),
      makeSlot('o4', 'lat_pulldown_neutral', 'back_lats', 3),
      makeSlot('o5', 'incline_db_curl', 'biceps', 3),
      makeSlot('o6', 'cable_overhead_tricep_ext', 'triceps', 3),
      bonusSlot,
    ]);
    const volStat = getSessionVolumeStatus(overloadedSess, profile);
    expect(volStat.isOverBudget).toBe(true);

    const overloadedItems = analyzeWorkoutImprovements(
      overloadedSess,
      [overloadedSess],
      BUILTIN_EXERCISES,
      profile
    );
    expect(overloadedItems[0].id).toBe('junk-volume-guard');
    expect(overloadedItems[0].primaryAction.action.type).toBe('trim_excess_volume');
    // Strictly ZERO +Add recommendations while over volume cap!
    expect(
      overloadedItems.every((i) => i.primaryAction.action.type !== 'add_exercise')
    ).toBe(true);

    // Trimming drops uncompleted bonus first and brings sets cleanly <= 16 with 1-tap Undo
    const trimmed = trimExcessSessionVolume(overloadedSess, BUILTIN_EXERCISES, profile);
    expect(trimmed.removedBonusCount).toBe(1);
    expect(trimmed.setsTrimmed).toBeGreaterThanOrEqual(4);
    expect(getSessionVolumeStatus(trimmed.session, profile).totalWorkingSets).toBeLessThanOrEqual(
      16
    );
    const restored = restoreOriginalSession(trimmed.session);
    expect(restored.exercises).toHaveLength(7);
  });

  it('caps bonus adds to 1 per session, isolates isOneOffBonus from Week 2 & share codes, and respects split muscles in Coach directives', () => {
    const profile = createInitialAppState().profile;

    // Light Pull day with multiple dormant divisions across Lats (2 dormant) and Biceps (2 dormant)
    const pullDay = makeSession('s-pull', [
      makeSlot('p1', 'lat_pulldown_neutral', 'back_lats', 2),
      makeSlot('p2', 'incline_db_curl', 'biceps', 2),
    ]);
    const imps = analyzeWorkoutImprovements(pullDay, [pullDay], BUILTIN_EXERCISES, profile);
    // Never emit 2 gap cards for the same muscle (back_lats) and never emit > 1 +Add primary action!
    const latCards = imps.filter((i) => i.id.startsWith('gap-back_lats-'));
    expect(latCards.length).toBeLessThanOrEqual(1);
    const addCards = imps.filter((i) => i.primaryAction.action.type === 'add_exercise');
    expect(addCards.length).toBeLessThanOrEqual(1);

    // Coach directives on an already-full Pull day must NEVER recommend adding a Chest/Leg lift
    const fullPullMeso: Mesocycle = {
      id: 'm-pull',
      name: 'Pull Cap Test',
      templateId: 'ul',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [
        makeSession('full-pull', [
          makeSlot('fp1', 'lat_pulldown_neutral', 'back_lats', 4),
          makeSlot('fp2', 'chest_supported_machine_row', 'back_upper', 4),
          makeSlot('fp3', 'incline_db_curl', 'biceps', 4),
          makeSlot('fp4', 'cable_face_pull', 'rear_delts', 4),
        ]),
      ],
    };
    const dirs = buildHandsOnCoachDirectives({
      meso: fullPullMeso,
      activeSession: fullPullMeso.sessions[0],
      allMesocycles: [fullPullMeso],
      profile,
      allExercises: BUILTIN_EXERCISES,
      painHistory: [],
      dailyRecoveryLog: [],
      dailySorenessLog: [],
      scheduleStatus: null,
      todayIso: '2026-06-01',
    });
    expect(dirs.some((d) => d.primaryButton?.action.type === 'add_exercise_today')).toBe(false);

    // One-off Today Bonus exercises must NOT carry into Week 2 or exported share codes
    const mesoWithBonus: Mesocycle = {
      id: 'm-bonus',
      name: 'Bonus Strip Test',
      templateId: 'ul',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [
        makeSession('s-b', [
          makeSlot('core1', 'incline_db_press', 'chest', 3),
          { ...makeSlot('bonus1', 'high_to_low_cable_fly', 'chest', 2), isOneOffBonus: true },
        ]),
      ],
    };
    const w2 = advanceToNextWeek(mesoWithBonus, BUILTIN_EXERCISES, profile);
    const w2Sess = w2.sessions.find((s) => s.weekNumber === 2)!;
    expect(w2Sess.exercises).toHaveLength(1);
    expect(w2Sess.exercises[0].exerciseId).toBe('incline_db_press');

    const sharedCode = exportMesoToShareCode(mesoWithBonus);
    const parsed = parseTemplateFromShareCode(sharedCode);
    expect(parsed.days[0].slots).toHaveLength(1);
    expect(parsed.days[0].slots[0].exerciseId).toBe('incline_db_press');
  });

  it('caps total +Add buttons across primary AND secondary actions, reports exercise-cap headline accurately, and enforces Swap-First in Coach Check #6', () => {
    const profile = createInitialAppState().profile; // 50_64 -> 6 ex / 16 sets / 6 per muscle

    // 1. Redundant Chest (Priority A Swap-First with secondary +Add) + Pull/Biceps gap:
    // Total +Add buttons across ALL primary + secondary actions must NEVER exceed 1!
    const multiGapSess = makeSession('s-multi', [
      makeSlot('m1', 'incline_db_press', 'chest', 2),
      makeSlot('m2', 'machine_chest_press', 'chest', 2),
      makeSlot('m3', 'flat_db_bench_press', 'chest', 2),
      makeSlot('m4', 'lat_pulldown_neutral', 'back_lats', 2),
      makeSlot('m5', 'incline_db_curl', 'biceps', 2),
    ]);
    const imps = analyzeWorkoutImprovements(
      multiGapSess,
      [multiGapSess],
      BUILTIN_EXERCISES,
      profile
    );
    const totalAddActions = imps.reduce(
      (count, item) =>
        count +
        (item.primaryAction.action.type === 'add_exercise' ? 1 : 0) +
        (item.secondaryAction?.action.type === 'add_exercise' ? 1 : 0),
      0
    );
    expect(totalAddActions).toBeLessThanOrEqual(1);

    // 2. Over exercise-count cap (7 lifts × 2 sets = 14/16 sets, with a bonus lift) -> headline cites lifts, not 14/16 sets!
    const overExCapSess = makeSession('s-excap', [
      makeSlot('x1', 'incline_db_press', 'chest', 2),
      makeSlot('x2', 'chest_supported_machine_row', 'back_upper', 2),
      makeSlot('x3', 'lat_pulldown_neutral', 'back_lats', 2),
      makeSlot('x4', 'incline_db_curl', 'biceps', 2),
      makeSlot('x5', 'cable_overhead_tricep_ext', 'triceps', 2),
      makeSlot('x6', 'cable_lateral_raise', 'side_delts', 2),
      { ...makeSlot('x7', 'cable_face_pull', 'rear_delts', 2), isOneOffBonus: true },
    ]);
    const exCapImps = analyzeWorkoutImprovements(
      overExCapSess,
      [overExCapSess],
      BUILTIN_EXERCISES,
      profile
    );
    expect(exCapImps[0].id).toBe('junk-volume-guard');
    expect(exCapImps[0].title).toContain('7/6 lifts');

    // 3. Hands-On Coach Check #6 prefers Swap-First when a redundant lift exists AND blocks +Add when another muscle is over per-muscle cap
    const swapFirstMeso: Mesocycle = {
      id: 'm-sf',
      name: 'Swap First Coach Test',
      templateId: 'ul',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [
        makeSession('s-sf', [
          makeSlot('sf1', 'incline_db_press', 'chest', 2),
          makeSlot('sf2', 'machine_chest_press', 'chest', 2),
          makeSlot('sf3', 'flat_db_bench_press', 'chest', 2),
        ]),
      ],
    };
    const sfDirs = buildHandsOnCoachDirectives({
      meso: swapFirstMeso,
      activeSession: swapFirstMeso.sessions[0],
      allMesocycles: [swapFirstMeso],
      profile,
      allExercises: BUILTIN_EXERCISES,
      painHistory: [],
      dailyRecoveryLog: [],
      dailySorenessLog: [],
      scheduleStatus: null,
      todayIso: '2026-06-01',
    });
    const dormantDir = sfDirs.find((d) => d.id.startsWith('dormant-'));
    expect(dormantDir).toBeDefined();
    expect(dormantDir!.primaryButton?.action.type).toBe('swap_exercise');

    // Over-per-muscle-cap session (Chest 8/6, total 11/16) must NEVER emit add_exercise_today for another muscle!
    const overMuscleMeso: Mesocycle = {
      ...swapFirstMeso,
      sessions: [
        makeSession('s-om', [
          makeSlot('om1', 'incline_db_press', 'chest', 4),
          makeSlot('om2', 'decline_machine_chest_press', 'chest', 4),
          makeSlot('om3', 'lat_pulldown_neutral', 'back_lats', 3),
        ]),
      ],
    };
    const omDirs = buildHandsOnCoachDirectives({
      meso: overMuscleMeso,
      activeSession: overMuscleMeso.sessions[0],
      allMesocycles: [overMuscleMeso],
      profile,
      allExercises: BUILTIN_EXERCISES,
      painHistory: [],
      dailyRecoveryLog: [],
      dailySorenessLog: [],
      scheduleStatus: null,
      todayIso: '2026-06-01',
    });
    expect(omDirs.some((d) => d.primaryButton?.action.type === 'add_exercise_today')).toBe(false);
  });
});
