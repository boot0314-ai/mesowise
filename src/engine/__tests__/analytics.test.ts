import { describe, expect, it } from 'vitest';
import { createDefaultProfile } from '../../data/constants';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { MESO_TEMPLATES } from '../../data/templates';
import { importStateJson, validateAppState } from '../../storage/db';
import {
  analyzeStructuralBalance,
  calculateE1RM,
  calculateMastersNutritionTargets,
  calculatePlatesPerSide,
  exportWorkoutsToCsv,
  getExerciseHistory,
  getExercisePRs,
  getSessionSummaryStats,
  getWeeklyMesoTrend,
} from '../analytics';
import { advanceToNextWeek, createMesocycleFromTemplate } from '../mesoGenerator';

describe('Analytics, Plate Calculator, Structural Balance & CSV Export', () => {
  it('computes Epley e1RM accurately', () => {
    expect(calculateE1RM(200, 1)).toBe(200);
    expect(calculateE1RM(150, 10)).toBe(200);
    expect(calculateE1RM(0, 10)).toBe(0);
    expect(calculateE1RM(100, 0)).toBe(0);
  });

  it('computes plate breakdowns for lb barbells, kg barbells, and plate-loaded sleds', () => {
    const lb225 = calculatePlatesPerSide(225, 'lb');
    expect(lb225.barWeight).toBe(45);
    expect(lb225.perSide).toEqual([45, 45]);
    expect(lb225.achievableWeight).toBe(225);
    expect(lb225.remainder).toBe(0);

    const kg100 = calculatePlatesPerSide(100, 'kg');
    expect(kg100.barWeight).toBe(20);
    expect(kg100.perSide).toEqual([20, 20]);

    const sled180 = calculatePlatesPerSide(180, 'lb', 0);
    expect(sled180.perSide).toEqual([45, 45]);
    expect(sled180.achievableWeight).toBe(180);

    const oddTarget = calculatePlatesPerSide(137, 'lb');
    expect(oddTarget.achievableWeight).toBe(135);
    expect(oddTarget.remainder).toBe(2);
  });

  it('tracks multi-week exercise history, detects new PRs, and computes weekly trends', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);

    const w1Day0 = meso.sessions[0];
    w1Day0.status = 'completed';
    w1Day0.startedAt = '2026-12-01T10:00:00.000Z';
    w1Day0.completedAt = '2026-12-01T10:45:00.000Z';
    w1Day0.exercises[0].sets.forEach((s) => {
      s.weight = 150;
      s.reps = 10;
      s.rir = 3;
      s.completed = true;
    });
    w1Day0.feedback.chest = {
      muscle: 'chest',
      soreness: 1,
      pump: 2,
      workload: 1,
      jointPainMax: 0,
      v4Rating: 1,
      setsModifier: 1,
      rationale: 'Good',
    };

    const week2Meso = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    const w2Day0 = week2Meso.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    w2Day0.status = 'completed';
    w2Day0.startedAt = '2026-12-08T10:00:00.000Z';
    w2Day0.completedAt = '2026-12-08T10:50:00.000Z';
    w2Day0.exercises[0].sets.forEach((s) => {
      if (!s.isWarmup) {
        s.weight = 155;
        s.reps = 12;
        s.rir = 2;
        s.completed = true;
      }
    });

    const exId = w1Day0.exercises[0].exerciseId;
    const history = getExerciseHistory(exId, [week2Meso]);
    expect(history).toHaveLength(2);
    expect(history[0].bestE1RM).toBe(200);
    expect(history[1].bestE1RM).toBe(217);

    const prs = getExercisePRs(exId, [week2Meso]);
    expect(prs.bestE1RM).toBe(217);
    expect(prs.heaviestWeight).toBe(155);

    const summary = getSessionSummaryStats(w2Day0, BUILTIN_EXERCISES, [week2Meso]);
    expect(summary.prsHit.length).toBe(1);
    expect(summary.prsHit[0].exerciseId).toBe(exId);
    expect(summary.unratedMuscles.length).toBeGreaterThan(0);
    expect(summary.durationMinutes).toBe(50);

    const trend = getWeeklyMesoTrend(week2Meso);
    expect(trend).toHaveLength(2);
    expect(trend[0].avgRating).toBe(1);
  });

  it('audits Push:Pull and Posterior:Quad structural balance', () => {
    const profile = createDefaultProfile();
    const balancedMeso = createMesocycleFromTemplate(
      MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!,
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    const balancedReport = analyzeStructuralBalance(balancedMeso.sessions, BUILTIN_EXERCISES);
    expect(balancedReport.pushPullStatus).toBe('balanced');
    expect(balancedReport.legBalanceStatus).toBe('balanced');

    // Push-heavy imbalance check
    const pushHeavyMeso = createMesocycleFromTemplate(
      MESO_TEMPLATES.find((t) => t.id === 'rp-ppl-3')!,
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    pushHeavyMeso.sessions[0].exercises.forEach((e) => {
      if (e.muscle === 'chest') e.numSets = 6;
    });
    const imbalanced = analyzeStructuralBalance(pushHeavyMeso.sessions, BUILTIN_EXERCISES);
    expect(imbalanced.pushPullStatus).toBe('push_heavy');
  });

  it('computes Masters anabolic-resistance protein targets and exports valid CSV', () => {
    const mastersTargets = calculateMastersNutritionTargets(185, 'lb', '50_64');
    const youngTargets = calculateMastersNutritionTargets(185, 'lb', 'under_35');
    expect(mastersTargets.weightKg).toBeCloseTo(83.9, 1);
    expect(mastersTargets.perMealProteinMinG).toBeGreaterThan(youngTargets.perMealProteinMinG);
    expect(mastersTargets.dailyProteinMinG).toBeGreaterThanOrEqual(145);

    const profile = createDefaultProfile();
    const meso = createMesocycleFromTemplate(
      MESO_TEMPLATES[0],
      { name: 'Block 1, Spring', totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    meso.sessions[0].exercises[0].sets[0].weight = 140;
    meso.sessions[0].exercises[0].sets[0].reps = 12;
    meso.sessions[0].exercises[0].sets[0].completed = true;

    const csv = exportWorkoutsToCsv([meso], BUILTIN_EXERCISES, 'lb');
    const lines = csv.split('\n');
    expect(lines[0]).toContain('Date,Mesocycle,Week,Day,Exercise');
    expect(lines.length).toBe(2);
    expect(lines[1]).toContain('"Block 1, Spring"');
    expect(lines[1]).toContain(',140,lb,12,');
  });

  it('remains backward-compatible with legacy v1 saved AppState lacking v2 optional fields', () => {
    const legacyV1 = {
      profile: createDefaultProfile(),
      customExercises: [],
      mesocycles: [],
      activeMesoId: null,
      painHistory: [],
    };
    expect(validateAppState(legacyV1)).toBe(true);
    const restored = importStateJson(JSON.stringify({ version: 1, data: legacyV1 }));
    expect(restored.exerciseNotes).toEqual({});
  });
});
