import { describe, expect, it } from 'vitest';
import { ALL_MUSCLES, createDefaultProfile } from '../../data/constants';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { MESO_TEMPLATES } from '../../data/templates';
import {
  exportMesoToShareCode,
  importStateJson,
  parseTemplateFromShareCode,
  validateAppState,
} from '../../storage/db';
import {
  analyzeBodyweightTrend,
  analyzeStructuralBalance,
  analyzeUnilateralStrengthGap,
  areExercisesAntagonistSafe,
  calculateE1RM,
  calculateMastersNutritionTargets,
  calculatePlatesPerSide,
  calculateStimulusQuality,
  calculateWeeklyEffectiveVolume,
  computeEquivalentRepRange,
  evaluateReadiness,
  exportWorkoutsToCsv,
  formatElapsedMinutes,
  getExerciseHistory,
  getExercisePRs,
  getJointGraduationCandidates,
  getPreviousSessionWorkingSets,
  getSeedWeightFromHistory,
  getSessionSummaryStats,
  getTrainingConsistencyCalendar,
  getWeeklyMesoTrend,
  scoreReadiness,
  summarizeMesoProgress,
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

  it('computes direct (1.0x) + synergist (0.5x) fractional weekly effective volume', () => {
    const profile = createDefaultProfile();
    const meso = createMesocycleFromTemplate(
      MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!,
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    const rows = calculateWeeklyEffectiveVolume(meso.sessions, BUILTIN_EXERCISES, profile);
    const chestRow = rows.find((r) => r.muscle === 'chest')!;
    const tricepsRow = rows.find((r) => r.muscle === 'triceps')!;
    const bicepsRow = rows.find((r) => r.muscle === 'biceps')!;

    expect(chestRow.directSets).toBeGreaterThan(0);
    // Chest presses contribute 0.5x fractional indirect sets to triceps
    expect(tricepsRow.indirectSets).toBeGreaterThan(0);
    expect(tricepsRow.effectiveSets).toBeCloseTo(
      tricepsRow.directSets + tricepsRow.indirectSets,
      1
    );
    // Rows/pulldowns contribute 0.5x fractional indirect sets to biceps
    expect(bicepsRow.indirectSets).toBeGreaterThan(0);

    // Skipped sessions must be excluded from effective volume & structural balance
    const withSkipped = meso.sessions.map((s, idx) =>
      idx === 0 ? { ...s, status: 'skipped' as const } : s
    );
    const skippedRows = calculateWeeklyEffectiveVolume(withSkipped, BUILTIN_EXERCISES, profile);
    const skippedChest = skippedRows.find((r) => r.muscle === 'chest')!;
    expect(skippedChest.directSets).toBeLessThan(chestRow.directSets);
  });

  it('scores Robinson et al. (2024) RIR proximity-to-failure stimulus quality & technique tags', () => {
    const profile = createDefaultProfile();
    const meso = createMesocycleFromTemplate(
      MESO_TEMPLATES[0],
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    const sess = meso.sessions[0];
    const sets = sess.exercises[0].sets.filter((s) => !s.isWarmup);
    sets[0].completed = true;
    sets[0].rir = 1;
    sets[0].technique = 'myo_rep';
    sets[1].completed = true;
    sets[1].rir = 2;
    sets[1].technique = 'lengthened_partial';
    if (sets[2]) {
      sets[2].completed = true;
      sets[2].rir = 5; // non-stimulating junk set
    }

    const report = calculateStimulusQuality([sess]);
    expect(report.totalCompletedSets).toBe(sets.length >= 3 ? 3 : 2);
    expect(report.stimulatingSets).toBe(2);
    expect(report.techniqueCounts.myoRep).toBe(1);
    expect(report.techniqueCounts.lengthenedPartial).toBe(1);
    expect(report.efficiencyPct).toBeGreaterThan(70);
    expect(report.efficiencyPct).toBeLessThan(100);
  });

  it('recommends return-to-training joint graduation after 3 pain-free sessions and blocks on recent pain', () => {
    const profile = createDefaultProfile();
    profile.joints.knee = { status: 'recovering', notes: 'Patellar tendinopathy', painBaseline: 2 };
    const meso = createMesocycleFromTemplate(
      MESO_TEMPLATES[0],
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    // Find a leg session loading knee (stress >= 1) and clone 3 completed pain-free sessions
    const legSession = meso.sessions[1];
    const cleanSessions = [1, 2, 3].map((idx) => ({
      ...legSession,
      id: `clean-leg-${idx}`,
      status: 'completed' as const,
      completedAt: `2026-12-0${idx}T10:00:00.000Z`,
      exercises: legSession.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({
          ...s,
          completed: true,
          painScore: 0,
          weight: 120,
          reps: 12,
        })),
      })),
    }));
    meso.sessions = cleanSessions;

    const candidates = getJointGraduationCandidates(profile, [meso], BUILTIN_EXERCISES, []);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].joint).toBe('knee');
    expect(candidates[0].currentStatus).toBe('recovering');
    expect(candidates[0].suggestedStatus).toBe('sensitive');
    expect(candidates[0].painFreeSessions).toBe(3);

    // Recent >=3/10 pain event blocks graduation
    const blocked = getJointGraduationCandidates(profile, [meso], BUILTIN_EXERCISES, [
      {
        id: 'p1',
        timestamp: '2026-12-03T11:00:00.000Z',
        exerciseId: 'leg_press_45',
        exerciseName: '45° Leg Press',
        joint: 'knee',
        painScore: 4,
        weight: 180,
        reps: 12,
      },
    ]);
    expect(blocked).toHaveLength(0);
  });

  it('analyzes bodyweight trends, unit conversions, and lean bulk vs cut pacing', () => {
    const leanBulk = analyzeBodyweightTrend(
      [
        { id: '1', date: '2026-11-29', weight: 185.0, unit: 'lb' },
        { id: '2', date: '2026-12-06', weight: 185.7, unit: 'lb' },
        { id: '3', date: '2026-12-13', weight: 186.4, unit: 'lb' },
      ],
      'lb'
    );
    expect(leanBulk.latestWeight).toBe(186.4);
    expect(leanBulk.paceStatus).toBe('lean_bulk');
    expect(leanBulk.points).toHaveLength(3);

    const cutInKg = analyzeBodyweightTrend(
      [
        { id: '1', date: '2026-11-29', weight: 190, unit: 'lb' },
        { id: '2', date: '2026-12-06', weight: 189, unit: 'lb' },
        { id: '3', date: '2026-12-13', weight: 188, unit: 'lb' },
      ],
      'kg'
    );
    expect(cutInKg.latestWeight).toBeCloseTo(85.3, 1);
    expect(cutInKg.paceStatus).toBe('optimal_cut');
  });

  it('builds 8-week training consistency heatmap, evaluates readiness, and validates antagonist supersets', () => {
    const profile = createDefaultProfile();
    const meso = createMesocycleFromTemplate(
      MESO_TEMPLATES[0],
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    const nowMs = new Date('2026-12-13T18:00:00.000Z').getTime();
    meso.sessions[0].status = 'completed';
    meso.sessions[0].completedAt = '2026-12-06T12:00:00.000Z';
    meso.sessions[0].exercises[0].sets[0].completed = true;
    meso.sessions[0].exercises[0].sets[0].weight = 140;
    meso.sessions[0].exercises[0].sets[0].reps = 10;

    meso.sessions[1].status = 'completed';
    meso.sessions[1].completedAt = '2026-12-12T12:00:00.000Z';

    const cal = getTrainingConsistencyCalendar([meso], 8, nowMs);
    expect(cal.days).toHaveLength(56);
    expect(cal.totalWorkouts).toBe(2);
    expect(cal.activeWeeksStreak).toBeGreaterThanOrEqual(2);

    const lowEval = evaluateReadiness(scoreReadiness('low', 'low', 'normal'));
    expect(lowEval.recommendStiffMode).toBe(true);
    expect(lowEval.recommendRecoveryDay).toBe(true);

    const primedEval = evaluateReadiness(scoreReadiness('great', 'great', 'great'));
    expect(primedEval.level).toBe('primed');
    expect(primedEval.recommendStiffMode).toBe(false);

    const chestPress = BUILTIN_EXERCISES.find((e) => e.id === 'machine_chest_press')!;
    const row = BUILTIN_EXERCISES.find((e) => e.id === 'chest_supported_machine_row')!;
    const inclinePress = BUILTIN_EXERCISES.find((e) => e.id === 'machine_incline_press')!;

    expect(areExercisesAntagonistSafe(chestPress, row).goodPair).toBe(true);
    expect(areExercisesAntagonistSafe(chestPress, inclinePress).goodPair).toBe(false);
  });

  it('exports and imports privacy-safe split codes preserving supersets without leaking weights or notes', () => {
    const profile = createDefaultProfile();
    const meso = createMesocycleFromTemplate(
      MESO_TEMPLATES[0],
      { name: 'My Masters Split — Block 2', totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    // Attach private weight, setup note, and superset group A
    meso.sessions[0].exercises[0].supersetGroup = 'A';
    meso.sessions[0].exercises[1].supersetGroup = 'A';
    meso.sessions[0].exercises[0].setupNotes = 'PRIVATE_SEAT_PIN_7';
    meso.sessions[0].exercises[0].sets[0].weight = 275;
    meso.sessions[0].exercises[0].sets[0].completed = true;

    const code = exportMesoToShareCode(meso);
    expect(code.startsWith('MESOWISE_SPLIT:')).toBe(true);
    expect(code).not.toContain('PRIVATE_SEAT_PIN_7');
    expect(code).not.toContain('275');

    const imported = parseTemplateFromShareCode(code);
    expect(imported.name).toBe('My Masters Split');
    expect(imported.days.length).toBe(4);
    expect(imported.days[0].slots[0].supersetGroup).toBe('A');
    expect(imported.days[0].slots[1].supersetGroup).toBe('A');

    // Verify superset group survives meso creation & week advancement
    const recreated = createMesocycleFromTemplate(
      imported,
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    expect(recreated.sessions[0].exercises[0].supersetGroup).toBe('A');
    const week2 = advanceToNextWeek(recreated, BUILTIN_EXERCISES, profile);
    const w2Day0 = week2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    expect(w2Day0.exercises[0].supersetGroup).toBe('A');
    expect(w2Day0.exercises[1].supersetGroup).toBe('A');
  });

  it('validates 143 unique exercises (including 56 dumbbell movements across all muscles), auto-seeds Week 1 weights, and summarizes block e1RM gains', () => {
    const uniqueIds = new Set(BUILTIN_EXERCISES.map((e) => e.id));
    expect(BUILTIN_EXERCISES.length).toBe(143);
    expect(uniqueIds.size).toBe(143);
    expect(BUILTIN_EXERCISES.some((e) => e.id === 'flat_db_fly')).toBe(true);
    expect(BUILTIN_EXERCISES.some((e) => e.id === 'high_to_low_cable_fly')).toBe(true);
    const dbExercises = BUILTIN_EXERCISES.filter((e) => e.equipment === 'dumbbell');
    expect(dbExercises.length).toBeGreaterThanOrEqual(55);
    for (const muscle of ALL_MUSCLES) {
      const dbForMuscle = dbExercises.filter((e) => e.primaryMuscle === muscle);
      expect(dbForMuscle.length).toBeGreaterThanOrEqual(2);
    }
    // Every built-in template slot must reference a valid built-in exercise ID
    for (const tpl of MESO_TEMPLATES) {
      for (const day of tpl.days) {
        for (const slot of day.slots) {
          expect(uniqueIds.has(slot.exerciseId)).toBe(true);
        }
      }
    }
    expect(
      BUILTIN_EXERCISES.every(
        (e) => e.sfrScore >= 1 && e.sfrScore <= 10 && e.defaultRepRange.max > e.defaultRepRange.min
      )
    ).toBe(true);

    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const meso1 = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);

    const targetExId = meso1.sessions[0].exercises[0].exerciseId;
    meso1.sessions[0].status = 'completed';
    meso1.sessions[0].exercises[0].sets.forEach((s) => {
      s.weight = 150;
      s.reps = 10; // e1RM = 200
      s.rir = 2;
      s.painScore = 1;
      s.completed = true;
    });

    const w2Meso1 = advanceToNextWeek(meso1, BUILTIN_EXERCISES, profile);
    const w2Sess = w2Meso1.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    w2Sess.status = 'completed';
    w2Sess.exercises[0].sets.forEach((s) => {
      if (!s.isWarmup) {
        s.weight = 160;
        s.reps = 12; // e1RM = 224 (+12%)
        s.rir = 1;
        s.painScore = 0;
        s.completed = true;
      }
    });

    const progress = summarizeMesoProgress(w2Meso1, BUILTIN_EXERCISES);
    expect(progress.completedSessions).toBe(2);
    expect(progress.completedWorkingSets).toBeGreaterThanOrEqual(6);
    expect(progress.avgPainScore).toBeLessThan(1);
    expect(progress.topGains.length).toBe(1);
    expect(progress.topGains[0].exerciseId).toBe(targetExId);
    expect(progress.topGains[0].startE1RM).toBe(200);
    expect(progress.topGains[0].peakE1RM).toBe(224);
    expect(progress.topGains[0].deltaPct).toBe(12);

    // Starting a brand-new mesocycle auto-seeds Week 1 at 90% of most recent 160 lb (= 145 lb rounded to 5)
    const seedCheck = getSeedWeightFromHistory(targetExId, [w2Meso1], 5, 0.9);
    expect(seedCheck?.weight).toBe(145);

    const meso2 = createMesocycleFromTemplate(
      tpl,
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile,
      [],
      [w2Meso1]
    );
    const seededSlot = meso2.sessions[0].exercises.find((e) => e.exerciseId === targetExId)!;
    expect(seededSlot.lastWeight).toBe(145);
    expect(seededSlot.sets[0].targetWeight).toBe(145);
    expect(seededSlot.coachNote).toContain('Auto-seeded');
  });

  it('supports custom plate inventory (fractional micro-plates), previous-session ghost sets, and unilateral strength gap detection', () => {
    // 140 lb total - 45 lb bar = 95 lb => 47.5 lb per side = [45, 2.5]; 142.5 lb => 48.75/side = [45, 2.5, 1.25]
    const micro = calculatePlatesPerSide(142.5, 'lb', 45, [45, 25, 10, 5, 2.5, 1.25]);
    expect(micro.perSide).toEqual([45, 2.5, 1.25]);
    expect(micro.achievableWeight).toBe(142.5);
    expect(micro.remainder).toBe(0);

    // Without 35 lb plates, 115 lb (35/side) uses [25, 10]
    const no35 = calculatePlatesPerSide(115, 'lb', 45, [45, 25, 10, 5, 2.5]);
    expect(no35.perSide).toEqual([25, 10]);

    // Previous session ghost sets exclude active session
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const ex0 = meso.sessions[0].exercises[0];
    meso.sessions[0].status = 'completed';
    ex0.sets.forEach((s) => {
      s.weight = 130;
      s.reps = 12;
      s.rir = 2;
      s.completed = true;
    });
    const w2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    const w2Day0 = w2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    const ghosts = getPreviousSessionWorkingSets(ex0.exerciseId, [w2], w2Day0.id);
    expect(ghosts.length).toBeGreaterThanOrEqual(3);
    expect(ghosts[0].weight).toBe(130);
    expect(ghosts[0].reps).toBe(12);

    // Unilateral split L/R rep gap (>=2 reps)
    const gap = analyzeUnilateralStrengthGap([
      {
        id: 'u1',
        setNumber: 1,
        targetWeight: 40,
        targetRepsMin: 10,
        targetRepsMax: 15,
        targetRir: 2,
        weight: 40,
        reps: 10,
        leftReps: 10,
        rightReps: 13,
        rir: 2,
        painScore: 0,
        completed: true,
      },
    ]);
    expect(gap).not.toBeNull();
    expect(gap!.weakerSide).toBe('left');
    expect(gap!.avgGap).toBe(3);
  });

  it('prevents debug regressions: elapsed formatting, deload ghost exclusion, skipped trends, expired pain graduation, CSV safety, and share bounds', () => {
    // 1. Elapsed minutes formatting hides stale >=12h sessions instead of showing "2960m"
    expect(formatElapsedMinutes(45)).toBe('45m');
    expect(formatElapsedMinutes(135)).toBe('2h 15m');
    expect(formatElapsedMinutes(2960)).toBeNull();
    expect(formatElapsedMinutes(Number.NaN)).toBeNull();

    // 2. Ghost sets & seed weight ignore Deload / Recovery sessions
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 4 }, BUILTIN_EXERCISES, profile);
    const exId = meso.sessions[0].exercises[0].exerciseId;
    meso.sessions[0].status = 'completed';
    meso.sessions[0].startedAt = '2026-12-01T10:00:00.000Z';
    meso.sessions[0].completedAt = '2026-12-01T10:45:00.000Z';
    meso.sessions[0].exercises[0].sets.forEach((s) => {
      if (!s.isWarmup) {
        s.weight = 200;
        s.reps = 10;
        s.rir = 2;
        s.completed = true;
      }
    });
    // Mark Day 1 skipped — should NOT count in weekly trend totalSets
    const skippedDaySets = meso.sessions[1].exercises.reduce((sum, e) => sum + e.numSets, 0);
    const allPlannedSets = meso.sessions.reduce(
      (sum, s) => sum + s.exercises.reduce((acc, e) => acc + e.numSets, 0),
      0
    );
    meso.sessions[1].status = 'skipped';
    const trend = getWeeklyMesoTrend(meso);
    expect(trend[0].totalSets).toBe(allPlannedSets - skippedDaySets);

    // Add a later deload session with light 100 lb weight
    const deloadMeso = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile, true);
    const dlSess = deloadMeso.sessions.find((s) => s.isDeload && s.dayIndex === 0)!;
    dlSess.status = 'completed';
    dlSess.completedAt = '2026-12-15T10:45:00.000Z';
    dlSess.exercises[0].sets.forEach((s) => {
      if (!s.isWarmup) {
        s.weight = 100;
        s.reps = 8;
        s.completed = true;
      }
    });
    expect(getSeedWeightFromHistory(exId, [deloadMeso], 5, 0.9)?.weight).toBe(180); // 90% of 200, NOT 100
    expect(getPreviousSessionWorkingSets(exId, [deloadMeso])[0].weight).toBe(200);

    // 3. Old (>14d) pain events no longer permanently block joint graduation
    profile.joints.knee = { status: 'recovering', notes: 'Old ache', painBaseline: 2 };
    const gradMeso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const legDay = gradMeso.sessions[1];
    gradMeso.sessions = [1, 2, 3].map((d) => ({
      ...legDay,
      id: `grad-${d}`,
      status: 'completed' as const,
      completedAt: `2026-12-2${d}T10:00:00.000Z`,
      exercises: legDay.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({ ...s, completed: true, painScore: 0, weight: 100, reps: 10 })),
      })),
    }));
    const graduated = getJointGraduationCandidates(profile, [gradMeso], BUILTIN_EXERCISES, [
      {
        id: 'old-pain',
        timestamp: '2026-11-01T10:00:00.000Z',
        exerciseId: 'leg_press_45',
        exerciseName: '45° Leg Press',
        joint: 'knee',
        painScore: 5,
        weight: 180,
        reps: 10,
      },
    ]);
    expect(graduated).toHaveLength(1);

    // 4. CSV export neutralizes leading formula characters
    const evilMeso = createMesocycleFromTemplate(
      tpl,
      { name: '=SUM(A1:A2)', totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    evilMeso.sessions[0].exercises[0].sets[0].completed = true;
    evilMeso.sessions[0].exercises[0].sets[0].weight = 100;
    evilMeso.sessions[0].exercises[0].sets[0].reps = 10;
    const csv = exportWorkoutsToCsv([evilMeso], BUILTIN_EXERCISES, 'lb');
    expect(csv).toContain("'=SUM(A1:A2)");

    // 5. parseTemplateFromShareCode rejects invalid muscles and clamps out-of-range sets
    expect(() =>
      parseTemplateFromShareCode(
        JSON.stringify({
          name: 'Bad Split',
          days: [{ dayName: 'D1', slots: [{ exerciseId: 'x', muscle: 'not_a_muscle', sets: 3 }] }],
        })
      )
    ).toThrow();
    const clamped = parseTemplateFromShareCode(
      JSON.stringify({
        name: 'Clamped Split',
        days: [{ dayName: 'D1', slots: [{ exerciseId: 'machine_chest_press', muscle: 'chest', sets: 99 }] }],
      })
    );
    expect(clamped.days[0].slots[0].sets).toBe(6);

    // 6. exportMesoToShareCode exports preAdapterExercises base lineup
    const origId = meso.sessions[0].exercises[0].exerciseId;
    meso.sessions[0].preAdapterExercises = meso.sessions[0].exercises.map((e) => ({ ...e }));
    meso.sessions[0].exercises[0] = {
      ...meso.sessions[0].exercises[0],
      exerciseId: 'flat_db_fly',
    };
    const sharedTpl = parseTemplateFromShareCode(exportMesoToShareCode(meso));
    expect(sharedTpl.days[0].slots[0].exerciseId).toBe(origId);

    // 7. Stale startedAt from an earlier day recovers true gym duration from completed set timestamps
    const staleMeso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const staleSess = staleMeso.sessions[0];
    staleSess.startedAt = '2026-12-15T10:00:00.000Z';
    staleSess.completedAt = '2027-01-02T14:42:00.000Z';
    staleSess.exercises[0].sets[0].completed = true;
    staleSess.exercises[0].sets[0].weight = 100;
    staleSess.exercises[0].sets[0].reps = 10;
    staleSess.exercises[0].sets[0].completedAt = '2027-01-02T14:00:00.000Z';
    staleSess.exercises[0].sets[1].completed = true;
    staleSess.exercises[0].sets[1].weight = 100;
    staleSess.exercises[0].sets[1].reps = 10;
    staleSess.exercises[0].sets[1].completedAt = '2027-01-02T14:38:00.000Z';
    const staleStats = getSessionSummaryStats(staleSess, BUILTIN_EXERCISES, [staleMeso]);
    expect(staleStats.durationMinutes).toBe(38);
  });

  it('computes Epley-matched equivalent rep targets when grabbing lighter or heavier weights (>=8% diff)', () => {
    // Small change (<8%) stays quiet (no UI noise)
    expect(computeEquivalentRepRange(100, 105, 10, 12)).toBeNull();
    expect(computeEquivalentRepRange(0, 50, 10, 12)).toBeNull();

    // Lighter load (40 -> 35 lb, -12.5%) raises equivalent rep target
    const lighter = computeEquivalentRepRange(40, 35, 10, 12);
    expect(lighter).not.toBeNull();
    expect(lighter!.direction).toBe('lighter');
    expect(lighter!.minReps).toBeGreaterThan(12);
    expect(lighter!.summary).toContain('Lighter load');

    // Heavier load (40 -> 45 lb, +12.5%) lowers equivalent rep target
    const heavier = computeEquivalentRepRange(40, 45, 10, 12);
    expect(heavier).not.toBeNull();
    expect(heavier!.direction).toBe('heavier');
    expect(heavier!.minReps).toBeLessThan(10);
    expect(heavier!.summary).toContain('Heavier load');

    // calculateStimulusQuality ignores skipped sessions
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const skipMeso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    skipMeso.sessions[0].status = 'skipped';
    skipMeso.sessions[0].exercises[0].sets[0].completed = true;
    skipMeso.sessions[0].exercises[0].sets[0].weight = 100;
    skipMeso.sessions[0].exercises[0].sets[0].reps = 10;
    skipMeso.sessions[0].exercises[0].sets[0].rir = 1;
    expect(calculateStimulusQuality([skipMeso.sessions[0]]).totalCompletedSets).toBe(0);
  });

  it('includes Masters Minimalist 2-Day (with supersets) and Torso/Limbs 4-Day templates while preserving default index 0', () => {
    const profile = createDefaultProfile();
    expect(MESO_TEMPLATES[0].id).toBe('masters-upper-lower-4');

    const min2 = MESO_TEMPLATES.find((t) => t.id === 'masters-minimalist-2');
    const torsoLimbs = MESO_TEMPLATES.find((t) => t.id === 'masters-torso-limbs-4');
    expect(min2).toBeDefined();
    expect(torsoLimbs).toBeDefined();

    const min2Meso = createMesocycleFromTemplate(min2!, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    expect(min2Meso.sessions).toHaveLength(2);
    expect(min2Meso.sessions[0].exercises[0].supersetGroup).toBe('A');
    expect(min2Meso.sessions[0].exercises[1].supersetGroup).toBe('A');

    const tlMeso = createMesocycleFromTemplate(torsoLimbs!, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    expect(tlMeso.sessions).toHaveLength(4);
    expect(tlMeso.sessions.every((s) => s.exercises.length >= 5)).toBe(true);
  });
});
