import { describe, expect, it } from 'vitest';
import { createDefaultProfile } from '../../data/constants';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { MuscleGroupFeedback, SessionExercise, SetLog } from '../../types/models';
import {
  calculateNextExercisePrescription,
  convertWeight,
  evaluateAutoDownSet,
  generateWarmupSets,
  getEffectiveExerciseIncrement,
  getRecommendedRestSeconds,
  roundToIncrement,
} from '../progression';

function makeSessionExercise(overrides: Partial<SessionExercise> = {}): SessionExercise {
  const baseSets: SetLog[] = [
    {
      id: 's1',
      setNumber: 1,
      targetWeight: 100,
      targetRepsMin: 10,
      targetRepsMax: 15,
      targetRir: 2,
      weight: 100,
      reps: 15,
      rir: 2,
      painScore: 0,
      completed: true,
    },
    {
      id: 's2',
      setNumber: 2,
      targetWeight: 100,
      targetRepsMin: 10,
      targetRepsMax: 15,
      targetRir: 2,
      weight: 100,
      reps: 14,
      rir: 2,
      painScore: 0,
      completed: true,
    },
  ];
  return {
    id: 'ex1',
    exerciseId: 'machine_chest_press',
    muscle: 'chest',
    progressionType: 'double',
    targetMinReps: 10,
    targetMaxReps: 15,
    increment: 5,
    startNumSets: 2,
    numSets: 2,
    lastWeight: 100,
    weightIncreasedThisWeek: false,
    sets: baseSets,
    ...overrides,
  };
}

describe('Progression, Pain-Monitoring Traffic Lights & Auto Down-Sets', () => {
  it('rounds and converts weights cleanly to increments', () => {
    expect(roundToIncrement(142.38, 2.5)).toBe(142.5);
    expect(roundToIncrement(67.4, 5)).toBe(65);
    expect(convertWeight(100, 'lb', 'kg', 2.5)).toBe(45);
  });

  it('bumps weight and defers positive setsModifier on double progression ceiling (Liftosaur v4.1 rule)', () => {
    const profile = createDefaultProfile();
    const prev = makeSessionExercise();
    const positiveFeedback: MuscleGroupFeedback = {
      muscle: 'chest',
      soreness: 1,
      pump: 2,
      workload: 0,
      jointPainMax: 0,
      v4Rating: 1,
      setsModifier: 1,
      rationale: 'Add 1 set',
    };

    const next = calculateNextExercisePrescription(prev, positiveFeedback, 2, profile);
    expect(next.targetWeight).toBe(105);
    expect(next.targetRepsSuggested).toBe(10);
    expect(next.weightIncreasedThisWeek).toBe(true);
    expect(next.numSets).toBe(2); // deferred +1 set because weight increased!
  });

  it('adds +1 rep when top set is below max rep ceiling and applies setsModifier', () => {
    const profile = createDefaultProfile();
    const prev = makeSessionExercise({
      sets: [
        {
          id: 's1',
          setNumber: 1,
          targetWeight: 100,
          targetRepsMin: 10,
          targetRepsMax: 15,
          targetRir: 2,
          weight: 100,
          reps: 12,
          rir: 2,
          painScore: 0,
          completed: true,
        },
      ],
    });
    const feedback: MuscleGroupFeedback = {
      muscle: 'chest',
      soreness: 1,
      pump: 2,
      workload: 1,
      jointPainMax: 0,
      v4Rating: 1,
      setsModifier: 1,
      rationale: 'Add 1 set',
    };

    const next = calculateNextExercisePrescription(prev, feedback, 2, profile);
    expect(next.targetWeight).toBe(100);
    expect(next.targetRepsSuggested).toBe(13);
    expect(next.weightIncreasedThisWeek).toBe(false);
    expect(next.numSets).toBe(3);
  });

  it('applies Amber traffic light (3-4/10 pain): holds load, shifts reps +3, enforces 3s eccentric', () => {
    const profile = createDefaultProfile();
    const prev = makeSessionExercise({
      sets: [
        {
          id: 's1',
          setNumber: 1,
          targetWeight: 100,
          targetRepsMin: 10,
          targetRepsMax: 15,
          targetRir: 2,
          weight: 100,
          reps: 15,
          rir: 2,
          painScore: 4,
          painJoint: 'shoulder',
          completed: true,
        },
      ],
    });

    const next = calculateNextExercisePrescription(prev, undefined, 2, profile);
    expect(next.targetWeight).toBe(100);
    expect(next.targetMinReps).toBe(13);
    expect(next.targetMaxReps).toBe(18);
    expect(next.eccentricOverride).toContain('3s');
  });

  it('applies Red traffic light (>=5/10 pain): reduces load 10% and cuts 1 set', () => {
    const profile = createDefaultProfile();
    const prev = makeSessionExercise({
      numSets: 3,
      sets: [
        {
          id: 's1',
          setNumber: 1,
          targetWeight: 100,
          targetRepsMin: 10,
          targetRepsMax: 15,
          targetRir: 2,
          weight: 100,
          reps: 10,
          rir: 2,
          painScore: 6,
          painJoint: 'shoulder',
          completed: true,
        },
      ],
    });

    const next = calculateNextExercisePrescription(prev, undefined, 2, profile);
    expect(next.targetWeight).toBe(90);
    expect(next.numSets).toBe(2);
    expect(next.coachNote).toContain('Swap');
  });

  it('triggers Auto Down-Set when reps dip below targetMinReps without severe pain', () => {
    const profile = { ...createDefaultProfile(), autoDownSetMode: true };
    const ex = makeSessionExercise({ targetMinReps: 10, targetMaxReps: 15, increment: 5 });

    const dippedSet: SetLog = {
      id: 's1',
      setNumber: 1,
      targetWeight: 100,
      targetRepsMin: 10,
      targetRepsMax: 15,
      targetRir: 2,
      weight: 100,
      reps: 8,
      rir: 1,
      painScore: 0,
      completed: true,
    };

    const downSet = evaluateAutoDownSet(dippedSet, ex, profile);
    expect(downSet).not.toBeNull();
    expect(downSet!.targetWeight).toBe(85);

    const painfulSet = { ...dippedSet, painScore: 5 };
    expect(evaluateAutoDownSet(painfulSet, ex, profile)).toBeNull();
  });

  it('generates 3 progressive tendon warm-up ramp sets for 50+ athletes', () => {
    const profile = createDefaultProfile(); // ageTier 50_64
    const press = BUILTIN_EXERCISES.find((e) => e.id === 'machine_chest_press')!;
    const warmups = generateWarmupSets(200, 5, press, profile);
    expect(warmups.map((w) => w.targetWeight)).toEqual([100, 140, 170]);
    expect(warmups.every((w) => w.isWarmup)).toBe(true);
  });

  it('requires set consolidation before bumping weight for 50+ lifters and scales rest timers by exercise type', () => {
    const profile = createDefaultProfile(); // 50_64, defaultRestSec 120
    const unconsolidated = makeSessionExercise({
      sets: [
        {
          id: 's1',
          setNumber: 1,
          targetWeight: 100,
          targetRepsMin: 10,
          targetRepsMax: 15,
          targetRir: 2,
          weight: 100,
          reps: 15,
          rir: 2,
          painScore: 0,
          completed: true,
        },
        {
          id: 's2',
          setNumber: 2,
          targetWeight: 100,
          targetRepsMin: 10,
          targetRepsMax: 15,
          targetRir: 2,
          weight: 100,
          reps: 11,
          rir: 1,
          painScore: 0,
          completed: true,
        },
      ],
    });

    const next = calculateNextExercisePrescription(unconsolidated, undefined, 2, profile);
    expect(next.targetWeight).toBe(100);
    expect(next.weightIncreasedThisWeek).toBe(false);
    expect(next.coachNote).toContain('Tendon-safe progression');

    const press = BUILTIN_EXERCISES.find((e) => e.id === 'machine_chest_press')!;
    const lateral = BUILTIN_EXERCISES.find((e) => e.id === 'cable_lateral_raise')!;
    expect(getRecommendedRestSeconds(press, profile)).toBe(150);
    expect(getRecommendedRestSeconds(lateral, profile)).toBe(90);
  });

  it('holds load and cuts 1 set when 24-hour pain rule is violated even if rep ceiling was met', () => {
    const profile = createDefaultProfile();
    const prev = makeSessionExercise({ numSets: 3 });
    const flaredFeedback: MuscleGroupFeedback = {
      muscle: 'chest',
      soreness: 1,
      pump: 2,
      workload: 1,
      jointPainMax: 2,
      painJoint: 'shoulder',
      settledWithin24h: false,
      v4Rating: -2,
      setsModifier: -1,
      rationale: '24h flare',
    };

    const next = calculateNextExercisePrescription(prev, flaredFeedback, 2, profile);
    expect(next.targetWeight).toBe(100);
    expect(next.weightIncreasedThisWeek).toBe(false);
    expect(next.numSets).toBe(2);
    expect(next.coachNote).toContain('24-hour pain rule');
  });

  it('activates Dumbbell Micro-Load Bridge when next fixed DB rack jump exceeds 10% and bumps normally on heavier DBs', () => {
    const profile = { ...createDefaultProfile(), dumbbellRackStepLb: 5 as const };
    const flatFly = BUILTIN_EXERCISES.find((e) => e.id === 'flat_db_fly')!;

    // 25 lb DB -> +5 lb jump is +20% (>10%) -> extends rep ceiling +3 + 1s pause instead of jumping
    const lightDb = makeSessionExercise({
      exerciseId: flatFly.id,
      targetMinReps: 10,
      targetMaxReps: 16,
      increment: 2.5,
      sets: [
        {
          id: 's1',
          setNumber: 1,
          targetWeight: 25,
          targetRepsMin: 10,
          targetRepsMax: 16,
          targetRir: 2,
          weight: 25,
          reps: 16,
          rir: 2,
          painScore: 0,
          completed: true,
        },
        {
          id: 's2',
          setNumber: 2,
          targetWeight: 25,
          targetRepsMin: 10,
          targetRepsMax: 16,
          targetRir: 2,
          weight: 25,
          reps: 16,
          rir: 2,
          painScore: 0,
          completed: true,
        },
      ],
    });
    const bridged = calculateNextExercisePrescription(lightDb, undefined, 2, profile, flatFly);
    expect(bridged.targetWeight).toBe(25);
    expect(bridged.weightIncreasedThisWeek).toBe(false);
    expect(bridged.targetMaxReps).toBe(19);
    expect(bridged.coachNote).toContain('DB Rack Bridge');

    // 60 lb DB -> +5 lb jump is +8.3% (<=10%) -> bumps cleanly to 65 lb per DB
    const heavyDb = makeSessionExercise({
      exerciseId: flatFly.id,
      targetMinReps: 10,
      targetMaxReps: 14,
      increment: 5,
      sets: [
        {
          id: 's1',
          setNumber: 1,
          targetWeight: 60,
          targetRepsMin: 10,
          targetRepsMax: 14,
          targetRir: 2,
          weight: 60,
          reps: 14,
          rir: 2,
          painScore: 0,
          completed: true,
        },
        {
          id: 's2',
          setNumber: 2,
          targetWeight: 60,
          targetRepsMin: 10,
          targetRepsMax: 14,
          targetRir: 2,
          weight: 60,
          reps: 14,
          rir: 2,
          painScore: 0,
          completed: true,
        },
      ],
    });
    const bumped = calculateNextExercisePrescription(heavyDb, undefined, 2, profile, flatFly);
    expect(bumped.targetWeight).toBe(65);
    expect(bumped.weightIncreasedThisWeek).toBe(true);

    // Effective increment respects user's configured 5 lb dumbbell rack step on flat_db_fly (default 2.5 lb)
    expect(getEffectiveExerciseIncrement(flatFly, profile)).toBe(5);
    expect(getEffectiveExerciseIncrement(flatFly, { ...profile, dumbbellRackStepLb: 2.5 })).toBe(2.5);

    // Weight-first linear progression also respects configured DB rack step (5 lb instead of raw 2.5 lb)
    const linearDb = makeSessionExercise({
      exerciseId: flatFly.id,
      progressionType: 'weight',
      targetMinReps: 10,
      targetMaxReps: 15,
      increment: 2.5,
      sets: [
        {
          id: 'w1',
          setNumber: 1,
          targetWeight: 50,
          targetRepsMin: 10,
          targetRepsMax: 15,
          targetRir: 2,
          weight: 50,
          reps: 12,
          rir: 2,
          painScore: 0,
          completed: true,
        },
      ],
    });
    const linearNext = calculateNextExercisePrescription(linearDb, undefined, 2, profile, flatFly);
    expect(linearNext.targetWeight).toBe(55);
    expect(linearNext.weightIncreasedThisWeek).toBe(true);

    // Unilateral warm-up sets keep consistent side: 'both' metadata
    const uniEx = BUILTIN_EXERCISES.find((e) => e.unilateral)!;
    const uniWarmups = generateWarmupSets(50, 5, uniEx, profile);
    expect(uniWarmups.every((w) => w.side === 'both')).toBe(true);
  });
});
