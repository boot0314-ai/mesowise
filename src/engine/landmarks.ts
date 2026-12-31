import {
  AgeTier,
  AthleteProfile,
  JointRegion,
  Mesocycle,
  MuscleGroup,
  VolumeLandmarks,
} from '../types/models';

interface BaseLandmark {
  mv: number;
  mev: number;
  mav: number;
  mrv: number;
  supportingJoints: JointRegion[];
}

const BASE_LANDMARKS: Record<MuscleGroup, BaseLandmark> = {
  chest: { mv: 4, mev: 8, mav: 14, mrv: 20, supportingJoints: ['shoulder', 'elbow'] },
  back_lats: { mv: 4, mev: 8, mav: 14, mrv: 22, supportingJoints: ['shoulder', 'elbow'] },
  back_upper: { mv: 4, mev: 6, mav: 12, mrv: 18, supportingJoints: ['lower_back', 'shoulder'] },
  quads: { mv: 4, mev: 6, mav: 12, mrv: 18, supportingJoints: ['knee', 'lower_back'] },
  hamstrings: { mv: 4, mev: 6, mav: 12, mrv: 16, supportingJoints: ['lower_back', 'hip'] },
  glutes: { mv: 2, mev: 4, mav: 10, mrv: 16, supportingJoints: ['hip', 'lower_back'] },
  side_delts: { mv: 4, mev: 8, mav: 16, mrv: 24, supportingJoints: ['shoulder'] },
  rear_delts: { mv: 2, mev: 6, mav: 12, mrv: 20, supportingJoints: ['shoulder'] },
  front_delts: { mv: 0, mev: 2, mav: 8, mrv: 12, supportingJoints: ['shoulder'] },
  biceps: { mv: 4, mev: 6, mav: 14, mrv: 20, supportingJoints: ['elbow', 'wrist'] },
  triceps: { mv: 4, mev: 6, mav: 12, mrv: 18, supportingJoints: ['elbow', 'shoulder'] },
  calves: { mv: 4, mev: 6, mav: 12, mrv: 16, supportingJoints: ['ankle'] },
  abs: { mv: 0, mev: 4, mav: 12, mrv: 18, supportingJoints: ['lower_back'] },
};

const AGE_VOLUME_SCALE: Record<AgeTier, number> = {
  under_35: 1.0,
  '35_49': 0.9,
  '50_64': 0.8,
  '65_plus': 0.72,
};

/**
 * Computes age- and joint-adapted Renaissance Periodization volume landmarks
 * (MV, MEV, MAV, MRV in working sets per week) for a muscle group.
 */
export function getAdaptedLandmarks(
  muscle: MuscleGroup,
  profile: AthleteProfile
): VolumeLandmarks {
  const base = BASE_LANDMARKS[muscle];
  const ageScale = AGE_VOLUME_SCALE[profile.ageTier];

  let jointScale = 1.0;
  const jointReasons: string[] = [];

  for (const joint of base.supportingJoints) {
    const status = profile.joints[joint]?.status ?? 'healthy';
    if (status === 'avoid') {
      jointScale = Math.min(jointScale, 0.65);
      jointReasons.push(`${joint.replace('_', ' ')} (avoid)`);
    } else if (status === 'recovering') {
      jointScale = Math.min(jointScale, 0.78);
      jointReasons.push(`${joint.replace('_', ' ')} (recovering)`);
    } else if (status === 'sensitive') {
      jointScale = Math.min(jointScale, 0.9);
      jointReasons.push(`${joint.replace('_', ' ')} (sensitive)`);
    }
  }

  const combinedScale = Number((ageScale * jointScale).toFixed(2));

  const mv = base.mv === 0 ? 0 : Math.max(2, Math.round(base.mv * Math.max(0.75, ageScale)));
  const mev = Math.max(mv, Math.round(base.mev * combinedScale));
  const mav = Math.max(mev + 2, Math.round(base.mav * combinedScale));
  const mrv = Math.max(mav + 2, Math.round(base.mrv * combinedScale));

  const parts: string[] = [];
  if (ageScale < 1) {
    parts.push(`${Math.round(ageScale * 100)}% age recovery scaling`);
  }
  if (jointReasons.length > 0) {
    parts.push(`capped for ${jointReasons.join(', ')}`);
  }

  return {
    mv,
    mev,
    mav,
    mrv,
    scaleFactor: combinedScale,
    notes:
      parts.length > 0
        ? `Adapted landmarks (${parts.join('; ')}).`
        : 'Standard RP hypertrophy landmarks.',
  };
}

const MAX_SESSION_SETS_BY_AGE: Record<AgeTier, number> = {
  under_35: 10,
  '35_49': 8,
  '50_64': 6,
  '65_plus': 5,
};

/**
 * Returns the maximum productive working sets per muscle in a single session
 * before local tendon/connective-tissue inflammation outpaces hypertrophic stimulus.
 */
export function getMaxSessionSetsPerMuscle(
  profile: Pick<AthleteProfile, 'ageTier'>
): number {
  return MAX_SESSION_SETS_BY_AGE[profile.ageTier];
}

export interface SessionVolumeBudget {
  maxExercises: number;
  maxTotalWorkingSets: number;
  maxSetsPerMuscle: number;
}

const SESSION_BUDGET_BY_AGE: Record<AgeTier, SessionVolumeBudget> = {
  under_35: { maxExercises: 7, maxTotalWorkingSets: 22, maxSetsPerMuscle: 10 },
  '35_49': { maxExercises: 6, maxTotalWorkingSets: 20, maxSetsPerMuscle: 8 },
  '50_64': { maxExercises: 6, maxTotalWorkingSets: 16, maxSetsPerMuscle: 6 },
  '65_plus': { maxExercises: 5, maxTotalWorkingSets: 14, maxSetsPerMuscle: 5 },
};

/**
 * Pelland et al. (2024/2025) + Masters CNS/tendon single-session productive volume caps.
 * Prevents interactive coach suggestions from pushing a workout into junk-volume territory.
 */
export function getSessionVolumeBudget(
  profile: Pick<AthleteProfile, 'ageTier' | 'targetSessionMinutes'>
): SessionVolumeBudget {
  const base = SESSION_BUDGET_BY_AGE[profile.ageTier];
  if (profile.targetSessionMinutes && profile.targetSessionMinutes <= 30) {
    return {
      maxExercises: Math.min(base.maxExercises, 4),
      maxTotalWorkingSets: Math.min(base.maxTotalWorkingSets, 12),
      maxSetsPerMuscle: Math.min(base.maxSetsPerMuscle, 4),
    };
  }
  if (profile.targetSessionMinutes && profile.targetSessionMinutes <= 45) {
    return {
      maxExercises: Math.min(base.maxExercises, 5),
      maxTotalWorkingSets: Math.min(base.maxTotalWorkingSets, 15),
      maxSetsPerMuscle: base.maxSetsPerMuscle,
    };
  }
  return base;
}

/**
 * Returns the per-exercise working set cap for safe progressive volume.
 */
export function getMaxSetsPerExercise(
  profile: Pick<AthleteProfile, 'ageTier'>
): number {
  return profile.ageTier === '50_64' || profile.ageTier === '65_plus' ? 5 : 6;
}

export interface CalibratedLandmarks {
  muscle: MuscleGroup;
  baseline: VolumeLandmarks;
  calibrated: VolumeLandmarks;
  sampleWeeks: number;
  mrvShift: number;
  insight: string;
}

/**
 * Dynamically calibrates an athlete's personal MEV/MAV/MRV for a muscle group
 * using their actual logged RP feedback across completed mesocycle weeks.
 */
export function calibratePersonalLandmarks(
  muscle: MuscleGroup,
  profile: AthleteProfile,
  mesocycles: Mesocycle[]
): CalibratedLandmarks {
  const baseline = getAdaptedLandmarks(muscle, profile);

  const weeklyObs: {
    sets: number;
    rating: number;
    workload: number;
    pain: number;
  }[] = [];

  for (const meso of mesocycles) {
    const byWeek = new Map<number, typeof meso.sessions>();
    for (const s of meso.sessions) {
      if (s.isDeload || s.isRecoverySession || s.status === 'skipped') continue;
      const list = byWeek.get(s.weekNumber) ?? [];
      list.push(s);
      byWeek.set(s.weekNumber, list);
    }

    for (const sessions of byWeek.values()) {
      let weekSets = 0;
      let latestFb: Mesocycle['sessions'][number]['feedback'][string] | null = null;
      let hasProtectiveFb = false;
      for (const s of sessions) {
        for (const ex of s.exercises) {
          if (ex.muscle === muscle) {
            const done = ex.sets.filter(
              (st) => !st.isWarmup && !st.isDownSet && st.completed
            ).length;
            weekSets += done > 0 ? done : ex.numSets;
          }
        }
        const fb = s.feedback[muscle];
        if (fb) {
          const isProtective =
            fb.v4Rating <= -2 || fb.workload === 3 || fb.jointPainMax >= 4;
          if (isProtective) {
            if (
              !hasProtectiveFb ||
              !latestFb ||
              fb.jointPainMax > latestFb.jointPainMax ||
              fb.v4Rating < latestFb.v4Rating
            ) {
              latestFb = fb;
            }
            hasProtectiveFb = true;
          } else if (!hasProtectiveFb) {
            latestFb = fb;
          }
        }
      }
      if (latestFb && weekSets > 0) {
        weeklyObs.push({
          sets: weekSets,
          rating: latestFb.v4Rating,
          workload: latestFb.workload,
          pain: latestFb.jointPainMax,
        });
      }
    }
  }

  if (weeklyObs.length < 2) {
    return {
      muscle,
      baseline,
      calibrated: baseline,
      sampleWeeks: weeklyObs.length,
      mrvShift: 0,
      insight: 'Using age & joint-adapted baseline (log 2+ feedback weeks to personalize MRV).',
    };
  }

  let mrvShift = 0;
  const overreachedWeeks = weeklyObs.filter(
    (o) => o.rating <= -2 || o.workload === 3 || o.pain >= 4
  );
  const smoothHighVolWeeks = weeklyObs.filter(
    (o) => o.rating >= 1 && o.workload <= 1 && o.pain <= 1 && o.sets >= baseline.mav - 1
  );

  if (overreachedWeeks.length >= 2) {
    const lowestCrashSets = Math.min(...overreachedWeeks.map((o) => o.sets));
    if (lowestCrashSets < baseline.mrv) {
      mrvShift = -Math.min(3, Math.max(1, baseline.mrv - lowestCrashSets));
    } else {
      mrvShift = -1;
    }
  } else if (overreachedWeeks.length === 1 && overreachedWeeks[0].sets < baseline.mrv - 1) {
    mrvShift = -1;
  } else if (smoothHighVolWeeks.length >= 2) {
    mrvShift = Math.min(2, smoothHighVolWeeks.length - 1);
  }

  const nextMrv = Math.max(baseline.mev + 2, baseline.mrv + mrvShift);
  const nextMav = Math.max(
    baseline.mev + 1,
    Math.min(nextMrv - 1, Math.round((baseline.mev + nextMrv) / 2))
  );

  const calibrated: VolumeLandmarks = {
    ...baseline,
    mav: nextMav,
    mrv: nextMrv,
    notes:
      mrvShift < 0
        ? `Personal MRV calibrated ${mrvShift} sets from ${weeklyObs.length} logged weeks to prevent recurring fatigue.`
        : mrvShift > 0
          ? `Personal MRV expanded +${mrvShift} sets based on strong recovery across ${weeklyObs.length} weeks.`
          : `Baseline confirmed across ${weeklyObs.length} logged weeks.`,
  };

  return {
    muscle,
    baseline,
    calibrated,
    sampleWeeks: weeklyObs.length,
    mrvShift,
    insight: calibrated.notes,
  };
}
