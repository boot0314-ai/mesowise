import { describe, expect, it } from 'vitest';
import { createDefaultProfile } from '../../data/constants';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { MESO_TEMPLATES } from '../../data/templates';
import {
  analyzeFrequencyAndDiminishingReturns,
  analyzeRegionalCoverage,
  analyzeRepZoneDistribution,
  buildPeriWorkoutProtocol,
  classifyExerciseBiomechanics,
  evaluateDailyRecoveryCompliance,
} from '../hypertrophyScience';
import { createMesocycleFromTemplate } from '../mesoGenerator';

describe('Hypertrophy Science Engine (v11)', () => {
  it('classifies all 142 built-in exercises with valid strength curves and evidence-based sub-heads', () => {
    for (const ex of BUILTIN_EXERCISES) {
      const bio = classifyExerciseBiomechanics(ex);
      expect(['lengthened', 'mid_range', 'shortened']).toContain(bio.profile);
      expect(bio.regionTag.length).toBeGreaterThan(2);
      expect(bio.scienceCue.length).toBeGreaterThan(10);
    }

    const byId = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
    expect(classifyExerciseBiomechanics(byId.get('seated_leg_curl')!).profile).toBe('lengthened');
    expect(classifyExerciseBiomechanics(byId.get('cable_overhead_tricep_ext')!).regionTag).toContain('Long Head');
    expect(classifyExerciseBiomechanics(byId.get('seated_calf_raise_machine')!).regionTag).toContain('Soleus');
    expect(classifyExerciseBiomechanics(byId.get('leg_press_calf_raise')!).regionTag).toContain('Gastrocnemius');
    expect(classifyExerciseBiomechanics(byId.get('incline_db_press')!).regionTag).toContain('Clavicular');
    expect(classifyExerciseBiomechanics(byId.get('flat_db_fly')!).profile).toBe('lengthened');
    // Regression checks for subtle regex overlaps fixed in v11.1 debug pass
    expect(classifyExerciseBiomechanics(byId.get('spider_db_curl')!).profile).toBe('shortened');
    expect(classifyExerciseBiomechanics(byId.get('pushups_elevated')!).regionTag).not.toContain('Clavicular');
    expect(classifyExerciseBiomechanics(byId.get('band_chest_press')!).profile).toBe('shortened');
    expect(classifyExerciseBiomechanics(byId.get('cable_pull_through')!).regionTag).toContain('Hip-Hinge');
    expect(classifyExerciseBiomechanics(byId.get('hip_adduction_machine')!).regionTag).toContain('Adductors');
    expect(classifyExerciseBiomechanics(byId.get('belt_squat_machine')!).profile).toBe('lengthened');
    expect(classifyExerciseBiomechanics(byId.get('goblet_squat_db')!).profile).toBe('lengthened');
    expect(classifyExerciseBiomechanics(byId.get('hanging_knee_raise')!).regionTag).toContain('Lower-Ab');
  });

  it('detects missing regional sub-heads and verifies complete coverage on balanced Upper/Lower', () => {
    const profile = createDefaultProfile();
    const balancedTpl = MESO_TEMPLATES.find((t) => t.id === 'masters-upper-lower-4')!;
    const balancedMeso = createMesocycleFromTemplate(balancedTpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const balancedReport = analyzeRegionalCoverage(balancedMeso.sessions, BUILTIN_EXERCISES);
    expect(balancedReport.lengthenedPct).toBeGreaterThanOrEqual(50);
    expect(balancedReport.gaps).toHaveLength(0);

    // Build a session missing upper chest, overhead triceps, rectus femoris, straight-knee calves & hip-flexed hams
    const gappedSession = {
      ...balancedMeso.sessions[0],
      exercises: [
        { ...balancedMeso.sessions[0].exercises[0], exerciseId: 'machine_chest_press', muscle: 'chest' as const, numSets: 4 },
        { ...balancedMeso.sessions[0].exercises[0], id: 'g-tri', exerciseId: 'cable_rope_pushdown', muscle: 'triceps' as const, numSets: 3 },
        { ...balancedMeso.sessions[0].exercises[0], id: 'g-ham', exerciseId: 'lying_leg_curl', muscle: 'hamstrings' as const, numSets: 3 },
        { ...balancedMeso.sessions[0].exercises[0], id: 'g-quad', exerciseId: 'leg_press_45', muscle: 'quads' as const, numSets: 4 },
        { ...balancedMeso.sessions[0].exercises[0], id: 'g-calf', exerciseId: 'seated_calf_raise_machine', muscle: 'calves' as const, numSets: 3 },
      ],
    };
    const gapReport = analyzeRegionalCoverage([gappedSession], BUILTIN_EXERCISES);
    const missing = gapReport.gaps.map((g) => g.muscle);
    expect(missing).toContain('chest');
    expect(missing).toContain('triceps');
    expect(missing).toContain('hamstrings');
    expect(missing).toContain('quads');
    expect(missing).toContain('calves');
    expect(gapReport.gaps.find((g) => g.muscle === 'quads')?.filterQuery).toBe('Rectus Femoris');
    expect(gapReport.gaps.find((g) => g.muscle === 'triceps')?.filterQuery).toBe('Long Head');
    expect(gapReport.gaps.find((g) => g.muscle === 'chest')?.filterQuery).toBe('Clavicular');
  });

  it('audits rep-zone distribution (5-30) and flags heavy <10 rep bias for 50+ lifters', () => {
    const profile = createDefaultProfile(); // 50_64
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const normalDist = analyzeRepZoneDistribution(meso.sessions, '50_64');
    expect(normalDist.lowModPct + normalDist.classicPct + normalDist.metabolicPct).toBe(100);

    const heavySessions = meso.sessions.map((s) => ({
      ...s,
      exercises: s.exercises.map((e) => ({ ...e, targetMinReps: 5, targetMaxReps: 8 })),
    }));
    const heavyDist = analyzeRepZoneDistribution(heavySessions, '50_64');
    expect(heavyDist.lowModPct).toBe(100);
    expect(heavyDist.metabolicPct).toBe(0);
    expect(heavyDist.verdict).toContain('50+ tendon longevity');
  });

  it('flags single-day cramming vs 2x/wk frequency split under Pelland diminishing-returns model', () => {
    const profile = createDefaultProfile(); // 50_64 -> drop starts after 4 sets/session
    const tpl = MESO_TEMPLATES[0];
    const meso = createMesocycleFromTemplate(tpl, { totalWeeks: 5 }, BUILTIN_EXERCISES, profile);
    const crammed = {
      ...meso.sessions[0],
      exercises: [{ ...meso.sessions[0].exercises[0], muscle: 'chest' as const, numSets: 8 }],
    };
    const splitA = {
      ...meso.sessions[0],
      id: 'split-a',
      exercises: [{ ...meso.sessions[0].exercises[0], muscle: 'chest' as const, numSets: 4 }],
    };
    const splitB = {
      ...meso.sessions[2],
      id: 'split-b',
      exercises: [{ ...meso.sessions[2].exercises[0], muscle: 'chest' as const, numSets: 4 }],
    };

    const crammedAudit = analyzeFrequencyAndDiminishingReturns([crammed], profile);
    const splitAudit = analyzeFrequencyAndDiminishingReturns([splitA, splitB], profile);

    expect(crammedAudit.alerts).toHaveLength(1);
    expect(splitAudit.alerts).toHaveLength(0);
    expect(splitAudit.avgEfficiencyPct).toBeGreaterThan(crammedAudit.avgEfficiencyPct);
  });

  it('tracks 7-day daily recovery pillar compliance and builds Masters peri-workout & Tier-1 supplement protocol', () => {
    const compliance = evaluateDailyRecoveryCompliance(
      [
        { date: '2026-12-20', sleep7h: false, proteinBoluses: true, creatine: true, hydration: true, steps7k: true },
        { date: '2026-12-19', sleep7h: false, proteinBoluses: true, creatine: true, hydration: true, steps7k: false },
        { date: '2026-12-01', sleep7h: true, proteinBoluses: true, creatine: true, hydration: true, steps7k: true }, // outside 7d window
      ],
      '2026-12-20'
    );
    expect(compliance.daysLogged7d).toBe(2);
    expect(compliance.sleepPct).toBe(0);
    expect(compliance.creatinePct).toBe(100);
    expect(compliance.insight).toContain('Sleep consistency');

    // Single partial check-in day (n=1) should not trigger chronic sleep alarm
    const singleDay = evaluateDailyRecoveryCompliance(
      [{ date: '2026-12-20', sleep7h: false, proteinBoluses: true, creatine: true, hydration: true, steps7k: false }],
      '2026-12-20'
    );
    expect(singleDay.insight).not.toContain('chronic <7h sleep');

    const mastersProto = buildPeriWorkoutProtocol(185, 'lb', '50_64', 'lean_bulk');
    expect(mastersProto.preBed).toContain('30–40g');
    expect(mastersProto.supplements.map((s) => s.name)).toContain('Creatine Monohydrate');
    expect(mastersProto.supplements.map((s) => s.name)).toContain('Omega-3 (EPA + DHA)');
  });
});
