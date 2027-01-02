import { describe, expect, it } from 'vitest';
import {
  ALL_EQUIPMENT,
  ALL_JOINTS,
  ALL_MUSCLES,
  createDefaultProfile,
} from '../../data/constants';
import { BUILTIN_EXERCISES } from '../../data/exercises';
import { MESO_TEMPLATES } from '../../data/templates';
import { getAdaptedLandmarks } from '../landmarks';
import { createMesocycleFromTemplate } from '../mesoGenerator';
import { getAgeAdjustedRepRange, getWeekTargetRir, isDeloadWeek } from '../rirAndMeso';

describe('RIR Ramp & Age-Adapted Volume Landmarks', () => {
  it('ramps RIR from 3 down to 1 when jointSafeRirFloor is enabled, finishing with 4 RIR deload', () => {
    const profile = { ...createDefaultProfile(), jointSafeRirFloor: true };
    expect(getWeekTargetRir(1, 5, profile)).toBe(3);
    expect(getWeekTargetRir(2, 5, profile)).toBe(2);
    expect(getWeekTargetRir(3, 5, profile)).toBe(2);
    expect(getWeekTargetRir(4, 5, profile)).toBe(1);
    expect(getWeekTargetRir(5, 5, profile)).toBe(4);
    expect(isDeloadWeek(5, 5)).toBe(true);
    expect(isDeloadWeek(4, 5)).toBe(false);
  });

  it('ramps down to 0 RIR on peak accumulation week when jointSafeRirFloor is disabled', () => {
    const profile = { ...createDefaultProfile(), jointSafeRirFloor: false };
    expect(getWeekTargetRir(1, 5, profile)).toBe(3);
    expect(getWeekTargetRir(2, 5, profile)).toBe(2);
    expect(getWeekTargetRir(3, 5, profile)).toBe(1);
    expect(getWeekTargetRir(4, 5, profile)).toBe(0);
    expect(getWeekTargetRir(5, 5, profile)).toBe(4);
  });

  it('shifts base rep ranges upward for older lifters and joint-modified exercises', () => {
    expect(getAgeAdjustedRepRange({ min: 6, max: 10 }, 'under_35', 'safe')).toEqual({
      min: 6,
      max: 10,
    });
    expect(getAgeAdjustedRepRange({ min: 6, max: 10 }, '50_64', 'safe')).toEqual({
      min: 8,
      max: 12,
    });
    expect(getAgeAdjustedRepRange({ min: 6, max: 10 }, '65_plus', 'caution')).toEqual({
      min: 14,
      max: 18,
    });
  });

  it('scales volume landmarks downward for age tier and recovering joints', () => {
    const young = { ...createDefaultProfile(), ageTier: 'under_35' as const };
    const mastersWithShoulder = {
      ...createDefaultProfile(),
      ageTier: '50_64' as const,
    };
    mastersWithShoulder.joints.shoulder = {
      status: 'recovering',
      notes: 'Rotator cuff',
      painBaseline: 2,
    };

    const youngChest = getAdaptedLandmarks('chest', young);
    const mastersChest = getAdaptedLandmarks('chest', mastersWithShoulder);

    expect(youngChest.mrv).toBe(20);
    expect(mastersChest.mrv).toBeLessThan(youngChest.mrv);
    expect(mastersChest.mev).toBeLessThanOrEqual(youngChest.mev);
    expect(mastersChest.notes).toContain('shoulder');
  });

  it('validates 100% exercise & template catalog integrity and keeps generated slot muscles aligned with chosen exercises', () => {
    const byId = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
    expect(byId.size).toBe(BUILTIN_EXERCISES.length); // Zero duplicate exercise IDs

    const muscleSet = new Set<string>(ALL_MUSCLES);
    const equipSet = new Set<string>(ALL_EQUIPMENT);
    const jointSet = new Set<string>(ALL_JOINTS);

    for (const ex of BUILTIN_EXERCISES) {
      expect(muscleSet.has(ex.primaryMuscle)).toBe(true);
      expect(equipSet.has(ex.equipment)).toBe(true);
      expect(ex.secondaryMuscles).not.toContain(ex.primaryMuscle);
      expect(ex.defaultRepRange.min).toBeLessThan(ex.defaultRepRange.max);
      expect(ex.sfrScore).toBeGreaterThanOrEqual(1);
      expect(ex.sfrScore).toBeLessThanOrEqual(10);
      for (const j of Object.keys(ex.jointStress)) {
        expect(jointSet.has(j)).toBe(true);
      }
    }

    // Every template slot must point to an existing exercise with matching primaryMuscle
    for (const tpl of MESO_TEMPLATES) {
      expect(tpl.days.length).toBe(tpl.daysPerWeek);
      for (const day of tpl.days) {
        for (const slot of day.slots) {
          const def = byId.get(slot.exerciseId);
          expect(def).toBeDefined();
          expect(slot.muscle).toBe(def!.primaryMuscle);
        }
      }
    }

    // Creating a mesocycle keeps every SessionExercise.muscle synced with chosenDef.primaryMuscle
    const profile = createDefaultProfile();
    const meso = createMesocycleFromTemplate(
      MESO_TEMPLATES[0],
      { name: 'Integrity Check', totalWeeks: 5 },
      BUILTIN_EXERCISES,
      profile
    );
    for (const sess of meso.sessions) {
      for (const ex of sess.exercises) {
        expect(ex.muscle).toBe(byId.get(ex.exerciseId)!.primaryMuscle);
      }
    }
  });
});
