import { describe, expect, it } from 'vitest';
import { ALL_JOINTS, createDefaultProfile } from '../../data/constants';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { JOINT_PREHAB_PROTOCOLS } from '../../data/prehab';
import { MESO_TEMPLATES } from '../../data/templates';
import {
  adaptSessionForEquipment,
  applyJointFlareUpToWeek,
  buildDeloadSession,
  buildExpressSession,
  buildRecoverySession,
  generateNextMesocycle,
  restoreOriginalSession,
} from '../deload';
import {
  checkMuscleRecoverySpacing,
  computeFeedbackDecision,
  shouldSuggestDeloadOrRecovery,
} from '../feedback';
import { advanceToNextWeek, createMesocycleFromTemplate } from '../mesoGenerator';

describe('Feedback Engine, Deload Automation & Meso Lifecycle', () => {
  it('computes v4.1 ratings and caps volume increases conservatively for 50+ lifters', () => {
    const profile = createDefaultProfile(); // 50_64

    const easyDecision = computeFeedbackDecision(
      { muscle: 'chest', soreness: 0, pump: 1, workload: 0, jointPainMax: 0 },
      8,
      profile
    );
    expect(easyDecision.v4Rating).toBe(2);
    expect(easyDecision.setsModifier).toBe(1); // Older lifter capped at +1 instead of +2

    const painDecision = computeFeedbackDecision(
      {
        muscle: 'chest',
        soreness: 1,
        pump: 2,
        workload: 1,
        jointPainMax: 6,
        painJoint: 'shoulder',
      },
      10,
      profile
    );
    expect(painDecision.v4Rating).toBe(-2);
    expect(painDecision.setsModifier).toBe(-1);
  });

  it('builds a deload session using configured ratios and drops low-priority isolation muscles', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const meso = createMesocycleFromTemplate(
      tpl,
      {
        totalWeeks: 5,
        musclePriorities: { chest: 'grow', side_delts: 'grow', biceps: 'low', triceps: 'low' },
      },
      BUILTIN_EXERCISES,
      profile
    );

    const day0 = meso.sessions[0];
    // Simulate 100 lb working weights
    day0.exercises.forEach((ex) => {
      ex.lastWeight = 100;
      ex.numSets = 4;
    });

    const deloadSession = buildDeloadSession(day0, profile, meso, BUILTIN_EXERCISES);
    expect(deloadSession.isDeload).toBe(true);
    expect(deloadSession.targetRir).toBe(4);
    expect(deloadSession.exercises.some((e) => e.muscle === 'biceps')).toBe(false);
    expect(deloadSession.exercises[0].numSets).toBe(2); // 4 * 0.50
    expect(deloadSession.exercises[0].sets[0].targetWeight).toBe(60); // 100 * 0.60
  });

  it('auto-swaps avoided exercises when creating a meso and advances weeks cleanly', () => {
    const profile = createDefaultProfile();
    profile.joints.shoulder = { status: 'avoid', notes: 'Rotator tear', painBaseline: 4 };
    profile.joints.lower_back = { status: 'avoid', notes: 'Lumbar stenosis', painBaseline: 4 };

    const ppl = MESO_TEMPLATES.find((t) => t.id === 'rp-ppl-3')!;
    const meso = createMesocycleFromTemplate(
      ppl,
      { totalWeeks: 4 },
      BUILTIN_EXERCISES,
      profile
    );

    const allIds = meso.sessions.flatMap((s) => s.exercises.map((e) => e.exerciseId));
    expect(allIds).not.toContain('barbell_bench_press');
    expect(allIds).not.toContain('barbell_back_squat');

    // Mark week 1 complete with weights logged and advance through week 4 deload
    meso.sessions.forEach((sess) => {
      sess.status = 'completed';
      sess.exercises.forEach((ex) => {
        ex.sets.forEach((s) => {
          s.weight = 100;
          s.reps = ex.targetMaxReps;
          s.rir = 2;
          s.completed = true;
        });
      });
    });

    const week2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    expect(week2.currentWeek).toBe(2);
    expect(week2.sessions.some((s) => s.weekNumber === 2)).toBe(true);

    const earlyDeload = advanceToNextWeek(week2, BUILTIN_EXERCISES, profile, true);
    expect(earlyDeload.currentWeek).toBe(4);
    expect(earlyDeload.sessions.filter((s) => s.weekNumber === 4).every((s) => s.isDeload)).toBe(true);
  });

  it('converts a session into a Recovery Session and detects early deload triggers', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(
      tpl,
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );

    meso.sessions[0].exercises[0].lastWeight = 100;
    meso.sessions[0].exercises[0].numSets = 4;
    const recovery = buildRecoverySession(meso.sessions[0], BUILTIN_EXERCISES);
    expect(recovery.isRecoverySession).toBe(true);
    expect(recovery.targetRir).toBe(4);
    expect(recovery.exercises[0].sets[0].targetWeight).toBe(70);
    expect(recovery.exercises[0].numSets).toBe(2);

    // Trigger early deload detection
    meso.sessions[0].status = 'completed';
    meso.sessions[0].feedback.chest = {
      muscle: 'chest',
      soreness: 3,
      pump: 1,
      workload: 3,
      jointPainMax: 5,
      v4Rating: -2,
      setsModifier: -1,
      rationale: 'Fatigue',
    };
    meso.sessions[1].status = 'completed';
    meso.sessions[1].feedback.quads = {
      muscle: 'quads',
      soreness: 3,
      pump: 1,
      workload: 3,
      jointPainMax: 5,
      v4Rating: -2,
      setsModifier: -1,
      rationale: 'Fatigue',
    };

    const prompt = shouldSuggestDeloadOrRecovery(meso, profile);
    expect(prompt?.type).toBe('early_deload');
  });

  it('seeds next mesocycle Week 1 weights at ~87.5% of peak accumulation weight', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(
      tpl,
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );

    const firstEx = meso.sessions[0].exercises[0];
    firstEx.sets.forEach((s) => {
      if (!s.isWarmup) {
        s.weight = 200;
        s.reps = 12;
        s.completed = true;
      }
    });

    const nextMeso = generateNextMesocycle(meso, tpl, BUILTIN_EXERCISES, profile);
    const seededFirstEx = nextMeso.sessions[0].exercises[0];
    expect(seededFirstEx.lastWeight).toBe(175); // 200 * 0.875 = 175
  });

  it('distributes weekly setsModifier once to highest-SFR exercise and caps per-session junk volume', () => {
    const profile = createDefaultProfile(); // 50_64 -> max 6 sets/session per muscle
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const meso = createMesocycleFromTemplate(
      tpl,
      { totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );

    // Upper A has machine_chest_press (SFR 9.4, 3 sets); Upper B has machine_incline_press (SFR 9.5, 3 sets)
    meso.sessions[0].status = 'completed';
    meso.sessions[0].exercises[0].sets.forEach((s) => {
      s.weight = 120;
      s.reps = 12; // below ceiling so weight does not bump
      s.rir = 2;
      s.completed = true;
    });
    meso.sessions[2].status = 'completed';
    meso.sessions[2].exercises[0].sets.forEach((s) => {
      s.weight = 110;
      s.reps = 12;
      s.rir = 2;
      s.completed = true;
    });
    // Also simulate a single-session over-prescription for quads (8 sets > cap 6)
    meso.sessions[1].exercises.find((e) => e.muscle === 'quads')!.numSets = 8;

    const chestFeedback = {
      muscle: 'chest' as const,
      soreness: 0 as const,
      pump: 2 as const,
      workload: 0 as const,
      jointPainMax: 0,
      v4Rating: 1 as const,
      setsModifier: 1,
      rationale: 'Add +1 chest set',
    };
    meso.sessions[0].feedback.chest = chestFeedback;
    meso.sessions[2].feedback.chest = chestFeedback;

    const week2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    const w2Sessions = week2.sessions.filter((s) => s.weekNumber === 2);

    const w2UpperAChest = w2Sessions[0].exercises.find((e) => e.muscle === 'chest')!;
    const w2UpperBChest = w2Sessions[2].exercises.find((e) => e.muscle === 'chest')!;
    // Total weekly chest sets went from 3+3=6 to 7 (+1 budget allocated once, favoring higher SFR Upper B)
    expect(w2UpperAChest.numSets + w2UpperBChest.numSets).toBe(7);
    expect(w2UpperBChest.numSets).toBe(4);
    expect(w2UpperAChest.numSets).toBe(3);

    // Single-session quad sets capped at 6 for 50_64
    const w2Quads = w2Sessions[1].exercises.find((e) => e.muscle === 'quads')!;
    expect(w2Quads.numSets).toBe(6);
  });

  it('enforces the Silbernagel 24-hour pain rule, 48h Masters spacing, block numbering, and complete pre-hab coverage', () => {
    const profile = createDefaultProfile(); // 50_64 -> 48h minimum spacing

    // 24-hour pain rule: 2/10 pain that did NOT settle within 24h triggers -2 rating & -1 set
    const flaredDecision = computeFeedbackDecision(
      {
        muscle: 'quads',
        soreness: 1,
        pump: 2,
        workload: 1,
        jointPainMax: 2,
        painJoint: 'knee',
        settledWithin24h: false,
      },
      10,
      profile
    );
    expect(flaredDecision.v4Rating).toBe(-2);
    expect(flaredDecision.setsModifier).toBe(-1);

    // 48h recovery spacing check
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const nowMs = new Date('2026-12-10T12:00:00.000Z').getTime();
    meso.sessions[0].status = 'completed'; // Upper A (chest, back, delts, arms)
    meso.sessions[0].completedAt = new Date(nowMs - 24 * 3600000).toISOString(); // 24h ago

    const tooSoonAlerts = checkMuscleRecoverySpacing(meso.sessions[2], meso, profile, nowMs);
    expect(tooSoonAlerts.length).toBeGreaterThan(0);
    expect(tooSoonAlerts[0].recommendedMinHours).toBe(48);

    // At 50h later, spacing alert clears cleanly
    const recoveredAlerts = checkMuscleRecoverySpacing(
      meso.sessions[2],
      meso,
      profile,
      nowMs + 26 * 3600000
    );
    expect(recoveredAlerts).toHaveLength(0);

    // Sequential block numbering (Block 2 -> Block 3)
    const block2 = generateNextMesocycle(meso, tpl, BUILTIN_EXERCISES, profile);
    expect(block2.name).toContain('Block 2');
    const block3 = generateNextMesocycle(block2, tpl, BUILTIN_EXERCISES, profile);
    expect(block3.name).toContain('Block 3');

    // All 8 joint regions have pre-hab protocols with drills
    for (const joint of ALL_JOINTS) {
      expect(JOINT_PREHAB_PROTOCOLS[joint].drills.length).toBeGreaterThan(0);
    }
  });

  it('clamps computeFeedbackDecision against learned personal MRV from mesocycle history', () => {
    const profile = createDefaultProfile(); // 50_64 -> baseline chest MRV 16
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);

    // Log 2 overreached chest weeks at 10 sets -> personal learned MRV shifts down by -3 to 13
    meso.sessions[0].exercises[0].numSets = 5;
    meso.sessions[2].exercises[0].numSets = 5;
    const overreachFb = {
      muscle: 'chest' as const,
      soreness: 3 as const,
      pump: 2 as const,
      workload: 3 as const,
      jointPainMax: 0,
      v4Rating: -2 as const,
      setsModifier: -1,
      rationale: 'Overreached',
    };
    meso.sessions[0].feedback.chest = overreachFb;
    const week2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    const w2UpperA = week2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    const w2UpperB = week2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 2)!;
    w2UpperA.exercises[0].numSets = 5;
    w2UpperB.exercises[0].numSets = 5;
    w2UpperA.feedback.chest = overreachFb;

    // At 13 sets/wk: without history (baseline MRV 16) it adds +1; with history (learned MRV 13) it clamps at 0!
    const baselineDecision = computeFeedbackDecision(
      { muscle: 'chest', soreness: 0, pump: 1, workload: 0, jointPainMax: 0 },
      13,
      profile
    );
    expect(baselineDecision.setsModifier).toBe(1);

    const learnedDecision = computeFeedbackDecision(
      { muscle: 'chest', soreness: 0, pump: 1, workload: 0, jointPainMax: 0 },
      13,
      profile,
      [week2]
    );
    expect(learnedDecision.setsModifier).toBe(0);
    expect(learnedDecision.rationale).toContain('personal learned MRV ceiling (13 sets/wk)');
  });

  it('builds an Express 35m session with antagonist supersets, trimmed sets, and Myo-Rep finishers', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const upperA = meso.sessions[0];

    // Pre-complete Set 1 of exercise 0 to verify completed sets are never lost
    upperA.exercises[0].sets[0].completed = true;
    upperA.exercises[0].sets[0].weight = 120;
    upperA.exercises[0].sets[0].reps = 12;

    const express = buildExpressSession(upperA, BUILTIN_EXERCISES);
    expect(express.isExpressSession).toBe(true);
    // At least one antagonist superset pair assigned ('A')
    const groupA = express.exercises.filter((e) => e.supersetGroup === 'A');
    expect(groupA.length).toBe(2);
    // 3-set exercises trimmed to 2 sets, preserving completed Set 1
    expect(express.exercises[0].numSets).toBe(2);
    expect(express.exercises[0].sets.some((s) => s.completed && s.weight === 120)).toBe(true);
    // Safe zero/low-axial machine/cable/DB lifts get Myo-Rep on final working set
    const hasMyoFinisher = express.exercises.some((ex) =>
      ex.sets.some((s) => !s.isWarmup && s.technique === 'myo_rep')
    );
    expect(hasMyoFinisher).toBe(true);
  });

  it('adapts a commercial-gym session on the fly for Home Dumbbells & Bench and applies a Joint Flare-Up 75% return ramp', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const upperA = meso.sessions[0];

    const adapted = adaptSessionForEquipment(
      upperA,
      ['dumbbell', 'bodyweight', 'bands'],
      BUILTIN_EXERCISES,
      profile,
      'Home Dumbbells & Bench'
    );
    expect(adapted.swappedCount).toBeGreaterThan(0);
    const byId = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
    for (const ex of adapted.session.exercises) {
      const def = byId.get(ex.exerciseId)!;
      expect(['dumbbell', 'bodyweight', 'bands']).toContain(def.equipment);
    }

    // Joint flare-up on shoulder: scales remaining uncompleted sets loading shoulder to 75%
    upperA.exercises[0].sets.forEach((s) => {
      s.targetWeight = 100;
      s.weight = 100;
    });
    const flaredProfile = {
      ...profile,
      joints: {
        ...profile.joints,
        shoulder: { status: 'recovering' as const, notes: 'Tweaked', painBaseline: 3, returnRampWeeksRemaining: 2 },
      },
    };
    const flared = applyJointFlareUpToWeek(meso, 'shoulder', BUILTIN_EXERCISES, flaredProfile, []);
    expect(flared.rampedCount + flared.swappedCount).toBeGreaterThan(0);
    const rampedEx = flared.meso.sessions[0].exercises[0];
    expect(rampedEx.sets[0].targetWeight).toBe(75);
  });

  it('restores original session via undo and prevents temporary Gym Mode / Express / Recovery from leaking into next week', () => {
    const profile = createDefaultProfile();
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const origEx0Id = meso.sessions[0].exercises[0].exerciseId; // machine_chest_press
    const origSets0 = meso.sessions[0].exercises[0].numSets; // 3

    // Adapt Day 1 to Home Dumbbells (today only)
    const homeAdapted = adaptSessionForEquipment(
      meso.sessions[0],
      ['dumbbell', 'bodyweight', 'bands'],
      BUILTIN_EXERCISES,
      profile,
      'Home Dumbbells & Bench'
    ).session;
    expect(homeAdapted.exercises[0].exerciseId).not.toBe(origEx0Id);
    expect(homeAdapted.preAdapterExercises).toBeDefined();

    // Undo / Restore recovers exact original commercial gym exercise & set count
    const restored = restoreOriginalSession(homeAdapted);
    expect(restored.exercises[0].exerciseId).toBe(origEx0Id);
    expect(restored.exercises[0].numSets).toBe(origSets0);
    expect(restored.preAdapterExercises).toBeUndefined();

    // Even if user completes the Home DB session without undoing, advancing to Week 2 restores original commercial gym lineup!
    meso.sessions[0] = { ...homeAdapted, status: 'completed' };
    const week2 = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile);
    const w2Day0 = week2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!;
    expect(w2Day0.exercises[0].exerciseId).toBe(origEx0Id);
    expect(w2Day0.exercises[0].numSets).toBe(origSets0);

    // Joint Flare-Up 2-week ramp: Week 1 @ 75% (75 lb) -> Week 2 steps cleanly to ~90% (+15% -> 85 lb)
    const flaredProfile = {
      ...profile,
      joints: {
        ...profile.joints,
        shoulder: { status: 'recovering' as const, notes: 'Flare', painBaseline: 2, returnRampWeeksRemaining: 2 },
      },
    };
    const mesoRamp = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, flaredProfile);
    mesoRamp.sessions[0].status = 'completed';
    mesoRamp.sessions[0].exercises[0].sets.forEach((s) => {
      s.weight = 75;
      s.reps = 10;
      s.rir = 3;
      s.painScore = 1;
      s.completed = true;
    });
    const rampW2 = advanceToNextWeek(mesoRamp, BUILTIN_EXERCISES, flaredProfile);
    const rampW2Ex0 = rampW2.sessions.find((s) => s.weekNumber === 2 && s.dayIndex === 0)!.exercises[0];
    expect(rampW2Ex0.sets.find((s) => !s.isWarmup)!.targetWeight).toBe(85);
    expect(rampW2Ex0.coachNote).toContain('90% Return-to-Load Ramp');
  });

  it('prevents debug regressions: below-MV pain clamping, duplicate deloads, protective budget priority, flare-up double-ramp, and next-meso base lineup', () => {
    const profile = createDefaultProfile(); // 50_64: chest mv=4, mev=8
    profile.dumbbellRackStepLb = 5;

    // 1. Below MV/MEV must NEVER add sets when pain >= 5, v4Rating === -2, or desiredDelta === 0
    const lowVolPain = computeFeedbackDecision(
      { muscle: 'chest', soreness: 2, pump: 2, workload: 2, jointPainMax: 6, painJoint: 'shoulder' },
      2,
      profile
    );
    expect(lowVolPain.v4Rating).toBe(-2);
    expect(lowVolPain.setsModifier).toBe(0);
    expect(lowVolPain.rationale).toContain('holding sets');

    const lowVolHold = computeFeedbackDecision(
      { muscle: 'chest', soreness: 2, pump: 2, workload: 1, jointPainMax: 0 },
      3,
      profile
    );
    expect(lowVolHold.v4Rating).toBe(0);
    expect(lowVolHold.setsModifier).toBe(0);

    // 2. Duplicate deload prevention
    const tpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 4 }, BUILTIN_EXERCISES, profile);
    const deloadOnce = advanceToNextWeek(meso, BUILTIN_EXERCISES, profile, true);
    const deloadCountOnce = deloadOnce.sessions.filter((s) => s.weekNumber === 4).length;
    const deloadTwice = advanceToNextWeek(deloadOnce, BUILTIN_EXERCISES, profile, true);
    expect(deloadTwice.sessions.filter((s) => s.weekNumber === 4).length).toBe(deloadCountOnce);

    // 3. Protective pain feedback earlier in week is not overwritten by later positive/neutral feedback
    const mesoBudget = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    mesoBudget.sessions[0].feedback.chest = {
      muscle: 'chest',
      soreness: 2,
      pump: 2,
      workload: 2,
      jointPainMax: 5,
      v4Rating: -2,
      setsModifier: -1,
      rationale: 'Shoulder pain cut',
    };
    mesoBudget.sessions[2].feedback.chest = {
      muscle: 'chest',
      soreness: 0,
      pump: 2,
      workload: 1,
      jointPainMax: 0,
      v4Rating: 1,
      setsModifier: 1,
      rationale: 'Later session felt fine',
    };
    const w2Protected = advanceToNextWeek(mesoBudget, BUILTIN_EXERCISES, profile);
    const w2ChestSets = w2Protected.sessions
      .filter((s) => s.weekNumber === 2)
      .flatMap((s) => s.exercises)
      .filter((e) => e.muscle === 'chest')
      .reduce((sum, e) => sum + e.numSets, 0);
    const w1ChestSets = mesoBudget.sessions
      .flatMap((s) => s.exercises)
      .filter((e) => e.muscle === 'chest')
      .reduce((sum, e) => sum + e.numSets, 0);
    expect(w2ChestSets).toBeLessThan(w1ChestSets);

    // 4. Flare-up wizard must NOT double-ramp (0.75 * 0.75) when run for two joints on the same lift
    const mesoFlare = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const benchSlot = mesoFlare.sessions[0].exercises[0];
    benchSlot.sets.forEach((s) => {
      if (!s.isWarmup) {
        s.targetWeight = 100;
        s.weight = 100;
      }
    });
    const flareShoulder = applyJointFlareUpToWeek(mesoFlare, 'shoulder', BUILTIN_EXERCISES, profile, []);
    const afterOne = flareShoulder.meso.sessions[0].exercises[0].sets.find((s) => !s.isWarmup)!.targetWeight;
    const flareElbow = applyJointFlareUpToWeek(flareShoulder.meso, 'elbow', BUILTIN_EXERCISES, profile, []);
    const afterTwo = flareElbow.meso.sessions[0].exercises[0].sets.find((s) => !s.isWarmup)!.targetWeight;
    expect(afterOne).toBe(75);
    expect(afterTwo).toBe(75);

    // 5. generateNextMesocycle reads preAdapterExercises so temporary Home DB overrides never leak
    const mesoAdapt = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const originalFirstId = mesoAdapt.sessions[0].exercises[0].exerciseId;
    const adaptedHome = adaptSessionForEquipment(
      mesoAdapt.sessions[0],
      ['dumbbell', 'bodyweight'],
      BUILTIN_EXERCISES,
      profile,
      'Home DB'
    ).session;
    mesoAdapt.sessions[0] = adaptedHome;
    const nextBlock = generateNextMesocycle(mesoAdapt, tpl, BUILTIN_EXERCISES, profile);
    expect(nextBlock.sessions[0].exercises[0].exerciseId).toBe(originalFirstId);

    // 6. v12 Historical weight seeding in adaptSessionForEquipment & generateNextMesocycle rotations
    const priorHistoryMeso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    // Find what exercise adaptSessionForEquipment swaps session[0].exercises[0] into for Home DB
    const swappedHomeId = adaptedHome.exercises[0].exerciseId;
    priorHistoryMeso.sessions[0].exercises[0] = {
      ...priorHistoryMeso.sessions[0].exercises[0],
      exerciseId: swappedHomeId,
      sets: priorHistoryMeso.sessions[0].exercises[0].sets.map((s) => ({
        ...s,
        weight: 60,
        reps: 12,
        completed: true,
      })),
    };
    const mesoForHomeSeed = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const homeSeeded = adaptSessionForEquipment(
      mesoForHomeSeed.sessions[0],
      ['dumbbell', 'bodyweight'],
      BUILTIN_EXERCISES,
      profile,
      'Home DB',
      [],
      [priorHistoryMeso]
    );
    expect(homeSeeded.swappedCount).toBeGreaterThan(0);
    expect(homeSeeded.session.exercises[0].sets[0].targetWeight).toBe(60);

    // Rotated exercise in generateNextMesocycle pulls 87.5% seed weight from full prior mesocycle history
    const rotatedPreview = generateNextMesocycle(
      mesoForHomeSeed,
      tpl,
      BUILTIN_EXERCISES,
      profile,
      [mesoForHomeSeed.sessions[0].exercises[0].exerciseId],
      []
    );
    const rotatedTargetId = rotatedPreview.sessions[0].exercises[0].exerciseId;
    priorHistoryMeso.sessions[0].exercises[0] = {
      ...priorHistoryMeso.sessions[0].exercises[0],
      exerciseId: rotatedTargetId,
      sets: priorHistoryMeso.sessions[0].exercises[0].sets.map((s) => ({
        ...s,
        weight: 80,
        reps: 10,
        completed: true,
      })),
    };
    const rotatedSeeded = generateNextMesocycle(
      mesoForHomeSeed,
      tpl,
      BUILTIN_EXERCISES,
      profile,
      [mesoForHomeSeed.sessions[0].exercises[0].exerciseId],
      [],
      [priorHistoryMeso, mesoForHomeSeed]
    );
    expect(rotatedSeeded.sessions[0].exercises[0].sets.find((s) => !s.isWarmup)!.targetWeight).toBe(70);
  });
});
