import { describe, expect, it } from 'vitest';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { createInitialAppState } from '../../storage/db';
import { SessionExercise, WorkoutSession } from '../../types/models';
import { restoreOriginalSession } from '../deload';
import {
  analyzeWorkoutImprovements,
  autoPairAntagonistSupersets,
  evaluateSwapImpact,
  getDormantDivisionsMap,
  getExerciseDormantMatches,
  rankSwapsWithImpact,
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
    // Session with Incline + Flat press (missing Costal / Lower Pec) plus Chest + Back + Arms for supersets
    const sess = makeSession('s-imp', [
      makeSlot('e1', 'incline_db_press', 'chest', 3),
      makeSlot('e2', 'flat_db_bench_press', 'chest', 3),
      makeSlot('e3', 'chest_supported_machine_row', 'back_upper', 3),
      makeSlot('e4', 'incline_db_curl', 'biceps', 3),
      makeSlot('e5', 'cable_overhead_tricep_ext', 'triceps', 3),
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
    expect(lowerPecGap!.primaryAction.action.type).toBe('add_exercise');
    expect(lowerPecGap!.secondaryAction?.action.type).toBe('open_swap_filtered');

    // Auto-pair antagonist supersets pairs non-competing lifts cleanly with 1-tap Undo
    const paired = autoPairAntagonistSupersets(sess, BUILTIN_EXERCISES);
    expect(paired.pairsCreated).toBeGreaterThanOrEqual(1);
    expect(paired.session.gymModeLabel).toBe('Coach Supersets');
    const undone = restoreOriginalSession(paired.session);
    expect(undone.exercises.every((e) => !e.supersetGroup)).toBe(true);
  });
});
