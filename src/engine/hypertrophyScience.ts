import { ALL_MUSCLES, MUSCLE_LABELS } from '../data/constants';
import {
  AgeTier,
  AthleteProfile,
  DailyRecoveryEntry,
  ExerciseDefinition,
  MuscleGroup,
  NutritionGoal,
  WeightUnit,
  WorkoutSession,
} from '../types/models';

export type ResistanceProfile = 'lengthened' | 'mid_range' | 'shortened';

export interface ExerciseBiomechanics {
  profile: ResistanceProfile;
  profileLabel: string;
  regionTag: string;
  scienceCue: string;
}

/**
 * Classifies any built-in or custom exercise by strength-curve / resistance profile
 * (Maeo et al. 2021/2023, Kassiano et al. 2023, Wolf et al. 2023-2025) and regional sub-head bias.
 */
export function classifyExerciseBiomechanics(
  ex: Pick<ExerciseDefinition, 'id' | 'name' | 'primaryMuscle' | 'equipment' | 'swapGroup'>
): ExerciseBiomechanics {
  const key = `${ex.id} ${ex.name}`.toLowerCase();

  switch (ex.primaryMuscle) {
    case 'chest': {
      // Bands peak at lockout/shortened ROM rather than deep stretch
      if (ex.equipment === 'bands') {
        return {
          profile: 'shortened',
          profileLabel: 'Peak / Shortened',
          regionTag: 'Sternal (Band Peak)',
          scienceCue: 'Elastic bands deliver peak tension near lockout and light tension in the stretch.',
        };
      }
      // Hands-elevated push-ups mimic mid/lower sternal pressing, not clavicular incline presses
      if (/pushup|push.?up/.test(key)) {
        return {
          profile: 'mid_range',
          profileLabel: 'Mid-Range',
          regionTag: 'Sternal (Mid)',
          scienceCue: 'Full-ROM deficit push-ups build balanced mid-pec tension with free scapular motion.',
        };
      }
      if (/incline|low.?to.?high|clavicular/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Clavicular (Upper)',
          scienceCue: '30° incline biases upper clavicular fibers in a stretched position.',
        };
      }
      if (/high.?to.?low|lower.?pec|squeeze|hex|floor|decline/.test(key)) {
        return {
          profile: 'shortened',
          profileLabel: 'Peak / Shortened',
          regionTag: 'Costal / Lower Pec',
          scienceCue: 'Targets lower costal pec fibers with peak adduction & high shoulder clearance.',
        };
      }
      if (/dip/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Sternal + Lower Pec',
          scienceCue: 'Controlled chest dips load both sternal and lower costal pec fibers at deep stretch.',
        };
      }
      if (/fly|pec_deck|pec deck|crossover/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Sternal + Stretch',
          scienceCue: 'High adduction tension at deep stretch drives stretch-mediated pec growth.',
        };
      }
      return {
        profile: 'mid_range',
        profileLabel: 'Mid-Range',
        regionTag: 'Sternal (Mid)',
        scienceCue: 'Full-ROM flat press builds balanced mid-pec mechanical tension.',
      };
    }

    case 'hamstrings': {
      if (/seated.*curl/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Biarticular (Seated)',
          scienceCue: 'Maeo et al. (2021): hip-flexed seated curl delivers ~40% more growth than lying.',
        };
      }
      if (/rdl|deadlift|hinge|good.?morning|back.?ext|pull.?through/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Hip-Hinge Lengthened',
          scienceCue: 'Loads hamstrings at long sarcomere lengths through controlled hip flexion.',
        };
      }
      return {
        profile: 'mid_range',
        profileLabel: 'Mid-Range',
        regionTag: 'Knee-Flexion',
        scienceCue: 'Complements seated curls/hinges for distal & short-head hamstring development.',
      };
    }

    case 'triceps': {
      if (/overhead|skull|jm|katana/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Long Head (Stretch)',
          scienceCue: 'Maeo et al. (2023): overhead flexion stretches the long head for ~40% more hypertrophy.',
        };
      }
      if (/kickback/.test(key)) {
        return {
          profile: 'shortened',
          profileLabel: 'Peak / Shortened',
          regionTag: 'Lateral / Shortened',
          scienceCue: 'Peak lockout tension; best paired with an overhead long-head stretch lift.',
        };
      }
      return {
        profile: 'mid_range',
        profileLabel: 'Mid-Range',
        regionTag: 'Lateral & Medial',
        scienceCue: 'Neutral pushdown/press loads lateral & medial heads with low elbow torque.',
      };
    }

    case 'biceps': {
      // Check spider/concentration FIRST because "Incline Spider Curl" contains "incline"
      if (/spider|concentration/.test(key)) {
        return {
          profile: 'shortened',
          profileLabel: 'Peak / Shortened',
          regionTag: 'Short Head (Peak)',
          scienceCue: 'Emphasizes peak shortened contraction; complement with behind-torso curls.',
        };
      }
      if (/bayesian|incline|behind|preacher/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Long Head / Stretch',
          scienceCue: 'Shoulder extension or preacher peak bottom tension amplifies distal/long-head growth.',
        };
      }
      if (/hammer|zottman|reverse/.test(key)) {
        return {
          profile: 'mid_range',
          profileLabel: 'Mid-Range',
          regionTag: 'Brachialis & Neutral',
          scienceCue: 'Neutral grip recruits brachialis/brachioradialis while offloading elbow tendons.',
        };
      }
      return {
        profile: 'mid_range',
        profileLabel: 'Mid-Range',
        regionTag: 'Full Biceps',
        scienceCue: 'Smooth tension through mid-range elbow flexion.',
      };
    }

    case 'calves': {
      if (/seated.*calf/.test(key)) {
        return {
          profile: 'mid_range',
          profileLabel: 'Mid-Range',
          regionTag: 'Soleus (Bent Knee)',
          scienceCue: 'Kassiano et al. (2023): bent-knee raises bias soleus; pair with straight-knee raises.',
        };
      }
      return {
        profile: 'lengthened',
        profileLabel: 'Stretch-Biased',
        regionTag: 'Gastrocnemius (Straight)',
        scienceCue: 'Straight-knee stretch with 2s bottom pause drives peak gastrocnemius hypertrophy.',
      };
    }

    case 'quads': {
      if (/adduction/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Adductors (Stretch)',
          scienceCue: 'Controlled inner-thigh stretch builds adductor mass and supports squat/hip stability.',
        };
      }
      if (/extension|sissy|reverse.?nordic/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Rectus Femoris',
          scienceCue: 'Isolated knee extension hits rectus femoris, which squats & leg presses miss.',
        };
      }
      if (/hack|cyclist|pendulum|bulgarian|rfess|leg_press|smith_squat|belt_squat|goblet|step_up|lunge/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Vasti (Deep Flexion)',
          scienceCue: 'Stable deep knee flexion maximizes vasti tension at long muscle lengths.',
        };
      }
      return {
        profile: 'mid_range',
        profileLabel: 'Mid-Range',
        regionTag: 'Vasti Compound',
        scienceCue: 'Strong full-ROM quad mechanical tension.',
      };
    }

    case 'back_lats': {
      if (/pullover|prayer/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Sagittal Lat Stretch',
          scienceCue: 'Isolates deep overhead shoulder-extension stretch without biceps limiting.',
        };
      }
      if (/single_arm_cable_row|tripod|lat_row/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Iliac / Lower Lat',
          scienceCue: 'Neutral tucked elbow path lines up cleanly with lower iliac lat fibers.',
        };
      }
      return {
        profile: 'mid_range',
        profileLabel: 'Mid-Range',
        regionTag: 'Upper / Mid Lat',
        scienceCue: 'Full scapular protraction + controlled elbow drive to hip.',
      };
    }

    case 'back_upper': {
      if (/kelso|shrug|wide/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Mid Traps / Rhomboids',
          scienceCue: 'Controlled protraction-retraction pause builds upper-back thickness cleanly.',
        };
      }
      return {
        profile: 'mid_range',
        profileLabel: 'Mid-Range',
        regionTag: 'Rhomboids & Traps',
        scienceCue: 'Flared elbow chest-supported pulling minimizes lower-back axial cost.',
      };
    }

    case 'side_delts': {
      if (/cable|side_lying|lying.*lateral/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Lateral Delt (Stretch)',
          scienceCue: 'Loads the lateral deltoid right from adduction stretch instead of zero-tension bottom.',
        };
      }
      return {
        profile: 'shortened',
        profileLabel: 'Peak / Shortened',
        regionTag: 'Lateral Delt (Peak)',
        scienceCue: 'Peaks near top horizontal abduction; add cable/side-lying raises for stretch bias.',
      };
    }

    case 'rear_delts': {
      if (/cross|reverse_pec|side_lying|rear_delt_row/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Posterior Delt',
          scienceCue: 'Full scapular cross-body stretch maximizes rear-delt hypertrophy & cuff health.',
        };
      }
      return {
        profile: 'shortened',
        profileLabel: 'Peak / Shortened',
        regionTag: 'Rear Delt + Cuff',
        scienceCue: 'External rotation & peak squeeze for shoulder posture longevity.',
      };
    }

    case 'glutes': {
      if (/rdl|lunge|sumo|split|step_up|bulgarian/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Glute Max (Stretch)',
          scienceCue: 'Deep hip flexion places high mechanical tension on stretched glute fibers.',
        };
      }
      if (/abduction/.test(key)) {
        return {
          profile: 'mid_range',
          profileLabel: 'Mid-Range',
          regionTag: 'Glute Medius',
          scienceCue: 'Stabilizes hips & knees while rounding out lateral glute symmetry.',
        };
      }
      return {
        profile: 'shortened',
        profileLabel: 'Peak / Shortened',
        regionTag: 'Glute Max (Bridge)',
        scienceCue: 'High lockout tension with zero spinal shear; pair with lunge/hinge stretch.',
      };
    }

    case 'abs': {
      if (/crunch|cable_crunch|weighted_db_crunch/.test(key)) {
        return {
          profile: 'lengthened',
          profileLabel: 'Stretch-Biased',
          regionTag: 'Spinal Flexion',
          scienceCue: 'Loaded dynamic spinal flexion grows rectus abdominis better than static planks.',
        };
      }
      if (/hanging_knee_raise|knee_raise|leg_raise/.test(key)) {
        return {
          profile: 'mid_range',
          profileLabel: 'Mid-Range',
          regionTag: 'Lower-Ab Flexion',
          scienceCue: 'Posterior pelvic tilt curls the lower spine dynamically rather than just swinging hips.',
        };
      }
      return {
        profile: 'mid_range',
        profileLabel: 'Mid-Range',
        regionTag: 'Anti-Ext / Stability',
        scienceCue: 'Bracing & anti-rotation protect lumbar discs for longevity.',
      };
    }

    case 'front_delts':
    default: {
      if (/arnold|behind|raise/.test(key)) {
        return {
          profile: 'mid_range',
          profileLabel: 'Mid-Range',
          regionTag: 'Anterior Delt',
          scienceCue: 'Controlled scapular-plane arc avoids impingement.',
        };
      }
      return {
        profile: 'lengthened',
        profileLabel: 'Stretch-Biased',
        regionTag: 'Anterior Press',
        scienceCue: 'Full-ROM scapular-plane press builds anterior delt & pressing strength.',
      };
    }
  }
}

export interface RegionalGapAlert {
  muscle: MuscleGroup;
  missingHead: string;
  recommendation: string;
  citation: string;
  /** Optional Library search query to narrow directly to exercises hitting the missing sub-head */
  filterQuery?: string;
}

export interface RegionalCoverageReport {
  lengthenedSets: number;
  midRangeSets: number;
  shortenedSets: number;
  lengthenedPct: number;
  gaps: RegionalGapAlert[];
}

/**
 * Audits active weekly sessions for resistance-profile diversity (Stretch vs Mid vs Peak)
 * and missing evidence-based regional sub-heads (Maeo / Kassiano / Wolf 2021-2025).
 */
export function analyzeRegionalCoverage(
  sessions: WorkoutSession[],
  allExercises: ExerciseDefinition[]
): RegionalCoverageReport {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  let lengthenedSets = 0;
  let midRangeSets = 0;
  let shortenedSets = 0;

  const muscleTags = new Map<MuscleGroup, Set<string>>();
  const muscleTotals = new Map<MuscleGroup, number>();

  for (const sess of sessions) {
    if (sess.status === 'skipped') continue;
    for (const ex of sess.exercises) {
      const def = byId.get(ex.exerciseId);
      if (!def) continue;
      const bio = classifyExerciseBiomechanics(def);
      const sets = Math.max(0, ex.numSets);
      muscleTotals.set(ex.muscle, (muscleTotals.get(ex.muscle) ?? 0) + sets);

      const tagSet = muscleTags.get(ex.muscle) ?? new Set<string>();
      tagSet.add(bio.regionTag);
      tagSet.add(bio.profile);
      muscleTags.set(ex.muscle, tagSet);

      if (bio.profile === 'lengthened') lengthenedSets += sets;
      else if (bio.profile === 'shortened') shortenedSets += sets;
      else midRangeSets += sets;
    }
  }

  const total = lengthenedSets + midRangeSets + shortenedSets;
  const lengthenedPct = total > 0 ? Math.round((lengthenedSets / total) * 100) : 0;

  const gaps: RegionalGapAlert[] = [];

  if ((muscleTotals.get('chest') ?? 0) >= 3) {
    const tags = muscleTags.get('chest')!;
    if (!tags.has('Clavicular (Upper)')) {
      gaps.push({
        muscle: 'chest',
        missingHead: 'Clavicular (Upper Chest)',
        recommendation: 'Add 1 low-incline press or 30° incline DB fly for balanced upper-pec fullness.',
        citation: 'Rodríguez-Ridao et al. (2020)',
        filterQuery: 'Clavicular',
      });
    }
  }

  if ((muscleTotals.get('triceps') ?? 0) >= 2) {
    const tags = muscleTags.get('triceps')!;
    if (!tags.has('Long Head (Stretch)')) {
      gaps.push({
        muscle: 'triceps',
        missingHead: 'Triceps Long Head (Overhead Stretch)',
        recommendation: 'Swap 1 pushdown for Cable/DB Overhead Extension for ~40% greater long-head growth.',
        citation: 'Maeo et al. (2023)',
        filterQuery: 'Long Head',
      });
    }
  }

  if ((muscleTotals.get('hamstrings') ?? 0) >= 2) {
    const tags = muscleTags.get('hamstrings')!;
    if (!tags.has('Biarticular (Seated)') && !tags.has('Hip-Hinge Lengthened')) {
      gaps.push({
        muscle: 'hamstrings',
        missingHead: 'Hip-Flexed Lengthened Hamstrings',
        recommendation: 'Add Seated Leg Curls or DB RDLs — hip flexion dramatically boosts hamstring hypertrophy.',
        citation: 'Maeo et al. (2021)',
      });
    }
  }

  if ((muscleTotals.get('quads') ?? 0) >= 3) {
    const tags = muscleTags.get('quads')!;
    if (!tags.has('Rectus Femoris')) {
      gaps.push({
        muscle: 'quads',
        missingHead: 'Rectus Femoris (Leg Extension)',
        recommendation: 'Squats & leg presses under-stimulate rectus femoris — add 2–3 sets of Seated Leg Extensions.',
        citation: 'Kassiano et al. (2023)',
        filterQuery: 'Rectus Femoris',
      });
    }
  }

  if ((muscleTotals.get('calves') ?? 0) >= 2) {
    const tags = muscleTags.get('calves')!;
    if (!tags.has('Gastrocnemius (Straight)')) {
      gaps.push({
        muscle: 'calves',
        missingHead: 'Gastrocnemius (Straight-Knee)',
        recommendation: 'Add straight-leg calf raises with a 2s stretch pause — bent-knee raises mainly hit soleus.',
        citation: 'Kassiano et al. (2023)',
        filterQuery: 'Gastrocnemius',
      });
    }
  }

  if ((muscleTotals.get('side_delts') ?? 0) >= 3) {
    const tags = muscleTags.get('side_delts')!;
    if (!tags.has('lengthened')) {
      gaps.push({
        muscle: 'side_delts',
        missingHead: 'Stretch-Biased Lateral Delt',
        recommendation: 'Pair DB lateral raises with Cable Lateral Raises or Side-Lying Incline Raises for bottom tension.',
        citation: 'Wolf et al. (2024)',
      });
    }
  }

  if ((muscleTotals.get('biceps') ?? 0) >= 3) {
    const tags = muscleTags.get('biceps')!;
    if (!tags.has('Long Head / Stretch')) {
      gaps.push({
        muscle: 'biceps',
        missingHead: 'Stretched Long-Head Biceps',
        recommendation: 'Include Bayesian Cable Curls, Incline DB Curls, or Preacher Curls for stretched-position tension.',
        citation: 'Pedrosa et al. (2023)',
        filterQuery: 'Long Head',
      });
    }
  }

  return {
    lengthenedSets,
    midRangeSets,
    shortenedSets,
    lengthenedPct,
    gaps,
  };
}

export interface RepZoneDistribution {
  lowModSets: number; // 5-9
  classicSets: number; // 10-15
  metabolicSets: number; // 16-30
  totalSets: number;
  lowModPct: number;
  classicPct: number;
  metabolicPct: number;
  verdict: string;
}

/**
 * Audits weekly working sets across Schoenfeld et al. (2021) hypertrophy load spectrum:
 * Low-Moderate (5–9 reps), Classic (10–15 reps), and Metabolic/Joint-Saver (16–30 reps).
 */
export function analyzeRepZoneDistribution(
  sessions: WorkoutSession[],
  ageTier: AgeTier
): RepZoneDistribution {
  let lowModSets = 0;
  let classicSets = 0;
  let metabolicSets = 0;

  for (const sess of sessions) {
    if (sess.status === 'skipped') continue;
    for (const ex of sess.exercises) {
      const midReps = (ex.targetMinReps + ex.targetMaxReps) / 2;
      const sets = Math.max(0, ex.numSets);
      if (midReps < 10) lowModSets += sets;
      else if (midReps <= 15) classicSets += sets;
      else metabolicSets += sets;
    }
  }

  const totalSets = lowModSets + classicSets + metabolicSets;
  const lowModPct = totalSets > 0 ? Math.round((lowModSets / totalSets) * 100) : 0;
  const classicPct = totalSets > 0 ? Math.round((classicSets / totalSets) * 100) : 0;
  const metabolicPct =
    totalSets > 0 && metabolicSets > 0
      ? Math.max(0, 100 - lowModPct - classicPct)
      : 0;

  const isOlder = ageTier === '50_64' || ageTier === '65_plus';
  let verdict = 'Balanced multi-zone hypertrophy spectrum across mechanical tension and metabolic stress.';
  if (totalSets === 0) {
    verdict = 'Log or generate weekly sessions to audit your hypertrophy rep spectrum.';
  } else if (isOlder && lowModPct > 35) {
    verdict = `${lowModPct}% of sets sit below 10 reps. For 50+ tendon longevity, shifting more work into 10–20 reps matches hypertrophy with ~25–35% less joint torque.`;
  } else if (metabolicPct > 65) {
    verdict = `${metabolicPct}% of sets sit above 15 reps — joint-friendly, though adding 1–2 stable 8–12 rep movements cuts cardio fatigue near failure.`;
  } else if (classicPct >= 40) {
    verdict = 'Optimal hypertrophy distribution centered in the 10–15 rep sweet spot with supportive higher-rep isolation work.';
  }

  return {
    lowModSets,
    classicSets,
    metabolicSets,
    totalSets,
    lowModPct,
    classicPct,
    metabolicPct,
    verdict,
  };
}

export interface FrequencyAuditItem {
  muscle: MuscleGroup;
  weeklySets: number;
  sessionsPerWeek: number;
  maxSetsInOneDay: number;
  efficiencyPct: number;
  needsSplit: boolean;
  advice: string;
}

/**
 * Pelland et al. (2024/2025) Diminishing-Returns & Frequency Efficiency Auditor:
 * Marginal hypertrophy returns decline sharply past ~5–6 sets/session (Masters) or 7–8 (under 50).
 */
export function analyzeFrequencyAndDiminishingReturns(
  sessions: WorkoutSession[],
  profile: Pick<AthleteProfile, 'ageTier'>
): { avgEfficiencyPct: number; items: FrequencyAuditItem[]; alerts: FrequencyAuditItem[] } {
  const isOlder = profile.ageTier === '50_64' || profile.ageTier === '65_plus';
  const dropStartSet = isOlder ? 4 : 6; // Sets 1..dropStartSet earn 100% marginal return

  const byMuscleSession = new Map<MuscleGroup, number[]>();
  for (const sess of sessions) {
    if (sess.status === 'skipped' || sess.isDeload || sess.isRecoverySession) continue;
    const dayCounts = new Map<MuscleGroup, number>();
    for (const ex of sess.exercises) {
      dayCounts.set(ex.muscle, (dayCounts.get(ex.muscle) ?? 0) + ex.numSets);
    }
    for (const [m, count] of dayCounts.entries()) {
      const list = byMuscleSession.get(m) ?? [];
      list.push(count);
      byMuscleSession.set(m, list);
    }
  }

  const items: FrequencyAuditItem[] = [];
  let totalRawSets = 0;
  let totalWeightedSets = 0;

  for (const m of ALL_MUSCLES) {
    const daySets = byMuscleSession.get(m);
    if (!daySets || daySets.length === 0) continue;

    const weeklySets = daySets.reduce((a, b) => a + b, 0);
    const maxSetsInOneDay = Math.max(...daySets);
    let weighted = 0;
    for (const n of daySets) {
      for (let i = 1; i <= n; i++) {
        if (i <= dropStartSet) weighted += 1.0;
        else if (i <= dropStartSet + 2) weighted += 0.72;
        else if (i <= dropStartSet + 4) weighted += 0.45;
        else weighted += 0.25;
      }
    }
    totalRawSets += weeklySets;
    totalWeightedSets += weighted;
    const efficiencyPct = Math.round((weighted / Math.max(1, weeklySets)) * 100);
    const needsSplit =
      (daySets.length === 1 && weeklySets >= (isOlder ? 6 : 8)) ||
      maxSetsInOneDay >= (isOlder ? 7 : 9);

    items.push({
      muscle: m,
      weeklySets,
      sessionsPerWeek: daySets.length,
      maxSetsInOneDay,
      efficiencyPct,
      needsSplit,
      advice: needsSplit
        ? `Split ${MUSCLE_LABELS[m]} (${maxSetsInOneDay} sets in 1 day) across 2 sessions to lift marginal growth efficiency above ${efficiencyPct}% (Pelland et al.).`
        : daySets.length >= 2
          ? `Optimal ${daySets.length}×/wk spread keeps per-session fatigue low.`
          : 'Acceptable maintenance frequency.',
    });
  }

  items.sort((a, b) => Number(b.needsSplit) - Number(a.needsSplit) || a.efficiencyPct - b.efficiencyPct);

  return {
    avgEfficiencyPct: totalRawSets > 0 ? Math.round((totalWeightedSets / totalRawSets) * 100) : 100,
    items,
    alerts: items.filter((i) => i.needsSplit),
  };
}

export interface RecoveryPillarSummary {
  daysLogged7d: number;
  sleepPct: number;
  proteinPct: number;
  creatinePct: number;
  hydrationPct: number;
  stepsPct: number;
  overallScorePct: number;
  insight: string;
}

/**
 * Evaluates 7-day compliance on the 5 non-lifting hypertrophy pillars (Sleep, Leucine Protein
 * Meals, 5g Creatine, Hydration, 7k+ NEAT Steps).
 */
export function evaluateDailyRecoveryCompliance(
  log: DailyRecoveryEntry[],
  todayIsoDate: string
): RecoveryPillarSummary {
  if (!log || log.length === 0) {
    return {
      daysLogged7d: 0,
      sleepPct: 0,
      proteinPct: 0,
      creatinePct: 0,
      hydrationPct: 0,
      stepsPct: 0,
      overallScorePct: 0,
      insight: 'Check off today’s 5 recovery pillars in 5 seconds — sleep & protein drive ~50%+ of hypertrophic adaptation.',
    };
  }

  const todayMs = new Date(`${todayIsoDate}T12:00:00Z`).getTime();
  const recent = log.filter((entry) => {
    const ms = new Date(`${entry.date}T12:00:00Z`).getTime();
    if (!Number.isFinite(ms) || !Number.isFinite(todayMs)) return false;
    const diffDays = (todayMs - ms) / (24 * 3600000);
    return diffDays >= 0 && diffDays < 7;
  });

  if (recent.length === 0) {
    return {
      daysLogged7d: 0,
      sleepPct: 0,
      proteinPct: 0,
      creatinePct: 0,
      hydrationPct: 0,
      stepsPct: 0,
      overallScorePct: 0,
      insight: 'No recovery check-ins in the last 7 days — tap today’s pillars to track consistency.',
    };
  }

  const n = recent.length;
  const pct = (fn: (e: DailyRecoveryEntry) => boolean) =>
    Math.round((recent.filter(fn).length / n) * 100);

  const sleepPct = pct((e) => e.sleep7h);
  const proteinPct = pct((e) => e.proteinBoluses);
  const creatinePct = pct((e) => e.creatine);
  const hydrationPct = pct((e) => e.hydration);
  const stepsPct = pct((e) => e.steps7k);
  const overallScorePct = Math.round(
    (sleepPct + proteinPct + creatinePct + hydrationPct + stepsPct) / 5
  );

  let insight = `Strong ${overallScorePct}% recovery pillar adherence across ${n} day${n === 1 ? '' : 's'} — full green light for progressive volume.`;
  if (n >= 2 && sleepPct < 65) {
    insight = `Sleep consistency dipped to ${sleepPct}% — chronic <7h sleep lowers MPS and elevates injury risk; hold volume steady before pushing MRV.`;
  } else if (n >= 2 && proteinPct < 65) {
    insight = `Protein meal spacing hit ${proteinPct}% — prioritize evenly spaced leucine-rich meals to overcome anabolic resistance.`;
  } else if (overallScorePct < 75) {
    insight = `${overallScorePct}% recovery pillar score — tighten the weakest pillar below to unlock better week-over-week progression.`;
  }

  return {
    daysLogged7d: n,
    sleepPct,
    proteinPct,
    creatinePct,
    hydrationPct,
    stepsPct,
    overallScorePct,
    insight,
  };
}

export interface PeriWorkoutProtocol {
  preWorkout: string;
  postWorkout: string;
  preBed: string;
  supplements: { name: string; dose: string; note: string }[];
  skipList: string;
}

/**
 * Evidence-based peri-workout nutrient timing & Tier-1 ergogenic supplement guide
 * (Trommelen et al. 2023, Phillips/Moore anabolic resistance, ISSN position stands).
 */
export function buildPeriWorkoutProtocol(
  bodyweight: number,
  unit: WeightUnit,
  ageTier: AgeTier,
  goal: NutritionGoal = 'recomp'
): PeriWorkoutProtocol {
  const safeBw = Math.max(40, bodyweight);
  const weightKg = unit === 'lb' ? safeBw / 2.20462262 : safeBw;
  const isOlder = ageTier === '50_64' || ageTier === '65_plus';

  const bolusG = Math.round(weightKg * (isOlder ? 0.45 : 0.38));
  const preCarbsG = Math.round(weightKg * (goal === 'cut' ? 0.5 : 0.85));
  const caffeineMin = Math.round(weightKg * 2.5);
  const caffeineMax = Math.round(weightKg * 4.5);

  return {
    preWorkout: `1–3h prior: ~${bolusG}g protein + ${preCarbsG}g low-fiber carbs for steady glycogen & session output.`,
    postWorkout: `Within 1–2h: ~${bolusG}g high-leucine protein (whey/meat/dairy) + ${Math.round(preCarbsG * 0.8)}g carbs to maximize MPS.`,
    preBed: isOlder
      ? '30–40g slow-digesting protein (casein / Greek yogurt / cottage cheese) to blunt overnight catabolism in 50+ muscle.'
      : 'Optional 30–40g slow-digesting protein if daily total isn’t hit yet.',
    supplements: [
      {
        name: 'Creatine Monohydrate',
        dose: '5 g daily (any time)',
        note: 'Tier-1 evidence for lean mass, strength output, and Masters cognitive health.',
      },
      {
        name: 'Omega-3 (EPA + DHA)',
        dose: '2–3 g combined / day',
        note: 'Supports joint inflammation control and enhances anabolic sensitivity in older lifters.',
      },
      {
        name: 'Vitamin D3 (+ K2)',
        dose: '1,000–2,000 IU / day',
        note: 'Supports bone density, tendon resilience & testosterone/recovery when sun is low.',
      },
      {
        name: 'Caffeine (Optional)',
        dose: `${caffeineMin}–${caffeineMax} mg pre-workout`,
        note: 'Stop ≥8–10h before bedtime so deep sleep & GH/recovery stay intact.',
      },
    ],
    skipList:
      'Skip fat burners, BCAAs (redundant with whole protein), and "test boosters" — zero meaningful hypertrophy ROI.',
  };
}
