import { ALL_MUSCLES, MUSCLE_LABELS } from '../data/constants';
import {
  AnthropometryProfile,
  AthleteProfile,
  DailyRecoveryEntry,
  DailySorenessEntry,
  ExerciseDefinition,
  LengthUnit,
  LimbRatioTier,
  Mesocycle,
  MuscleGroup,
  PhysiqueEntry,
  VelocityLogEntry,
  WorkoutSession,
} from '../types/models';
import { getExerciseHistory, getLocalIsoDate } from './analytics';
import {
  classifyExerciseBiomechanics,
  evaluateDailyRecoveryCompliance,
  ResistanceProfile,
} from './hypertrophyScience';

export interface AnthropometryFitAssessment {
  leverageScore: number;
  delta: number;
  tier: 'elite' | 'good' | 'suboptimal';
  badgeLabel: string | null;
  momentArmNote: string;
  recommendation?: string;
}

/**
 * Derives skeletal ratio tiers from simple tape measurements (cm).
 */
export function deriveAnthropometryFromMeasurements(
  heightCm: number,
  wingspanCm: number,
  femurCm?: number,
  torsoCm?: number
): { armSpan: LimbRatioTier; femurRatio?: LimbRatioTier } {
  let armSpan: LimbRatioTier = 'average';
  if (heightCm > 0 && wingspanCm > 0) {
    const apeRatio = wingspanCm / heightCm;
    if (apeRatio >= 1.03) armSpan = 'long';
    else if (apeRatio <= 0.97) armSpan = 'short';
  }

  let femurRatio: LimbRatioTier | undefined;
  if (femurCm && torsoCm && femurCm > 0 && torsoCm > 0) {
    const ftRatio = femurCm / torsoCm;
    if (ftRatio >= 0.85) femurRatio = 'long';
    else if (ftRatio <= 0.72) femurRatio = 'short';
    else femurRatio = 'average';
  }

  return { armSpan, femurRatio };
}

/**
 * Biomechanical Anthropometry & Internal Moment-Arm Engine:
 * Adjusts an exercise's effective hypertrophy leverage score based on the athlete's
 * femur-to-torso ratio, arm span (humerus length), and ribcage depth.
 */
export function assessAnthropometryFit(
  exercise: Pick<ExerciseDefinition, 'id' | 'name' | 'primaryMuscle' | 'equipment' | 'sfrScore' | 'axialLoad'>,
  anthropometry?: AnthropometryProfile
): AnthropometryFitAssessment {
  if (
    !anthropometry ||
    (anthropometry.femurRatio === 'average' &&
      anthropometry.armSpan === 'average' &&
      anthropometry.ribcageDepth === 'average')
  ) {
    return {
      leverageScore: Number(exercise.sfrScore.toFixed(1)),
      delta: 0,
      tier: 'good',
      badgeLabel: null,
      momentArmNote: 'Balanced skeletal ratios — standard exercise leverage applies.',
    };
  }

  const key = `${exercise.id} ${exercise.name}`.toLowerCase();
  let delta = 0;
  let badgeLabel: string | null = null;
  let momentArmNote = 'Neutral internal moment-arm leverage for your anthropometry.';
  let recommendation: string | undefined;

  const isFreeSquat =
    exercise.primaryMuscle === 'quads' &&
    (/back_squat|barbell.*squat|front_squat|goblet_squat/.test(key) ||
      (exercise.equipment === 'barbell' && /squat/.test(key)));

  const isSupportedQuadFlexion =
    exercise.primaryMuscle === 'quads' &&
    /hack|pendulum|belt_squat|cyclist|leg_press|leg_extension|sissy|smith_squat/.test(key);

  const isFlatBarbellPressOrDip =
    exercise.primaryMuscle === 'chest' &&
    ((exercise.equipment === 'barbell' && /bench|press/.test(key)) || /dip/.test(key));

  const isConvergingOrDbChest =
    exercise.primaryMuscle === 'chest' &&
    (exercise.equipment === 'machine' ||
      exercise.equipment === 'dumbbell' ||
      exercise.equipment === 'cable');

  const isHingeOrRow =
    exercise.primaryMuscle === 'hamstrings' ||
    exercise.primaryMuscle === 'back_lats' ||
    exercise.primaryMuscle === 'back_upper';

  // Femur-to-torso leverage rules
  if (anthropometry.femurRatio === 'long') {
    if (isFreeSquat) {
      delta -= 2.2;
      badgeLabel = 'Hip-Biased (Long Femur)';
      momentArmNote =
        'Long femur-to-torso ratio forces forward torso lean, shifting load onto glutes & lumbar erectors instead of quads.';
      recommendation =
        'Replace with Heel-Elevated Hack Squat, Pendulum Squat, Belt Squat, or 45° Leg Press for superior quad stimulus.';
    } else if (isSupportedQuadFlexion) {
      delta += 1.0;
      badgeLabel = 'Elite Leverage';
      momentArmNote =
        'Supported knee-over-toe flexion unlocks pure quad mechanical tension without long-femur lumbar fold.';
    }
  } else if (anthropometry.femurRatio === 'short') {
    if (isFreeSquat || isSupportedQuadFlexion) {
      delta += 0.8;
      badgeLabel = 'Elite Squat Leverage';
      momentArmNote =
        'Short femur-to-torso ratio enables an upright torso and deep quad-dominant knee flexion cleanly.';
    }
  }

  // Arm span & ribcage pressing/pulling leverage rules
  if (anthropometry.armSpan === 'long' || anthropometry.ribcageDepth === 'shallow') {
    if (isFlatBarbellPressOrDip) {
      delta -= 1.8;
      badgeLabel = 'Delt/Tri Dominant';
      momentArmNote =
        'Long humerus / shallow ribcage increases bottom shoulder extension torque, making anterior delts & triceps fail before pecs.';
      recommendation =
        'Prefer Converging Machine Chest Press, Neutral-Grip DB Press, or Deep DB/Cable Flyes for high-SFR pec stretch.';
    } else if (isConvergingOrDbChest) {
      delta += 0.9;
      badgeLabel = badgeLabel ?? 'Elite Leverage';
      momentArmNote =
        'Independent converging/DB arc matches long-arm shoulder mechanics for deep pec stretch without anterior capsule pinch.';
    } else if (isHingeOrRow && anthropometry.armSpan === 'long') {
      delta += 0.7;
      badgeLabel = badgeLabel ?? 'Strong Pull Leverage';
      momentArmNote =
        'Long arm span improves hinge reach and deep lat/upper-back stretch mechanics.';
    }
  } else if (anthropometry.armSpan === 'short' || anthropometry.ribcageDepth === 'deep') {
    if (isFlatBarbellPressOrDip) {
      delta += 0.8;
      badgeLabel = 'Strong Press Leverage';
      momentArmNote =
        'Compact pressing stroke and deep ribcage keep barbell pressing pec-dominant with controlled shoulder ROM.';
    }
  }

  const leverageScore = Number(
    Math.max(1, Math.min(10, exercise.sfrScore + delta)).toFixed(1)
  );
  const tier: AnthropometryFitAssessment['tier'] =
    delta <= -1.2 ? 'suboptimal' : delta >= 0.6 ? 'elite' : 'good';

  return {
    leverageScore,
    delta: Number(delta.toFixed(1)),
    tier,
    badgeLabel,
    momentArmNote,
    recommendation,
  };
}

// ==================== 1. GROWTH ATTRIBUTION ENGINE (n-of-1) ====================

export interface GrowthAttributionItem {
  exerciseId: string;
  exerciseName: string;
  muscle: MuscleGroup;
  siteLabel: string;
  totalSets: number;
  attributedDelta: number;
  growthPer10Sets: number;
  avgPump: number | null;
  verdict: 'top_grower' | 'solid' | 'low_return';
  summary: string;
}

export interface GrowthAttributionReport {
  ready: boolean;
  unit: LengthUnit;
  entriesCount: number;
  windowsAnalyzed: number;
  items: GrowthAttributionItem[];
  pumpCorrelationNote: string;
}

function toLengthUnit(val: number | undefined, from: LengthUnit, to: LengthUnit): number | undefined {
  if (val === undefined || !Number.isFinite(val) || val <= 0) return undefined;
  if (from === to) return val;
  return from === 'in' ? val * 2.54 : val / 2.54;
}

function pairMean(a?: number, b?: number): number | undefined {
  if (a !== undefined && b !== undefined) return (a + b) / 2;
  return a ?? b;
}

interface SiteSpec {
  key: 'chest' | 'shoulders' | 'arms' | 'thighs' | 'calves';
  label: string;
  muscles: MuscleGroup[];
  extract: (e: PhysiqueEntry, unit: LengthUnit) => number | undefined;
}

const ATTRIBUTION_SITES: SiteSpec[] = [
  {
    key: 'chest',
    label: 'Chest',
    muscles: ['chest'],
    extract: (e, u) => toLengthUnit(e.chest, e.unitLength, u),
  },
  {
    key: 'shoulders',
    label: 'Shoulders',
    muscles: ['side_delts', 'front_delts', 'rear_delts'],
    extract: (e, u) => toLengthUnit(e.shoulders, e.unitLength, u),
  },
  {
    key: 'arms',
    label: 'Arms',
    muscles: ['biceps', 'triceps'],
    extract: (e, u) =>
      pairMean(
        toLengthUnit(e.armLeft, e.unitLength, u),
        toLengthUnit(e.armRight, e.unitLength, u)
      ),
  },
  {
    key: 'thighs',
    label: 'Thighs',
    muscles: ['quads', 'hamstrings'],
    extract: (e, u) =>
      pairMean(
        toLengthUnit(e.thighLeft, e.unitLength, u),
        toLengthUnit(e.thighRight, e.unitLength, u)
      ),
  },
  {
    key: 'calves',
    label: 'Calves',
    muscles: ['calves'],
    extract: (e, u) =>
      pairMean(
        toLengthUnit(e.calfLeft, e.unitLength, u),
        toLengthUnit(e.calfRight, e.unitLength, u)
      ),
  },
];

/**
 * Correlates per-exercise completed working sets against chronological site-specific tape
 * measurement deltas to produce personalized n-of-1 growth verdicts & pump-to-growth correlation.
 */
export function analyzeGrowthAttribution(
  mesocycles: Mesocycle[],
  physiqueLog: PhysiqueEntry[],
  allExercises: ExerciseDefinition[],
  targetUnit: LengthUnit = 'in'
): GrowthAttributionReport {
  const sorted = [...physiqueLog]
    .filter((e) => Boolean(e.date))
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  if (sorted.length < 2) {
    return {
      ready: false,
      unit: targetUnit,
      entriesCount: sorted.length,
      windowsAnalyzed: 0,
      items: [],
      pumpCorrelationNote:
        'Log 2+ tape check-ins across 4–12 weeks to unlock n-of-1 exercise growth attribution & pump correlation.',
    };
  }

  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const completedSessions = mesocycles
    .flatMap((m) => m.sessions)
    .filter((s) => s.status === 'completed' && !s.isDeload);

  const agg = new Map<
    string,
    {
      exerciseId: string;
      muscle: MuscleGroup;
      siteLabel: string;
      sets: number;
      deltaSum: number;
      pumpSum: number;
      pumpCount: number;
    }
  >();

  let windowsAnalyzed = 0;

  for (let i = 0; i < sorted.length - 1; i++) {
    const startEntry = sorted[i];
    const endEntry = sorted[i + 1];
    const startMs = new Date(startEntry.date).getTime();
    const endMs = new Date(endEntry.date).getTime() + 24 * 3600000;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;

    const windowSessions = completedSessions.filter((s) => {
      const ts = new Date(s.completedAt ?? s.startedAt ?? 0).getTime();
      return Number.isFinite(ts) && ts >= startMs && ts <= endMs;
    });
    if (windowSessions.length === 0) continue;
    windowsAnalyzed += 1;

    for (const site of ATTRIBUTION_SITES) {
      const v0 = site.extract(startEntry, targetUnit);
      const v1 = site.extract(endEntry, targetUnit);
      if (v0 === undefined || v1 === undefined) continue;
      const siteDelta = v1 - v0;

      const setsByEx = new Map<
        string,
        { muscle: MuscleGroup; sets: number; pumpSum: number; pumpCount: number }
      >();
      let siteTotalSets = 0;

      for (const sess of windowSessions) {
        for (const ex of sess.exercises) {
          if (!site.muscles.includes(ex.muscle)) continue;
          const doneSets = ex.sets.filter((st) => !st.isWarmup && st.completed).length;
          if (doneSets <= 0) continue;
          siteTotalSets += doneSets;
          const cur = setsByEx.get(ex.exerciseId) ?? {
            muscle: ex.muscle,
            sets: 0,
            pumpSum: 0,
            pumpCount: 0,
          };
          cur.sets += doneSets;
          if (ex.pumpRating) {
            cur.pumpSum += ex.pumpRating;
            cur.pumpCount += 1;
          }
          setsByEx.set(ex.exerciseId, cur);
        }
      }

      if (siteTotalSets === 0) continue;

      for (const [exId, info] of setsByEx.entries()) {
        const share = info.sets / siteTotalSets;
        const attributed = siteDelta * share;
        const prev = agg.get(exId) ?? {
          exerciseId: exId,
          muscle: info.muscle,
          siteLabel: site.label,
          sets: 0,
          deltaSum: 0,
          pumpSum: 0,
          pumpCount: 0,
        };
        prev.sets += info.sets;
        prev.deltaSum += attributed;
        prev.pumpSum += info.pumpSum;
        prev.pumpCount += info.pumpCount;
        agg.set(exId, prev);
      }
    }
  }

  const goodThreshold = targetUnit === 'in' ? 0.12 : 0.3;
  const items: GrowthAttributionItem[] = Array.from(agg.values())
    .filter((a) => a.sets >= 3)
    .map((a) => {
      const def = byId.get(a.exerciseId);
      const attributedDelta = Number(a.deltaSum.toFixed(2));
      const growthPer10Sets = Number(((a.deltaSum / Math.max(1, a.sets)) * 10).toFixed(2));
      const avgPump =
        a.pumpCount > 0 ? Number((a.pumpSum / a.pumpCount).toFixed(1)) : null;

      let verdict: GrowthAttributionItem['verdict'] = 'solid';
      if (attributedDelta >= goodThreshold && growthPer10Sets > 0) {
        verdict = 'top_grower';
      } else if (attributedDelta <= 0) {
        verdict = 'low_return';
      }

      const sign = attributedDelta > 0 ? '+' : '';
      return {
        exerciseId: a.exerciseId,
        exerciseName: def?.name ?? a.exerciseId,
        muscle: a.muscle,
        siteLabel: a.siteLabel,
        totalSets: a.sets,
        attributedDelta,
        growthPer10Sets,
        avgPump,
        verdict,
        summary:
          verdict === 'top_grower'
            ? `${sign}${attributedDelta} ${targetUnit} attributed across ${a.sets} sets (${sign}${growthPer10Sets}/10 sets) — keep as a staple.`
            : verdict === 'low_return'
              ? `${sign}${attributedDelta} ${targetUnit} across ${a.sets} sets — low measured return; consider rotating angle next block.`
              : `${sign}${attributedDelta} ${targetUnit} across ${a.sets} sets — steady positive contributor.`,
      };
    })
    .sort((a, b) => b.growthPer10Sets - a.growthPer10Sets);

  const pumpItems = items.filter((it) => it.avgPump !== null);
  let pumpCorrelationNote =
    items.length > 0
      ? 'Tap Pump (1–5) on completed exercises to discover whether high-pump lifts predict your actual tape growth.'
      : 'Complete workouts between two tape check-ins to attribute site growth per exercise.';

  if (pumpItems.length >= 2) {
    const highPump = pumpItems.filter((it) => (it.avgPump ?? 0) >= 4);
    const lowPump = pumpItems.filter((it) => (it.avgPump ?? 0) < 4);
    if (highPump.length > 0 && lowPump.length > 0) {
      const avgHigh =
        highPump.reduce((s, x) => s + x.growthPer10Sets, 0) / highPump.length;
      const avgLow =
        lowPump.reduce((s, x) => s + x.growthPer10Sets, 0) / lowPump.length;
      if (avgHigh > avgLow + 0.02) {
        pumpCorrelationNote = `Personal Pump Signal: High-pump lifts (≥4/5) averaged ${avgHigh.toFixed(2)} vs ${avgLow.toFixed(2)} ${targetUnit}/10 sets — chasing local pump predicts growth for you.`;
      } else {
        pumpCorrelationNote = `Personal Pump Signal: Pump ratings didn't outpace progressive tension (${avgHigh.toFixed(2)} vs ${avgLow.toFixed(2)} ${targetUnit}/10 sets) — prioritize load & stretched ROM.`;
      }
    }
  }

  return {
    ready: items.length > 0,
    unit: targetUnit,
    entriesCount: sorted.length,
    windowsAnalyzed,
    items,
    pumpCorrelationNote,
  };
}

// ==================== 2. LEARNED PER-MUSCLE RECOVERY CURVES ====================

export interface MuscleRecoveryCurve {
  muscle: MuscleGroup;
  estimatedHours: number;
  recommendedFrequency: '3×/wk' | '2×/wk' | '1.5×/wk';
  confidence: 'learned' | 'baseline';
  samples: number;
  note: string;
}

const SMALL_FAST_MUSCLES = new Set<MuscleGroup>([
  'biceps',
  'triceps',
  'side_delts',
  'rear_delts',
  'front_delts',
  'calves',
  'abs',
]);

/**
 * Fits personal per-muscle recovery constants (hours to readiness) from daily soreness
 * check-ins and session-to-session RP soreness feedback.
 */
export function fitMuscleRecoveryCurves(
  mesocycles: Mesocycle[],
  dailySorenessLog: DailySorenessEntry[],
  profile: Pick<AthleteProfile, 'ageTier'>
): MuscleRecoveryCurve[] {
  const isOlder = profile.ageTier === '50_64' || profile.ageTier === '65_plus';

  const completedSessions = mesocycles
    .flatMap((m) => m.sessions)
    .filter((s) => s.status === 'completed' && !s.isDeload && Boolean(s.completedAt))
    .sort(
      (a, b) =>
        new Date(a.completedAt!).getTime() - new Date(b.completedAt!).getTime()
    );

  const sortedDaily = [...dailySorenessLog].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return ALL_MUSCLES.map((muscle) => {
    const baseHours = SMALL_FAST_MUSCLES.has(muscle)
      ? isOlder
        ? 36
        : 28
      : isOlder
        ? 54
        : 44;

    const observedHours: number[] = [];

    const muscleSessions = completedSessions.filter((s) =>
      s.exercises.some((ex) => ex.muscle === muscle)
    );

    // 1. Observe daily soreness resolution after each session hitting this muscle
    for (const sess of muscleSessions) {
      const sessMs = new Date(sess.completedAt!).getTime();
      if (!Number.isFinite(sessMs)) continue;

      let sawElevated = false;
      for (const daily of sortedDaily) {
        const rating = daily.ratings[muscle];
        if (rating === undefined) continue;
        const dMs = new Date(`${daily.date}T12:00:00`).getTime();
        const diffHours = (dMs - sessMs) / 3600000;
        if (diffHours < 10 || diffHours > 120) continue;

        if (rating >= 2) {
          sawElevated = true;
          if (diffHours >= 48) {
            observedHours.push(Math.min(84, Math.round(diffHours + 18)));
          }
        } else if (rating <= 1) {
          if (sawElevated || diffHours <= 48) {
            observedHours.push(Math.max(24, Math.min(84, Math.round(diffHours))));
            break;
          }
        }
      }
    }

    // 2. Observe inter-session RP soreness feedback between consecutive sessions of this muscle
    for (let i = 1; i < muscleSessions.length; i++) {
      const prevMs = new Date(muscleSessions[i - 1].completedAt!).getTime();
      const curSess = muscleSessions[i];
      const curMs = new Date(curSess.completedAt!).getTime();
      const gapHours = (curMs - prevMs) / 3600000;
      const fb = curSess.feedback[muscle];
      if (!fb || !Number.isFinite(gapHours) || gapHours < 12 || gapHours > 168) continue;

      if (fb.soreness === 3) {
        // Still sore at next session -> needs longer than gapHours
        observedHours.push(Math.min(84, Math.round(gapHours + 16)));
      } else if (fb.soreness === 0 && gapHours <= 72) {
        // Completely fresh -> recovers faster than gapHours
        observedHours.push(Math.max(24, Math.round(gapHours * 0.78)));
      } else if (fb.soreness === 1 || fb.soreness === 2) {
        observedHours.push(Math.max(24, Math.min(84, Math.round(gapHours * 0.92))));
      }
    }

    const samples = observedHours.length;
    const confidence: MuscleRecoveryCurve['confidence'] =
      samples >= 2 ? 'learned' : 'baseline';

    const estimatedHours =
      samples >= 2
        ? Math.max(
            24,
            Math.min(
              84,
              Math.round(
                (observedHours.reduce((a, b) => a + b, 0) / samples) * 0.75 +
                  baseHours * 0.25
              )
            )
          )
        : baseHours;

    const recommendedFrequency: MuscleRecoveryCurve['recommendedFrequency'] =
      estimatedHours <= 36 ? '3×/wk' : estimatedHours <= 60 ? '2×/wk' : '1.5×/wk';

    return {
      muscle,
      estimatedHours,
      recommendedFrequency,
      confidence,
      samples,
      note:
        confidence === 'learned'
          ? `Learned from ${samples} recovery logs: ready in ~${estimatedHours}h (${recommendedFrequency} optimal).`
          : `Age-adapted baseline (~${estimatedHours}h) — tap daily soreness to personalize.`,
    };
  });
}

// ==================== 3. FIBER-TYPE DECAY PROFILER ====================

export interface FiberProfileItem {
  muscle: MuscleGroup;
  profile: 'fast_twitch' | 'mixed' | 'slow_twitch';
  label: string;
  avgDecayPct: number;
  samples: number;
  recommendedRepRange: string;
  recommendedRest: string;
  rationale: string;
}

export interface FiberTypeReport {
  items: FiberProfileItem[];
  totalSamples: number;
}

/**
 * Estimates per-muscle fatigue / fiber-type skew from camera/tap concentric velocity-loss
 * logs and multi-set constant-load rep-drop curves across completed workouts.
 */
export function analyzeFiberTypeProfile(
  mesocycles: Mesocycle[],
  velocityLogs: VelocityLogEntry[],
  allExercises: ExerciseDefinition[]
): FiberTypeReport {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const samplesByMuscle = new Map<MuscleGroup, number[]>();

  const pushSample = (muscle: MuscleGroup, decayPct: number) => {
    if (!Number.isFinite(decayPct) || decayPct < 0 || decayPct > 85) return;
    const list = samplesByMuscle.get(muscle) ?? [];
    list.push(decayPct);
    samplesByMuscle.set(muscle, list);
  };

  // 1. Direct velocity-loss logs (camera or tap rep-speed tracker)
  for (const log of velocityLogs) {
    // Normalize velocity loss to a 0-40 equivalent fatigue decay index
    const normalized =
      log.repsDetected <= 8
        ? log.velocityLossPct * 0.72
        : log.repsDetected <= 14
          ? log.velocityLossPct * 0.55
          : log.velocityLossPct * 0.42;
    pushSample(log.muscle, normalized);
  }

  // 2. Multi-set constant-load rep-drop curves (Set 1 -> Set 2/3 at same weight)
  for (const meso of mesocycles) {
    for (const sess of meso.sessions) {
      if (sess.isDeload || sess.isRecoverySession || sess.status === 'skipped') continue;
      for (const ex of sess.exercises) {
        const def = byId.get(ex.exerciseId);
        const muscle = def?.primaryMuscle ?? ex.muscle;
        const done = ex.sets.filter(
          (s) =>
            !s.isWarmup &&
            !s.isDownSet &&
            s.completed &&
            s.weight !== null &&
            s.reps !== null &&
            s.reps >= 5 &&
            (s.rir === null || s.rir <= 2)
        );
        if (done.length < 2) continue;
        const first = done[0];
        const second = done[1];
        if (
          first.weight !== null &&
          second.weight !== null &&
          Math.abs(first.weight - second.weight) <= Math.max(0.5, ex.increment * 0.5) &&
          first.reps! > 0
        ) {
          const dropPct = Math.max(0, ((first.reps! - second.reps!) / first.reps!) * 100);
          pushSample(muscle, dropPct);
        }
      }
    }
  }

  const items: FiberProfileItem[] = [];
  let totalSamples = 0;

  for (const muscle of ALL_MUSCLES) {
    const arr = samplesByMuscle.get(muscle);
    if (!arr || arr.length < 2) continue;
    totalSamples += arr.length;
    const avgDecayPct = Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);

    if (avgDecayPct >= 22) {
      items.push({
        muscle,
        profile: 'fast_twitch',
        label: 'Fast-Twitch Skew',
        avgDecayPct,
        samples: arr.length,
        recommendedRepRange: '6–10 reps',
        recommendedRest: '2.5–3 min',
        rationale: `Steep ${avgDecayPct}% set/velocity decay — thrives on heavier 6–10 rep sets with full 2.5–3m rest.`,
      });
    } else if (avgDecayPct >= 12) {
      items.push({
        muscle,
        profile: 'mixed',
        label: 'Balanced / Mixed',
        avgDecayPct,
        samples: arr.length,
        recommendedRepRange: '10–15 reps',
        recommendedRest: '2 min',
        rationale: `Moderate ${avgDecayPct}% fatigue decay — classic 10–15 rep hypertrophy zone maximizes stimulus.`,
      });
    } else {
      items.push({
        muscle,
        profile: 'slow_twitch',
        label: 'Fatigue-Resistant',
        avgDecayPct,
        samples: arr.length,
        recommendedRepRange: '14–22 reps',
        recommendedRest: '75–90s',
        rationale: `Low ${avgDecayPct}% rep/speed drop-off — responds well to higher-rep 14–22 sets & shorter rest.`,
      });
    }
  }

  return { items, totalSamples };
}

// ==================== 4. AUTO-DELOAD PROPHET (PROACTIVE FORECAST) ====================

export interface AutoDeloadForecast {
  riskScore: number;
  status: 'green' | 'amber' | 'red';
  weeksUntilDeload: 0 | 1 | 2;
  badge: string;
  headline: string;
  recommendation: string;
  signals: { label: string; score: number; detail: string }[];
}

export function forecastAutoDeload(
  meso: Mesocycle | null,
  allMesocycles: Mesocycle[],
  _allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  dailyRecoveryLog: DailyRecoveryEntry[],
  dailySorenessLog: DailySorenessEntry[],
  jointWarningsCount: number,
  maxAcwr: number | null
): AutoDeloadForecast {
  if (!meso) {
    return {
      riskScore: 0,
      status: 'green',
      weeksUntilDeload: 2,
      badge: 'Ready',
      headline: 'Start a mesocycle to activate proactive deload forecasting.',
      recommendation: 'Log sets, soreness, and sleep pillars to forecast deload timing 1–2 weeks ahead.',
      signals: [],
    };
  }

  const signals: AutoDeloadForecast['signals'] = [];

  // Signal 1: Performance decay / e1RM stall across recent sessions (0-25 pts)
  let stalledCount = 0;
  let checkedLifts = 0;
  const activeIds = new Set<string>();
  for (const s of meso.sessions) {
    if (s.weekNumber === meso.currentWeek && s.status !== 'skipped') {
      s.exercises.forEach((ex) => activeIds.add(ex.exerciseId));
    }
  }
  for (const exId of activeIds) {
    const hist = getExerciseHistory(exId, allMesocycles, undefined, true);
    if (hist.length >= 2) {
      checkedLifts += 1;
      const prev = hist[hist.length - 2].bestE1RM;
      const last = hist[hist.length - 1].bestE1RM;
      if (prev > 0 && last < prev) {
        stalledCount += 1;
      }
    }
  }
  const perfScore =
    checkedLifts >= 2 ? Math.min(25, Math.round((stalledCount / checkedLifts) * 35)) : 0;
  if (perfScore >= 10) {
    signals.push({
      label: 'Performance Decay',
      score: perfScore,
      detail: `${stalledCount}/${checkedLifts} tracked lifts dipped in e1RM vs prior session.`,
    });
  }

  // Signal 2: Accumulating soreness, workload & joint pain (0-30 pts)
  const recentSessions = meso.sessions
    .filter((s) => s.status === 'completed' && !s.isDeload && !s.isRecoverySession)
    .slice(-4);
  let fatiguePts = 0;
  let avgPain = 0;
  let painSamples = 0;
  for (const s of recentSessions) {
    for (const fb of Object.values(s.feedback)) {
      if (fb.v4Rating <= -2 || fb.workload === 3) fatiguePts += 10;
      else if (fb.v4Rating === -1 || fb.soreness === 3 || fb.workload === 2) fatiguePts += 5;
      if (fb.jointPainMax >= 4) fatiguePts += 8;
    }
    for (const ex of s.exercises) {
      for (const st of ex.sets) {
        if (!st.isWarmup && st.completed) {
          avgPain += st.painScore || 0;
          painSamples += 1;
        }
      }
    }
  }
  const recentDaily = dailySorenessLog.slice(-3);
  const highSoreMuscles = recentDaily.reduce(
    (sum, d) =>
      sum + Object.values(d.ratings).filter((r) => typeof r === 'number' && r >= 2).length,
    0
  );
  if (highSoreMuscles >= 4) fatiguePts += 8;
  const meanPain = painSamples > 0 ? avgPain / painSamples : 0;
  if (meanPain >= 2.5) fatiguePts += 8;
  const sorenessScore = Math.min(30, fatiguePts);
  if (sorenessScore >= 10) {
    signals.push({
      label: 'Soreness & Pain Trend',
      score: sorenessScore,
      detail: `Elevated local/systemic fatigue (${recentSessions.length} recent sessions, avg pain ${meanPain.toFixed(1)}/10).`,
    });
  }

  // Signal 3: Sleep & daily recovery pillar deficit (0-25 pts)
  const rec = evaluateDailyRecoveryCompliance(dailyRecoveryLog, getLocalIsoDate());
  let recoveryScore = 0;
  if (rec.daysLogged7d >= 2) {
    if (rec.sleepPct < 55) recoveryScore += 18;
    else if (rec.sleepPct < 75) recoveryScore += 10;
    if (rec.overallScorePct < 60) recoveryScore += 7;
  }
  recoveryScore = Math.min(25, recoveryScore);
  if (recoveryScore >= 10) {
    signals.push({
      label: 'Sleep & Recovery Deficit',
      score: recoveryScore,
      detail: `7-day sleep consistency at ${rec.sleepPct}% (overall pillars ${rec.overallScorePct}%).`,
    });
  }

  // Signal 4: Acute:Chronic Tendon Load Spike (0-20 pts)
  let tendonScore = 0;
  if (maxAcwr !== null && maxAcwr >= 1.3) tendonScore += 16;
  else if (maxAcwr !== null && maxAcwr >= 1.2) tendonScore += 9;
  if (jointWarningsCount >= 2) tendonScore += 8;
  else if (jointWarningsCount === 1) tendonScore += 4;
  tendonScore = Math.min(20, tendonScore);
  if (tendonScore >= 8) {
    signals.push({
      label: 'Tendon ACWR Load',
      score: tendonScore,
      detail:
        maxAcwr !== null
          ? `Peak tendon ACWR at ${maxAcwr.toFixed(2)}× (${jointWarningsCount} load alert${jointWarningsCount === 1 ? '' : 's'}).`
          : `${jointWarningsCount} weekly joint torque warning${jointWarningsCount === 1 ? '' : 's'}.`,
    });
  }

  // Natural late-block accumulation nudge for Masters (50+)
  const isOlder = profile.ageTier === '50_64' || profile.ageTier === '65_plus';
  const blockProgressBoost =
    meso.currentWeek >= meso.totalWeeks - 1 && !meso.sessions.some((s) => s.weekNumber === meso.currentWeek && s.isDeload)
      ? isOlder
        ? 12
        : 6
      : 0;

  const riskScore = Math.max(
    0,
    Math.min(100, perfScore + sorenessScore + recoveryScore + tendonScore + blockProgressBoost)
  );

  if (riskScore >= 65) {
    return {
      riskScore,
      status: 'red',
      weeksUntilDeload: 0,
      badge: 'Deload Now',
      headline: 'Proactive Deload Forecast: Fatigue Peak Reached',
      recommendation:
        'Converging fatigue, soreness, or tendon spikes indicate diminishing returns ahead. Triggering your deload week now preserves strength and prevents a flare-up.',
      signals,
    };
  }

  if (riskScore >= 35) {
    return {
      riskScore,
      status: 'amber',
      weeksUntilDeload: 1,
      badge: 'Deload in ~1 Wk',
      headline: 'Deload Forecast: Plan Deload Within 1 Week',
      recommendation:
        'Fatigue is trending upward ahead of a crash. Hold weekly sets steady this week, tighten sleep, and schedule your deload next week.',
      signals,
    };
  }

  return {
    riskScore,
    status: 'green',
    weeksUntilDeload: 2,
    badge: '2+ Wks Runway',
    headline: 'Runway Clear — 2+ Productive Weeks Ahead',
    recommendation:
      'Performance, soreness, sleep pillars, and tendon load ratios all look sustainable for continued progressive overload.',
    signals:
      signals.length > 0
        ? signals
        : [
            {
              label: 'All Systems Green',
              score: 0,
              detail: 'No performance decay, chronic soreness spiral, or tendon ACWR spikes detected.',
            },
          ],
  };
}

// ==================== 5. PERSONAL SFR DECAY & EXERCISE RETIREMENT ====================

export interface PersonalSfrCurveAlert {
  exerciseId: string;
  exerciseName: string;
  muscle: MuscleGroup;
  latestNetSfr: number;
  peakNetSfr: number;
  avgPump: number;
  avgJointWear: number;
  sessionsLogged: number;
  retireRecommended: boolean;
  reason: string;
  recommendedSwap: ExerciseDefinition | null;
  swapRationale: string;
}

/**
 * Tracks each exercise's personal Stimulus (Pump 1-5) minus Joint Wear (1-5) curve
 * across sessions and triggers automatic Exercise Retirement when Net SFR turns negative or decays >=2 points.
 */
export function analyzePersonalSfrCurves(
  activeMeso: Mesocycle | null,
  allMesocycles: Mesocycle[],
  allExercises: ExerciseDefinition[],
  findSwap?: (ex: ExerciseDefinition) => { exercise: ExerciseDefinition; rationale: string } | null
): PersonalSfrCurveAlert[] {
  if (!activeMeso) return [];
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const activeIds = new Set<string>();
  for (const s of activeMeso.sessions) {
    if (s.weekNumber === activeMeso.currentWeek && s.status !== 'skipped') {
      s.exercises.forEach((ex) => activeIds.add(ex.exerciseId));
    }
  }

  const chronSessions = allMesocycles
    .flatMap((m) => m.sessions)
    .filter((s) => !s.isDeload && !s.isRecoverySession && s.status !== 'skipped')
    .sort(
      (a, b) =>
        new Date(a.completedAt ?? a.startedAt ?? 0).getTime() -
        new Date(b.completedAt ?? b.startedAt ?? 0).getTime()
    );

  const alerts: PersonalSfrCurveAlert[] = [];

  for (const exId of activeIds) {
    const def = byId.get(exId);
    if (!def) continue;

    const points: { pump: number; wear: number; net: number }[] = [];
    for (const s of chronSessions) {
      for (const ex of s.exercises) {
        if (ex.exerciseId !== exId) continue;
        if (ex.pumpRating !== undefined && ex.jointFatigueRating !== undefined) {
          points.push({
            pump: ex.pumpRating,
            wear: ex.jointFatigueRating,
            net: ex.pumpRating - ex.jointFatigueRating,
          });
        }
      }
    }

    if (points.length === 0) continue;
    const latest = points[points.length - 1];
    const peakNet = Math.max(...points.map((p) => p.net));
    const decay = peakNet - latest.net;
    const avgPump = Number(
      (points.reduce((sum, p) => sum + p.pump, 0) / points.length).toFixed(1)
    );
    const avgJointWear = Number(
      (points.reduce((sum, p) => sum + p.wear, 0) / points.length).toFixed(1)
    );

    const retireRecommended =
      latest.net <= 0 || (points.length >= 2 && decay >= 2);
    if (!retireRecommended) continue;

    const swap = findSwap ? findSwap(def) : null;
    alerts.push({
      exerciseId: exId,
      exerciseName: def.name,
      muscle: def.primaryMuscle,
      latestNetSfr: latest.net,
      peakNetSfr: peakNet,
      avgPump,
      avgJointWear,
      sessionsLogged: points.length,
      retireRecommended: true,
      reason:
        latest.net <= 0
          ? `Personal Net SFR dipped to ${latest.net} (Pump ${latest.pump}/5 vs Joint Wear ${latest.wear}/5) — joint cost now outweighs local stimulus.`
          : `Personal Net SFR decayed from +${peakNet} → ${latest.net > 0 ? `+${latest.net}` : latest.net} across ${points.length} sessions — movement has gone stale.`,
      recommendedSwap: swap?.exercise ?? null,
      swapRationale: swap?.rationale ?? 'Rotate to a fresh high-SFR variation.',
    });
  }

  return alerts;
}

// ==================== 6. INTRA-MUSCULAR FUNCTIONAL DIVISIONS HEAT MAP ====================

export interface FunctionalDivisionCell {
  id: string;
  label: string;
  sets: number;
  status: 'active' | 'low' | 'dormant';
  targetProfile: ResistanceProfile | 'all';
  filterQuery: string;
}

export interface MuscleDivisionRow {
  muscle: MuscleGroup;
  muscleLabel: string;
  totalSets: number;
  coveragePct: number;
  divisions: FunctionalDivisionCell[];
}

interface DivisionRule {
  id: string;
  label: string;
  targetProfile: ResistanceProfile | 'all';
  filterQuery: string;
  matches: (regionTag: string, profile: ResistanceProfile) => boolean;
}

const FUNCTIONAL_DIVISIONS: { muscle: MuscleGroup; rules: DivisionRule[] }[] = [
  {
    muscle: 'chest',
    rules: [
      {
        id: 'clavicular',
        label: 'Clavicular (Upper)',
        targetProfile: 'lengthened',
        filterQuery: 'Clavicular',
        matches: (tag) => tag.includes('Clavicular'),
      },
      {
        id: 'sternal',
        label: 'Sternal (Mid/Stretch)',
        targetProfile: 'all',
        filterQuery: 'Sternal',
        matches: (tag) =>
          tag.includes('Sternal') &&
          !tag.includes('Band Peak') &&
          !tag.includes('Mid-Lower'),
      },
      {
        id: 'costal_peak',
        label: 'Costal (Lower Pec)',
        targetProfile: 'shortened',
        filterQuery: 'Lower',
        matches: (tag, prof) =>
          prof === 'shortened' ||
          tag.includes('Mid-Lower') ||
          tag.includes('Lower Pec'),
      },
    ],
  },
  {
    muscle: 'back_lats',
    rules: [
      {
        id: 'upper_thoracic',
        label: 'Upper / Thoracic Lat',
        targetProfile: 'mid_range',
        filterQuery: 'Upper',
        matches: (tag) => tag.includes('Upper / Mid Lat'),
      },
      {
        id: 'iliac',
        label: 'Iliac / Lower Lat',
        targetProfile: 'lengthened',
        filterQuery: 'Iliac',
        matches: (tag) => tag.includes('Iliac'),
      },
      {
        id: 'sagittal',
        label: 'Sagittal Stretch',
        targetProfile: 'lengthened',
        filterQuery: 'Sagittal',
        matches: (tag) => tag.includes('Sagittal'),
      },
    ],
  },
  {
    muscle: 'quads',
    rules: [
      {
        id: 'rectus_femoris',
        label: 'Rectus Femoris',
        targetProfile: 'lengthened',
        filterQuery: 'Rectus Femoris',
        matches: (tag) => tag.includes('Rectus Femoris'),
      },
      {
        id: 'vasti',
        label: 'Vasti (Deep Flexion)',
        targetProfile: 'lengthened',
        filterQuery: 'Vasti',
        matches: (tag) => tag.includes('Vasti'),
      },
    ],
  },
  {
    muscle: 'hamstrings',
    rules: [
      {
        id: 'distal_curl',
        label: 'Distal (Seated Curl)',
        targetProfile: 'lengthened',
        filterQuery: 'Biarticular',
        matches: (tag) => tag.includes('Biarticular') || tag.includes('Knee-Flexion'),
      },
      {
        id: 'proximal_hinge',
        label: 'Proximal (Hip Hinge)',
        targetProfile: 'lengthened',
        filterQuery: 'Hip-Hinge',
        matches: (tag) => tag.includes('Hip-Hinge'),
      },
    ],
  },
  {
    muscle: 'triceps',
    rules: [
      {
        id: 'long_head',
        label: 'Long Head (Overhead)',
        targetProfile: 'lengthened',
        filterQuery: 'Long Head',
        matches: (tag) => tag.includes('Long Head'),
      },
      {
        id: 'lateral_medial',
        label: 'Lateral & Medial',
        targetProfile: 'mid_range',
        filterQuery: 'Lateral',
        matches: (tag) => tag.includes('Lateral'),
      },
    ],
  },
  {
    muscle: 'biceps',
    rules: [
      {
        id: 'long_head',
        label: 'Long Head (Stretch)',
        targetProfile: 'lengthened',
        filterQuery: 'Long Head',
        matches: (tag) => tag.includes('Long Head'),
      },
      {
        id: 'short_head',
        label: 'Short Head / Peak',
        targetProfile: 'shortened',
        filterQuery: 'Short Head',
        matches: (tag) => tag.includes('Short Head') || tag.includes('Full Biceps'),
      },
      {
        id: 'brachialis',
        label: 'Brachialis',
        targetProfile: 'mid_range',
        filterQuery: 'Brachialis',
        matches: (tag) => tag.includes('Brachialis'),
      },
    ],
  },
  {
    muscle: 'calves',
    rules: [
      {
        id: 'gastroc',
        label: 'Gastrocnemius (Straight)',
        targetProfile: 'lengthened',
        filterQuery: 'Gastrocnemius',
        matches: (tag) => tag.includes('Gastrocnemius'),
      },
      {
        id: 'soleus',
        label: 'Soleus (Bent Knee)',
        targetProfile: 'mid_range',
        filterQuery: 'Soleus',
        matches: (tag) => tag.includes('Soleus'),
      },
    ],
  },
];

/**
 * Returns the exact functional fiber division(s) stimulated by a single exercise
 * using the same ruleset as the 17-Division Intra-Muscular Heat Map.
 */
export function getExerciseFunctionalDivisions(
  exercise: Pick<ExerciseDefinition, 'id' | 'name' | 'primaryMuscle' | 'equipment' | 'swapGroup'>
): {
  id: string;
  label: string;
  filterQuery: string;
  targetProfile: ResistanceProfile | 'all';
}[] {
  const group = FUNCTIONAL_DIVISIONS.find((g) => g.muscle === exercise.primaryMuscle);
  if (!group) return [];
  const bio = classifyExerciseBiomechanics(exercise);
  return group.rules
    .filter((rule) => rule.matches(bio.regionTag, bio.profile))
    .map((rule) => ({
      id: rule.id,
      label: rule.label,
      filterQuery: rule.filterQuery,
      targetProfile: rule.targetProfile,
    }));
}

/**
 * Computes weekly set distribution across 17 true intra-muscular functional divisions
 * (e.g., Iliac vs Thoracic Lat, Clavicular vs Sternal Pec, Rectus Femoris vs Vasti)
 * highlighting dormant fiber divisions with 1-tap Library targeting links.
 */
export function analyzeIntraMuscularDivisions(
  sessions: WorkoutSession[],
  allExercises: ExerciseDefinition[]
): MuscleDivisionRow[] {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const setsByKey = new Map<string, number>();
  const totalsByMuscle = new Map<MuscleGroup, number>();

  for (const sess of sessions) {
    if (sess.status === 'skipped') continue;
    for (const ex of sess.exercises) {
      const def = byId.get(ex.exerciseId);
      if (!def) continue;
      const sets = Math.max(0, ex.numSets);
      totalsByMuscle.set(ex.muscle, (totalsByMuscle.get(ex.muscle) ?? 0) + sets);

      const group = FUNCTIONAL_DIVISIONS.find((g) => g.muscle === ex.muscle);
      if (!group) continue;
      const bio = classifyExerciseBiomechanics(def);
      for (const rule of group.rules) {
        if (rule.matches(bio.regionTag, bio.profile)) {
          const k = `${ex.muscle}:${rule.id}`;
          setsByKey.set(k, (setsByKey.get(k) ?? 0) + sets);
        }
      }
    }
  }

  return FUNCTIONAL_DIVISIONS.map((group) => {
    const divisions: FunctionalDivisionCell[] = group.rules.map((rule) => {
      const sets = setsByKey.get(`${group.muscle}:${rule.id}`) ?? 0;
      const status: FunctionalDivisionCell['status'] =
        sets >= 2 ? 'active' : sets === 1 ? 'low' : 'dormant';
      return {
        id: rule.id,
        label: rule.label,
        sets,
        status,
        targetProfile: rule.targetProfile,
        filterQuery: rule.filterQuery,
      };
    });
    const covered = divisions.filter((d) => d.sets > 0).length;
    return {
      muscle: group.muscle,
      muscleLabel: MUSCLE_LABELS[group.muscle],
      totalSets: totalsByMuscle.get(group.muscle) ?? 0,
      coveragePct: Math.round((covered / Math.max(1, divisions.length)) * 100),
      divisions,
    };
  });
}
