import { ALL_JOINTS, ALL_MUSCLES, JOINT_LABELS, MUSCLE_LABELS } from '../data/constants';
import {
  AgeTier,
  AthleteProfile,
  BodyweightEntry,
  ExerciseDefinition,
  JointRegion,
  LengthUnit,
  Mesocycle,
  MesoPhaseType,
  MesoTemplate,
  MuscleGroup,
  MusclePriority,
  NutritionGoal,
  PainEvent,
  PhysiqueEntry,
  TemplateDay,
  TemplateExerciseSlot,
  WeightUnit,
} from '../types/models';
import {
  analyzeBodyweightTrend,
  analyzeStructuralBalance,
  BodyweightTrendReport,
  calculateStimulusQuality,
  calculateWeeklyEffectiveVolume,
  getExerciseHistory,
  isoTimestampToLocalDate,
  summarizeMesoProgress,
} from './analytics';
import { shouldSuggestDeloadOrRecovery } from './feedback';
import { assessExerciseSafety, recommendJointFriendlySwaps } from './injuryAdvisor';
import {
  calibratePersonalLandmarks,
  type CalibratedLandmarks,
} from './landmarks';

export { calibratePersonalLandmarks, type CalibratedLandmarks };

export interface JointLoadMetric {
  joint: JointRegion;
  currentWeekLoad: number;
  priorWeekLoad: number;
  spikePct: number | null;
  /** Acute:Chronic Workload Ratio (current week / rolling prior 1-3w chronic avg) */
  acwr: number | null;
  status: 'safe' | 'elevated' | 'spike_warning';
  flaggedInProfile: boolean;
  note: string;
}

export interface WeeklyJointLoadAudit {
  highAxialSets: number;
  totalJointStressUnits: number;
  metrics: JointLoadMetric[];
  warnings: string[];
}

export interface StaleExerciseAlert {
  exerciseId: string;
  exerciseName: string;
  muscle: MuscleGroup;
  reason: 'plateau' | 'repeated_pain';
  detail: string;
  recommendedSwap: ExerciseDefinition | null;
  swapRationale: string;
}

export interface PeriodizedMacroTargets {
  goal: NutritionGoal;
  goalLabel: string;
  weightKg: number;
  trainingDay: { calories: number; proteinG: number; carbsG: number; fatG: number };
  restDay: { calories: number; proteinG: number; carbsG: number; fatG: number };
  perMealProteinG: number;
  hydrationLiters: number;
  adaptiveCoachNote: string;
}

export interface WeeklyCoachReview {
  status: 'green' | 'amber' | 'red';
  statusBadge: string;
  headline: string;
  executiveSummary: string;
  actionItems: {
    priority: 'high' | 'medium' | 'info';
    title: string;
    detail: string;
  }[];
  nextWeekHighlights: {
    muscle: MuscleGroup;
    delta: number;
    note: string;
  }[];
  jointAudit: WeeklyJointLoadAudit;
  staleAlerts: StaleExerciseAlert[];
  calibratedCount: number;
}

/**
 * Quantifies weekly per-joint torque load (sets * jointStress[0..3]) and flags
 * Gabbett Acute:Chronic workload spikes (>25% jump week-over-week) and high-axial volume.
 */
export function auditWeeklyJointLoad(
  meso: Mesocycle,
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile
): WeeklyJointLoadAudit {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const currentSessions = meso.sessions.filter((s) => s.weekNumber === meso.currentWeek);
  const priorSessions =
    meso.currentWeek > 1
      ? meso.sessions.filter((s) => s.weekNumber === meso.currentWeek - 1 && !s.isDeload)
      : [];

  const sumJointLoad = (sessions: typeof currentSessions) => {
    const totals = new Map<JointRegion, number>();
    let highAxial = 0;
    for (const sess of sessions) {
      if (sess.status === 'skipped') continue;
      for (const ex of sess.exercises) {
        const def = byId.get(ex.exerciseId);
        if (!def) continue;
        const sets = ex.numSets;
        if (def.axialLoad === 'high') highAxial += sets;
        for (const joint of ALL_JOINTS) {
          const stress = def.jointStress[joint] ?? 0;
          if (stress > 0) {
            totals.set(joint, (totals.get(joint) ?? 0) + sets * stress);
          }
        }
      }
    }
    return { totals, highAxial };
  };

  const cur = sumJointLoad(currentSessions);
  const prev = sumJointLoad(priorSessions);
  const priorWeeksNums = Array.from(
    new Set(
      meso.sessions
        .filter((s) => s.weekNumber < meso.currentWeek && !s.isDeload)
        .map((s) => s.weekNumber)
    )
  )
    .sort((a, b) => b - a)
    .slice(0, 3);
  const chronicByJoint = new Map<JointRegion, number>();
  if (priorWeeksNums.length > 0) {
    const sums = new Map<JointRegion, number>();
    for (const wk of priorWeeksNums) {
      const wkLoad = sumJointLoad(
        meso.sessions.filter((s) => s.weekNumber === wk && !s.isDeload)
      );
      for (const j of ALL_JOINTS) {
        sums.set(j, (sums.get(j) ?? 0) + (wkLoad.totals.get(j) ?? 0));
      }
    }
    for (const j of ALL_JOINTS) {
      chronicByJoint.set(j, (sums.get(j) ?? 0) / priorWeeksNums.length);
    }
  }
  const isOlder = profile.ageTier === '50_64' || profile.ageTier === '65_plus';

  const metrics: JointLoadMetric[] = [];
  const warnings: string[] = [];
  let totalJointStressUnits = 0;

  for (const joint of ALL_JOINTS) {
    const curVal = cur.totals.get(joint) ?? 0;
    const prevVal = prev.totals.get(joint) ?? 0;
    if (curVal === 0 && prevVal === 0) continue;

    totalJointStressUnits += curVal;
    const flagged = profile.joints[joint]?.status !== 'healthy';
    const spikePct =
      prevVal > 0 ? Math.round(((curVal - prevVal) / prevVal) * 100) : null;
    const chronicVal = chronicByJoint.get(joint) ?? 0;
    const acwr =
      chronicVal > 0 ? Number((curVal / chronicVal).toFixed(2)) : null;

    const highCeiling = flagged ? (isOlder ? 18 : 24) : isOlder ? 30 : 38;
    let status: JointLoadMetric['status'] = 'safe';
    let note = `${curVal} torque units this week — within safe tendon envelope.`;

    if (
      ((spikePct !== null && spikePct >= 25) || (acwr !== null && acwr >= 1.3)) &&
      curVal >= 10
    ) {
      status = 'spike_warning';
      note =
        acwr !== null && acwr >= 1.3
          ? `Tendon ACWR ${acwr.toFixed(2)}× (${prevVal} → ${curVal} units). Acute:chronic spikes ≥1.30× elevate tendinopathy risk.`
          : `+${spikePct}% week-over-week jump (${prevVal} → ${curVal} units). Acute >25% tendon spikes elevate flare-up risk.`;
      warnings.push(
        `${JOINT_LABELS[joint]} workload spiked (${acwr ? `${acwr.toFixed(2)}× ACWR` : `+${spikePct}%`}, ${prevVal} → ${curVal}).`
      );
    } else if (curVal > highCeiling) {
      status = flagged ? 'spike_warning' : 'elevated';
      note = `High cumulative ${JOINT_LABELS[joint].toLowerCase()} load (${curVal} units vs ${highCeiling} safe cap).`;
      if (flagged) {
        warnings.push(
          `Flagged ${JOINT_LABELS[joint]} is absorbing ${curVal} torque units this week (recommend ≤${highCeiling}).`
        );
      }
    } else if (flagged && curVal > Math.round(highCeiling * 0.75)) {
      status = 'elevated';
      note = `Moderate load on flagged ${JOINT_LABELS[joint].toLowerCase()} (${curVal}/${highCeiling} units) — keep 3s eccentrics strict.`;
    }

    metrics.push({
      joint,
      currentWeekLoad: curVal,
      priorWeekLoad: prevVal,
      spikePct,
      acwr,
      status,
      flaggedInProfile: flagged,
      note,
    });
  }

  const axialCap = isOlder ? 4 : 8;
  if (cur.highAxial > axialCap) {
    warnings.push(
      `${cur.highAxial} high-axial spinal sets scheduled (50+ safe budget ≤${axialCap}/wk). Swap 1 compound to belt squat, leg press, or chest-supported row.`
    );
  }

  metrics.sort((a, b) => {
    const rank = { spike_warning: 0, elevated: 1, safe: 2 };
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    return b.currentWeekLoad - a.currentWeekLoad;
  });

  return {
    highAxialSets: cur.highAxial,
    totalJointStressUnits,
    metrics,
    warnings,
  };
}

/**
 * RP Stale-Movement & Chronic-Pain Detector:
 * Flags exercises in activeMeso that have stalled/regressed in e1RM for 3+ consecutive
 * logged sessions OR triggered repeated >=3/10 pain events, paired with a fresh high-SFR swap.
 */
export function detectStaleOrPainfulExercises(
  activeMeso: Mesocycle | null,
  allMesocycles: Mesocycle[],
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  painHistory: PainEvent[] = []
): StaleExerciseAlert[] {
  if (!activeMeso) return [];
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const activeIds = new Set<string>();
  for (const s of activeMeso.sessions) {
    if (s.weekNumber === activeMeso.currentWeek) {
      for (const ex of s.exercises) activeIds.add(ex.exerciseId);
    }
  }

  const alerts: StaleExerciseAlert[] = [];

  for (const exId of activeIds) {
    const def = byId.get(exId);
    if (!def) continue;

    const history = getExerciseHistory(exId, allMesocycles, undefined, true);
    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 3600000;
    const painEventsForEx = painHistory.filter((p) => {
      if (p.exerciseId !== exId || p.painScore < 3) return false;
      const ts = new Date(p.timestamp).getTime();
      return !Number.isFinite(ts) || ts >= thirtyDaysAgoMs;
    });

    const isPainProblem = painEventsForEx.length >= 2;
    let isPlateau = false;
    if (history.length >= 3) {
      const lastThree = history.slice(-3);
      const peakPrior = lastThree[0].bestE1RM;
      if (
        peakPrior > 0 &&
        lastThree[1].bestE1RM <= peakPrior &&
        lastThree[2].bestE1RM <= peakPrior
      ) {
        isPlateau = true;
      }
    }

    if (!isPainProblem && !isPlateau) continue;

    const painJoint = painEventsForEx[painEventsForEx.length - 1]?.joint;
    const swaps = recommendJointFriendlySwaps(
      def,
      allExercises,
      profile,
      painJoint,
      1,
      painHistory
    );

    alerts.push({
      exerciseId: exId,
      exerciseName: def.name,
      muscle: def.primaryMuscle,
      reason: isPainProblem ? 'repeated_pain' : 'plateau',
      detail: isPainProblem
        ? `Triggered ${painEventsForEx.length} pain alerts (≥3/10). Rotating out protects tendon remodeling.`
        : `e1RM plateaued across the last 3 sessions (${history
            .slice(-3)
            .map((h) => h.bestE1RM)
            .join(' → ')}). Rotating to a fresh high-SFR angle restores rapid hypertrophy progression.`,
      recommendedSwap: swaps[0]?.exercise ?? null,
      swapRationale: swaps[0]?.rationale ?? 'Rotate to an alternative angle next block.',
    });
  }

  return alerts;
}

/**
 * Pro Bodybuilding Macro & Calorie Periodization Coach:
 * Calculates Training-Day vs Rest-Day calories & macros (with Masters anabolic-resistance protein)
 * and dynamically adjusts calories based on the athlete's live 7-day bodyweight rate of change.
 */
export function calculatePeriodizedMacros(
  bodyweight: number,
  unit: WeightUnit,
  ageTier: AgeTier,
  goal: NutritionGoal = 'recomp',
  bwTrend?: BodyweightTrendReport
): PeriodizedMacroTargets {
  const safeBw = Math.max(40, bodyweight);
  const weightKg = Number(
    (unit === 'lb' ? safeBw / 2.20462262 : safeBw).toFixed(1)
  );
  const isOlder = ageTier === '50_64' || ageTier === '65_plus';

  const baseMaintenanceKcal = Math.round(weightKg * (isOlder ? 29.5 : 31.5));
  const goalOffset = goal === 'lean_bulk' ? 220 : goal === 'cut' ? -400 : 0;
  let targetDailyKcal = Math.max(1400, baseMaintenanceKcal + goalOffset);

  let adaptiveCoachNote =
    goal === 'lean_bulk'
      ? 'Target +0.20% to +0.50% bodyweight/week to maximize lean tissue while keeping body fat tight.'
      : goal === 'cut'
        ? 'Target -0.35% to -0.75% bodyweight/week with high protein to spare lean muscle and joint recovery.'
        : 'Hold bodyweight within ±0.2%/week while pushing progressive e1RM and stimulus efficiency.';

  if (bwTrend && bwTrend.weeklyPctChange !== null) {
    const pct = bwTrend.weeklyPctChange;
    if (goal === 'lean_bulk') {
      if (pct < 0.15) {
        targetDailyKcal += 150;
        adaptiveCoachNote = `Bodyweight trend (${pct >= 0 ? '+' : ''}${pct}%/wk) is below lean-bulk pace — Pro Coach bumped +150 kcal (+38g peri-workout carbs).`;
      } else if (pct > 0.6) {
        targetDailyKcal -= 150;
        adaptiveCoachNote = `Gaining slightly fast (+${pct}%/wk) — Pro Coach trimmed -150 kcal on rest days to stay lean.`;
      } else {
        adaptiveCoachNote = `Locked in! Bodyweight is rising at +${pct}%/wk — exact lean-hypertrophy sweet spot.`;
      }
    } else if (goal === 'cut') {
      if (pct > -0.25) {
        targetDailyKcal = Math.max(1400, targetDailyKcal - 150);
        adaptiveCoachNote = `Fat-loss trend (${pct >= 0 ? '+' : ''}${pct}%/wk) stalled — Pro Coach trimmed -150 kcal while keeping protein locked high.`;
      } else if (pct < -0.9) {
        targetDailyKcal += 150;
        adaptiveCoachNote = `Dropping faster than -0.9%/wk (${pct}%/wk) — Pro Coach added +150 kcal to prevent muscle loss and tendon fatigue.`;
      } else {
        adaptiveCoachNote = `Right on target (${pct}%/wk) — optimal muscle-sparing cut pace.`;
      }
    }
  }

  const proteinFactor = goal === 'cut' ? (isOlder ? 2.2 : 2.1) : isOlder ? 2.0 : 1.85;
  const proteinG = Math.round(weightKg * proteinFactor);
  const perMealProteinG = Math.round(proteinG / 4);

  const trainKcal = targetDailyKcal + 140;
  const restKcal = Math.max(1350, targetDailyKcal - 140);

  const fatTrainG = Math.max(45, Math.round(weightKg * 0.72));
  const fatRestG = Math.max(50, Math.round(weightKg * 0.85));

  const carbsTrainG = Math.max(
    60,
    Math.round((trainKcal - proteinG * 4 - fatTrainG * 9) / 4)
  );
  const carbsRestG = Math.max(
    45,
    Math.round((restKcal - proteinG * 4 - fatRestG * 9) / 4)
  );

  const goalLabel =
    goal === 'lean_bulk'
      ? 'Lean Hypertrophy Bulk'
      : goal === 'cut'
        ? 'Muscle-Sparing Cut'
        : 'Recomp / Maintenance';

  return {
    goal,
    goalLabel,
    weightKg,
    trainingDay: {
      calories: proteinG * 4 + carbsTrainG * 4 + fatTrainG * 9,
      proteinG,
      carbsG: carbsTrainG,
      fatG: fatTrainG,
    },
    restDay: {
      calories: proteinG * 4 + carbsRestG * 4 + fatRestG * 9,
      proteinG,
      carbsG: carbsRestG,
      fatG: fatRestG,
    },
    perMealProteinG,
    hydrationLiters: Number((weightKg * 0.038).toFixed(1)),
    adaptiveCoachNote,
  };
}

/**
 * Executive Weekly Pro Coach Check-In:
 * Synthesizes volume landmarks, stimulus quality, structural balance, joint torque spikes,
 * stale lifts, fatigue triggers, and bodyweight pacing into one concise prescriptive briefing.
 */
export function generateWeeklyCoachReview(
  meso: Mesocycle,
  allMesocycles: Mesocycle[],
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  painHistory: PainEvent[],
  bodyweightLog: BodyweightEntry[] = []
): WeeklyCoachReview {
  const currentSessions = meso.sessions.filter((s) => s.weekNumber === meso.currentWeek);
  const effectiveVol = calculateWeeklyEffectiveVolume(currentSessions, allExercises, profile);
  const stimulus = calculateStimulusQuality(currentSessions);
  const balance = analyzeStructuralBalance(currentSessions, allExercises);
  const deloadPrompt = shouldSuggestDeloadOrRecovery(meso, profile);
  const jointAudit = auditWeeklyJointLoad(meso, allExercises, profile);
  const staleAlerts = detectStaleOrPainfulExercises(
    meso,
    allMesocycles,
    allExercises,
    profile,
    painHistory
  );
  const progress = summarizeMesoProgress(meso, allExercises);
  const bwTrend = analyzeBodyweightTrend(bodyweightLog, profile.unit);

  const actionItems: WeeklyCoachReview['actionItems'] = [];
  let calibratedCount = 0;

  const calibratedVol = effectiveVol.map((row) => {
    const cal = calibratePersonalLandmarks(row.muscle, profile, allMesocycles);
    if (cal.sampleWeeks >= 2 && cal.mrvShift !== 0) {
      calibratedCount += 1;
    }
    const lm = cal.calibrated;
    const status: typeof row.status =
      row.effectiveSets > lm.mrv
        ? 'over_mrv'
        : row.effectiveSets >= lm.mrv - 1.5
          ? 'near_mrv'
          : row.effectiveSets < lm.mev
            ? 'below_mev'
            : 'optimal';
    return { ...row, landmarks: lm, status };
  });

  if (deloadPrompt) {
    actionItems.push({
      priority: 'high',
      title:
        deloadPrompt.type === 'early_deload'
          ? 'Trigger Proactive Deload'
          : 'Schedule a Light Recovery Day',
      detail: deloadPrompt.reason,
    });
  }

  for (const w of jointAudit.warnings.slice(0, 2)) {
    actionItems.push({
      priority: 'high',
      title: 'Tendon & Axial Load Guard',
      detail: w,
    });
  }

  const overMrvMuscles = calibratedVol.filter((r) => r.status === 'over_mrv');
  if (overMrvMuscles.length > 0) {
    actionItems.push({
      priority: 'medium',
      title: `Trim Effective Volume on ${overMrvMuscles.map((m) => MUSCLE_LABELS[m.muscle]).join(', ')}`,
      detail:
        'Including 0.5× synergist sets, these muscles exceed your adapted MRV ceiling. Hold or trim 1–2 sets next week.',
    });
  }

  if (balance.pushPullStatus === 'push_heavy') {
    actionItems.push({
      priority: 'medium',
      title: 'Rebalance Shoulder Pull:Push Ratio',
      detail: balance.advice[0],
    });
  }

  if (staleAlerts.length > 0) {
    const top = staleAlerts[0];
    actionItems.push({
      priority: 'medium',
      title:
        top.reason === 'repeated_pain'
          ? `Rotate Painful Lift: ${top.exerciseName}`
          : `Stale Movement Detected: ${top.exerciseName}`,
      detail: `${top.detail}${
        top.recommendedSwap ? ` Suggested swap: ${top.recommendedSwap.name}.` : ''
      }`,
    });
  }

  if (stimulus.totalCompletedSets >= 4 && stimulus.efficiencyPct < 80) {
    actionItems.push({
      priority: 'info',
      title: `Tighten RIR Effort (${stimulus.efficiencyPct}% Stimulus Efficiency)`,
      detail: `Average working RIR is ${stimulus.avgRir}. Bringing working sets into 1–3 RIR dramatically boosts hypertrophy per set without adding junk volume.`,
    });
  }

  if (bwTrend.paceStatus === 'fast_gain' || bwTrend.paceStatus === 'rapid_cut') {
    actionItems.push({
      priority: 'info',
      title: 'Nutrition Pace Check',
      detail: bwTrend.paceLabel,
    });
  }

  const nextWeekHighlights: WeeklyCoachReview['nextWeekHighlights'] = [];
  const latestFbByMuscle = new Map<MuscleGroup, { delta: number; note: string }>();
  const protectedMuscles = new Set<MuscleGroup>();
  for (const sess of currentSessions) {
    if (sess.status === 'skipped') continue;
    for (const [m, fb] of Object.entries(sess.feedback)) {
      if (!fb) continue;
      const muscle = m as MuscleGroup;
      const isProtective = fb.jointPainMax >= 4 || fb.v4Rating <= -2 || fb.setsModifier < 0;
      if (isProtective) {
        protectedMuscles.add(muscle);
        const prev = latestFbByMuscle.get(muscle);
        if (!prev || fb.setsModifier < prev.delta) {
          latestFbByMuscle.set(muscle, { delta: fb.setsModifier, note: fb.rationale });
        }
      } else if (!protectedMuscles.has(muscle)) {
        latestFbByMuscle.set(muscle, { delta: fb.setsModifier, note: fb.rationale });
      }
    }
  }
  for (const [muscle, info] of latestFbByMuscle.entries()) {
    nextWeekHighlights.push({ muscle, delta: info.delta, note: info.note });
  }

  let status: WeeklyCoachReview['status'] = 'green';
  let statusBadge = 'Green — Optimal Hypertrophy';
  let headline = `Week ${meso.currentWeek} is dialed in: clean joint load and productive hypertrophy stimulus.`;

  if (deloadPrompt?.type === 'early_deload' || jointAudit.warnings.length >= 2) {
    status = 'red';
    statusBadge = 'Red — Protect Joints / Deload';
    headline =
      'Fatigue or acute joint load is peaking — protect long-term gains by trimming volume or deloading.';
  } else if (actionItems.some((a) => a.priority === 'high' || a.priority === 'medium')) {
    status = 'amber';
    statusBadge = 'Amber — Minor Tweaks Advised';
    headline = `Week ${meso.currentWeek} is progressing well with ${actionItems.length} targeted coach adjustment${
      actionItems.length > 1 ? 's' : ''
    } ready.`;
  }

  const executiveSummary =
    progress.completedWorkingSets > 0
      ? `Logged ${progress.completedWorkingSets} working sets (${progress.avgPainScore}/10 avg pain${
          stimulus.totalCompletedSets > 0 ? `, ${stimulus.efficiencyPct}% stimulus efficiency` : ''
        }). ${
          progress.topGains[0]
            ? `Strongest lift gain: ${progress.topGains[0].exerciseName} (${
                progress.topGains[0].deltaPct > 0
                  ? `+${progress.topGains[0].deltaPct}%`
                  : `${progress.topGains[0].deltaPct}%`
              } e1RM).`
            : 'Keep beating rep or load targets cleanly at your prescribed RIR.'
        }`
      : `Week ${meso.currentWeek} of ${meso.totalWeeks} ready. Complete sets and muscle ratings to unlock full personalized weekly prescriptions.`;

  if (actionItems.length === 0) {
    actionItems.push({
      priority: 'info',
      title: 'Stay the Course',
      detail:
        'Volume landmarks, structural balance, and tendon loads all look balanced. Focus on strict 3s eccentrics and 1–2 RIR execution.',
    });
  }

  return {
    status,
    statusBadge,
    headline,
    executiveSummary,
    actionItems,
    nextWeekHighlights,
    jointAudit,
    staleAlerts,
    calibratedCount,
  };
}

/**
 * Pro Coach Specialization Architect:
 * Builds a complete, injury-adapted, high-SFR 3-, 4-, or 5-day specialization mesocycle
 * targeting 1-3 weak-point priority muscles at MAV (2-3x/wk frequency) while holding
 * all remaining muscles at joint-sparing maintenance (MV/MEV).
 */
export function buildSpecializationMesocycleTemplate(
  focusMuscles: MuscleGroup[],
  daysPerWeek: 3 | 4 | 5,
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  painHistory: PainEvent[] = []
): MesoTemplate {
  const focus = Array.from(new Set(focusMuscles)).slice(0, 3);
  if (focus.length === 0) focus.push('chest', 'side_delts');

  const focusSet = new Set(focus);
  const priorities: Partial<Record<MuscleGroup, MusclePriority>> = {};
  for (const m of ALL_MUSCLES) {
    priorities[m] = focusSet.has(m)
      ? 'grow'
      : m === 'calves' || m === 'abs' || m === 'front_delts'
        ? 'low'
        : 'maintain';
  }

  const pickBestForMuscle = (muscle: MuscleGroup, count: number): ExerciseDefinition[] => {
    const pool = allExercises
      .filter((ex) => ex.primaryMuscle === muscle)
      .map((ex) => {
        const safety = assessExerciseSafety(ex, profile, painHistory);
        const hasEquip = profile.equipment.includes(ex.equipment);
        const safetyBonus =
          safety.level === 'safe'
            ? 40
            : safety.level === 'modify'
              ? 20
              : safety.level === 'caution'
                ? 0
                : -100;
        const equipBonus = hasEquip ? 30 : -50;
        const axialBonus = ex.axialLoad === 'none' ? 12 : ex.axialLoad === 'low' ? 6 : -8;
        return {
          ex,
          score: safetyBonus + equipBonus + axialBonus + ex.sfrScore * 5,
        };
      })
      .sort((a, b) => b.score - a.score);

    const chosen: ExerciseDefinition[] = [];
    const usedSwapGroups = new Set<string>();
    for (const item of pool) {
      if (chosen.length >= count) break;
      if (chosen.length === 0 || !usedSwapGroups.has(item.ex.swapGroup)) {
        chosen.push(item.ex);
        usedSwapGroups.add(item.ex.swapGroup);
      }
    }
    for (const item of pool) {
      if (chosen.length >= count) break;
      if (!chosen.some((c) => c.id === item.ex.id)) {
        chosen.push(item.ex);
      }
    }
    return chosen;
  };

  const coreMaintenance: MuscleGroup[] = [
    'chest',
    'back_lats',
    'back_upper',
    'quads',
    'hamstrings',
    'side_delts',
    'rear_delts',
    'biceps',
    'triceps',
  ].filter((m): m is MuscleGroup => !focusSet.has(m as MuscleGroup));

  const days: TemplateDay[] = Array.from({ length: daysPerWeek }, (_, i) => ({
    dayName:
      i % 2 === 0
        ? `Day ${i + 1} — Specialization Priority`
        : `Day ${i + 1} — Support & Structural Balance`,
    focusSummary: '',
    slots: [],
  }));

  const focusHitsPerWeek = daysPerWeek >= 4 ? 3 : 2;
  const focusDayIndices =
    daysPerWeek === 3 ? [0, 2] : daysPerWeek === 4 ? [0, 2, 3] : [0, 2, 4];

  for (const muscle of focus) {
    const picks = pickBestForMuscle(muscle, Math.min(3, focusHitsPerWeek));
    if (picks.length === 0) continue;

    focusDayIndices.forEach((dayIdx, hitIdx) => {
      const chosen = picks[hitIdx % picks.length];
      const slot: TemplateExerciseSlot = {
        exerciseId: chosen.id,
        muscle,
        sets: hitIdx === 0 ? 4 : 3,
        progressionType: 'double',
      };
      days[dayIdx].slots.push(slot);
    });
  }

  coreMaintenance.forEach((muscle, idx) => {
    const picks = pickBestForMuscle(muscle, 1);
    if (picks.length === 0) return;
    let targetDayIdx = idx % daysPerWeek;
    let minLen = days[targetDayIdx].slots.length;
    for (let d = 0; d < daysPerWeek; d++) {
      if (days[d].slots.length < minLen) {
        minLen = days[d].slots.length;
        targetDayIdx = d;
      }
    }
    days[targetDayIdx].slots.push({
      exerciseId: picks[0].id,
      muscle,
      sets: 2,
      progressionType: 'double',
    });
  });

  days.forEach((d) => {
    const uniqMuscles = Array.from(new Set(d.slots.map((s) => MUSCLE_LABELS[s.muscle])));
    d.focusSummary = uniqMuscles.slice(0, 4).join(', ');
  });

  const focusNames = focus.map((m) => MUSCLE_LABELS[m]).join(' & ');
  return {
    id: `spec-${focus.join('-')}-${daysPerWeek}d-${Date.now()}`,
    name: `${focusNames} Specialization (${daysPerWeek}-Day)`,
    subtitle: `Pro Coach weak-point block: ${focusNames} at MAV, other muscles at MV`,
    daysPerWeek,
    recommendedWeeks: profile.ageTier === '50_64' || profile.ageTier === '65_plus' ? 5 : 6,
    olderLifterFriendly: true,
    phaseType: 'specialization',
    description: `Auto-engineered specialization block prioritizing ${focusNames} 2–3×/week using your highest-SFR joint-safe exercises while holding non-priority muscles at maintenance.`,
    defaultPriorities: priorities,
    days,
  };
}

export interface PhysiqueAsymmetryAlert {
  limb: 'Arms' | 'Thighs' | 'Calves';
  left: number;
  right: number;
  diff: number;
  weakerSide: 'left' | 'right';
  recommendation: string;
}

export interface PhysiqueSiteDeltas {
  waist: number | null;
  shoulders: number | null;
  chest: number | null;
  armsAvg: number | null;
  thighsAvg: number | null;
}

export interface PhysiqueSymmetryReport {
  unit: LengthUnit;
  entryCount: number;
  latestDate: string | null;
  shoulderToWaistRatio: number | null;
  vTaperTier: 'classic_golden' | 'athletic' | 'building' | 'insufficient';
  vTaperLabel: string;
  chestToWaistDiff: number | null;
  asymmetryAlerts: PhysiqueAsymmetryAlert[];
  deltas: PhysiqueSiteDeltas;
  recompDetected: boolean;
}

function convertLength(val: number | undefined, from: LengthUnit, to: LengthUnit): number | undefined {
  if (val === undefined || !Number.isFinite(val) || val <= 0) return undefined;
  if (from === to) return Number(val.toFixed(2));
  return from === 'in'
    ? Number((val * 2.54).toFixed(2))
    : Number((val / 2.54).toFixed(2));
}

function avgPair(a?: number, b?: number): number | undefined {
  if (a !== undefined && b !== undefined) return Number(((a + b) / 2).toFixed(2));
  return a ?? b;
}

/**
 * Analyzes physique tape measurements for classic V-Taper proportions (Shoulder:Waist),
 * Chest-to-Waist differential, Left/Right unilateral limb symmetry, and body recomposition deltas.
 */
export function analyzePhysiqueSymmetry(
  entries: PhysiqueEntry[],
  targetUnit: LengthUnit = 'in'
): PhysiqueSymmetryReport {
  const sorted = [...entries]
    .filter((e) => Boolean(e.date))
    .sort((a, b) => {
      const aMs = new Date(a.date).getTime();
      const bMs = new Date(b.date).getTime();
      return (Number.isFinite(aMs) ? aMs : 0) - (Number.isFinite(bMs) ? bMs : 0);
    })
    .map((e) => ({
      date: e.date,
      shoulders: convertLength(e.shoulders, e.unitLength, targetUnit),
      chest: convertLength(e.chest, e.unitLength, targetUnit),
      waist: convertLength(e.waist, e.unitLength, targetUnit),
      armLeft: convertLength(e.armLeft, e.unitLength, targetUnit),
      armRight: convertLength(e.armRight, e.unitLength, targetUnit),
      thighLeft: convertLength(e.thighLeft, e.unitLength, targetUnit),
      thighRight: convertLength(e.thighRight, e.unitLength, targetUnit),
      calfLeft: convertLength(e.calfLeft, e.unitLength, targetUnit),
      calfRight: convertLength(e.calfRight, e.unitLength, targetUnit),
    }));

  if (sorted.length === 0) {
    return {
      unit: targetUnit,
      entryCount: 0,
      latestDate: null,
      shoulderToWaistRatio: null,
      vTaperTier: 'insufficient',
      vTaperLabel: 'Log Shoulders & Waist to compute your V-Taper ratio',
      chestToWaistDiff: null,
      asymmetryAlerts: [],
      deltas: { waist: null, shoulders: null, chest: null, armsAvg: null, thighsAvg: null },
      recompDetected: false,
    };
  }

  const latest = sorted[sorted.length - 1];
  const baseline = sorted.length >= 2 ? sorted[0] : null;

  let shoulderToWaistRatio: number | null = null;
  let vTaperTier: PhysiqueSymmetryReport['vTaperTier'] = 'insufficient';
  let vTaperLabel = 'Log both Shoulders & Waist to calculate V-Taper';

  if (latest.shoulders && latest.waist && latest.waist > 0) {
    shoulderToWaistRatio = Number((latest.shoulders / latest.waist).toFixed(2));
    if (shoulderToWaistRatio >= 1.55) {
      vTaperTier = 'classic_golden';
      vTaperLabel = `Golden Era V-Taper (${shoulderToWaistRatio.toFixed(2)}:1 • ≥1.55 target)`;
    } else if (shoulderToWaistRatio >= 1.42) {
      vTaperTier = 'athletic';
      vTaperLabel = `Athletic V-Taper (${shoulderToWaistRatio.toFixed(2)}:1 • strong upper frame)`;
    } else {
      vTaperTier = 'building';
      vTaperLabel = `Building V-Taper (${shoulderToWaistRatio.toFixed(2)}:1 — prioritize Side Delts & Lats)`;
    }
  }

  const chestToWaistDiff =
    latest.chest && latest.waist ? Number((latest.chest - latest.waist).toFixed(1)) : null;

  const asymmetryThreshold = targetUnit === 'in' ? 0.4 : 1.0;
  const asymmetryAlerts: PhysiqueAsymmetryAlert[] = [];

  const limbChecks: {
    limb: PhysiqueAsymmetryAlert['limb'];
    left?: number;
    right?: number;
  }[] = [
    { limb: 'Arms', left: latest.armLeft, right: latest.armRight },
    { limb: 'Thighs', left: latest.thighLeft, right: latest.thighRight },
    { limb: 'Calves', left: latest.calfLeft, right: latest.calfRight },
  ];

  for (const check of limbChecks) {
    if (check.left !== undefined && check.right !== undefined) {
      const diff = Number(Math.abs(check.left - check.right).toFixed(2));
      if (diff >= asymmetryThreshold) {
        const weakerSide = check.left < check.right ? 'left' : 'right';
        asymmetryAlerts.push({
          limb: check.limb,
          left: check.left,
          right: check.right,
          diff,
          weakerSide,
          recommendation: `${check.limb} differ by ${diff} ${targetUnit} (${weakerSide} side smaller). Start unilateral sets with your ${weakerSide} limb first and cap the stronger side at matching reps.`,
        });
      }
    }
  }

  const diffOpt = (cur?: number, prev?: number): number | null =>
    cur !== undefined && prev !== undefined ? Number((cur - prev).toFixed(1)) : null;

  const deltas: PhysiqueSiteDeltas = baseline
    ? {
        waist: diffOpt(latest.waist, baseline.waist),
        shoulders: diffOpt(latest.shoulders, baseline.shoulders),
        chest: diffOpt(latest.chest, baseline.chest),
        armsAvg: diffOpt(
          avgPair(latest.armLeft, latest.armRight),
          avgPair(baseline.armLeft, baseline.armRight)
        ),
        thighsAvg: diffOpt(
          avgPair(latest.thighLeft, latest.thighRight),
          avgPair(baseline.thighLeft, baseline.thighRight)
        ),
      }
    : { waist: null, shoulders: null, chest: null, armsAvg: null, thighsAvg: null };

  const waistDropMin = targetUnit === 'in' ? -0.2 : -0.5;
  const upperOrLimbGain =
    (deltas.shoulders !== null && deltas.shoulders > 0) ||
    (deltas.chest !== null && deltas.chest > 0) ||
    (deltas.armsAvg !== null && deltas.armsAvg > 0) ||
    (deltas.thighsAvg !== null && deltas.thighsAvg > 0);
  const recompDetected =
    deltas.waist !== null && deltas.waist <= waistDropMin && upperOrLimbGain;

  return {
    unit: targetUnit,
    entryCount: sorted.length,
    latestDate: latest.date,
    shoulderToWaistRatio,
    vTaperTier,
    vTaperLabel,
    chestToWaistDiff,
    asymmetryAlerts,
    deltas,
    recompDetected,
  };
}

export interface MacrocycleTimelineItem {
  id: string;
  name: string;
  phase: MesoPhaseType;
  weeks: number;
  status: Mesocycle['status'];
}

export interface MacrocycleSeasonAdvice {
  timeline: MacrocycleTimelineItem[];
  consecutiveGrowthBlocks: number;
  recommendedNextPhase: MesoPhaseType;
  headline: string;
  rationale: string;
}

function classifyMesoPhase(meso: Mesocycle): MesoPhaseType {
  if (meso.phaseType) return meso.phaseType;
  if (/resensitiz/i.test(meso.name) || meso.templateId.startsWith('resens-')) {
    return 'resensitization';
  }
  if (/specializ/i.test(meso.name) || meso.templateId.startsWith('spec-')) {
    return 'specialization';
  }
  return 'accumulation';
}

/**
 * Analyzes multi-block mesocycle history to guide long-term RP season periodization
 * (Accumulation -> Specialization -> 4-Week MV Resensitization to restore mTOR/volume sensitivity).
 */
export function analyzeMacrocycleSeason(mesocycles: Mesocycle[]): MacrocycleSeasonAdvice {
  const chron = [...mesocycles].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  const timeline: MacrocycleTimelineItem[] = chron.map((m) => ({
    id: m.id,
    name: m.name,
    phase: classifyMesoPhase(m),
    weeks: m.totalWeeks,
    status: m.status,
  }));

  let consecutiveGrowthBlocks = 0;
  for (let i = timeline.length - 1; i >= 0; i--) {
    if (timeline[i].phase === 'resensitization') break;
    consecutiveGrowthBlocks += 1;
  }

  if (consecutiveGrowthBlocks >= 3) {
    return {
      timeline,
      consecutiveGrowthBlocks,
      recommendedNextPhase: 'resensitization',
      headline: 'Resensitization Phase Recommended Next',
      rationale: `${consecutiveGrowthBlocks} consecutive growth blocks logged without a low-volume reset. Run a 4-week MV Resensitization block next to restore muscle volume sensitivity and clear cumulative tendon fatigue.`,
    };
  }

  if (consecutiveGrowthBlocks === 2) {
    return {
      timeline,
      consecutiveGrowthBlocks,
      recommendedNextPhase: 'specialization',
      headline: 'Prime Window for a Weak-Point Specialization Block',
      rationale:
        'You have built a solid 2-block hypertrophy base. Next block is ideal for targeting 1–3 lagging muscles before scheduling a low-volume resensitization phase.',
    };
  }

  return {
    timeline,
    consecutiveGrowthBlocks,
    recommendedNextPhase: 'accumulation',
    headline: 'High Volume Sensitivity — Full Accumulation Green Light',
    rationale:
      consecutiveGrowthBlocks === 0 && timeline.length > 0
        ? 'Fresh off an MV Resensitization reset! Your muscles and tendons are primed for a productive progressive hypertrophy block.'
        : 'Push balanced MEV → MAV progressive overload across your core hypertrophy split. Plan an MV resensitization block after 3 consecutive growth blocks.',
  };
}

/**
 * Builds a joint-sparing 4-Week RP MV Resensitization Block (3 weeks crisp MV maintenance @ 2 sets/slot + Week 4 Deload)
 * to restore muscle sensitivity to volume and clear lingering connective-tissue inflammation.
 */
export function buildResensitizationTemplate(
  referenceMeso: Mesocycle | null,
  allExercises: ExerciseDefinition[],
  profile: AthleteProfile,
  painHistory: PainEvent[] = []
): MesoTemplate {
  const byId = new Map(allExercises.map((e) => [e.id, e]));
  const priorities: Partial<Record<MuscleGroup, MusclePriority>> = {};
  for (const m of ALL_MUSCLES) {
    priorities[m] =
      m === 'calves' || m === 'abs' || m === 'front_delts' ? 'low' : 'maintain';
  }

  const days: TemplateDay[] = [];

  if (referenceMeso) {
    const latestByDay = new Map<number, Mesocycle['sessions'][number]>();
    for (const s of referenceMeso.sessions) {
      if (s.isDeload) continue;
      if (s.isRecoverySession && (!s.preAdapterExercises || s.preAdapterExercises.length === 0)) {
        continue;
      }
      const prev = latestByDay.get(s.dayIndex);
      if (!prev || s.weekNumber > prev.weekNumber) {
        latestByDay.set(s.dayIndex, s);
      }
    }
    const sourceDays = Array.from(latestByDay.values())
      .sort((a, b) => a.dayIndex - b.dayIndex)
      .slice(0, 4);

    sourceDays.forEach((sess, idx) => {
      const baseExercises =
        sess.preAdapterExercises && sess.preAdapterExercises.length > 0
          ? sess.preAdapterExercises
          : sess.exercises;
      const slots: TemplateExerciseSlot[] = baseExercises.slice(0, 5).map((ex) => {
        const def = byId.get(ex.exerciseId);
        return {
          exerciseId: ex.exerciseId,
          muscle: ex.muscle,
          sets: 2,
          progressionType: 'double',
          repRange: def ? { min: Math.max(8, def.defaultRepRange.min), max: Math.max(12, def.defaultRepRange.max) } : { min: 8, max: 12 },
        };
      });
      if (slots.length > 0) {
        days.push({
          dayName: `Day ${idx + 1} — MV Resensitization`,
          focusSummary: Array.from(new Set(slots.map((s) => MUSCLE_LABELS[s.muscle])))
            .slice(0, 4)
            .join(', '),
          slots,
        });
      }
    });
  }

  if (days.length === 0) {
    const pickTopSafe = (muscle: MuscleGroup): ExerciseDefinition | null => {
      const candidates = allExercises
        .filter((e) => e.primaryMuscle === muscle)
        .map((ex) => {
          const safety = assessExerciseSafety(ex, profile, painHistory);
          const hasEquip = profile.equipment.includes(ex.equipment) ? 25 : -40;
          const safePts =
            safety.level === 'safe' ? 40 : safety.level === 'modify' ? 15 : -80;
          return { ex, score: safePts + hasEquip + ex.sfrScore * 4 };
        })
        .sort((a, b) => b.score - a.score);
      return candidates[0]?.ex ?? null;
    };

    const fullBodyGroups: MuscleGroup[][] = [
      ['chest', 'back_lats', 'quads', 'side_delts', 'biceps'],
      ['back_upper', 'hamstrings', 'chest', 'triceps', 'rear_delts'],
      ['quads', 'back_lats', 'hamstrings', 'side_delts', 'glutes'],
    ];

    fullBodyGroups.forEach((muscles, idx) => {
      const slots: TemplateExerciseSlot[] = [];
      for (const m of muscles) {
        const chosen = pickTopSafe(m);
        if (chosen) {
          slots.push({
            exerciseId: chosen.id,
            muscle: m,
            sets: 2,
            progressionType: 'double',
            repRange: { min: 8, max: 12 },
          });
        }
      }
      days.push({
        dayName: `Day ${idx + 1} — Full-Body MV Reset`,
        focusSummary: muscles.slice(0, 4).map((m) => MUSCLE_LABELS[m]).join(', '),
        slots,
      });
    });
  }

  return {
    id: `resens-${Date.now()}`,
    name: 'MV Resensitization Reset (4-Week)',
    subtitle: 'Low-volume maintenance phase to restore hypertrophy sensitivity & calm tendons',
    daysPerWeek: days.length,
    recommendedWeeks: 4,
    olderLifterFriendly: true,
    phaseType: 'resensitization',
    description:
      '3 weeks of crisp Maintenance Volume (2 sets/exercise, clean technique @ 2–3 RIR) + Week 4 Deload to resensitize muscle tissue to growth volume and clear lingering joint fatigue.',
    defaultPriorities: priorities,
    days,
  };
}

export interface JointPainTrendPoint {
  label: string;
  maxPain: number;
  avgPain: number;
  eventCount: number;
}

/**
 * Aggregates chronological peak & average joint pain across completed workout sessions
 * and logged pain events (last 10 entries) for the Coach Joint Health Trend chart.
 */
export function getJointPainTrend(
  mesocycles: Mesocycle[],
  painHistory: PainEvent[]
): JointPainTrendPoint[] {
  const byDate = new Map<string, { maxPain: number; sumPain: number; count: number; events: number }>();

  const record = (isoDate: string, pain: number, isEvent = false) => {
    const key = isoTimestampToLocalDate(isoDate);
    if (!key) return;
    const prev = byDate.get(key) ?? { maxPain: 0, sumPain: 0, count: 0, events: 0 };
    byDate.set(key, {
      maxPain: Math.max(prev.maxPain, pain),
      sumPain: prev.sumPain + pain,
      count: prev.count + 1,
      events: prev.events + (isEvent ? 1 : 0),
    });
  };

  for (const m of mesocycles) {
    for (const s of m.sessions) {
      if (s.status !== 'completed' || s.isDeload) continue;
      const dateStr = s.completedAt ?? s.startedAt;
      if (!dateStr) continue;
      let sessMax = 0;
      for (const ex of s.exercises) {
        for (const st of ex.sets) {
          if (!st.isWarmup && st.completed && st.painScore > sessMax) {
            sessMax = st.painScore;
          }
        }
      }
      for (const fb of Object.values(s.feedback)) {
        if (fb && fb.jointPainMax > sessMax) {
          sessMax = fb.jointPainMax;
        }
      }
      record(dateStr, sessMax, false);
    }
  }

  for (const ev of painHistory) {
    if (ev.timestamp) {
      record(ev.timestamp, ev.painScore, true);
    }
  }

  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-10)
    .map(([date, agg]) => ({
      label: date.slice(5), // MM-DD
      maxPain: agg.maxPain,
      avgPain: Number((agg.sumPain / Math.max(1, agg.count)).toFixed(1)),
      eventCount: agg.events,
    }));
}
