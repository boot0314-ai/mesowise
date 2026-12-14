import { ALL_JOINTS, ALL_MUSCLES, JOINT_LABELS, MUSCLE_LABELS } from '../data/constants';
import {
  AgeTier,
  AthleteProfile,
  BodyweightEntry,
  ExerciseDefinition,
  JointRegion,
  Mesocycle,
  MesoTemplate,
  MuscleGroup,
  MusclePriority,
  NutritionGoal,
  PainEvent,
  TemplateDay,
  TemplateExerciseSlot,
  VolumeLandmarks,
  WeightUnit,
} from '../types/models';
import {
  analyzeBodyweightTrend,
  analyzeStructuralBalance,
  BodyweightTrendReport,
  calculateStimulusQuality,
  calculateWeeklyEffectiveVolume,
  getExerciseHistory,
  summarizeMesoProgress,
} from './analytics';
import { shouldSuggestDeloadOrRecovery } from './feedback';
import { assessExerciseSafety, recommendJointFriendlySwaps } from './injuryAdvisor';
import { getAdaptedLandmarks } from './landmarks';

export interface CalibratedLandmarks {
  muscle: MuscleGroup;
  baseline: VolumeLandmarks;
  calibrated: VolumeLandmarks;
  sampleWeeks: number;
  mrvShift: number;
  insight: string;
}

export interface JointLoadMetric {
  joint: JointRegion;
  currentWeekLoad: number;
  priorWeekLoad: number;
  spikePct: number | null;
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
      if (s.isDeload || s.isRecoverySession) continue;
      const list = byWeek.get(s.weekNumber) ?? [];
      list.push(s);
      byWeek.set(s.weekNumber, list);
    }

    for (const sessions of byWeek.values()) {
      let weekSets = 0;
      let latestFb: Mesocycle['sessions'][number]['feedback'][string] | null = null;
      for (const s of sessions) {
        for (const ex of s.exercises) {
          if (ex.muscle === muscle) {
            const done = ex.sets.filter((st) => !st.isWarmup && st.completed).length;
            weekSets += done > 0 ? done : ex.numSets;
          }
        }
        if (s.feedback[muscle]) {
          latestFb = s.feedback[muscle];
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

    const highCeiling = flagged ? (isOlder ? 18 : 24) : isOlder ? 30 : 38;
    let status: JointLoadMetric['status'] = 'safe';
    let note = `${curVal} torque units this week — within safe tendon envelope.`;

    if (spikePct !== null && spikePct >= 25 && curVal >= 10) {
      status = 'spike_warning';
      note = `+${spikePct}% week-over-week jump (${prevVal} → ${curVal} units). Acute >25% tendon spikes elevate flare-up risk.`;
      warnings.push(
        `${JOINT_LABELS[joint]} workload jumped +${spikePct}% vs last week (${prevVal} → ${curVal}).`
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

    const history = getExerciseHistory(exId, allMesocycles);
    const painEventsForEx = painHistory.filter(
      (p) => p.exerciseId === exId && p.painScore >= 3
    );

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

  for (const row of effectiveVol) {
    const cal = calibratePersonalLandmarks(row.muscle, profile, allMesocycles);
    if (cal.sampleWeeks >= 2 && cal.mrvShift !== 0) {
      calibratedCount += 1;
    }
  }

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

  const overMrvMuscles = effectiveVol.filter((r) => r.status === 'over_mrv');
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
  for (const sess of currentSessions) {
    for (const [m, fb] of Object.entries(sess.feedback)) {
      if (fb) {
        latestFbByMuscle.set(m as MuscleGroup, {
          delta: fb.setsModifier,
          note: fb.rationale,
        });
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
    description: `Auto-engineered specialization block prioritizing ${focusNames} 2–3×/week using your highest-SFR joint-safe exercises while holding non-priority muscles at maintenance.`,
    defaultPriorities: priorities,
    days,
  };
}
