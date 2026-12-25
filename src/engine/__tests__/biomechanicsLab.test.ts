import { describe, expect, it } from 'vitest';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { createInitialAppState } from '../../storage/db';
import { getLocalIsoDate } from '../analytics';
import {
  DailyRecoveryEntry,
  DailySorenessEntry,
  Mesocycle,
  PhysiqueEntry,
  SessionExercise,
  VelocityLogEntry,
  WorkoutSession,
} from '../../types/models';
import {
  analyzeFiberTypeProfile,
  analyzeGrowthAttribution,
  analyzeIntraMuscularDivisions,
  analyzePersonalSfrCurves,
  assessAnthropometryFit,
  deriveAnthropometryFromMeasurements,
  fitMuscleRecoveryCurves,
  forecastAutoDeload,
} from '../biomechanicsLab';
import { auditWeeklyJointLoad } from '../proCoach';

function makeCompletedSet(
  id: string,
  setNumber: number,
  weight: number,
  reps: number,
  rir = 1,
  painScore = 0
) {
  return {
    id,
    setNumber,
    side: 'both' as const,
    targetWeight: weight,
    targetRepsMin: 8,
    targetRepsMax: 15,
    targetRir: 1,
    weight,
    reps,
    rir,
    painScore,
    completed: true,
    completedAt: '2026-06-10T10:00:00.000Z',
  };
}

function makeSession(
  id: string,
  weekNumber: number,
  completedAt: string,
  exercises: SessionExercise[],
  feedback: WorkoutSession['feedback'] = {}
): WorkoutSession {
  return {
    id,
    mesoId: 'm-test',
    weekNumber,
    dayIndex: 1,
    dayName: `W${weekNumber} Session`,
    isDeload: false,
    isRecoverySession: false,
    targetRir: 2,
    status: 'completed',
    completedAt,
    exercises,
    feedback,
  };
}

describe('MesoWise v14 Biomechanics Lab Engines', () => {
  it('scores skeletal leverage for long-femur and long-arm athletes', () => {
    const derived = deriveAnthropometryFromMeasurements(180, 190, 48, 52);
    expect(derived.armSpan).toBe('long');
    expect(derived.femurRatio).toBe('long');

    const backSquat = BUILTIN_EXERCISES.find((e) => e.id === 'barbell_back_squat')!;
    const hackSquat = BUILTIN_EXERCISES.find((e) => e.id === 'hack_squat_machine')!;
    const bench = BUILTIN_EXERCISES.find((e) => e.id === 'barbell_bench_press')!;
    const chestMachine = BUILTIN_EXERCISES.find((e) => e.id === 'machine_chest_press')!;

    const longFemurFit = assessAnthropometryFit(backSquat, {
      femurRatio: 'long',
      armSpan: 'average',
      ribcageDepth: 'average',
    });
    expect(longFemurFit.tier).toBe('suboptimal');
    expect(longFemurFit.delta).toBeLessThan(0);
    expect(longFemurFit.recommendation).toContain('Hack Squat');

    const hackFit = assessAnthropometryFit(hackSquat, {
      femurRatio: 'long',
      armSpan: 'average',
      ribcageDepth: 'average',
    });
    expect(hackFit.tier).toBe('elite');
    expect(hackFit.delta).toBeGreaterThan(0);

    const longArmBench = assessAnthropometryFit(bench, {
      femurRatio: 'average',
      armSpan: 'long',
      ribcageDepth: 'shallow',
    });
    expect(longArmBench.tier).toBe('suboptimal');

    const longArmMachine = assessAnthropometryFit(chestMachine, {
      femurRatio: 'average',
      armSpan: 'long',
      ribcageDepth: 'shallow',
    });
    expect(longArmMachine.tier).toBe('elite');
  });

  it('attributes site-specific tape growth per exercise and computes pump correlation', () => {
    const physiqueLog: PhysiqueEntry[] = [
      { id: 'p1', date: '2026-05-01', unitLength: 'cm', chest: 105.0 },
      { id: 'p2', date: '2026-06-01', unitLength: 'cm', chest: 106.2 },
      { id: 'p3', date: '2026-07-01', unitLength: 'cm', chest: 106.2 },
    ];

    const machineEx: SessionExercise = {
      id: 'se1',
      exerciseId: 'machine_chest_press',
      muscle: 'chest',
      progressionType: 'double',
      targetMinReps: 8,
      targetMaxReps: 15,
      increment: 5,
      startNumSets: 4,
      numSets: 4,
      lastWeight: 150,
      weightIncreasedThisWeek: false,
      pumpRating: 5,
      jointFatigueRating: 1,
      sets: [
        makeCompletedSet('s1', 1, 150, 12),
        makeCompletedSet('s2', 2, 150, 12),
        makeCompletedSet('s3', 3, 150, 11),
        makeCompletedSet('s4', 4, 150, 10),
      ],
    };

    const benchEx: SessionExercise = {
      id: 'se2',
      exerciseId: 'barbell_bench_press',
      muscle: 'chest',
      progressionType: 'double',
      targetMinReps: 8,
      targetMaxReps: 12,
      increment: 5,
      startNumSets: 4,
      numSets: 4,
      lastWeight: 185,
      weightIncreasedThisWeek: false,
      pumpRating: 2,
      jointFatigueRating: 4,
      sets: [
        makeCompletedSet('b1', 1, 185, 8),
        makeCompletedSet('b2', 2, 185, 8),
        makeCompletedSet('b3', 3, 185, 8),
        makeCompletedSet('b4', 4, 185, 7),
      ],
    };

    const meso: Mesocycle = {
      id: 'm1',
      name: 'Growth Attribution Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-05-01T00:00:00.000Z',
      totalWeeks: 6,
      currentWeek: 2,
      status: 'active',
      musclePriorities: {},
      sessions: [
        makeSession('sess-1', 1, '2026-05-15T12:00:00.000Z', [machineEx]),
        makeSession('sess-2', 2, '2026-06-15T12:00:00.000Z', [benchEx]),
      ],
    };

    const report = analyzeGrowthAttribution([meso], physiqueLog, BUILTIN_EXERCISES, 'cm');
    expect(report.ready).toBe(true);
    expect(report.windowsAnalyzed).toBe(2);
    const top = report.items.find((i) => i.exerciseId === 'machine_chest_press')!;
    const low = report.items.find((i) => i.exerciseId === 'barbell_bench_press')!;
    expect(top.verdict).toBe('top_grower');
    expect(top.attributedDelta).toBeCloseTo(1.2, 1);
    expect(low.verdict).toBe('low_return');
    expect(report.pumpCorrelationNote).toContain('High-pump lifts');
  });

  it('fits personal per-muscle recovery curves from daily soreness taps', () => {
    const profile = createInitialAppState().profile;
    const exBiceps: SessionExercise = {
      id: 'se-bi',
      exerciseId: 'incline_dumbbell_curl',
      muscle: 'biceps',
      progressionType: 'double',
      targetMinReps: 10,
      targetMaxReps: 15,
      increment: 5,
      startNumSets: 3,
      numSets: 3,
      lastWeight: 30,
      weightIncreasedThisWeek: false,
      sets: [makeCompletedSet('bi1', 1, 30, 12)],
    };
    const meso: Mesocycle = {
      id: 'm-rec',
      name: 'Recovery Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [
        makeSession('r1', 1, '2026-06-01T10:00:00.000Z', [exBiceps]),
        makeSession('r2', 1, '2026-06-04T10:00:00.000Z', [exBiceps]),
      ],
    };
    const dailyLogs: DailySorenessEntry[] = [
      { date: '2026-06-02', ratings: { biceps: 1 } },
      { date: '2026-06-05', ratings: { biceps: 0 } },
    ];
    const curves = fitMuscleRecoveryCurves([meso], dailyLogs, profile);
    const biCurve = curves.find((c) => c.muscle === 'biceps')!;
    expect(biCurve.confidence).toBe('learned');
    expect(biCurve.estimatedHours).toBeLessThanOrEqual(36);
    expect(biCurve.recommendedFrequency).toBe('3×/wk');
  });

  it('profiles fast-twitch vs slow-twitch fiber decay from velocity logs', () => {
    const logs: VelocityLogEntry[] = [
      {
        id: 'v1',
        timestamp: '2026-06-01T10:00:00.000Z',
        exerciseId: 'hack_squat_machine',
        muscle: 'quads',
        mode: 'tap',
        repsDetected: 7,
        peakVelocity: 1.5,
        velocityLossPct: 45,
        objectiveRir: 0,
        repVelocities: [1.5, 1.3, 1.1, 0.9, 0.82],
      },
      {
        id: 'v2',
        timestamp: '2026-06-04T10:00:00.000Z',
        exerciseId: 'hack_squat_machine',
        muscle: 'quads',
        mode: 'camera',
        repsDetected: 7,
        peakVelocity: 1.4,
        velocityLossPct: 42,
        objectiveRir: 1,
        repVelocities: [1.4, 1.2, 1.0, 0.85, 0.81],
      },
      {
        id: 'v3',
        timestamp: '2026-06-01T10:30:00.000Z',
        exerciseId: 'standing_calf_raise',
        muscle: 'calves',
        mode: 'tap',
        repsDetected: 18,
        peakVelocity: 1.2,
        velocityLossPct: 14,
        objectiveRir: 3,
        repVelocities: [1.2, 1.18, 1.15, 1.1, 1.03],
      },
      {
        id: 'v4',
        timestamp: '2026-06-04T10:30:00.000Z',
        exerciseId: 'standing_calf_raise',
        muscle: 'calves',
        mode: 'tap',
        repsDetected: 18,
        peakVelocity: 1.2,
        velocityLossPct: 16,
        objectiveRir: 3,
        repVelocities: [1.2, 1.16, 1.12, 1.05, 1.0],
      },
    ];

    const report = analyzeFiberTypeProfile([], logs, BUILTIN_EXERCISES);
    const quads = report.items.find((i) => i.muscle === 'quads')!;
    const calves = report.items.find((i) => i.muscle === 'calves')!;
    expect(quads.profile).toBe('fast_twitch');
    expect(quads.recommendedRepRange).toBe('6–10 reps');
    expect(calves.profile).toBe('slow_twitch');
    expect(calves.recommendedRepRange).toBe('14–22 reps');
  });

  it('forecasts proactive Auto-Deload when fatigue, sleep deficit, and ACWR converge', () => {
    const profile = createInitialAppState().profile;
    const ex1: SessionExercise = {
      id: 'e1',
      exerciseId: 'machine_chest_press',
      muscle: 'chest',
      progressionType: 'double',
      targetMinReps: 8,
      targetMaxReps: 15,
      increment: 5,
      startNumSets: 3,
      numSets: 3,
      lastWeight: 160,
      weightIncreasedThisWeek: false,
      sets: [makeCompletedSet('s1', 1, 160, 12, 1, 3)],
    };
    const ex2: SessionExercise = {
      ...ex1,
      id: 'e2',
      sets: [makeCompletedSet('s2', 1, 150, 10, 1, 4)],
    };
    const ex2a: SessionExercise = {
      id: 'e2a',
      exerciseId: 'hack_squat_machine',
      muscle: 'quads',
      progressionType: 'double',
      targetMinReps: 8,
      targetMaxReps: 15,
      increment: 5,
      startNumSets: 3,
      numSets: 3,
      lastWeight: 220,
      weightIncreasedThisWeek: false,
      sets: [makeCompletedSet('q1', 1, 220, 12, 1, 3)],
    };
    const ex2b: SessionExercise = {
      ...ex2a,
      id: 'e2b',
      sets: [makeCompletedSet('q2', 1, 200, 10, 1, 4)],
    };
    const meso: Mesocycle = {
      id: 'm-deload',
      name: 'Deload Forecast Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 3,
      status: 'active',
      musclePriorities: {},
      sessions: [
        makeSession('d1', 2, '2026-06-01T10:00:00.000Z', [ex1, ex2a], {
          chest: { muscle: 'chest', soreness: 3, pump: 1, workload: 3, jointPainMax: 4, v4Rating: -2, setsModifier: -1, rationale: 'High fatigue' },
        }),
        makeSession('d2', 3, '2026-06-08T10:00:00.000Z', [ex2, ex2b], {
          chest: { muscle: 'chest', soreness: 3, pump: 1, workload: 3, jointPainMax: 5, v4Rating: -2, setsModifier: -1, rationale: 'High fatigue' },
        }),
      ],
    };
    const today = new Date();
    const d0 = getLocalIsoDate(today);
    const d1 = getLocalIsoDate(new Date(today.getTime() - 86400000));
    const d2 = getLocalIsoDate(new Date(today.getTime() - 2 * 86400000));
    const poorRecovery: DailyRecoveryEntry[] = [
      { date: d2, sleep7h: false, proteinBoluses: false, creatine: true, hydration: false, steps7k: false },
      { date: d1, sleep7h: false, proteinBoluses: false, creatine: false, hydration: false, steps7k: false },
      { date: d0, sleep7h: false, proteinBoluses: true, creatine: false, hydration: false, steps7k: false },
    ];
    const forecast = forecastAutoDeload(
      meso,
      [meso],
      BUILTIN_EXERCISES,
      profile,
      poorRecovery,
      [],
      2,
      1.42
    );
    expect(forecast.status).toBe('red');
    expect(forecast.weeksUntilDeload).toBe(0);
    expect(forecast.riskScore).toBeGreaterThanOrEqual(65);
  });

  it('triggers Personal SFR Exercise Retirement when joint wear outweighs pump', () => {
    const staleEx: SessionExercise = {
      id: 'se-stale',
      exerciseId: 'barbell_bench_press',
      muscle: 'chest',
      progressionType: 'double',
      targetMinReps: 8,
      targetMaxReps: 12,
      increment: 5,
      startNumSets: 3,
      numSets: 3,
      lastWeight: 185,
      weightIncreasedThisWeek: false,
      pumpRating: 2,
      jointFatigueRating: 4,
      sets: [makeCompletedSet('st1', 1, 185, 8)],
    };
    const meso: Mesocycle = {
      id: 'm-sfr',
      name: 'SFR Decay Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 4,
      currentWeek: 1,
      status: 'active',
      musclePriorities: {},
      sessions: [makeSession('sfr-1', 1, '2026-06-05T10:00:00.000Z', [staleEx])],
    };
    const replacement = BUILTIN_EXERCISES.find((e) => e.id === 'machine_chest_press')!;
    const alerts = analyzePersonalSfrCurves([meso][0], [meso], BUILTIN_EXERCISES, () => ({
      exercise: replacement,
      rationale: 'Converging machine path spares anterior shoulder.',
    }));
    expect(alerts).toHaveLength(1);
    expect(alerts[0].retireRecommended).toBe(true);
    expect(alerts[0].latestNetSfr).toBe(-2);
    expect(alerts[0].recommendedSwap?.id).toBe('machine_chest_press');
  });

  it('maps 17 intra-muscular functional divisions and highlights dormant fibers', () => {
    const flatBenchOnly: SessionExercise = {
      id: 'se-div',
      exerciseId: 'barbell_bench_press',
      muscle: 'chest',
      progressionType: 'double',
      targetMinReps: 8,
      targetMaxReps: 12,
      increment: 5,
      startNumSets: 4,
      numSets: 4,
      lastWeight: 185,
      weightIncreasedThisWeek: false,
      sets: [],
    };
    const sess = makeSession('div-1', 1, '2026-06-05T10:00:00.000Z', [flatBenchOnly]);
    const rows = analyzeIntraMuscularDivisions([sess], BUILTIN_EXERCISES);
    expect(rows).toHaveLength(7);
    const totalDivisions = rows.reduce((s, r) => s + r.divisions.length, 0);
    expect(totalDivisions).toBe(17);

    const chestRow = rows.find((r) => r.muscle === 'chest')!;
    const clavicular = chestRow.divisions.find((d) => d.id === 'clavicular')!;
    const sternal = chestRow.divisions.find((d) => d.id === 'sternal')!;
    expect(sternal.status).toBe('active');
    expect(clavicular.status).toBe('dormant');
  });

  it('computes 3-week rolling chronic baseline ACWR in auditWeeklyJointLoad', () => {
    const profile = createInitialAppState().profile;
    const makeBenchSlot = (id: string, numSets: number): SessionExercise => ({
      id,
      exerciseId: 'barbell_bench_press',
      muscle: 'chest',
      progressionType: 'double',
      targetMinReps: 8,
      targetMaxReps: 12,
      increment: 5,
      startNumSets: numSets,
      numSets,
      lastWeight: 185,
      weightIncreasedThisWeek: false,
      sets: [],
    });
    const meso: Mesocycle = {
      id: 'm-acwr',
      name: 'ACWR Test',
      templateId: 'upper_lower_4',
      createdAt: '2026-06-01T00:00:00.000Z',
      totalWeeks: 5,
      currentWeek: 4,
      status: 'active',
      musclePriorities: {},
      sessions: [
        makeSession('w1', 1, '2026-06-01T10:00:00.000Z', [makeBenchSlot('b1', 3)]),
        makeSession('w2', 2, '2026-06-08T10:00:00.000Z', [makeBenchSlot('b2', 3)]),
        makeSession('w3', 3, '2026-06-15T10:00:00.000Z', [makeBenchSlot('b3', 3)]),
        makeSession('w4', 4, '2026-06-22T10:00:00.000Z', [makeBenchSlot('b4', 6)]),
      ],
    };
    const audit = auditWeeklyJointLoad(meso, BUILTIN_EXERCISES, profile);
    const shoulder = audit.metrics.find((m) => m.joint === 'shoulder')!;
    expect(shoulder.acwr).not.toBeNull();
    expect(shoulder.acwr!).toBeGreaterThanOrEqual(1.3);
    expect(shoulder.status).toBe('spike_warning');
  });
});
