import { describe, expect, it } from 'vitest';
import { createDefaultProfile } from '../../data/constants';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { MESO_TEMPLATES } from '../../data/templates';
import { buildCoachReportMarkdown } from '../../utils/coachReport';
import { analyzeBodyweightTrend, evaluateIntraSessionSet } from '../analytics';
import { generateNextMesocycle } from '../deload';
import { advanceToNextWeek, createMesocycleFromTemplate } from '../mesoGenerator';
import {
  analyzeMacrocycleSeason,
  analyzePhysiqueSymmetry,
  auditWeeklyJointLoad,
  buildResensitizationTemplate,
  buildSpecializationMesocycleTemplate,
  calculatePeriodizedMacros,
  calibratePersonalLandmarks,
  detectStaleOrPainfulExercises,
  generateWeeklyCoachReview,
  getJointPainTrend,
} from '../proCoach';

describe('Pro Coach Engine (v6)', () => {
  it('dynamically calibrates personal MRV downward on recurring fatigue and upward on smooth high-volume weeks', () => {
    const profile = createDefaultProfile(); // 50_64
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);

    // <2 logged feedback weeks stays at baseline
    const initial = calibratePersonalLandmarks('chest', profile, [meso]);
    expect(initial.mrvShift).toBe(0);

    // Log 2 overreached chest weeks at 10 sets (< baseline MRV 16)
    meso.sessions[0].exercises[0].numSets = 5;
    meso.sessions[2].exercises[0].numSets = 5;
    meso.sessions[0].feedback.chest = {
      muscle: 'chest',
      soreness: 3,
      pump: 1,
      workload: 3,
      jointPainMax: 2,
      v4Rating: -2,
      setsModifier: -1,
      rationale: 'Crushed',
    };
    const w2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    const w2Day0 = w2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    w2Day0.feedback.chest = {
      muscle: 'chest',
      soreness: 3,
      pump: 1,
      workload: 3,
      jointPainMax: 2,
      v4Rating: -2,
      setsModifier: -1,
      rationale: 'Still crushed',
    };

    const calibratedDown = calibratePersonalLandmarks('chest', profile, [w2]);
    expect(calibratedDown.sampleWeeks).toBe(2);
    expect(calibratedDown.mrvShift).toBeLessThan(0);
    expect(calibratedDown.calibrated.mrv).toBeLessThan(calibratedDown.baseline.mrv);

    // Smooth recovery near MAV expands MRV upward
    const smoothMeso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    smoothMeso.sessions[0].exercises[0].numSets = 6;
    smoothMeso.sessions[2].exercises[0].numSets = 6;
    smoothMeso.sessions[0].feedback.chest = {
      muscle: 'chest',
      soreness: 0,
      pump: 2,
      workload: 1,
      jointPainMax: 0,
      v4Rating: 1,
      setsModifier: 1,
      rationale: 'Smooth',
    };
    const smoothW2 = advanceToNextWeek(smoothMeso, BUILTIN_EXERCISES, profile);
    const sw2Day0 = smoothW2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    sw2Day0.feedback.chest = {
      muscle: 'chest',
      soreness: 0,
      pump: 2,
      workload: 0,
      jointPainMax: 0,
      v4Rating: 2,
      setsModifier: 1,
      rationale: 'Easy',
    };
    const calibratedUp = calibratePersonalLandmarks('chest', profile, [smoothW2]);
    expect(calibratedUp.mrvShift).toBeGreaterThan(0);
    expect(calibratedUp.calibrated.mrv).toBeGreaterThan(calibratedUp.baseline.mrv);
  });

  it('audits weekly joint torque loads and flags >25% acute spikes and high-axial overload', () => {
    const profile = createDefaultProfile();
    profile.joints.shoulder = { status: 'recovering', notes: 'Impingement', painBaseline: 2 };
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);

    const w2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    // Double sets on Week 2 shoulder-loading exercises to force >25% acute torque spike
    w2.sessions
      .filter((s) => s.weekNumber === 2)
      .forEach((s) => {
        s.exercises.forEach((ex) => {
          ex.numSets = ex.numSets * 2;
        });
      });

    const audit = auditWeeklyJointLoad(w2, BUILTIN_EXERCISES, profile);
    const shoulderMetric = audit.metrics.find((m) => m.joint === 'shoulder');
    expect(shoulderMetric).toBeDefined();
    expect(shoulderMetric!.status).toBe('spike_warning');
    expect(shoulderMetric!.spikePct).toBeGreaterThanOrEqual(25);
    expect(audit.warnings.length).toBeGreaterThan(0);
  });

  it('detects 3-session e1RM plateaus and chronic pain, and auto-rotates lifts in generateNextMesocycle', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const targetExId = meso.sessions[0].exercises[0].exerciseId;

    // Simulate 3 consecutive sessions with flat e1RM (150 x 10 = 200)
    const logFlat = (sess: typeof meso.sessions[number], iso: string) => {
      sess.status = 'completed';
      sess.completedAt = iso;
      sess.exercises[0].sets.forEach((s) => {
        if (!s.isWarmup) {
          s.weight = 150;
          s.reps = 10;
          s.rir = 2;
          s.completed = true;
        }
      });
    };

    logFlat(meso.sessions[0], '2026-12-01T10:00:00.000Z');
    const w2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    logFlat(w2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!, '2026-12-08T10:00:00.000Z');
    const w3 = advanceToNextWeek(w2, BUILTIN_EXERCISES, profile);
    logFlat(w3.sessions.find((s) => s.weekNumber === 3 && s.dayIndex === 0)!, '2026-12-15T10:00:00.000Z');

    const alerts = detectStaleOrPainfulExercises(w3, [w3], BUILTIN_EXERCISES, profile, []);
    const plateauAlert = alerts.find((a) => a.exerciseId === targetExId);
    expect(plateauAlert).toBeDefined();
    expect(plateauAlert!.reason).toBe('plateau');
    expect(plateauAlert!.recommendedSwap).not.toBeNull();

    // Auto-rotate in generateNextMesocycle swaps it out cleanly without carrying old peak weight
    const nextBlock = generateNextMesocycle(w3, tpl, BUILTIN_EXERCISES, profile, [targetExId]);
    const rotatedSlot = nextBlock.sessions[0].exercises[0];
    expect(rotatedSlot.exerciseId).not.toBe(targetExId);
    expect(rotatedSlot.swapReason).toContain('fresh-stimulus rotation');
    expect(rotatedSlot.lastWeight).toBeNull();
  });

  it('periodizes Training vs Rest day macros and adapts calories from bodyweight trend', () => {
    const stalledTrend = analyzeBodyweightTrend(
      [
        { id: '1', date: '2026-11-29', weight: 185, unit: 'lb' },
        { id: '2', date: '2026-12-13', weight: 185, unit: 'lb' },
      ],
      'lb'
    );
    const bulkNoTrend = calculatePeriodizedMacros(185, 'lb', '50_64', 'lean_bulk');
    const bulkStalled = calculatePeriodizedMacros(185, 'lb', '50_64', 'lean_bulk', stalledTrend);

    expect(bulkNoTrend.trainingDay.carbsG).toBeGreaterThan(bulkNoTrend.restDay.carbsG);
    expect(bulkNoTrend.trainingDay.calories).toBeGreaterThan(bulkNoTrend.restDay.calories);
    expect(bulkStalled.trainingDay.calories).toBeGreaterThan(bulkNoTrend.trainingDay.calories);
    expect(bulkStalled.adaptiveCoachNote).toContain('+150 kcal');

    const cutStalled = calculatePeriodizedMacros(185, 'lb', '50_64', 'cut', stalledTrend);
    expect(cutStalled.adaptiveCoachNote).toContain('-150 kcal');
  });

  it('computes live intra-session PR rep targets and flags >=30% rep collapse between sets', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);

    // Prior week logged 140 x 10 (e1RM = 187)
    meso.sessions[0].status = 'completed';
    meso.sessions[0].exercises[0].sets[0].weight = 140;
    meso.sessions[0].exercises[0].sets[0].reps = 10;
    meso.sessions[0].exercises[0].sets[0].completed = true;

    const w2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    const w2Sess = w2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    const ex = w2Sess.exercises[0];
    const working = ex.sets.filter((s) => !s.isWarmup);
    working[0].weight = 140;
    working[0].reps = 14;
    working[0].completed = true;
    working[1].weight = 140;
    working[1].reps = 8; // -43% drop
    working[1].completed = true;

    const hint = evaluateIntraSessionSet(ex, working, [w2], w2Sess.id, 'lb');
    expect(hint.prTargetText).toContain('140 lb × 11 reps');
    expect(hint.repDropAlert).toContain('-43%');
  });

  it('designs a joint-safe Specialization Mesocycle and synthesizes Weekly Pro Coach Review', () => {
    const profile = createDefaultProfile();
    profile.joints.lower_back = { status: 'avoid', notes: 'Disc', painBaseline: 4 };

    const specTpl = buildSpecializationMesocycleTemplate(
      ['chest', 'side_delts'],
      4,
      BUILTIN_EXERCISES,
      profile
    );
    expect(specTpl.daysPerWeek).toBe(4);
    expect(specTpl.defaultPriorities.chest).toBe('grow');
    expect(specTpl.defaultPriorities.side_delts).toBe('grow');
    expect(specTpl.defaultPriorities.quads).toBe('maintain');

    // Focus muscles appear across multiple days (3x/wk on 4-day split)
    const chestDays = specTpl.days.filter((d) => d.slots.some((s) => s.muscle === 'chest')).length;
    expect(chestDays).toBe(3);

    const specMeso = createMesocycleFromTemplate(specTpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const review = generateWeeklyCoachReview(specMeso, [specMeso], BUILTIN_EXERCISES, profile, []);
    expect(['green', 'amber', 'red']).toContain(review.status);
    expect(review.actionItems.length).toBeGreaterThan(0);
  });

  it('analyzes physique V-Taper ratio, L/R limb asymmetry alerts, and body recomposition deltas', () => {
    const report = analyzePhysiqueSymmetry(
      [
        {
          id: 'p1',
          date: '2026-11-01',
          unitLength: 'in',
          shoulders: 47.5,
          chest: 43.2,
          waist: 33.0,
          armLeft: 15.1,
          armRight: 15.6,
        },
        {
          id: 'p2',
          date: '2026-12-01',
          unitLength: 'in',
          shoulders: 48.0,
          chest: 44.0,
          waist: 32.0,
          armLeft: 15.2,
          armRight: 15.8,
        },
      ],
      'in'
    );

    expect(report.shoulderToWaistRatio).toBe(1.5);
    expect(report.vTaperTier).toBe('athletic');
    expect(report.chestToWaistDiff).toBe(12);
    expect(report.recompDetected).toBe(true);
    expect(report.asymmetryAlerts).toHaveLength(1);
    expect(report.asymmetryAlerts[0].limb).toBe('Arms');
    expect(report.asymmetryAlerts[0].weakerSide).toBe('left');
  });

  it('guides Macrocycle Season periodization and builds a 4-week MV Resensitization block after 3 growth blocks', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const b1 = createMesocycleFromTemplate(tpl, { name: 'Block 1', totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    b1.createdAt = '2026-08-01T00:00:00.000Z';
    const b2 = createMesocycleFromTemplate(tpl, { name: 'Block 2', totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    b2.createdAt = '2026-09-10T00:00:00.000Z';
    const b3 = createMesocycleFromTemplate(tpl, { name: 'Chest Specialization', totalWeeks: 5, phaseType: 'specialization' }, BUILTIN_EXERCISES, profile);
    b3.createdAt = '2026-10-20T00:00:00.000Z';

    const advice = analyzeMacrocycleSeason([b1, b2, b3]);
    expect(advice.consecutiveGrowthBlocks).toBe(3);
    expect(advice.recommendedNextPhase).toBe('resensitization');

    const resensTpl = buildResensitizationTemplate(b3, BUILTIN_EXERCISES, profile);
    expect(resensTpl.recommendedWeeks).toBe(4);
    expect(resensTpl.phaseType).toBe('resensitization');
    expect(resensTpl.days.length).toBeGreaterThanOrEqual(3);
    expect(resensTpl.days[0].slots.every((s) => s.sets === 2)).toBe(true);

    const b4 = createMesocycleFromTemplate(resensTpl, { totalWeeks: 4 }, BUILTIN_EXERCISES, profile);
    b4.createdAt = '2026-12-01T00:00:00.000Z';
    const postReset = analyzeMacrocycleSeason([b1, b2, b3, b4]);
    expect(postReset.consecutiveGrowthBlocks).toBe(0);
    expect(postReset.recommendedNextPhase).toBe('accumulation');
  });

  it('aggregates chronological peak joint pain trend from sessions and logged pain events', () => {
    const trend = getJointPainTrend(
      [],
      [
        {
          id: 'pe1',
          timestamp: '2026-12-01T10:00:00.000Z',
          exerciseId: 'barbell_bench_press',
          exerciseName: 'Barbell Bench',
          joint: 'shoulder',
          painScore: 5,
          weight: 185,
          reps: 8,
        },
        {
          id: 'pe2',
          timestamp: '2026-12-08T10:00:00.000Z',
          exerciseId: 'flat_db_fly',
          exerciseName: 'Flat DB Fly',
          joint: 'shoulder',
          painScore: 2,
          weight: 30,
          reps: 14,
        },
      ]
    );
    expect(trend).toHaveLength(2);
    expect(trend[0].maxPain).toBe(5);
    expect(trend[1].maxPain).toBe(2);

    const profile = createDefaultProfile();
    const meso = createMesocycleFromTemplate(MESO_TEMPLATES[0], { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const md = buildCoachReportMarkdown({
      meso,
      profile,
      weeklyReview: null,
      progress: null,
      volumeRows: [],
      bwTrend: analyzeBodyweightTrend([], 'lb'),
      physique: analyzePhysiqueSymmetry([], 'in'),
      painHistory: [],
    });
    expect(md).toContain('# MesoWise Coach & Physio Report');
    expect(md).toContain(meso.name);

    // Protective pain cut earlier in the week must stay reflected in nextWeekHighlights preview
    meso.sessions[0].feedback.chest = {
      muscle: 'chest',
      soreness: 2,
      pump: 2,
      workload: 2,
      jointPainMax: 5,
      v4Rating: -2,
      setsModifier: -1,
      rationale: 'Shoulder pain cut',
    };
    meso.sessions[2].feedback.chest = {
      muscle: 'chest',
      soreness: 0,
      pump: 2,
      workload: 1,
      jointPainMax: 0,
      v4Rating: 1,
      setsModifier: 1,
      rationale: 'Later session fine',
    };
    const review = generateWeeklyCoachReview(meso, [meso], BUILTIN_EXERCISES, profile, [], []);
    const chestHighlight = review.nextWeekHighlights.find((h) => h.muscle === 'chest');
    expect(chestHighlight?.delta).toBe(-1);

    // Skipped sessions must be ignored in nextWeekHighlights
    meso.sessions[0].status = 'skipped';
    const reviewSkipped = generateWeeklyCoachReview(meso, [meso], BUILTIN_EXERCISES, profile, [], []);
    expect(reviewSkipped.nextWeekHighlights.find((h) => h.muscle === 'chest')?.delta).toBe(1);
    meso.sessions[0].status = 'completed';

    // calibratePersonalLandmarks preserves severe/protective feedback within a week over later positive feedback
    const w2Meso = createMesocycleFromTemplate(MESO_TEMPLATES[0], { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    w2Meso.sessions[0].feedback.chest = {
      muscle: 'chest',
      soreness: 3,
      pump: 1,
      workload: 3,
      jointPainMax: 4,
      v4Rating: -2,
      setsModifier: -1,
      rationale: 'Overreached day 1',
    };
    w2Meso.sessions[2].feedback.chest = {
      muscle: 'chest',
      soreness: 0,
      pump: 2,
      workload: 1,
      jointPainMax: 0,
      v4Rating: 1,
      setsModifier: 1,
      rationale: 'Felt okay day 3',
    };
    const calibrated = calibratePersonalLandmarks('chest', profile, [meso, w2Meso]);
    expect(calibrated.mrvShift).toBeLessThan(0);
  });
});
