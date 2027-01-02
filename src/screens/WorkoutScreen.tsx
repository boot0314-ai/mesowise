import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  BatteryCharging,
  BookOpen,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Dumbbell,
  Flame,
  Gauge,
  HeartPulse,
  HelpCircle,
  History,
  Link2,
  Maximize2,
  Mic,
  MoreHorizontal,
  NotebookPen,
  Plus,
  RotateCcw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sparkles,
  StickyNote,
  Sun,
  Timer,
  Trash2,
  Trophy,
  Unlink2,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ExerciseGuideModal } from '../components/ExerciseGuideModal';
import { ExerciseHistoryModal } from '../components/ExerciseHistoryModal';
import { ExercisePickerModal } from '../components/ExercisePickerModal';
import { FeedbackDrawer } from '../components/FeedbackDrawer';
import { MyoRepPacer } from '../components/MyoRepPacer';
import { PainPickerModal } from '../components/PainPickerModal';
import { PlateCalculatorModal } from '../components/PlateCalculatorModal';
import { SafetyBadge, SfrBadge } from '../components/SafetyBadge';
import { SwapDrawer, SwapScope } from '../components/SwapDrawer';
import { TempoPacer } from '../components/TempoPacer';
import { VoiceLogBar } from '../components/VoiceLogBar';
import { WorkoutSummaryModal } from '../components/WorkoutSummaryModal';
import {
  BUILTIN_GYM_PRESETS,
  EQUIPMENT_LABELS,
  JOINT_LABELS,
  MUSCLE_LABELS,
} from '../data/constants';
import { JOINT_PREHAB_PROTOCOLS } from '../data/prehab';
import {
  analyzeUnilateralStrengthGap,
  areExercisesAntagonistSafe,
  calculateE1RM,
  calculatePlatesPerSide,
  calculateStimulusQuality,
  computeEquivalentRepRange,
  evaluateIntraSessionSet,
  evaluateReadiness,
  formatElapsedMinutes,
  getExercisePRs,
  getLocalIsoDate,
  getPreviousSessionWorkingSets,
  getSeedWeightFromHistory,
  getSessionSummaryStats,
  scoreReadiness,
} from '../engine/analytics';
import {
  buildTimedExpressSession,
  estimateSessionMinutes,
  explainExerciseTarget,
  formatEffortLabel,
  ParsedVoiceCommand,
} from '../engine/coachingSuite';
import {
  adaptSessionForEquipment,
  buildRecoverySession,
  restoreOriginalSession,
} from '../engine/deload';
import {
  checkMuscleRecoverySpacing,
  shouldSuggestDeloadOrRecovery,
} from '../engine/feedback';
import { classifyExerciseBiomechanics } from '../engine/hypertrophyScience';
import { assessAnthropometryFit } from '../engine/biomechanicsLab';
import {
  assessExerciseSafety,
  generateSessionBriefing,
  needsJointWarmingReorder,
  optimizeSessionOrderForJoints,
  recommendJointFriendlySwaps,
} from '../engine/injuryAdvisor';
import {
  applyCoachDailyCheckInPlan,
  type CoachExecutableAction,
  formatShortScheduleDate,
  type HandsOnCoachDirective,
  type ScheduleReconcileResult,
} from '../engine/scheduleCoach';
import {
  analyzeWorkoutImprovements,
  autoPairAntagonistSupersets,
  getSessionVolumeStatus,
  type SwapImpactReport,
  trimExcessSessionVolume,
  type WorkoutImprovementAction,
} from '../engine/swapImpact';
import {
  evaluateAutoDownSet,
  generateWarmupSets,
  getEffectiveExerciseIncrement,
  getRecommendedRestSeconds,
  roundToIncrement,
} from '../engine/progression';
import { getAgeAdjustedRepRange } from '../engine/rirAndMeso';
import { triggerSetCompleteHaptic } from '../utils/device';
import {
  AthleteProfile,
  DailySorenessEntry,
  EquipmentType,
  ExerciseDefinition,
  GymProfilePreset,
  JointRegion,
  Mesocycle,
  MuscleGroup,
  PainEvent,
  ProgressionType,
  ReadinessLevel,
  SessionExercise,
  SetLog,
  SetTechnique,
  VelocityLogEntry,
  WorkoutSession,
} from '../types/models';

const VelocityTrackerModal = lazy(() =>
  import('../components/VelocityTrackerModal').then((m) => ({
    default: m.VelocityTrackerModal,
  }))
);
const FocusModeOverlay = lazy(() =>
  import('../components/FocusModeOverlay').then((m) => ({
    default: m.FocusModeOverlay,
  }))
);
const FormCheckModal = lazy(() =>
  import('../components/FormCheckModal').then((m) => ({
    default: m.FormCheckModal,
  }))
);

const SUPERSET_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const READINESS_OPTS: { value: ReadinessLevel; label: string }[] = [
  { value: 'great', label: 'Great' },
  { value: 'normal', label: 'Normal' },
  { value: 'low', label: 'Low' },
];

const TECHNIQUE_CYCLE: SetTechnique[] = [
  'straight',
  'myo_rep',
  'lengthened_partial',
  'drop_set',
];

const TECHNIQUE_LABELS: Record<SetTechnique, string> = {
  straight: 'Straight',
  myo_rep: 'Myo-Rep',
  lengthened_partial: 'Partial',
  drop_set: 'Drop',
};

const PROGRESSION_META: Record<ProgressionType, { label: string; hint: string }> = {
  double: {
    label: 'Double',
    hint: 'Hit rep ceiling first, then bump weight (tendon-safe default).',
  },
  weight: {
    label: 'Load First',
    hint: 'Add weight each week whenever RIR & pain stay in range.',
  },
  rep: {
    label: 'Reps Only',
    hint: 'Hold load constant and build reps (ideal during joint rehab).',
  },
  none: {
    label: 'Maintain',
    hint: 'Hold load and rep targets steady across weeks.',
  },
};

interface WorkoutScreenProps {
  meso: Mesocycle | null;
  allMesocycles: Mesocycle[];
  profile: AthleteProfile;
  allExercises: ExerciseDefinition[];
  painHistory: PainEvent[];
  dailySorenessLog?: DailySorenessEntry[];
  exerciseNotes: Record<string, string>;
  customGymPresets: GymProfilePreset[];
  selectedSessionId: string | null;
  onSelectSessionId: (id: string | null) => void;
  wakeLockEnabled: boolean;
  soundEnabled: boolean;
  onToggleWakeLock: () => void;
  onUpdateSession: (updatedSession: WorkoutSession) => void;
  onUpdateProfile: (profile: AthleteProfile) => void;
  onApplyGlobalSwap: (oldExerciseId: string, replacement: ExerciseDefinition, reason: string) => void;
  onUpdateExerciseNote: (exerciseId: string, note: string) => void;
  onRecordVelocityLog?: (log: VelocityLogEntry) => void;
  onRecordPainEvent: (event: PainEvent) => void;
  onStartRestTimer: (seconds: number, label?: string) => void;
  restRemaining?: number | null;
  overRestSec?: number | null;
  restPaused?: boolean;
  onAdjustRest?: (deltaSec: number) => void;
  onSkipRest?: () => void;
  onAdvanceWeek: (forceDeload?: boolean) => void;
  onOpenMesoBuilder: () => void;
  handsOnDirectives?: HandsOnCoachDirective[];
  scheduleStatus?: ScheduleReconcileResult | null;
  externalCoachToast?: string | null;
  onDismissExternalCoachToast?: () => void;
  onExecuteCoachAction?: (action: CoachExecutableAction) => string;
}

export function WorkoutScreen({
  meso,
  allMesocycles,
  profile,
  allExercises,
  painHistory,
  dailySorenessLog = [],
  exerciseNotes,
  customGymPresets,
  selectedSessionId,
  onSelectSessionId,
  wakeLockEnabled,
  soundEnabled,
  onToggleWakeLock,
  onUpdateSession,
  onUpdateProfile,
  onApplyGlobalSwap,
  onUpdateExerciseNote,
  onRecordVelocityLog,
  onRecordPainEvent,
  onStartRestTimer,
  restRemaining = null,
  overRestSec = null,
  restPaused = false,
  onAdjustRest,
  onSkipRest,
  onAdvanceWeek,
  onOpenMesoBuilder,
  handsOnDirectives = [],
  scheduleStatus = null,
  externalCoachToast = null,
  onDismissExternalCoachToast,
  onExecuteCoachAction,
}: WorkoutScreenProps) {
  const byId = useMemo(
    () => new Map(allExercises.map((e) => [e.id, e])),
    [allExercises]
  );

  const weekSessions = useMemo(() => {
    if (!meso) return [];
    return meso.sessions
      .filter((s) => s.weekNumber === meso.currentWeek)
      .sort((a, b) => a.dayIndex - b.dayIndex);
  }, [meso]);

  const [briefingOpen, setBriefingOpen] = useState<boolean>(true);
  const [prehabOpen, setPrehabOpen] = useState<boolean>(true);
  const [readinessOpen, setReadinessOpen] = useState<boolean>(false);
  const [editingSessionNote, setEditingSessionNote] = useState<boolean>(false);
  const [pacerExId, setPacerExId] = useState<string | null>(null);
  const [activeMyoSetId, setActiveMyoSetId] = useState<string | null>(null);
  const [checkedPrehab, setCheckedPrehab] = useState<Record<string, boolean>>({});
  const [collapsedExIds, setCollapsedExIds] = useState<Record<string, boolean>>({});
  const [expandedWarmups, setExpandedWarmups] = useState<Record<string, boolean>>({});
  const [editingNoteForId, setEditingNoteForId] = useState<string | null>(null);
  const [setupNoteDraft, setSetupNoteDraft] = useState<string>('');
  const [settingsForExId, setSettingsForExId] = useState<string | null>(null);
  const [confirmRemoveExId, setConfirmRemoveExId] = useState<string | null>(null);
  const [swapTarget, setSwapTarget] = useState<{
    sessionExerciseId: string;
    exercise: ExerciseDefinition;
    painJoint?: JointRegion;
    initialQuery?: string;
  } | null>(null);
  const [painTarget, setPainTarget] = useState<{
    sessionExerciseId: string;
    setId: string;
    initialScore: number;
    initialJoint?: JointRegion;
    suggestedJoints: JointRegion[];
  } | null>(null);
  const [feedbackMuscle, setFeedbackMuscle] = useState<MuscleGroup | null>(null);
  const [plateCalcTarget, setPlateCalcTarget] = useState<{
    weight: number;
    equipment?: EquipmentType;
    sessionExerciseId?: string;
    setId?: string;
  } | null>(null);
  const [historyExercise, setHistoryExercise] = useState<ExerciseDefinition | null>(null);
  const [guideExercise, setGuideExercise] = useState<ExerciseDefinition | null>(null);
  const [velocityTarget, setVelocityTarget] = useState<{
    sessionExerciseId: string;
    exercise: ExerciseDefinition;
  } | null>(null);
  const [formCheckExercise, setFormCheckExercise] = useState<ExerciseDefinition | null>(null);
  const [focusModeOpen, setFocusModeOpen] = useState<boolean>(false);
  const [voiceBarOpen, setVoiceBarOpen] = useState<boolean>(false);
  const [expressPickerOpen, setExpressPickerOpen] = useState<boolean>(false);
  const [whyTargetExId, setWhyTargetExId] = useState<string | null>(null);
  const [headerToolsOpen, setHeaderToolsOpen] = useState<boolean>(false);
  const [openExToolsId, setOpenExToolsId] = useState<string | null>(null);
  const [gymModeOpen, setGymModeOpen] = useState<boolean>(false);
  const [gymModeToast, setGymModeToast] = useState<string | null>(null);
  const [restPickerOpen, setRestPickerOpen] = useState<boolean>(false);
  const [highlightedExId, setHighlightedExId] = useState<string | null>(null);
  const [splitRepSetIds, setSplitRepSetIds] = useState<Record<string, boolean>>({});
  const [showExercisePicker, setShowExercisePicker] = useState<boolean>(false);
  const [summarySessionId, setSummarySessionId] = useState<string | null>(null);
  const [elapsedTick, setElapsedTick] = useState<number>(() => Date.now());
  const [coachCheckInOpen, setCoachCheckInOpen] = useState<boolean>(false);
  const [checkInFeeling, setCheckInFeeling] = useState<'primed' | 'normal' | 'beat_up'>('normal');
  const [checkInTime, setCheckInTime] = useState<'full' | 30 | 20>('full');
  const [checkInFlare, setCheckInFlare] = useState<JointRegion | null>(null);
  const [coachToast, setCoachToast] = useState<string | null>(null);
  const [improvementsOpen, setImprovementsOpen] = useState<boolean>(false);

  const activeSession = useMemo(() => {
    if (weekSessions.length === 0) return null;
    if (selectedSessionId) {
      const found = weekSessions.find((s) => s.id === selectedSessionId);
      if (found) return found;
    }
    return (
      weekSessions.find((s) => s.status !== 'completed' && s.status !== 'skipped') ??
      weekSessions[0]
    );
  }, [weekSessions, selectedSessionId]);

  useEffect(() => {
    setEditingSessionNote(false);
    setEditingNoteForId(null);
    setConfirmRemoveExId(null);
    setGymModeToast(null);
    setCollapsedExIds({});
    setOpenExToolsId(null);
    setHeaderToolsOpen(false);
    setWhyTargetExId(null);
    setExpressPickerOpen(false);
    setVoiceBarOpen(false);
    setCoachCheckInOpen(false);
    setImprovementsOpen(false);
  }, [activeSession?.id]);

  useEffect(() => {
    if (!activeSession?.startedAt || activeSession.status === 'completed') return;
    const id = window.setInterval(() => setElapsedTick(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, [activeSession?.startedAt, activeSession?.status]);

  const deloadPrompt = useMemo(
    () => (meso ? shouldSuggestDeloadOrRecovery(meso, profile) : null),
    [meso, profile]
  );

  const briefing = useMemo(() => {
    if (!activeSession) return null;
    return generateSessionBriefing(
      activeSession,
      allExercises,
      profile,
      painHistory,
      deloadPrompt
    );
  }, [activeSession, allExercises, profile, painHistory, deloadPrompt]);

  const reorderHint = useMemo(() => {
    if (!activeSession) return { recommended: false, summary: '' };
    return needsJointWarmingReorder(activeSession, allExercises, profile);
  }, [activeSession, allExercises, profile]);

  const spacingAlerts = useMemo(() => {
    if (!activeSession || !meso) return [];
    return checkMuscleRecoverySpacing(activeSession, meso, profile, Date.now(), dailySorenessLog);
  }, [activeSession, meso, profile, dailySorenessLog]);

  const relevantPrehabProtocols = useMemo(() => {
    if (!activeSession) return [];
    const flagged = new Set<JointRegion>();
    for (const ex of activeSession.exercises) {
      const def = byId.get(ex.exerciseId);
      if (!def) continue;
      for (const joint of Object.keys(def.jointStress) as JointRegion[]) {
        if ((def.jointStress[joint] ?? 0) >= 1 && profile.joints[joint]?.status !== 'healthy') {
          flagged.add(joint);
        }
      }
    }
    return Array.from(flagged).map((j) => JOINT_PREHAB_PROTOCOLS[j]);
  }, [activeSession, byId, profile.joints]);

  const sessionStats = useMemo(() => {
    if (!activeSession) return null;
    return getSessionSummaryStats(activeSession, allExercises, allMesocycles);
  }, [activeSession, allExercises, allMesocycles]);

  const summarySession = useMemo(() => {
    if (!summarySessionId) return null;
    return weekSessions.find((s) => s.id === summarySessionId) ?? activeSession;
  }, [summarySessionId, weekSessions, activeSession]);

  const summaryStats = useMemo(() => {
    if (!summarySession) return null;
    return getSessionSummaryStats(summarySession, allExercises, allMesocycles);
  }, [summarySession, allExercises, allMesocycles]);

  const summaryStimulus = useMemo(() => {
    if (!summarySession) return null;
    return calculateStimulusQuality([summarySession]);
  }, [summarySession]);

  const sessionVolumeStatus = useMemo(() => {
    if (!activeSession) return null;
    return getSessionVolumeStatus(activeSession, profile);
  }, [activeSession, profile]);

  const workoutImprovements = useMemo(() => {
    if (!activeSession) return [];
    return analyzeWorkoutImprovements(
      activeSession,
      weekSessions,
      allExercises,
      profile,
      painHistory
    );
  }, [activeSession, weekSessions, allExercises, profile, painHistory]);

  if (!meso || !activeSession) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-6">
          <Sparkles className="mx-auto h-10 w-10 text-emerald-400" />
          <h2 className="mt-3 text-lg font-bold text-white">No Active Mesocycle</h2>
          <p className="mt-1 text-xs text-slate-400">
            Create a joint-friendly mesocycle block to start logging workouts.
          </p>
          <button
            type="button"
            onClick={onOpenMesoBuilder}
            className="mt-4 h-11 rounded-xl bg-emerald-500 px-5 text-sm font-bold text-slate-950"
          >
            Create Mesocycle
          </button>
        </div>
      </div>
    );
  }

  const allWeekCompleted = weekSessions.every(
    (s) => s.status === 'completed' || s.status === 'skipped'
  );
  const elapsedMin = (() => {
    if (!activeSession.startedAt) return 0;
    const startMs = new Date(activeSession.startedAt).getTime();
    const endMs = activeSession.completedAt
      ? new Date(activeSession.completedAt).getTime()
      : elapsedTick;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 0;
    return Math.max(1, Math.round(Math.max(0, endMs - startMs) / 60000));
  })();
  const formattedElapsed = formatElapsedMinutes(elapsedMin);

  const progressPct =
    sessionStats && sessionStats.totalPlannedSets > 0
      ? Math.min(
          100,
          Math.round((sessionStats.completedSets / sessionStats.totalPlannedSets) * 100)
        )
      : 0;

  const updateExercise = (
    sessionExerciseId: string,
    updater: (ex: SessionExercise) => SessionExercise
  ) => {
    const updated: WorkoutSession = {
      ...activeSession,
      status: activeSession.status === 'planned' ? 'in_progress' : activeSession.status,
      startedAt: activeSession.startedAt ?? new Date().toISOString(),
      exercises: activeSession.exercises.map((ex) =>
        ex.id === sessionExerciseId ? updater(ex) : ex
      ),
    };
    onUpdateSession(updated);
  };

  const updateSet = (
    sessionExerciseId: string,
    setId: string,
    patch: Partial<SetLog>,
    propagateWeightToEmpty = false
  ) => {
    updateExercise(sessionExerciseId, (ex) => ({
      ...ex,
      sets: ex.sets.map((s) => {
        if (s.id === setId) {
          return { ...s, ...patch };
        }
        if (
          propagateWeightToEmpty &&
          patch.weight !== undefined &&
          patch.weight !== null &&
          patch.weight > 0 &&
          !s.isWarmup &&
          !s.isDownSet &&
          !s.completed &&
          s.weight === null
        ) {
          return { ...s, weight: patch.weight };
        }
        return s;
      }),
    }));
  };

  const removeWorkingSet = (sessionExerciseId: string, setId: string) => {
    updateExercise(sessionExerciseId, (ex) => {
      const remaining = ex.sets.filter((s) => s.id !== setId);
      const workingCount = remaining.filter((s) => !s.isWarmup && !s.isDownSet).length;
      let workingIdx = 0;
      return {
        ...ex,
        numSets: Math.max(1, workingCount),
        sets: remaining.map((s) => {
          if (s.isWarmup) return s;
          workingIdx += 1;
          return { ...s, setNumber: workingIdx };
        }),
      };
    });
  };

  const removeExerciseFromSession = (sessionExerciseId: string) => {
    onUpdateSession({
      ...activeSession,
      exercises: activeSession.exercises.filter((ex) => ex.id !== sessionExerciseId),
    });
    setConfirmRemoveExId(null);
  };

  const addExerciseToSession = (
    exercise: ExerciseDefinition,
    setsCount = 3,
    customCoachNote?: string,
    isOneOffBonus = false
  ) => {
    const safety = assessExerciseSafety(exercise, profile, painHistory);
    const adjRange = getAgeAdjustedRepRange(
      exercise.defaultRepRange,
      profile.ageTier,
      safety.level
    );
    const inc = getEffectiveExerciseIncrement(exercise, profile);
    const targetRir = activeSession.stiffToday
      ? Math.min(4, activeSession.targetRir + 1)
      : activeSession.targetRir;
    const seed = getSeedWeightFromHistory(exercise.id, allMesocycles, inc, 1.0);
    const seedWt = seed?.weight ?? 0;
    const safeSets = Math.max(1, Math.min(5, Math.round(setsCount)));

    const newSlot: SessionExercise = {
      id: `ex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      exerciseId: exercise.id,
      muscle: exercise.primaryMuscle,
      progressionType: 'double',
      targetMinReps: adjRange.min,
      targetMaxReps: adjRange.max,
      increment: inc,
      startNumSets: safeSets,
      numSets: safeSets,
      lastWeight: seedWt > 0 ? seedWt : null,
      weightIncreasedThisWeek: false,
      isOneOffBonus: isOneOffBonus || undefined,
      eccentricOverride: safety.level !== 'safe' ? safety.tempoCue : undefined,
      coachNote:
        customCoachNote ??
        (seed
          ? `Added to session: auto-seeded from prior log (${seed.sourceLabel}) @ ${targetRir} RIR.`
          : `Added to session: ${adjRange.min}–${adjRange.max} reps @ ${targetRir} RIR.`),
      sets: Array.from({ length: safeSets }, (_, idx) => ({
        id: `set-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        setNumber: idx + 1,
        side: 'both',
        targetWeight: seedWt,
        targetRepsMin: adjRange.min,
        targetRepsMax: adjRange.max,
        targetRir,
        weight: seedWt > 0 ? seedWt : null,
        reps: null,
        rir: null,
        painScore: 0,
        completed: false,
      })),
    };

    onUpdateSession({
      ...activeSession,
      exercises: [...activeSession.exercises, newSlot],
    });
    setShowExercisePicker(false);
  };

  const toggleSetComplete = (
    ex: SessionExercise,
    set: SetLog,
    def: ExerciseDefinition,
    exIndex?: number,
    overrides?: Partial<SetLog>
  ) => {
    const nextCompleted = !set.completed;
    const fillWeight =
      overrides?.weight !== undefined
        ? overrides.weight
        : set.weight ?? (set.targetWeight > 0 ? set.targetWeight : ex.lastWeight ?? 0);
    const fillReps =
      overrides?.reps !== undefined ? overrides.reps : set.reps ?? set.targetRepsMin;
    const fillRir =
      overrides?.rir !== undefined ? overrides.rir : set.rir ?? set.targetRir;

    updateSet(
      ex.id,
      set.id,
      {
        ...overrides,
        completed: nextCompleted,
        weight: fillWeight,
        reps: fillReps,
        rir: fillRir,
        completedAt: nextCompleted ? new Date().toISOString() : undefined,
      },
      nextCompleted && !set.isWarmup && set.setNumber === 1
    );

    if (nextCompleted && !set.isWarmup) {
      triggerSetCompleteHaptic();
      const idx =
        exIndex ?? activeSession.exercises.findIndex((item) => item.id === ex.id);
      const nextEx = idx >= 0 ? activeSession.exercises[idx + 1] : undefined;
      const prevEx = idx > 0 ? activeSession.exercises[idx - 1] : undefined;

      if (ex.supersetGroup && nextEx?.supersetGroup === ex.supersetGroup) {
        const partnerName = byId.get(nextEx.exerciseId)?.name ?? 'Next Exercise';
        onStartRestTimer(30, `Superset ${ex.supersetGroup} → ${partnerName}`);
      } else if (ex.supersetGroup && prevEx?.supersetGroup === ex.supersetGroup) {
        onStartRestTimer(
          getRecommendedRestSeconds(def, profile),
          `Superset ${ex.supersetGroup} Rest`
        );
      } else {
        onStartRestTimer(getRecommendedRestSeconds(def, profile), `${def.name} Rest`);
      }
    }
  };

  const updateReadinessField = (
    field: 'sleep' | 'energy' | 'joints',
    val: ReadinessLevel
  ) => {
    const cur = activeSession.readiness ?? scoreReadiness('normal', 'normal', 'normal');
    const next = scoreReadiness(
      field === 'sleep' ? val : cur.sleep,
      field === 'energy' ? val : cur.energy,
      field === 'joints' ? val : cur.joints
    );
    onUpdateSession({
      ...activeSession,
      readiness: next,
    });
  };

  const toggleSupersetWithNext = (exIndex: number) => {
    const cur = activeSession.exercises[exIndex];
    const next = activeSession.exercises[exIndex + 1];
    if (!cur || !next) return;

    if (cur.supersetGroup && cur.supersetGroup === next.supersetGroup) {
      const targetGroup = cur.supersetGroup;
      onUpdateSession({
        ...activeSession,
        exercises: activeSession.exercises.map((item) =>
          item.supersetGroup === targetGroup ? { ...item, supersetGroup: undefined } : item
        ),
      });
      return;
    }

    const used = new Set(
      activeSession.exercises
        .map((item) => item.supersetGroup)
        .filter((g): g is string => Boolean(g))
    );
    const nextLetter =
      SUPERSET_LETTERS.find((l) => !used.has(l)) ?? `S${used.size + 1}`;

    onUpdateSession({
      ...activeSession,
      exercises: activeSession.exercises.map((item, idx) =>
        idx === exIndex || idx === exIndex + 1
          ? { ...item, supersetGroup: nextLetter }
          : item
      ),
    });
  };

  const unlinkSupersetGroup = (group: string) => {
    onUpdateSession({
      ...activeSession,
      exercises: activeSession.exercises.map((item) =>
        item.supersetGroup === group ? { ...item, supersetGroup: undefined } : item
      ),
    });
  };

  const toggleStiffToday = () => {
    const nextStiff = !activeSession.stiffToday;
    const baseRir = activeSession.targetRir;
    const bufferedRir = nextStiff ? Math.min(4, baseRir + 1) : baseRir;

    onUpdateSession({
      ...activeSession,
      stiffToday: nextStiff,
      exercises: activeSession.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) =>
          s.completed || s.isWarmup ? s : { ...s, targetRir: bufferedRir }
        ),
      })),
    });
  };

  const moveExercise = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= activeSession.exercises.length) return;
    const reordered = [...activeSession.exercises];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(nextIdx, 0, moved);
    onUpdateSession({
      ...activeSession,
      exercises: reordered,
    });
  };

  const applyJointWarmingOrder = () => {
    const result = optimizeSessionOrderForJoints(
      activeSession.exercises,
      allExercises,
      profile
    );
    if (!result.changed) return;
    onUpdateSession({
      ...activeSession,
      exercises: result.exercises,
    });
  };

  const addDownSetFor = (ex: SessionExercise, afterSet: SetLog) => {
    const suggestion = evaluateAutoDownSet(afterSet, ex, profile);
    if (!suggestion) return;
    const workingCount = ex.sets.filter((s) => !s.isWarmup).length;
    const newSet: SetLog = {
      id: `ds-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      setNumber: workingCount + 1,
      isDownSet: true,
      side: afterSet.side ?? 'both',
      targetWeight: suggestion.targetWeight,
      targetRepsMin: suggestion.targetRepsMin,
      targetRepsMax: suggestion.targetRepsMax,
      targetRir: suggestion.targetRir,
      weight: suggestion.targetWeight,
      reps: null,
      rir: null,
      painScore: 0,
      completed: false,
    };
    updateExercise(ex.id, (cur) => ({
      ...cur,
      sets: [...cur.sets, newSet],
    }));
  };

  const applyAmberPainGuard = (ex: SessionExercise) => {
    const shiftedMin = Math.min(22, ex.targetMinReps + 3);
    const shiftedMax = Math.min(30, ex.targetMaxReps + 3);
    updateExercise(ex.id, (cur) => ({
      ...cur,
      targetMinReps: shiftedMin,
      targetMaxReps: shiftedMax,
      eccentricOverride: '3s controlled eccentric (pain guard)',
      coachNote:
        'Amber Pain Guard applied: load held steady, rep targets shifted +3 higher with 3s eccentric.',
      sets: cur.sets.map((s) =>
        s.completed
          ? s
          : { ...s, targetRepsMin: shiftedMin, targetRepsMax: shiftedMax }
      ),
    }));
  };

  const generateWarmupsFromFirstSet = (ex: SessionExercise, def: ExerciseDefinition) => {
    const firstWorking = ex.sets.find((s) => !s.isWarmup);
    const refWeight = firstWorking?.weight ?? firstWorking?.targetWeight ?? 0;
    if (refWeight <= 0) return;

    const warmups = generateWarmupSets(refWeight, ex.increment, def, {
      ...profile,
      includeWarmups: true,
    });
    updateExercise(ex.id, (cur) => ({
      ...cur,
      sets: [...warmups, ...cur.sets.filter((s) => !s.isWarmup)],
    }));
    setExpandedWarmups((prev) => ({ ...prev, [ex.id]: true }));
  };

  const handleSwapExercise = (
    sessionExerciseId: string,
    replacement: ExerciseDefinition,
    reason: string
  ) => {
    const safety = assessExerciseSafety(replacement, profile, painHistory);
    const adjRange = getAgeAdjustedRepRange(
      replacement.defaultRepRange,
      profile.ageTier,
      safety.level
    );
    const newInc = getEffectiveExerciseIncrement(replacement, profile);
    const seed = getSeedWeightFromHistory(replacement.id, allMesocycles, newInc, 1.0);
    const seedWt = seed?.weight ?? 0;

    updateExercise(sessionExerciseId, (cur) => {
      const keptSets = cur.sets
        .filter((s) => !s.isWarmup && !(s.isDownSet && !s.completed))
        .map((s, idx) =>
          s.completed
            ? s
            : {
                ...s,
                setNumber: idx + 1,
                isDownSet: undefined,
                side: 'both' as const,
                targetWeight: seedWt,
                weight: seedWt > 0 ? seedWt : null,
                targetRepsMin: adjRange.min,
                targetRepsMax: adjRange.max,
                leftReps: undefined,
                rightReps: undefined,
                technique: undefined,
                painScore: 0,
              }
        );
      const hasAnyCompleted = keptSets.some((s) => s.completed);
      const warmups =
        !hasAnyCompleted && seedWt > 0
          ? generateWarmupSets(seedWt, newInc, replacement, profile)
          : [];
      const straightCount = keptSets.filter((s) => !s.isDownSet).length;
      return {
        ...cur,
        exerciseId: replacement.id,
        muscle: replacement.primaryMuscle,
        targetMinReps: adjRange.min,
        targetMaxReps: adjRange.max,
        increment: newInc,
        numSets: Math.max(1, straightCount),
        lastWeight: seedWt > 0 ? seedWt : null,
        swappedFromId: cur.exerciseId,
        swapReason: reason,
        eccentricOverride:
          safety.level !== 'safe' ? safety.tempoCue : replacement.eccentricCue,
        coachNote: seed
          ? `Swapped to ${replacement.name} (auto-seeded from prior ${seed.sourceLabel}): ${reason}`
          : `Swapped to ${replacement.name}: ${reason}`,
        sets: [...warmups, ...keptSets],
      };
    });
    setSwapTarget(null);
  };

  const handleFinishWorkout = () => {
    if (activeSession.status === 'completed') {
      onSelectSessionId(activeSession.id);
      setSummarySessionId(activeSession.id);
      return;
    }
    const nowIso = new Date().toISOString();
    const finished: WorkoutSession = {
      ...activeSession,
      status: 'completed',
      startedAt: activeSession.startedAt ?? nowIso,
      completedAt: activeSession.completedAt ?? nowIso,
    };
    onSelectSessionId(activeSession.id);
    onUpdateSession(finished);
    setSummarySessionId(activeSession.id);
  };

  const lastIndexByMuscle = new Map<MuscleGroup, number>();
  activeSession.exercises.forEach((ex, idx) => {
    lastIndexByMuscle.set(ex.muscle, idx);
  });

  const weeklySetsForMuscle = (muscle: MuscleGroup): number => {
    let total = 0;
    for (const s of weekSessions) {
      if (s.status === 'skipped') continue;
      for (const ex of s.exercises) {
        if (ex.muscle === muscle) {
          total += ex.numSets;
        }
      }
    }
    return total;
  };

  const maxPainForMuscleInSession = (
    muscle: MuscleGroup
  ): { max: number; joint?: JointRegion } => {
    let max = 0;
    let joint: JointRegion | undefined;
    for (const ex of activeSession.exercises) {
      if (ex.muscle !== muscle) continue;
      for (const s of ex.sets) {
        if ((s.painScore || 0) > max) {
          max = s.painScore;
          joint = s.painJoint;
        }
      }
    }
    return { max, joint };
  };

  return (
    <div className="space-y-4 pb-44">
      {/* Top Session Header — Clean Stacked Studio Hierarchy */}
      <div className="rounded-[22px] border border-[#1E2635] bg-[#141923] p-4">
        <div className="space-y-3">
          {/* Status Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.02em] text-emerald-300 tabular-nums">
                Week {meso.currentWeek} of {meso.totalWeeks}
              </span>
              <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.02em] text-slate-200 tabular-nums">
                Target{' '}
                {formatEffortLabel(
                  activeSession.stiffToday
                    ? Math.min(4, activeSession.targetRir + 1)
                    : activeSession.targetRir,
                  profile.effortDisplay
                )}
              </span>
              <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300 tabular-nums">
                ~{estimateSessionMinutes(activeSession, profile)}m
              </span>
              {sessionVolumeStatus && (() => {
                const vs = sessionVolumeStatus;
                const capPillText = vs.isOverSetCap
                  ? `${vs.totalWorkingSets}/${vs.budget.maxTotalWorkingSets} sets · Over Cap`
                  : vs.overloadedMuscles.length > 0
                    ? `${vs.totalWorkingSets}/${vs.budget.maxTotalWorkingSets} sets · ${MUSCLE_LABELS[vs.overloadedMuscles[0].muscle]} ${vs.overloadedMuscles[0].sets}/${vs.budget.maxSetsPerMuscle}`
                    : vs.isOverExerciseCap
                      ? `${vs.exerciseCount}/${vs.budget.maxExercises} lifts · Over Cap`
                      : `${vs.totalWorkingSets}/${vs.budget.maxTotalWorkingSets} sets`;
                return (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                      vs.isOverBudget
                        ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                        : 'border-white/[0.08] bg-white/[0.04] text-slate-300'
                    }`}
                  >
                    {capPillText}
                  </span>
                );
              })()}
              {activeSession.isDeload && (
                <span className="rounded-full border border-sky-400/25 bg-sky-500/12 px-2.5 py-0.5 text-[10px] font-semibold text-sky-300">
                  Deload
                </span>
              )}
              {activeSession.isRecoverySession && (
                <span className="rounded-full border border-amber-400/25 bg-amber-500/12 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
                  Recovery
                </span>
              )}
              {activeSession.isExpressSession && (
                <span className="rounded-full border border-violet-400/25 bg-violet-500/12 px-2.5 py-0.5 text-[10px] font-semibold text-violet-200 tabular-nums">
                  Express {activeSession.expressMinutes ?? 30}m
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleWakeLock}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold ${
                wakeLockEnabled
                  ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/[0.1] bg-white/[0.04] text-slate-300 hover:text-white'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              {wakeLockEnabled ? 'Awake On' : 'Keep Awake'}
            </button>
          </div>

          {/* Full-Width Title */}
          <div>
            <h1 className="text-[19px] font-bold leading-snug tracking-[-0.02em] text-white">
              {activeSession.dayName}
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">{meso.name}</p>
            {activeSession.stiffToday && (
              <p className="mt-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-1.5 text-[11px] leading-relaxed text-sky-200">
                Readiness buffer active: stopping 1 extra rep shy of failure protects tendons while preserving ~95% hypertrophy stimulus.
              </p>
            )}
          </div>

          {/* Clean 3-Button One-Handed Gym Bar (44px targets) + Expandable Tools Drawer */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setFocusModeOpen(true)}
              aria-label="Open distraction-free Focus Mode"
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-extrabold text-slate-950 active:scale-[0.98]"
            >
              <Maximize2 className="h-4 w-4" />
              Focus
            </button>
            <button
              type="button"
              onClick={() => setVoiceBarOpen((v) => !v)}
              aria-label="Toggle Voice Logging"
              className={`flex h-11 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition ${
                voiceBarOpen
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:border-emerald-400/40'
              }`}
            >
              <Mic className="h-4 w-4 text-emerald-400" />
              Voice
            </button>
            <button
              type="button"
              onClick={() => setHeaderToolsOpen((o) => !o)}
              aria-label="Toggle session tools"
              className={`flex h-11 items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition ${
                headerToolsOpen
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-white/[0.12] bg-white/[0.05] text-slate-200 hover:border-white/[0.2]'
              }`}
            >
              <MoreHorizontal className="h-4 w-4 text-sky-400" />
              Tools
            </button>
          </div>

          {headerToolsOpen && (
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/[0.08] bg-[#0B0E14] p-2.5">
              {!activeSession.isDeload &&
                !activeSession.isRecoverySession &&
                activeSession.status !== 'completed' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setReadinessOpen((o) => !o);
                        setHeaderToolsOpen(false);
                      }}
                      className={`flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                        activeSession.readiness
                          ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                          : 'border-white/[0.1] bg-[#141923] text-slate-200'
                      }`}
                    >
                      <HeartPulse className="h-4 w-4 text-emerald-400" />
                      {activeSession.readiness
                        ? `Ready ${activeSession.readiness.score}/6`
                        : 'Readiness'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        toggleStiffToday();
                        setHeaderToolsOpen(false);
                      }}
                      className={`flex h-11 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition ${
                        activeSession.stiffToday
                          ? 'border-sky-400/45 bg-sky-500/15 text-sky-200'
                          : 'border-white/[0.1] bg-[#141923] text-slate-200'
                      }`}
                    >
                      {activeSession.stiffToday ? '+1 RIR On' : 'Stiff +1 RIR'}
                    </button>
                  </>
                )}
              <button
                type="button"
                onClick={() => {
                  setPlateCalcTarget({ weight: profile.unit === 'lb' ? 135 : 60 });
                  setHeaderToolsOpen(false);
                }}
                aria-label="Open plate calculator"
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-3 text-xs font-semibold text-slate-200"
              >
                <Calculator className="h-4 w-4 text-emerald-400" />
                Plates
              </button>
              <button
                type="button"
                onClick={() => {
                  setRestPickerOpen((o) => !o);
                  setHeaderToolsOpen(false);
                }}
                aria-label="Open quick rest timer presets"
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-3 text-xs font-semibold text-slate-200"
              >
                <Timer className="h-4 w-4 text-sky-400" />
                Rest Timer
              </button>
              {!activeSession.isDeload && activeSession.status !== 'completed' && (
                <button
                  type="button"
                  onClick={() => {
                    setGymModeOpen((o) => !o);
                    setHeaderToolsOpen(false);
                  }}
                  aria-label="Switch gym equipment preset for today"
                  className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-3 text-xs font-semibold text-slate-200"
                >
                  <Dumbbell className="h-4 w-4 text-emerald-400" />
                  Gym Mode
                </button>
              )}
              {!activeSession.isDeload &&
                !activeSession.isRecoverySession &&
                activeSession.status !== 'completed' && (
                  <>
                    {!activeSession.isExpressSession && (
                      <button
                        type="button"
                        onClick={() => {
                          setExpressPickerOpen((o) => !o);
                          setHeaderToolsOpen(false);
                        }}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/12 px-3 text-xs font-bold text-violet-200"
                      >
                        <Zap className="h-4 w-4 text-violet-300" />
                        30m Shortener
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSession(buildRecoverySession(activeSession, allExercises));
                        setHeaderToolsOpen(false);
                      }}
                      className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-3 text-xs font-semibold text-slate-200"
                    >
                      <BatteryCharging className="h-4 w-4 text-amber-400" />
                      Recovery Day
                    </button>
                  </>
                )}
            </div>
          )}
        </div>

        {/* 1-Tap Quick Rest Timer Presets */}
        {expressPickerOpen &&
          !activeSession.isDeload &&
          !activeSession.isRecoverySession &&
          activeSession.status !== 'completed' && (
            <div className="mt-3 rounded-2xl border border-violet-500/35 bg-[#0B0E14] p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-violet-200">
                  &ldquo;I Only Have 30 Minutes&rdquo; Workout Shortener
                </span>
                <button
                  type="button"
                  onClick={() => setExpressPickerOpen(false)}
                  aria-label="Close express time picker"
                  className="text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Auto-pairs antagonist supersets, trims non-priority sets, and adds Myo-Rep finishers
                (1-tap Undo anytime):
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {([20, 30, 45] as const).map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      onUpdateSession(
                        buildTimedExpressSession(activeSession, mins, allExercises)
                      );
                      setExpressPickerOpen(false);
                    }}
                    className="rounded-xl border border-violet-500/40 bg-violet-500/15 py-2 text-center font-bold text-violet-100 hover:bg-violet-500/25"
                  >
                    <div className="text-xs tabular-nums">{mins} min</div>
                    <div className="text-[9.5px] font-normal text-violet-300">
                      {mins === 20 ? 'Emergency' : mins === 30 ? 'Sweet Spot' : 'Supersets'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

        {voiceBarOpen && (() => {
          const activeSlot =
            activeSession.exercises.find((e) =>
              e.sets.some((s) => !s.isWarmup && !s.completed)
            ) ?? activeSession.exercises[0];
          const activeDef = activeSlot ? byId.get(activeSlot.exerciseId) : undefined;
          const activeSet = activeSlot?.sets.find((s) => !s.isWarmup && !s.completed) ??
            activeSlot?.sets.filter((s) => !s.isWarmup).slice(-1)[0];
          if (!activeSlot || !activeDef || !activeSet) return null;
          return (
            <div className="mt-3">
              <VoiceLogBar
                activeExerciseName={activeDef.name}
                unit={profile.unit}
                fallbackWeight={activeSet.weight ?? activeSet.targetWeight ?? null}
                onApplyCommand={(cmd: ParsedVoiceCommand) => {
                  if (cmd.action === 'start_rest' && cmd.restSeconds) {
                    onStartRestTimer(cmd.restSeconds, 'Voice Rest Timer');
                    return;
                  }
                  if (cmd.action === 'log_pain' && cmd.painScore !== undefined) {
                    const resolvedJoint =
                      cmd.painJoint ??
                      activeSet.painJoint ??
                      (Object.keys(activeDef.jointStress) as JointRegion[]).find(
                        (j) => (activeDef.jointStress[j] ?? 0) > 0
                      );
                    updateSet(activeSlot.id, activeSet.id, {
                      painScore: cmd.painScore,
                      painJoint: resolvedJoint,
                    });
                    if (cmd.painScore >= 3 && resolvedJoint) {
                      onRecordPainEvent({
                        id: `pain-${Date.now()}`,
                        timestamp: new Date().toISOString(),
                        exerciseId: activeDef.id,
                        exerciseName: activeDef.name,
                        joint: resolvedJoint,
                        painScore: cmd.painScore,
                        weight: activeSet.weight ?? null,
                        reps: activeSet.reps ?? null,
                        actionTaken:
                          cmd.painScore >= 5
                            ? 'Voice-logged red pain — flagged for swap'
                            : 'Voice-logged amber pain guard',
                      });
                    }
                    return;
                  }
                  if (cmd.action === 'log_set') {
                    const overrides: Partial<SetLog> = {
                      weight:
                        cmd.weight !== undefined
                          ? cmd.weight
                          : activeSet.weight ?? activeSet.targetWeight,
                      reps: cmd.reps ?? activeSet.reps ?? activeSet.targetRepsMin,
                      rir: cmd.rir !== undefined ? cmd.rir : activeSet.rir ?? activeSet.targetRir,
                    };
                    if (!activeSet.completed) {
                      toggleSetComplete(activeSlot, activeSet, activeDef, undefined, overrides);
                    } else {
                      updateSet(activeSlot.id, activeSet.id, overrides);
                    }
                  }
                }}
                onClose={() => setVoiceBarOpen(false)}
              />
            </div>
          );
        })()}

        {restPickerOpen && (
          <div className="mt-3 rounded-2xl border border-sky-500/35 bg-[#0B0E14] p-2.5 text-xs">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold text-sky-300">Quick Rest Timer</span>
              <button
                type="button"
                onClick={() => setRestPickerOpen(false)}
                aria-label="Close rest presets"
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[
                { label: '60s', sec: 60 },
                { label: '90s', sec: 90 },
                { label: '2:00', sec: 120 },
                { label: '2:30', sec: 150 },
                { label: '3:00', sec: 180 },
              ].map((opt) => (
                <button
                  key={opt.sec}
                  type="button"
                  onClick={() => {
                    onStartRestTimer(opt.sec, `Rest (${opt.label})`);
                    setRestPickerOpen(false);
                  }}
                  className="h-8 rounded-lg border border-slate-700 bg-[#141923] text-[11px] font-bold text-slate-200 hover:border-sky-400 hover:text-sky-200 tabular-nums"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 1-Tap Multi-Gym Session Adapter (Today Only) */}
        {gymModeOpen && !activeSession.isDeload && activeSession.status !== 'completed' && (
          <div className="mt-3 space-y-2 rounded-2xl border border-emerald-500/35 bg-[#0B0E14] p-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-bold text-emerald-300">
                <Dumbbell className="h-3.5 w-3.5" />
                Adapt Today&apos;s Session to Gym (Today Only)
              </div>
              <button
                type="button"
                onClick={() => setGymModeOpen(false)}
                aria-label="Close gym mode picker"
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {[...BUILTIN_GYM_PRESETS, ...customGymPresets].map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    const res = adaptSessionForEquipment(
                      activeSession,
                      preset.equipment,
                      allExercises,
                      profile,
                      preset.name,
                      painHistory,
                      allMesocycles
                    );
                    onUpdateSession(res.session);
                    setGymModeOpen(false);
                    setGymModeToast(
                      res.swappedCount > 0
                        ? `Adapted ${res.swappedCount} lift${res.swappedCount === 1 ? '' : 's'} for ${preset.name} (today only).`
                        : `All lifts already fit ${preset.name}!`
                    );
                  }}
                  className="rounded-xl border border-slate-800 bg-[#141923] p-2 text-left hover:border-emerald-500/50"
                >
                  <div className="truncate text-[11px] font-bold text-white">{preset.name}</div>
                  <div className="truncate text-[10px] text-slate-400">{preset.subtitle}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 1-Tap Undo / Restore Full Session for Recovery, Express 35m, or Today-Only Gym Mode */}
        {activeSession.preAdapterExercises && activeSession.status !== 'completed' && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px]">
            <span className="font-semibold text-amber-100">
              {activeSession.isRecoverySession
                ? 'Recovery Day active'
                : activeSession.isExpressSession
                  ? `Express ${activeSession.expressMinutes ?? 30}m active`
                  : activeSession.gymModeLabel === 'Compressed Week'
                    ? 'Compressed Week active'
                    : activeSession.gymModeLabel?.startsWith('Coach ')
                      ? `${activeSession.gymModeLabel} active`
                      : `Gym Mode (${activeSession.gymModeLabel ?? 'Today Only'}) active`}
              {' — next week stays unchanged.'}
            </span>
            <button
              type="button"
              onClick={() => {
                onUpdateSession(restoreOriginalSession(activeSession));
                setGymModeToast(null);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[10px] font-bold text-slate-950"
            >
              <RotateCcw className="h-3 w-3" />
              Undo / Restore Full Session
            </button>
          </div>
        )}

        {gymModeToast && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-1.5 text-[11px] font-semibold text-emerald-200">
            <span>{gymModeToast}</span>
            <button
              type="button"
              onClick={() => setGymModeToast(null)}
              aria-label="Dismiss gym mode notice"
              className="text-emerald-300"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* 10-Second Pre-Session Readiness Check-In */}
        {readinessOpen &&
          !activeSession.isDeload &&
          !activeSession.isRecoverySession &&
          activeSession.status !== 'completed' && (() => {
            const cur =
              activeSession.readiness ?? scoreReadiness('normal', 'normal', 'normal');
            const evalRes = evaluateReadiness(cur);
            return (
              <div className="mt-3 space-y-2.5 rounded-2xl border border-emerald-500/35 bg-[#0B0E14] p-3 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-300">
                    <HeartPulse className="h-4 w-4" />
                    Pre-Session Readiness Check-In
                  </div>
                  <button
                    type="button"
                    onClick={() => setReadinessOpen(false)}
                    aria-label="Close readiness check-in"
                    className="text-slate-400 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {(
                  [
                    { key: 'sleep', label: 'Sleep Quality' },
                    { key: 'energy', label: 'Systemic Energy' },
                    { key: 'joints', label: 'Joint Stiffness / Feel' },
                  ] as const
                ).map(({ key, label }) => (
                  <div key={key} className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-300">{label}</span>
                    <div className="flex gap-1">
                      {READINESS_OPTS.map((opt) => {
                        const active = cur[key] === opt.value;
                        const tone = active
                          ? opt.value === 'great'
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                            : opt.value === 'normal'
                              ? 'border-sky-500 bg-sky-500/20 text-sky-200'
                              : 'border-amber-500 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-[#141923] text-slate-400';
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => updateReadinessField(key, opt.value)}
                            className={`h-7 rounded-lg border px-2.5 text-[11px] font-semibold ${tone}`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}

                <div
                  className={`rounded-xl border p-2.5 text-[11px] ${
                    evalRes.level === 'low'
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-100'
                      : evalRes.level === 'primed'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                        : 'border-slate-700 bg-[#141923] text-slate-300'
                  }`}
                >
                  <div className="font-bold">{evalRes.label}</div>
                  <p className="mt-0.5 opacity-90">{evalRes.recommendation}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {evalRes.recommendStiffMode && !activeSession.stiffToday && (
                      <button
                        type="button"
                        onClick={toggleStiffToday}
                        className="rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                      >
                        Apply +1 RIR Buffer
                      </button>
                    )}
                    {evalRes.recommendRecoveryDay && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSession(buildRecoverySession(activeSession, allExercises));
                          setReadinessOpen(false);
                        }}
                        className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                      >
                        Switch to Recovery Day
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

        {/* Live Session Progress Bar & Metrics */}
        {sessionStats && (
          <div className="mt-3 rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px] tabular-nums">
              <span className="font-semibold text-slate-300">
                {sessionStats.completedSets} / {sessionStats.totalPlannedSets} sets ({progressPct}%)
              </span>
              <div className="flex items-center gap-2 text-slate-400">
                {formattedElapsed && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3 text-sky-400" />
                    {formattedElapsed}
                  </span>
                )}
                <span>
                  {sessionStats.totalVolume.toLocaleString()} {profile.unit}
                </span>
                {(() => {
                  const completedExIds = activeSession.exercises
                    .filter((e) => {
                      const straight = e.sets.filter((s) => !s.isWarmup && !s.isDownSet);
                      return straight.length > 0 && straight.every((s) => s.completed);
                    })
                    .map((e) => e.id);
                  const anyCollapsed = Object.values(collapsedExIds).some(Boolean);
                  if (completedExIds.length === 0 && !anyCollapsed) return null;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (anyCollapsed) {
                          setCollapsedExIds({});
                        } else {
                          const next: Record<string, boolean> = {};
                          completedExIds.forEach((id) => {
                            next[id] = true;
                          });
                          setCollapsedExIds(next);
                        }
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-slate-200 hover:border-emerald-400/40"
                    >
                      {anyCollapsed ? 'Expand All' : 'Fold Done'}
                    </button>
                  );
                })()}
                {sessionStats.completedSets < sessionStats.totalPlannedSets && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextEx = activeSession.exercises.find((e) =>
                        e.sets.some((s) => !s.isWarmup && !s.completed)
                      );
                      if (!nextEx) return;
                      setCollapsedExIds((prev) =>
                        prev[nextEx.id] ? { ...prev, [nextEx.id]: false } : prev
                      );
                      setHighlightedExId(nextEx.id);
                      window.setTimeout(() => {
                        setHighlightedExId((cur) => (cur === nextEx.id ? null : cur));
                      }, 1800);
                      document
                        .getElementById(`ex-card-${nextEx.id}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300"
                  >
                    Next Set ↓
                  </button>
                )}
              </div>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Calendar-Aware Day Selector Tabs */}
        <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
          {weekSessions.map((sess, idx) => {
            const selected = sess.id === activeSession.id;
            const done = sess.status === 'completed';
            const skipped = sess.status === 'skipped';
            const autoMissed = skipped && sess.skipReason === 'auto_missed';
            const todayIso = getLocalIsoDate();
            const isToday = sess.scheduledDate === todayIso && !skipped;
            const dateTag = sess.scheduledDate
              ? formatShortScheduleDate(sess.scheduledDate, todayIso)
              : '';
            return (
              <button
                key={sess.id}
                type="button"
                onClick={() => onSelectSessionId(sess.id)}
                className={`flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  selected
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                    : done
                      ? 'border-emerald-500/25 bg-[#0B0E14] text-emerald-400/80'
                      : autoMissed
                        ? 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                        : skipped
                          ? 'border-slate-700 bg-[#0B0E14] text-slate-400 line-through'
                          : isToday
                            ? 'border-emerald-500/45 bg-[#0B0E14] text-emerald-200'
                            : 'border-slate-800 bg-[#0B0E14] text-slate-300'
                }`}
              >
                {done && <Check className="h-3.5 w-3.5" />}
                {skipped && <SkipForward className="h-3.5 w-3.5" />}
                <span>Day {idx + 1}</span>
                {autoMissed ? (
                  <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-amber-200">
                    Missed
                  </span>
                ) : dateTag ? (
                  <span
                    className={`text-[10px] font-medium ${
                      isToday ? 'text-emerald-300 font-bold' : 'text-slate-400'
                    }`}
                  >
                    · {dateTag}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Today's Target Muscles & Working-Set Pill Strip */}
        {(() => {
          const setsByMuscle = new Map<MuscleGroup, number>();
          for (const ex of activeSession.exercises) {
            setsByMuscle.set(ex.muscle, (setsByMuscle.get(ex.muscle) ?? 0) + ex.numSets);
          }
          const muscleEntries = Array.from(setsByMuscle.entries());
          if (muscleEntries.length === 0) return null;
          return (
            <div className="no-scrollbar mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
              {muscleEntries.map(([m, count]) => (
                <span
                  key={m}
                  className="shrink-0 rounded-full border border-slate-800 bg-[#0B0E14] px-2.5 py-0.5 text-[10px] font-semibold text-slate-300 tabular-nums"
                >
                  {MUSCLE_LABELS[m]} <strong className="text-emerald-300">{count}</strong>
                </span>
              ))}
            </div>
          );
        })()}

        {/* Session Journal Note */}
        <div className="mt-2.5 border-t border-[#1E2635] pt-2">
          {editingSessionNote ? (
            <input
              key={activeSession.id}
              type="text"
              autoFocus
              defaultValue={activeSession.sessionNote ?? ''}
              placeholder="Session journal (energy, sleep, gym setup, joint feel)..."
              onBlur={(e) => {
                onUpdateSession({
                  ...activeSession,
                  sessionNote: e.target.value.trim() || undefined,
                });
                setEditingSessionNote(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  onUpdateSession({
                    ...activeSession,
                    sessionNote: e.currentTarget.value.trim() || undefined,
                  });
                  setEditingSessionNote(false);
                }
              }}
              aria-label="Session journal note"
              className="h-9 w-full rounded-xl border border-emerald-500/60 bg-[#0B0E14] px-3 text-xs text-white focus:outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingSessionNote(true)}
              className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-emerald-300"
            >
              <NotebookPen className="h-3.5 w-3.5 text-emerald-400" />
              {activeSession.sessionNote ? (
                <span className="text-slate-300">Journal: {activeSession.sessionNote}</span>
              ) : (
                <span>+ Add workout journal note</span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Hands-On Coach Command Bar (Live Auto-Skip Alerts, 1-Tap Directives & 10s Game-Plan Check-In) */}
      {(() => {
        const todayIso = getLocalIsoDate();
        const hasWorkoutGapCard = workoutImprovements.some((im) =>
          im.id.startsWith('gap-')
        );
        const dedupedDirectives = hasWorkoutGapCard
          ? handsOnDirectives.filter((d) => !d.id.startsWith('dormant-'))
          : handsOnDirectives;
        const topDirective =
          dedupedDirectives.find((d) => d.priority === 'urgent' || d.priority === 'high') ??
          dedupedDirectives[0] ??
          null;
        const checkedInToday = profile.coachCheckInDate === todayIso;
        const canCheckIn =
          activeSession.status !== 'completed' &&
          activeSession.status !== 'skipped' &&
          !activeSession.isDeload;
        const runCoachAction = (action: CoachExecutableAction) => {
          if (!onExecuteCoachAction) return;
          const resMsg = onExecuteCoachAction(action);
          if (resMsg) setCoachToast(resMsg);
        };
        const warningImprovementsCount = workoutImprovements.filter(
          (im) => im.severity === 'warning'
        ).length;
        const runImprovementAction = (action: WorkoutImprovementAction) => {
          switch (action.type) {
            case 'add_exercise': {
              addExerciseToSession(
                action.exercise,
                action.sets,
                action.reason,
                action.isOneOffBonus ?? false
              );
              setCoachToast(
                action.isOneOffBonus
                  ? `Added ${action.exercise.name} (${action.sets} sets · Today Bonus) — next week stays clean.`
                  : `Added ${action.exercise.name} (${action.sets} sets) to today's workout.`
              );
              break;
            }
            case 'swap_slot': {
              handleSwapExercise(action.sessionExerciseId, action.replacement, action.reason);
              setCoachToast(`Swapped → ${action.replacement.name} (0 extra sets added).`);
              break;
            }
            case 'open_swap_filtered': {
              setSwapTarget({
                sessionExerciseId: action.sessionExerciseId,
                exercise: action.exercise,
                initialQuery: action.filterQuery,
              });
              break;
            }
            case 'reorder_joints': {
              const optimized = optimizeSessionOrderForJoints(
                activeSession.exercises,
                allExercises,
                profile
              );
              if (optimized.changed) {
                onUpdateSession({ ...activeSession, exercises: optimized.exercises });
                setCoachToast(
                  optimized.summary ||
                    'Reordered today’s lifts to warm flagged joints before compounds.'
                );
              }
              break;
            }
            case 'pair_supersets': {
              const paired = autoPairAntagonistSupersets(activeSession, allExercises);
              if (paired.pairsCreated > 0) {
                onUpdateSession(paired.session);
                setCoachToast(
                  `Paired ${paired.pairsCreated} antagonist superset${paired.pairsCreated > 1 ? 's' : ''} — saves ~${paired.pairsCreated * 5} min with 1-tap Undo.`
                );
              }
              break;
            }
            case 'trim_excess_volume': {
              const trimmed = trimExcessSessionVolume(
                activeSession,
                allExercises,
                profile
              );
              if (trimmed.setsTrimmed > 0 || trimmed.removedBonusCount > 0) {
                onUpdateSession(trimmed.session);
                setCoachToast(
                  `Trimmed ${trimmed.setsTrimmed} excess set${trimmed.setsTrimmed === 1 ? '' : 's'} back to your optimal hypertrophy cap (1-tap Undo available).`
                );
              }
              break;
            }
          }
        };
        const displayedCoachToast = coachToast ?? externalCoachToast;

        if (
          !topDirective &&
          !canCheckIn &&
          !displayedCoachToast &&
          workoutImprovements.length === 0
        ) {
          return null;
        }

        return (
          <div className="rounded-3xl border border-emerald-500/35 bg-[#141923] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 whitespace-nowrap">
                  <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Hands-On Coach
                  </span>
                </div>
                {scheduleStatus?.daysSinceLastWorkout !== null &&
                  scheduleStatus !== null &&
                  scheduleStatus.daysSinceLastWorkout > 0 && (
                    <span className="whitespace-nowrap rounded-full border border-slate-700 bg-[#0B0E14] px-2 py-0.5 text-[10px] font-semibold text-slate-300 tabular-nums">
                      {scheduleStatus.daysSinceLastWorkout}d off
                    </span>
                  )}
              </div>
              {canCheckIn && (
                <button
                  type="button"
                  onClick={() => setCoachCheckInOpen((o) => !o)}
                  className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold ${
                    coachCheckInOpen
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : checkedInToday
                        ? 'border-slate-700 bg-[#0B0E14] text-slate-300'
                        : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                  }`}
                >
                  <HeartPulse className="h-3.5 w-3.5 text-emerald-400" />
                  {coachCheckInOpen
                    ? 'Hide Check-In'
                    : checkedInToday
                      ? 'Re-Check In'
                      : '10s Check-In'}
                </button>
              )}
            </div>

            {displayedCoachToast && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-100">
                <span>{displayedCoachToast}</span>
                <button
                  type="button"
                  onClick={() => {
                    setCoachToast(null);
                    onDismissExternalCoachToast?.();
                  }}
                  aria-label="Dismiss coach confirmation"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-emerald-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Guided 10-Second Coach Game-Plan Check-In */}
            {coachCheckInOpen && canCheckIn && (
              <div className="space-y-3 rounded-2xl border border-emerald-500/35 bg-[#0B0E14] p-3 text-xs">
                <div className="text-xs font-bold text-white">
                  Tell Coach how you feel — I&apos;ll tailor today&apos;s entire workout in 1 tap:
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-300">Energy &amp; Recovery</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'primed', label: 'Primed' },
                        { id: 'normal', label: 'Normal' },
                        { id: 'beat_up', label: 'Beat Up' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCheckInFeeling(opt.id)}
                        className={`h-11 rounded-xl border text-xs font-bold ${
                          checkInFeeling === opt.id
                            ? opt.id === 'beat_up'
                              ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                              : 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-slate-700 bg-[#141923] text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-300">Time Available</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'full', label: 'Full Session' },
                        { id: 30, label: '30 Min' },
                        { id: 20, label: '20 Min' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={String(opt.id)}
                        type="button"
                        onClick={() => setCheckInTime(opt.id)}
                        className={`h-11 rounded-xl border text-xs font-bold ${
                          checkInTime === opt.id
                            ? 'border-violet-400 bg-violet-500/20 text-violet-200'
                            : 'border-slate-700 bg-[#141923] text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-300">
                    Any Joint Talking Today?
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCheckInFlare(null)}
                      className={`h-10 rounded-xl border px-3 text-xs font-bold ${
                        checkInFlare === null
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-[#141923] text-slate-300'
                      }`}
                    >
                      All Good
                    </button>
                    {(['shoulder', 'knee', 'lower_back', 'elbow'] as JointRegion[]).map((j) => (
                      <button
                        key={j}
                        type="button"
                        onClick={() => setCheckInFlare((cur) => (cur === j ? null : j))}
                        className={`h-10 rounded-xl border px-3 text-xs font-bold ${
                          checkInFlare === j
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-slate-700 bg-[#141923] text-slate-300'
                        }`}
                      >
                        {JOINT_LABELS[j]}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const res = applyCoachDailyCheckInPlan({
                      session: activeSession,
                      feeling: checkInFeeling,
                      timeBudget: checkInTime,
                      flareJoint: checkInFlare,
                      allExercises,
                      profile,
                      painHistory,
                      allMesocycles,
                    });
                    onUpdateSession(res.session);
                    onUpdateProfile({ ...profile, coachCheckInDate: todayIso });
                    setCoachToast(res.summary);
                    setCoachCheckInOpen(false);
                  }}
                  className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-bold text-slate-950 active:scale-[0.99]"
                >
                  <Sparkles className="h-4 w-4" />
                  Apply Coach Game Plan
                </button>
              </div>
            )}

            {/* Top Active Hands-On Directive */}
            {topDirective && (
              <div
                className={`rounded-2xl border p-3 text-xs space-y-2.5 ${
                  topDirective.priority === 'urgent'
                    ? 'border-amber-500/45 bg-amber-500/10'
                    : topDirective.priority === 'high'
                      ? 'border-sky-500/40 bg-sky-500/10'
                      : 'border-slate-700 bg-[#0B0E14]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-white">{topDirective.title}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      topDirective.priority === 'urgent'
                        ? 'bg-amber-500/25 text-amber-200'
                        : topDirective.priority === 'high'
                          ? 'bg-sky-500/20 text-sky-200'
                          : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {topDirective.badge}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-200">{topDirective.message}</p>
                <div className="flex flex-wrap gap-2">
                  {topDirective.primaryButton && (
                    <button
                      type="button"
                      onClick={() => runCoachAction(topDirective.primaryButton!.action)}
                      className="flex h-11 flex-1 min-w-[140px] items-center justify-center rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 active:scale-[0.99]"
                    >
                      {topDirective.primaryButton.label}
                    </button>
                  )}
                  {topDirective.secondaryButton && (
                    <button
                      type="button"
                      onClick={() => runCoachAction(topDirective.secondaryButton!.action)}
                      className="flex h-11 items-center justify-center rounded-xl border border-slate-600 bg-[#0B0E14] px-3 text-xs font-bold text-slate-100"
                    >
                      {topDirective.secondaryButton.label}
                    </button>
                  )}
                  {topDirective.tertiaryButton && (
                    <button
                      type="button"
                      onClick={() => runCoachAction(topDirective.tertiaryButton!.action)}
                      className="flex h-11 items-center justify-center rounded-xl border border-slate-700 bg-transparent px-3 text-xs font-semibold text-slate-300"
                    >
                      {topDirective.tertiaryButton.label}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Live Workout-Page Coverage Warnings & Interactive Improvement Suggestions */}
            {workoutImprovements.length > 0 && (
              <div
                className={`rounded-2xl border p-3 space-y-2.5 ${
                  warningImprovementsCount > 0
                    ? 'border-amber-500/45 bg-amber-500/8'
                    : 'border-slate-700 bg-[#0B0E14]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setImprovementsOpen((o) => !o)}
                  className="flex min-h-[40px] w-full items-center justify-between gap-2 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {warningImprovementsCount > 0 ? (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                    ) : (
                      <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-white">
                        {warningImprovementsCount > 0
                          ? `${warningImprovementsCount} Coverage / Safety Alert${warningImprovementsCount > 1 ? 's' : ''} Today`
                          : `${workoutImprovements.length} Workout Improvement${workoutImprovements.length > 1 ? 's' : ''} Available`}
                      </div>
                      {!improvementsOpen && (
                        <div className="truncate text-[11px] text-slate-300">
                          {workoutImprovements[0].title}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                        warningImprovementsCount > 0
                          ? 'bg-amber-500/25 text-amber-200'
                          : 'bg-emerald-500/18 text-emerald-300'
                      }`}
                    >
                      {workoutImprovements.length}
                    </span>
                    {improvementsOpen ? (
                      <ChevronUp className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {improvementsOpen && (
                  <div className="space-y-2 border-t border-white/[0.08] pt-2.5">
                    {workoutImprovements.map((imp) => (
                      <div
                        key={imp.id}
                        className={`rounded-xl border p-2.5 text-xs space-y-2 ${
                          imp.severity === 'warning'
                            ? 'border-amber-500/40 bg-[#0B0E14]'
                            : 'border-slate-800 bg-[#141923]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-bold text-white">{imp.title}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              imp.severity === 'warning'
                                ? 'bg-amber-500/20 text-amber-200'
                                : 'bg-emerald-500/18 text-emerald-300'
                            }`}
                          >
                            {imp.badge}
                          </span>
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-slate-300">
                          {imp.detail}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => runImprovementAction(imp.primaryAction.action)}
                            className="flex h-10 flex-1 min-w-[140px] items-center justify-center rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950"
                          >
                            {imp.primaryAction.label}
                          </button>
                          {imp.secondaryAction && (
                            <button
                              type="button"
                              onClick={() => runImprovementAction(imp.secondaryAction!.action)}
                              className="flex h-10 items-center justify-center rounded-xl border border-slate-600 bg-[#141923] px-3 text-xs font-bold text-slate-100"
                            >
                              {imp.secondaryAction.label}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Week Completed Banner */}
      {allWeekCompleted && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/12 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold text-emerald-300">
                Week {meso.currentWeek} Complete!
              </div>
              <p className="mt-0.5 text-xs text-slate-200">
                {meso.currentWeek < meso.totalWeeks
                  ? 'Ready to compute Week ' +
                    (meso.currentWeek + 1) +
                    ' prescriptions from your logs & feedback.'
                  : 'Final deload complete! Open Mesocycle tab to launch your next seeded block.'}
              </p>
            </div>
            {meso.currentWeek < meso.totalWeeks && (
              <button
                type="button"
                onClick={() => onAdvanceWeek(false)}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950"
              >
                Next Week
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Science Coach Briefing */}
      {briefing && (
        <div className="rounded-2xl border border-[#1E2635] bg-[#141923]">
          <button
            type="button"
            onClick={() => setBriefingOpen((o) => !o)}
            className="flex w-full items-center justify-between px-4 py-3 text-left"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Science Coach Briefing
                </div>
                <div className="text-xs text-slate-200">{briefing.headline}</div>
              </div>
            </div>
            {briefingOpen ? (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            )}
          </button>

          {briefingOpen &&
            (briefing.items.length > 0 ||
              briefing.deloadPrompt ||
              reorderHint.recommended ||
              spacingAlerts.length > 0 ||
              relevantPrehabProtocols.length > 0) && (
              <div className="space-y-2 border-t border-[#1E2635] px-4 py-3">
                {spacingAlerts.length > 0 && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/12 p-3 text-xs text-amber-100">
                    <div className="flex items-center gap-1.5 font-bold text-amber-300">
                      <Clock className="h-4 w-4" />
                      Recovery Spacing Check (48–72h)
                    </div>
                    <ul className="mt-1 space-y-1 text-slate-200">
                      {spacingAlerts.map((al) => (
                        <li key={al.muscle}>
                          <strong>{MUSCLE_LABELS[al.muscle]}:</strong> {al.message}
                        </li>
                      ))}
                    </ul>
                    {!activeSession.stiffToday && (
                      <button
                        type="button"
                        onClick={toggleStiffToday}
                        className="mt-2 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
                      >
                        Enable Stiff Today (+1 RIR Buffer)
                      </button>
                    )}
                  </div>
                )}

                {relevantPrehabProtocols.length > 0 && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setPrehabOpen((o) => !o)}
                      className="flex w-full items-center justify-between text-left"
                    >
                      <div className="flex items-center gap-1.5 font-bold text-emerald-300">
                        <ShieldCheck className="h-4 w-4" />
                        Pre-Session Joint Pre-Hab (2–3 min)
                      </div>
                      <span className="text-[11px] text-emerald-200/80">
                        {prehabOpen ? 'Hide' : 'Show'}
                      </span>
                    </button>

                    {prehabOpen && (
                      <div className="mt-2 space-y-2.5">
                        {relevantPrehabProtocols.map((proto) => (
                          <div
                            key={proto.joint}
                            className="rounded-lg border border-slate-800 bg-[#0B0E14] p-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-white">
                                {JOINT_LABELS[proto.joint]}: {proto.title}
                              </span>
                              <span className="shrink-0 text-[10px] font-semibold text-emerald-300">
                                ~{proto.durationMin}m
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-400">{proto.summary}</p>
                            <div className="mt-2 space-y-1.5">
                              {proto.drills.map((drill, dIdx) => {
                                const key = `${proto.joint}-${dIdx}`;
                                const done = Boolean(checkedPrehab[key]);
                                const secMatch = drill.prescription.match(
                                  /(\d+)\s*s\b(?!\s*(?:eccentric|lowering|negative))/i
                                );
                                const timerSec = secMatch ? Number(secMatch[1]) : 0;
                                return (
                                  <div
                                    key={key}
                                    className={`flex w-full items-start justify-between gap-2 rounded-lg border px-2 py-1.5 text-left transition ${
                                      done
                                        ? 'border-emerald-500/40 bg-emerald-500/10'
                                        : 'border-slate-800 bg-[#141923]'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCheckedPrehab((prev) => ({
                                          ...prev,
                                          [key]: !prev[key],
                                        }))
                                      }
                                      className="flex min-w-0 flex-1 items-start gap-2 text-left"
                                    >
                                      <span
                                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                          done
                                            ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                                            : 'border-slate-600 bg-[#0B0E14]'
                                        }`}
                                      >
                                        {done && <Check className="h-3 w-3" />}
                                      </span>
                                      <div className="min-w-0">
                                        <div
                                          className={`text-[11px] font-semibold ${
                                            done ? 'text-slate-400 line-through' : 'text-slate-200'
                                          }`}
                                        >
                                          {drill.name} —{' '}
                                          <span className="text-emerald-300">
                                            {drill.prescription}
                                          </span>
                                        </div>
                                        <div className="text-[10px] text-slate-400">
                                          {drill.mechanism}
                                        </div>
                                      </div>
                                    </button>
                                    {timerSec >= 10 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onStartRestTimer(timerSec, `Pre-Hab: ${drill.name}`)
                                        }
                                        className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/15 px-2 py-1 text-[10px] font-bold text-sky-200 hover:bg-sky-500/25 tabular-nums"
                                      >
                                        <Timer className="h-3 w-3 text-sky-300" />
                                        {timerSec}s
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {reorderHint.recommended && (
                  <div className="rounded-xl border border-sky-500/35 bg-sky-500/12 p-3 text-xs text-sky-100">
                    <div className="flex items-center gap-1.5 font-bold text-sky-300">
                      <ShieldCheck className="h-4 w-4" />
                      Joint-Warming Order Available
                    </div>
                    <p className="mt-1 text-slate-300">{reorderHint.summary}</p>
                    <button
                      type="button"
                      onClick={applyJointWarmingOrder}
                      className="mt-2 rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
                    >
                      Pre-Warm Order (Move Isolation/Curl First)
                    </button>
                  </div>
                )}

                {briefing.deloadPrompt && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/12 p-3 text-xs text-amber-200">
                    <div className="font-bold">Fatigue / Joint Check</div>
                    <p className="mt-1">{briefing.deloadPrompt.reason}</p>
                    <div className="mt-2 flex gap-2">
                      {briefing.deloadPrompt.type === 'recovery_session' ? (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSession(buildRecoverySession(activeSession, allExercises))
                          }
                          className="rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
                        >
                          Switch to Recovery Session
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAdvanceWeek(true)}
                          className="rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
                        >
                          Trigger Early Deload Week
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {briefing.items.map((item) => {
                  const slot = activeSession.exercises.find(
                    (e) => e.exerciseId === item.exerciseId
                  );
                  return (
                    <div
                      key={item.exerciseId}
                      className="rounded-xl border border-slate-800 bg-[#0B0E14] p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">{item.headline}</span>
                        <SafetyBadge level={item.level} />
                      </div>
                      <p className="mt-1 text-slate-400">{item.detail}</p>
                      {item.topSwap && slot && (
                        <button
                          type="button"
                          onClick={() =>
                            handleSwapExercise(
                              slot.id,
                              item.topSwap!.exercise,
                              item.topSwap!.rationale
                            )
                          }
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300"
                        >
                          <ArrowRightLeft className="h-3 w-3" />
                          Swap → {item.topSwap.exercise.name} ({item.topSwap.rationale})
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
        </div>
      )}

      {/* Exercise Cards */}
      <div className="space-y-4">
        {activeSession.exercises.map((ex, exIndex) => {
          const def = byId.get(ex.exerciseId);
          if (!def) return null;

          const safety = assessExerciseSafety(def, profile, painHistory);
          const prs = getExercisePRs(def.id, allMesocycles, activeSession.id);
          const savedSetupNote = exerciseNotes[def.id] ?? ex.setupNotes ?? '';
          const warmups = ex.sets.filter((s) => s.isWarmup);
          const workingSets = ex.sets.filter((s) => !s.isWarmup);
          const workingStraightSets = workingSets.filter((s) => !s.isDownSet);
          const completedStraightCount = workingStraightSets.filter((s) => s.completed).length;
          const allWorkingDone =
            workingStraightSets.length > 0 &&
            completedStraightCount === workingStraightSets.length;
          const isCollapsed = Boolean(collapsedExIds[ex.id]);
          const topDoneSet = workingSets
            .filter((s) => s.completed && s.reps !== null)
            .reduce<SetLog | null>((best, cur) => {
              if (!best) return cur;
              const curW = cur.weight ?? 0;
              const bestW = best.weight ?? 0;
              if (curW > 0 || bestW > 0) {
                return calculateE1RM(curW, cur.reps ?? 0) >
                  calculateE1RM(bestW, best.reps ?? 0)
                  ? cur
                  : best;
              }
              return (cur.reps ?? 0) > (best.reps ?? 0) ? cur : best;
            }, null);
          const intraHint = evaluateIntraSessionSet(
            ex,
            workingSets,
            allMesocycles,
            activeSession.id,
            profile.unit
          );
          const showWarmups = expandedWarmups[ex.id] ?? false;

          const maxPainSet = workingSets.reduce<SetLog | null>(
            (best, cur) => (!best || cur.painScore > best.painScore ? cur : best),
            null
          );
          const maxPain = maxPainSet?.painScore ?? 0;

          const lastCompletedSet = [...workingSets].reverse().find((s) => s.completed);
          const downSetHint = lastCompletedSet
            ? evaluateAutoDownSet(lastCompletedSet, ex, profile)
            : null;
          const alreadyHasDownSet = workingSets.some((s) => s.isDownSet && !s.completed);

          const isLastOfMuscle = lastIndexByMuscle.get(ex.muscle) === exIndex;
          const existingFeedback = activeSession.feedback[ex.muscle];

          const prevEx = exIndex > 0 ? activeSession.exercises[exIndex - 1] : undefined;
          const nextEx =
            exIndex < activeSession.exercises.length - 1
              ? activeSession.exercises[exIndex + 1]
              : undefined;
          const isSupersetFirst =
            Boolean(ex.supersetGroup) && nextEx?.supersetGroup === ex.supersetGroup;
          const isSupersetSecond =
            Boolean(ex.supersetGroup) && prevEx?.supersetGroup === ex.supersetGroup;
          const nextDef = nextEx ? byId.get(nextEx.exerciseId) : undefined;
          const supersetCheck =
            isSupersetFirst && nextDef
              ? areExercisesAntagonistSafe(def, nextDef)
              : null;

          return (
            <div key={ex.id} className="space-y-2.5">
              <div
                id={`ex-card-${ex.id}`}
                className={`rounded-3xl border bg-[#141923] p-4 transition-all ${
                  highlightedExId === ex.id
                    ? 'ring-2 ring-emerald-400 border-emerald-400/70'
                    : ex.supersetGroup
                    ? 'border-violet-500/40 border-l-4 border-l-violet-400'
                    : 'border-[#1E2635]'
                }`}
              >
                {/* Exercise Header — Full-Width Title + Crisp Action Row */}
                <div className="space-y-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ex.supersetGroup && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/30 bg-violet-500/12 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                          <Link2 className="h-2.5 w-2.5" />
                          Superset {ex.supersetGroup}
                          {isSupersetFirst ? '1' : isSupersetSecond ? '2' : ''}
                        </span>
                      )}
                      <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-emerald-400">
                        {MUSCLE_LABELS[ex.muscle]}
                      </span>
                      <span className="text-[10px] text-slate-600">•</span>
                      <span className="text-[11px] text-slate-400">
                        {EQUIPMENT_LABELS[def.equipment]}
                      </span>
                      {def.unilateral && (
                        <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                          L/R
                        </span>
                      )}
                      {ex.isOneOffBonus && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                          Today Bonus
                        </span>
                      )}
                    </div>
                    {ex.isOneOffBonus && (
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                        <span>One-off add — won&apos;t carry into next week.</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateExercise(ex.id, (cur) => ({
                              ...cur,
                              isOneOffBonus: undefined,
                            }))
                          }
                          className="font-bold text-emerald-300 underline decoration-emerald-500/50"
                        >
                          Keep Weekly
                        </button>
                      </div>
                    )}
                    <h2 className="mt-1 text-[16px] font-bold leading-snug tracking-[-0.015em] text-white">
                      {def.name}
                    </h2>
                  </div>

                  {/* Clean 3-Button Exercise Action Row (44px targets) */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setSwapTarget({
                            sessionExerciseId: ex.id,
                            exercise: def,
                            painJoint: safety.affectedJoints[0] ?? maxPainSet?.painJoint,
                          })
                        }
                        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 text-xs font-bold text-slate-200 hover:border-emerald-400/45 active:scale-95"
                      >
                        <ArrowRightLeft className="h-4 w-4 text-emerald-400" />
                        Swap
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isCollapsed) {
                            setCollapsedExIds((prev) => ({ ...prev, [ex.id]: false }));
                            setOpenExToolsId(ex.id);
                          } else {
                            setOpenExToolsId((cur) => (cur === ex.id ? null : ex.id));
                          }
                        }}
                        aria-label={`More tools for ${def.name}`}
                        className={`flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition ${
                          openExToolsId === ex.id
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-white/[0.12] bg-[#0B0E14] text-slate-200 hover:border-sky-400/45'
                        }`}
                      >
                        <MoreHorizontal className="h-4 w-4 text-sky-400" />
                        Tools
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedExIds((prev) => ({
                          ...prev,
                          [ex.id]: !prev[ex.id],
                        }))
                      }
                      aria-label={isCollapsed ? `Expand ${def.name}` : `Collapse ${def.name}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.12] bg-[#0B0E14] text-slate-200 hover:border-emerald-400/40"
                    >
                      {isCollapsed ? (
                        <ChevronDown className="h-5 w-5" />
                      ) : (
                        <ChevronUp className="h-5 w-5" />
                      )}
                    </button>
                  </div>

                  {/* Expandable Exercise Tools Drawer (44px buttons) */}
                  {openExToolsId === ex.id && !isCollapsed && (
                    <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/[0.08] bg-[#0B0E14] p-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setVelocityTarget({ sessionExerciseId: ex.id, exercise: def });
                          setOpenExToolsId(null);
                        }}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/12 px-2 text-xs font-bold text-sky-200"
                      >
                        <Gauge className="h-4 w-4 text-sky-400" />
                        Velocity RIR
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFormCheckExercise(def);
                          setOpenExToolsId(null);
                        }}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-violet-500/35 bg-violet-500/12 px-2 text-xs font-bold text-violet-200"
                      >
                        <Video className="h-4 w-4 text-violet-400" />
                        Form Check
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPacerExId((cur) => (cur === ex.id ? null : ex.id));
                          setOpenExToolsId(null);
                        }}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-2 text-xs font-bold text-amber-200"
                      >
                        <Activity className="h-4 w-4 text-amber-400" />
                        Tempo Pacer
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsForExId((prev) => (prev === ex.id ? null : ex.id));
                          setOpenExToolsId(null);
                        }}
                        aria-label={`Progression settings for ${def.name}`}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-2 text-xs font-semibold text-slate-200"
                      >
                        <Settings2 className="h-4 w-4 text-emerald-400" />
                        Settings
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setGuideExercise(def);
                          setOpenExToolsId(null);
                        }}
                        aria-label={`Guide for ${def.name}`}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-2 text-xs font-semibold text-slate-200"
                      >
                        <BookOpen className="h-4 w-4 text-emerald-400" />
                        Form Guide
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryExercise(def);
                          setOpenExToolsId(null);
                        }}
                        aria-label={`History for ${def.name}`}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-2 text-xs font-semibold text-slate-200"
                      >
                        <History className="h-4 w-4 text-sky-400" />
                        History
                      </button>
                      <button
                        type="button"
                        disabled={exIndex === 0}
                        onClick={() => moveExercise(exIndex, -1)}
                        aria-label={`Move ${def.name} up`}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-2 text-xs font-semibold text-slate-200 disabled:opacity-35"
                      >
                        <ArrowUp className="h-4 w-4" />
                        Move Up
                      </button>
                      <button
                        type="button"
                        disabled={exIndex === activeSession.exercises.length - 1}
                        onClick={() => moveExercise(exIndex, 1)}
                        aria-label={`Move ${def.name} down`}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#141923] px-2 text-xs font-semibold text-slate-200 disabled:opacity-35"
                      >
                        <ArrowDown className="h-4 w-4" />
                        Move Down
                      </button>
                    </div>
                  )}
                </div>

                {isCollapsed ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedExIds((prev) => ({ ...prev, [ex.id]: false }))
                    }
                    className={`mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs tabular-nums ${
                      allWorkingDone
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                        : 'border-slate-800 bg-[#0B0E14] text-slate-300'
                    }`}
                  >
                    <span className="truncate font-semibold">
                      {allWorkingDone ? '✓ ' : ''}
                      {completedStraightCount}/{workingStraightSets.length} sets
                      {topDoneSet
                        ? (topDoneSet.weight ?? 0) > 0
                          ? ` • Top ${topDoneSet.weight} ${profile.unit} × ${topDoneSet.reps ?? 0}`
                          : ` • Top ${topDoneSet.reps ?? 0} reps`
                        : ' logged'}
                    </span>
                    <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Expand
                    </span>
                  </button>
                ) : (
                  <>
                {/* Badges */}
                {(() => {
                  const bio = classifyExerciseBiomechanics(def);
                  const anthroFit = assessAnthropometryFit(def, profile.anthropometry);
                  const bioTone =
                    bio.profile === 'lengthened'
                      ? 'border-violet-400/20 bg-violet-500/10 text-violet-200'
                      : bio.profile === 'shortened'
                        ? 'border-amber-400/20 bg-amber-500/10 text-amber-200'
                        : 'border-white/[0.08] bg-white/[0.04] text-slate-300';
                  return (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <SfrBadge score={def.sfrScore} />
                      <SafetyBadge level={safety.level} />
                      {anthroFit.badgeLabel && (
                        <span
                          className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-[0.015em] ${
                            anthroFit.tier === 'elite'
                              ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                              : 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                          }`}
                          title={anthroFit.momentArmNote}
                        >
                          {anthroFit.badgeLabel}
                        </span>
                      )}
                      <span
                        className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-[0.015em] ${bioTone}`}
                        title={bio.scienceCue}
                      >
                        {bio.regionTag}
                      </span>
                      <span className="rounded-full border border-white/[0.08] bg-[#0B0E14] px-2 py-0.5 text-[10px] font-semibold text-slate-300 tabular-nums">
                        {ex.targetMinReps}–{ex.targetMaxReps} reps
                      </span>
                      <span className="rounded-full border border-white/[0.07] bg-[#0B0E14] px-2 py-0.5 text-[10px] font-medium text-slate-400">
                        {PROGRESSION_META[ex.progressionType].label} • ±
                        {def.equipment === 'dumbbell'
                          ? getEffectiveExerciseIncrement(def, profile)
                          : ex.increment}{' '}
                        {profile.unit}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setWhyTargetExId((cur) => (cur === ex.id ? null : ex.id))
                        }
                        className={`inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold ${
                          whyTargetExId === ex.id
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-sky-500/35 bg-sky-500/12 text-sky-200'
                        }`}
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        Why this target?
                      </button>
                    </div>
                  );
                })()}

                {/* "Why This Target?" Transparent Coaching Breakdown */}
                {whyTargetExId === ex.id && (() => {
                  const exp = explainExerciseTarget(
                    ex,
                    def,
                    activeSession,
                    meso,
                    profile,
                    painHistory,
                    allMesocycles
                  );
                  return (
                    <div className="mt-2 rounded-2xl border border-sky-500/35 bg-[#0B0E14] p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sky-200">{exp.headline}</span>
                        <button
                          type="button"
                          onClick={() => setWhyTargetExId(null)}
                          aria-label="Close target explanation"
                          className="text-slate-400 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {exp.reasons.map((r) => (
                        <p key={r.category} className="text-[11px] leading-relaxed text-slate-300">
                          <strong className="text-white">{r.category}:</strong> {r.detail}
                        </p>
                      ))}
                    </div>
                  );
                })()}

                {/* Inline Exercise Progression Settings Drawer */}
                {settingsForExId === ex.id && (
                  <div className="mt-2.5 space-y-2.5 rounded-2xl border border-emerald-500/35 bg-[#0B0E14] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-300">
                        Progression & Rep Settings
                      </span>
                      <button
                        type="button"
                        onClick={() => setSettingsForExId(null)}
                        aria-label="Close exercise settings"
                        className="text-slate-400 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div>
                      <div className="mb-1 text-[11px] text-slate-400">Progression Model</div>
                      <div className="grid grid-cols-4 gap-1">
                        {(['double', 'weight', 'rep', 'none'] as ProgressionType[]).map(
                          (pt) => (
                            <button
                              key={pt}
                              type="button"
                              onClick={() =>
                                updateExercise(ex.id, (cur) => ({
                                  ...cur,
                                  progressionType: pt,
                                }))
                              }
                              className={`h-8 rounded-lg border text-[11px] font-semibold ${
                                ex.progressionType === pt
                                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                                  : 'border-slate-700 bg-[#141923] text-slate-300'
                              }`}
                            >
                              {PROGRESSION_META[pt].label}
                            </button>
                          )
                        )}
                      </div>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {PROGRESSION_META[ex.progressionType].hint}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Min Reps
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={4}
                          max={25}
                          value={ex.targetMinReps}
                          onChange={(e) => {
                            if (e.target.value === '') return;
                            const parsed = Number(e.target.value);
                            if (!Number.isFinite(parsed)) return;
                            const val = Math.max(4, Math.min(25, Math.round(parsed)));
                            const nextMax = Math.max(val, ex.targetMaxReps);
                            updateExercise(ex.id, (cur) => ({
                              ...cur,
                              targetMinReps: val,
                              targetMaxReps: nextMax,
                              sets: cur.sets.map((s) =>
                                s.completed || s.isWarmup
                                  ? s
                                  : { ...s, targetRepsMin: val, targetRepsMax: nextMax }
                              ),
                            }));
                          }}
                          aria-label="Minimum target reps"
                          className="h-8 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-center text-xs font-bold text-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-400">
                          Max Reps
                        </label>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={ex.targetMinReps}
                          max={35}
                          value={ex.targetMaxReps}
                          onChange={(e) => {
                            if (e.target.value === '') return;
                            const parsed = Number(e.target.value);
                            if (!Number.isFinite(parsed)) return;
                            const val = Math.max(
                              ex.targetMinReps,
                              Math.min(35, Math.round(parsed))
                            );
                            updateExercise(ex.id, (cur) => ({
                              ...cur,
                              targetMaxReps: val,
                              sets: cur.sets.map((s) =>
                                s.completed || s.isWarmup ? s : { ...s, targetRepsMax: val }
                              ),
                            }));
                          }}
                          aria-label="Maximum target reps"
                          className="h-8 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-center text-xs font-bold text-white tabular-nums"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 text-[11px] text-slate-400">
                        Load Increment ({profile.unit})
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(profile.unit === 'lb'
                          ? [1, 2.5, 5, 10, 12.5]
                          : [0.5, 1, 1.25, 2.5, 5]
                        ).map((inc) => (
                          <button
                            key={inc}
                            type="button"
                            onClick={() =>
                              updateExercise(ex.id, (cur) => ({
                                ...cur,
                                increment: inc,
                              }))
                            }
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold tabular-nums ${
                              ex.increment === inc
                                ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                                : 'border-slate-700 bg-[#141923] text-slate-300'
                            }`}
                          >
                            ±{inc}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Last Session & All-Time PR strip */}
                {prs.lastSession && (
                  <button
                    type="button"
                    onClick={() => setHistoryExercise(def)}
                    className="mt-2 flex w-full flex-wrap items-center justify-between gap-1 rounded-xl border border-slate-800 bg-[#0B0E14] px-3 py-1.5 text-left text-[11px] tabular-nums"
                  >
                    <span className="text-slate-300">
                      <span className="font-semibold text-slate-400">Last:</span>{' '}
                      {prs.lastSession.topWeight} {profile.unit} × {prs.lastSession.topReps}
                      {prs.lastSession.topRir !== null ? ` @ ${prs.lastSession.topRir} RIR` : ''}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                      <Trophy className="h-3 w-3" />
                      PR e1RM {prs.bestE1RM} {profile.unit}
                    </span>
                  </button>
                )}

                {/* Live Beat-Last-Week PR Target */}
                {intraHint.prTargetText &&
                  !activeSession.isDeload &&
                  !activeSession.isRecoverySession && (
                    <div className="mt-1.5 flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 tabular-nums">
                      <Sparkles className="h-3 w-3 shrink-0" />
                      <span>{intraHint.prTargetText}</span>
                    </div>
                  )}

                {/* Machine Setup / Pin Note */}
                <div className="mt-2">
                  {editingNoteForId === ex.id ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          key={`${ex.id}-${def.id}`}
                          type="text"
                          autoFocus
                          value={setupNoteDraft}
                          onChange={(e) => setSetupNoteDraft(e.target.value)}
                          placeholder="Seat pin, pad position, handle..."
                          onBlur={() => {
                            onUpdateExerciseNote(def.id, setupNoteDraft);
                            setEditingNoteForId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              onUpdateExerciseNote(def.id, setupNoteDraft);
                              setEditingNoteForId(null);
                            }
                          }}
                          className="h-9 flex-1 rounded-xl border border-emerald-500/60 bg-[#0B0E14] px-2.5 text-xs text-white focus:outline-none"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {['Seat #', 'Pad #', 'Pin #', 'Grip:', 'Bench 30°'].map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSetupNoteDraft((prev) => {
                                const trimmed = prev.trim();
                                return trimmed ? `${trimmed}, ${tag} ` : `${tag} `;
                              });
                            }}
                            className="rounded-lg border border-slate-700 bg-[#0B0E14] px-2 py-0.5 text-[10px] font-semibold text-slate-300"
                          >
                            + {tag}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSetupNoteDraft(savedSetupNote);
                        setEditingNoteForId(ex.id);
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-emerald-300"
                    >
                      <StickyNote className="h-3 w-3 text-emerald-400" />
                      {savedSetupNote ? (
                        <span className="text-slate-300">Setup: {savedSetupNote}</span>
                      ) : (
                        <span>+ Add machine setup / seat pin note</span>
                      )}
                    </button>
                  )}
                </div>

                <p className="mt-2 text-xs text-slate-300">
                  <span className="font-semibold text-white">Tempo:</span>{' '}
                  {ex.eccentricOverride ?? def.eccentricCue}
                </p>

                {pacerExId === ex.id && (
                  <TempoPacer
                    soundEnabled={soundEnabled}
                    onClose={() => setPacerExId(null)}
                  />
                )}

                {safety.romGuidance && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    <span className="font-semibold text-slate-300">ROM:</span>{' '}
                    {safety.romGuidance}
                  </p>
                )}

                {safety.finisherTip && (
                  <p className="mt-1 text-[11px] text-emerald-300/90">
                    {safety.finisherTip}
                  </p>
                )}

                {def.unilateral && (
                  <p className="mt-1 text-[11px] text-sky-300/90">
                    <span className="font-semibold text-sky-200">Unilateral:</span> Start with
                    your weaker or rehabbing limb first and match those reps on the stronger side.
                  </p>
                )}

                {ex.coachNote && (
                  <div className="mt-2 rounded-xl border border-slate-800 bg-[#0B0E14] px-3 py-2 text-xs text-slate-300">
                    {ex.coachNote}
                  </div>
                )}

                {/* Warmup Toggle */}
                <div className="mt-3 flex items-center justify-between">
                  {warmups.length > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedWarmups((prev) => ({
                          ...prev,
                          [ex.id]: !showWarmups,
                        }))
                      }
                      className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200"
                    >
                      <Flame className="h-3.5 w-3.5 text-amber-400" />
                      {showWarmups ? 'Hide' : 'Show'} {warmups.length} Ramp-Up Warm-Up Sets
                    </button>
                  ) : (
                    profile.includeWarmups &&
                    (workingSets[0]?.weight ?? workingSets[0]?.targetWeight ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => generateWarmupsFromFirstSet(ex, def)}
                        className="flex items-center gap-1.5 text-xs font-medium text-emerald-400"
                      >
                        <Flame className="h-3.5 w-3.5" />
                        Generate Tendon Warm-Up Sets
                      </button>
                    )
                  )}
                </div>

                {showWarmups && warmups.length > 0 && (
                  <div className="mt-2 space-y-1.5 rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
                    {warmups.map((wu) => (
                      <div
                        key={wu.id}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-medium text-amber-300">
                          Warm-Up {wu.setNumber}
                        </span>
                        <span className="text-slate-300 tabular-nums">
                          {wu.targetWeight} {profile.unit} × {wu.targetRepsMin} reps
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleSetComplete(ex, wu, def)}
                          className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                            wu.completed
                              ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                              : 'border-slate-700 bg-slate-900 text-slate-400'
                          }`}
                          aria-label={`Complete warmup ${wu.setNumber}`}
                        >
                          <Check className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Working Sets Table */}
                {(() => {
                  const prevWorkingSets = getPreviousSessionWorkingSets(
                    def.id,
                    allMesocycles,
                    activeSession.id
                  );
                  const unilateralGap = def.unilateral
                    ? analyzeUnilateralStrengthGap(workingSets)
                    : null;
                  return (
                <div className="mt-3 space-y-2">
                  <div className="grid grid-cols-[34px_1fr_62px_52px_44px_44px] items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    <span>Set</span>
                    <span>
                      {profile.unit}
                      {def.equipment === 'dumbbell' ? ' / DB' : ''}
                    </span>
                    <span>Reps</span>
                    <span>{profile.effortDisplay === 'rpe' ? 'RPE' : 'RIR'}</span>
                    <span>Pain</span>
                    <span className="text-center">Done</span>
                  </div>

                  {workingSets.map((set, idx) => {
                    const painTone =
                      set.painScore >= 5
                        ? 'border-rose-500/60 bg-rose-500/20 text-rose-300'
                        : set.painScore >= 3
                          ? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
                          : 'border-slate-700 bg-[#0B0E14] text-slate-400';

                    const curWeightVal =
                      set.weight ?? (set.targetWeight > 0 ? set.targetWeight : 0);
                    const ghostSet =
                      prevWorkingSets[idx] ??
                      prevWorkingSets[prevWorkingSets.length - 1] ??
                      null;
                    const isSplitLR =
                      def.unilateral &&
                      (Boolean(splitRepSetIds[set.id]) ||
                        (set.leftReps !== undefined && set.leftReps !== null) ||
                        (set.rightReps !== undefined && set.rightReps !== null));

                    const stepInc =
                      def.equipment === 'dumbbell'
                        ? getEffectiveExerciseIncrement(def, profile)
                        : ex.increment;
                    const eqRepHint =
                      !set.completed &&
                      !activeSession.isDeload &&
                      set.targetWeight > 0 &&
                      set.weight !== null &&
                      set.weight > 0
                        ? computeEquivalentRepRange(
                            set.targetWeight,
                            set.weight,
                            set.targetRepsMin,
                            set.targetRepsMax
                          )
                        : null;
                    const inlinePlateLabel = (() => {
                      if (
                        curWeightVal <= 0 ||
                        (def.equipment !== 'barbell' &&
                          def.equipment !== 'smith' &&
                          def.equipment !== 'machine')
                      ) {
                        return null;
                      }
                      const barWt =
                        def.equipment === 'machine'
                          ? 0
                          : def.equipment === 'smith'
                            ? profile.unit === 'lb'
                              ? 25
                              : 15
                            : profile.unit === 'lb'
                              ? 45
                              : 20;
                      const avail =
                        profile.unit === 'lb'
                          ? profile.availablePlatesLb
                          : profile.availablePlatesKg;
                      const calc = calculatePlatesPerSide(
                        curWeightVal,
                        profile.unit,
                        barWt,
                        avail
                      );
                      if (calc.perSide.length === 0) return 'Plates';
                      const compact =
                        calc.perSide.length <= 3
                          ? `${calc.perSide.join('+')}/s`
                          : `${calc.perSide.slice(0, 2).join('+')}+…/s`;
                      return compact;
                    })();
                    return (
                      <div
                        key={set.id}
                        className={`rounded-2xl border p-1.5 transition ${
                          set.completed
                            ? 'border-emerald-500/35 bg-emerald-500/8'
                            : 'border-[#1E2635] bg-[#0B0E14]'
                        }`}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 px-1 text-xs text-slate-300 tabular-nums">
                          <span>
                            {set.isDownSet ? 'Drop:' : 'Target:'}{' '}
                            {set.targetWeight > 0
                              ? `${set.targetWeight} ${profile.unit}`
                              : 'Pick'}{' '}
                            × {set.targetRepsMin}–{set.targetRepsMax} @{' '}
                            {formatEffortLabel(set.targetRir, profile.effortDisplay)}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(() => {
                              const activeTech: SetTechnique =
                                set.technique ?? (set.isDownSet ? 'drop_set' : 'straight');
                              const nextTech =
                                TECHNIQUE_CYCLE[
                                  (TECHNIQUE_CYCLE.indexOf(activeTech) + 1) %
                                    TECHNIQUE_CYCLE.length
                                ];
                              const techTone =
                                activeTech === 'straight'
                                  ? 'border-slate-700 bg-slate-900 text-slate-300'
                                  : activeTech === 'drop_set'
                                    ? 'border-sky-500/45 bg-sky-500/15 text-sky-200'
                                    : 'border-violet-500/45 bg-violet-500/15 text-violet-200';
                              return (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSet(ex.id, set.id, { technique: nextTech })
                                    }
                                    aria-label={`Set ${idx + 1} technique: ${TECHNIQUE_LABELS[activeTech]}`}
                                    className={`h-9 rounded-lg border px-2.5 text-xs font-semibold ${techTone}`}
                                  >
                                    {TECHNIQUE_LABELS[activeTech]}
                                  </button>
                                  {activeTech === 'myo_rep' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setActiveMyoSetId((cur) =>
                                          cur === set.id ? null : set.id
                                        )
                                      }
                                      className={`h-9 rounded-lg border px-2.5 text-xs font-bold ${
                                        activeMyoSetId === set.id
                                          ? 'border-violet-400 bg-violet-500/30 text-white'
                                          : 'border-violet-500/45 bg-violet-500/12 text-violet-200'
                                      }`}
                                    >
                                      Cluster Pacer
                                    </button>
                                  )}
                                </>
                              );
                            })()}
                            {def.unilateral && (
                              <button
                                type="button"
                                onClick={() =>
                                  setSplitRepSetIds((prev) => ({
                                    ...prev,
                                    [set.id]: !isSplitLR,
                                  }))
                                }
                                aria-label={`Toggle split left right reps for set ${idx + 1}`}
                                className={`h-9 rounded-lg border px-2.5 text-xs font-bold uppercase ${
                                  isSplitLR
                                    ? 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                                    : 'border-slate-700 bg-slate-800 text-slate-200'
                                }`}
                              >
                                {isSplitLR ? 'Split L/R' : 'L+R'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                updateSet(
                                  ex.id,
                                  set.id,
                                  {
                                    weight: Math.max(
                                      0,
                                      roundToIncrement(curWeightVal - stepInc, stepInc)
                                    ),
                                  },
                                  idx === 0
                                )
                              }
                              aria-label={`Decrease set ${idx + 1} weight`}
                              className="h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-bold text-slate-200"
                            >
                              -{stepInc}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateSet(
                                  ex.id,
                                  set.id,
                                  {
                                    weight: roundToIncrement(
                                      curWeightVal + stepInc,
                                      stepInc
                                    ),
                                  },
                                  idx === 0
                                )
                              }
                              aria-label={`Increase set ${idx + 1} weight`}
                              className="h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-bold text-slate-200"
                            >
                              +{stepInc}
                            </button>
                            {idx > 0 &&
                              workingSets[idx - 1]?.weight !== null &&
                              workingSets[idx - 1]?.reps !== null && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const prevSet = workingSets[idx - 1];
                                    updateSet(ex.id, set.id, {
                                      weight: prevSet.weight,
                                      reps: prevSet.reps,
                                      rir: prevSet.rir ?? set.targetRir,
                                    });
                                  }}
                                  aria-label={`Copy weight and reps from set ${idx}`}
                                  className="h-9 rounded-lg border border-sky-500/40 bg-sky-500/12 px-2.5 text-xs font-semibold text-sky-200"
                                >
                                  =Set {idx}
                                </button>
                              )}
                            {inlinePlateLabel && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPlateCalcTarget({
                                    weight: curWeightVal,
                                    equipment: def.equipment,
                                    sessionExerciseId: ex.id,
                                    setId: set.id,
                                  })
                                }
                                aria-label="Calculate plates for weight"
                                className="h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-semibold text-emerald-300 tabular-nums"
                              >
                                {inlinePlateLabel}
                              </button>
                            )}
                            {(Boolean(set.isDownSet) ||
                              workingSets.filter((s) => !s.isDownSet).length > 1) && (
                              <button
                                type="button"
                                onClick={() => removeWorkingSet(ex.id, set.id)}
                                aria-label={`Remove set ${idx + 1}`}
                                className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 hover:text-rose-400"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Inline Last Week Ghost Row + 1-Tap Beat (+1r) */}
                        {ghostSet && ghostSet.weight !== null && ghostSet.reps !== null && (
                          <div className="mb-1.5 flex items-center justify-between gap-2 px-1 text-[11px] text-slate-400 tabular-nums">
                            <span>
                              Last wk:{' '}
                              <span className="font-semibold text-slate-300">
                                {ghostSet.weight} {profile.unit} × {ghostSet.reps}
                                {ghostSet.leftReps && ghostSet.rightReps
                                  ? ` (L${ghostSet.leftReps}/R${ghostSet.rightReps})`
                                  : ''}
                                {ghostSet.rir !== null
                                  ? ` @ ${formatEffortLabel(ghostSet.rir, profile.effortDisplay)}`
                                  : ''}
                              </span>
                            </span>
                            {!set.completed && !activeSession.isDeload && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextW =
                                    set.targetWeight > 0
                                      ? set.targetWeight
                                      : ghostSet.weight ?? set.weight ?? 0;
                                  const beatReps =
                                    nextW > (ghostSet.weight ?? 0)
                                      ? set.targetRepsMin
                                      : (ghostSet.reps ?? set.targetRepsMin) + 1;
                                  updateSet(
                                    ex.id,
                                    set.id,
                                    {
                                      weight: nextW,
                                      reps: beatReps,
                                      rir: set.targetRir,
                                    },
                                    idx === 0
                                  );
                                }}
                                className="rounded-md border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300"
                              >
                                {set.targetWeight > (ghostSet.weight ?? 0)
                                  ? `Load ${set.targetWeight}×${set.targetRepsMin}`
                                  : set.targetWeight > 0 &&
                                      set.targetWeight < (ghostSet.weight ?? 0)
                                    ? `Target ${set.targetWeight}×${ghostSet.reps + 1}`
                                    : `Beat (+1r → ${ghostSet.reps + 1})`}
                              </button>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-[34px_1fr_62px_52px_44px_44px] items-center gap-1.5">
                          <div className="flex h-11 items-center justify-center rounded-xl bg-slate-900 text-xs font-bold text-slate-300 tabular-nums">
                            {set.isDownSet ? 'D' : idx + 1}
                          </div>

                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            placeholder={set.targetWeight > 0 ? String(set.targetWeight) : '0'}
                            value={set.weight ?? ''}
                            onChange={(e) =>
                              updateSet(
                                ex.id,
                                set.id,
                                {
                                  weight: e.target.value === '' ? null : Number(e.target.value),
                                },
                                idx === 0
                              )
                            }
                            aria-label={`Set ${idx + 1} weight`}
                            className="h-11 w-full min-w-0 rounded-xl border border-slate-700 bg-[#141923] px-2 text-center text-sm font-bold text-white tabular-nums focus:border-emerald-500 focus:outline-none"
                          />

                          <input
                            type="number"
                            inputMode="numeric"
                            placeholder={String(set.targetRepsMin)}
                            value={set.reps ?? ''}
                            onChange={(e) =>
                              updateSet(ex.id, set.id, {
                                reps: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            aria-label={`Set ${idx + 1} reps`}
                            className="h-11 w-full min-w-0 rounded-xl border border-slate-700 bg-[#141923] px-1 text-center text-sm font-bold text-white tabular-nums focus:border-emerald-500 focus:outline-none"
                          />

                          <div className="relative flex h-11 w-full items-center justify-center rounded-xl border border-slate-700 bg-[#141923] focus-within:border-emerald-500">
                            <span className="pointer-events-none text-sm font-bold text-slate-200 tabular-nums">
                              {profile.effortDisplay === 'rpe'
                                ? 10 - (set.rir ?? set.targetRir)
                                : set.rir ?? set.targetRir}
                            </span>
                            <select
                              value={set.rir ?? set.targetRir}
                              onChange={(e) =>
                                updateSet(ex.id, set.id, { rir: Number(e.target.value) })
                              }
                              aria-label={`Set ${idx + 1} ${profile.effortDisplay === 'rpe' ? 'RPE' : 'RIR'}`}
                              className="mw-compact-select absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            >
                              {[0, 1, 2, 3, 4, 5].map((r) => (
                                <option key={r} value={r}>
                                  {formatEffortLabel(r, profile.effortDisplay)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setPainTarget({
                                sessionExerciseId: ex.id,
                                setId: set.id,
                                initialScore: set.painScore,
                                initialJoint: set.painJoint,
                                suggestedJoints: (
                                  Object.keys(def.jointStress) as JointRegion[]
                                ).filter((j) => (def.jointStress[j] ?? 0) > 0),
                              })
                            }
                            aria-label={`Set ${idx + 1} joint pain`}
                            className={`flex h-11 items-center justify-center rounded-xl border text-xs font-bold tabular-nums ${painTone}`}
                          >
                            {set.painScore}
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleSetComplete(ex, set, def, exIndex)}
                            aria-label={`Complete set ${idx + 1}`}
                            className={`flex h-11 items-center justify-center rounded-xl border transition active:scale-95 ${
                              set.completed
                                ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                                : 'border-slate-700 bg-[#141923] text-slate-400 hover:text-white'
                            }`}
                          >
                            <Check className="h-5 w-5" />
                          </button>
                        </div>

                        {/* Live Load-Adjusted Equivalent Rep Target Hint */}
                        {eqRepHint && (
                          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-500/8 px-2.5 py-1 text-[10.5px] font-medium text-sky-200 tabular-nums">
                            <span>{eqRepHint.summary}</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateSet(ex.id, set.id, { reps: eqRepHint.minReps })
                              }
                              className="shrink-0 rounded-md border border-sky-400/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-200"
                            >
                              Set {eqRepHint.minReps}r
                            </button>
                          </div>
                        )}

                        {/* Split Left / Right Independent Rep Inputs (Unilateral Symmetry) */}
                        {isSplitLR && (
                          <div className="mt-1.5 grid grid-cols-2 gap-2 rounded-xl border border-sky-500/30 bg-sky-500/8 px-2.5 py-1.5 text-[11px]">
                            <label className="flex items-center justify-between gap-2 text-sky-200">
                              <span className="font-bold">Left Reps</span>
                              <input
                                type="number"
                                inputMode="numeric"
                                value={set.leftReps ?? ''}
                                placeholder={String(set.reps ?? set.targetRepsMin)}
                                aria-label={`Set ${idx + 1} left side reps`}
                                onChange={(e) => {
                                  const lVal =
                                    e.target.value === '' ? null : Number(e.target.value);
                                  const rVal = set.rightReps ?? lVal;
                                  const syncedReps =
                                    lVal !== null && rVal !== null
                                      ? Math.min(lVal, rVal)
                                      : lVal ?? rVal ?? set.reps;
                                  updateSet(ex.id, set.id, {
                                    leftReps: lVal,
                                    reps: syncedReps,
                                  });
                                }}
                                className="h-8 w-14 rounded-lg border border-slate-700 bg-[#141923] px-1 text-center text-xs font-bold text-white tabular-nums"
                              />
                            </label>
                            <label className="flex items-center justify-between gap-2 text-sky-200">
                              <span className="font-bold">Right Reps</span>
                              <input
                                type="number"
                                inputMode="numeric"
                                value={set.rightReps ?? ''}
                                placeholder={String(set.reps ?? set.targetRepsMin)}
                                aria-label={`Set ${idx + 1} right side reps`}
                                onChange={(e) => {
                                  const rVal =
                                    e.target.value === '' ? null : Number(e.target.value);
                                  const lVal = set.leftReps ?? rVal;
                                  const syncedReps =
                                    lVal !== null && rVal !== null
                                      ? Math.min(lVal, rVal)
                                      : rVal ?? lVal ?? set.reps;
                                  updateSet(ex.id, set.id, {
                                    rightReps: rVal,
                                    reps: syncedReps,
                                  });
                                }}
                                className="h-8 w-14 rounded-lg border border-slate-700 bg-[#141923] px-1 text-center text-xs font-bold text-white tabular-nums"
                              />
                            </label>
                          </div>
                        )}

                        {activeMyoSetId === set.id && (
                          <MyoRepPacer
                            initialActivationReps={set.reps ?? set.targetRepsMax}
                            soundEnabled={profile.restSoundEnabled !== false}
                            onSaveActivationReps={(activationReps) => {
                              updateSet(ex.id, set.id, { reps: activationReps });
                              setActiveMyoSetId(null);
                            }}
                            onClose={() => setActiveMyoSetId(null)}
                          />
                        )}
                      </div>
                    );
                  })}
                  {unilateralGap && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-[11px] font-medium text-amber-100">
                      {unilateralGap.alert}
                    </div>
                  )}
                </div>
                  );
                })()}
                {/* Add Extra Set & Remove Exercise Row */}
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const straightSets = workingSets.filter((s) => !s.isDownSet);
                      const nextNum = straightSets.length + 1;
                      const last = straightSets[straightSets.length - 1] ?? workingSets[workingSets.length - 1];
                      updateExercise(ex.id, (cur) => ({
                        ...cur,
                        numSets: nextNum,
                        sets: [
                          ...cur.sets,
                          {
                            id: `set-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            setNumber: nextNum,
                            side: 'both',
                            targetWeight: last?.targetWeight ?? 0,
                            targetRepsMin: ex.targetMinReps,
                            targetRepsMax: ex.targetMaxReps,
                            targetRir: activeSession.stiffToday
                              ? Math.min(4, activeSession.targetRir + 1)
                              : activeSession.targetRir,
                            weight: last?.weight ?? null,
                            reps: null,
                            rir: null,
                            painScore: 0,
                            completed: false,
                          },
                        ],
                      }));
                    }}
                    className="flex h-9 flex-1 items-center justify-center gap-1 rounded-xl border border-dashed border-slate-700 text-xs font-medium text-slate-400 hover:border-slate-500 hover:text-slate-200"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Set
                  </button>

                  {exIndex < activeSession.exercises.length - 1 && !isSupersetSecond && (
                    <button
                      type="button"
                      onClick={() => toggleSupersetWithNext(exIndex)}
                      className={`flex h-9 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold ${
                        isSupersetFirst
                          ? 'border-violet-500/50 bg-violet-500/15 text-violet-200'
                          : 'border-slate-800 bg-[#0B0E14] text-slate-400 hover:border-violet-500/40 hover:text-violet-200'
                      }`}
                    >
                      {isSupersetFirst ? (
                        <>
                          <Unlink2 className="h-3.5 w-3.5" />
                          Unlink
                        </>
                      ) : (
                        <>
                          <Link2 className="h-3.5 w-3.5" />
                          Superset
                        </>
                      )}
                    </button>
                  )}

                  {isSupersetSecond && ex.supersetGroup && (
                    <button
                      type="button"
                      onClick={() => unlinkSupersetGroup(ex.supersetGroup!)}
                      className="flex h-9 items-center gap-1 rounded-xl border border-violet-500/40 bg-violet-500/10 px-2.5 text-[11px] font-semibold text-violet-200"
                    >
                      <Unlink2 className="h-3.5 w-3.5" />
                      Unlink
                    </button>
                  )}

                  {activeSession.exercises.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirmRemoveExId === ex.id) {
                          removeExerciseFromSession(ex.id);
                        } else {
                          setConfirmRemoveExId(ex.id);
                        }
                      }}
                      className={`flex h-9 items-center gap-1 rounded-xl border px-2.5 text-xs font-medium ${
                        confirmRemoveExId === ex.id
                          ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                          : 'border-slate-800 bg-[#0B0E14] text-slate-400 hover:text-rose-400'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {confirmRemoveExId === ex.id ? 'Confirm' : ''}
                    </button>
                  )}
                </div>

                {/* Personal SFR 1-Tap Micro-Check (40px Thumb Targets) */}
                {completedStraightCount >= 1 && (
                  <div className="mt-3 space-y-2 rounded-2xl border border-white/[0.08] bg-[#0B0E14] p-3 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="w-11 shrink-0 font-bold text-slate-300">Pump</span>
                      <div className="grid flex-1 grid-cols-5 gap-1.5">
                        {([1, 2, 3, 4, 5] as const).map((val) => (
                          <button
                            key={val}
                            type="button"
                            aria-label={`Set pump rating ${val} for ${def.name}`}
                            onClick={() =>
                              updateExercise(ex.id, (cur) => ({
                                ...cur,
                                pumpRating: cur.pumpRating === val ? undefined : val,
                              }))
                            }
                            className={`h-10 rounded-xl border text-xs font-bold tabular-nums ${
                              ex.pumpRating === val
                                ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
                                : 'border-slate-700 bg-[#141923] text-slate-300'
                            }`}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-11 shrink-0 font-bold text-slate-300">Wear</span>
                      <div className="grid flex-1 grid-cols-5 gap-1.5">
                        {([1, 2, 3, 4, 5] as const).map((val) => (
                          <button
                            key={val}
                            type="button"
                            aria-label={`Set joint wear rating ${val} for ${def.name}`}
                            onClick={() =>
                              updateExercise(ex.id, (cur) => ({
                                ...cur,
                                jointFatigueRating:
                                  cur.jointFatigueRating === val ? undefined : val,
                              }))
                            }
                            className={`h-10 rounded-xl border text-xs font-bold tabular-nums ${
                              ex.jointFatigueRating === val
                                ? val >= 4
                                  ? 'border-rose-400 bg-rose-500/25 text-rose-200'
                                  : 'border-amber-400 bg-amber-500/25 text-amber-200'
                                : 'border-slate-700 bg-[#141923] text-slate-300'
                            }`}
                          >
                            {val}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Live Intra-Session Rep-Drop Fatigue Guard */}
                {intraHint.repDropAlert && (
                  <div className="mt-3 rounded-2xl border border-amber-500/40 bg-amber-500/12 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs text-amber-100">{intraHint.repDropAlert}</div>
                      <button
                        type="button"
                        onClick={() =>
                          onStartRestTimer(
                            getRecommendedRestSeconds(def, profile) + 60,
                            'Extended Recovery Rest'
                          )
                        }
                        className="shrink-0 rounded-xl bg-amber-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950"
                      >
                        +60s Rest
                      </button>
                    </div>
                  </div>
                )}

                {/* Auto Down-Set Suggestion */}
                {downSetHint && !alreadyHasDownSet && (
                  <div className="mt-3 rounded-2xl border border-sky-500/40 bg-sky-500/12 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs text-sky-200">
                        <span className="font-bold">Auto Down-Set (v4.1):</span>{' '}
                        {downSetHint.reason}
                      </div>
                      <button
                        type="button"
                        onClick={() => addDownSetFor(ex, lastCompletedSet!)}
                        className="shrink-0 rounded-xl bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950"
                      >
                        + Add Drop Set
                      </button>
                    </div>
                  </div>
                )}

                {/* Traffic-Light Pain Alerts with 1-Tap Hands-On Coach Auto-Swap */}
                {maxPain >= 5 && (() => {
                  const quickSwap = recommendJointFriendlySwaps(
                    def,
                    allExercises,
                    profile,
                    maxPainSet?.painJoint,
                    1,
                    painHistory
                  )[0];
                  return (
                    <div className="mt-3 rounded-2xl border border-rose-500/50 bg-rose-500/15 p-3 space-y-2">
                      <div className="flex items-start gap-2 text-xs text-rose-200">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                        <div>
                          <span className="font-bold">Red Pain Alert ({maxPain}/10):</span>{' '}
                          Stop loading this movement.{' '}
                          {quickSwap
                            ? `Coach recommends swapping immediately to ${quickSwap.exercise.name} (SFR ${quickSwap.exercise.sfrScore}/10).`
                            : 'Switch immediately to a lower-torque, high-SFR variation.'}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {quickSwap && (
                          <button
                            type="button"
                            onClick={() =>
                              handleSwapExercise(
                                ex.id,
                                quickSwap.exercise,
                                `Coach Red Pain Auto-Swap (${maxPain}/10): ${quickSwap.rationale}`
                              )
                            }
                            className="flex h-11 flex-1 items-center justify-center rounded-xl bg-rose-500 px-3 text-xs font-bold text-white"
                          >
                            Coach Swap → {quickSwap.exercise.name}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setSwapTarget({
                              sessionExerciseId: ex.id,
                              exercise: def,
                              painJoint: maxPainSet?.painJoint,
                            })
                          }
                          className="flex h-11 shrink-0 items-center justify-center rounded-xl border border-rose-400/50 bg-[#0B0E14] px-3 text-xs font-bold text-rose-200"
                        >
                          Other Swaps
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {maxPain >= 3 && maxPain <= 4 && (
                  <div className="mt-3 rounded-2xl border border-amber-500/45 bg-amber-500/12 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 text-xs text-amber-200">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        <div>
                          <span className="font-bold">Amber Caution ({maxPain}/10):</span>{' '}
                          Hold weight steady, shift reps +3 higher & slow eccentric to 3s.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => applyAmberPainGuard(ex)}
                        className="shrink-0 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950"
                      >
                        Apply Rep Shift
                      </button>
                    </div>
                  </div>
                )}
                  </>
                )}
              </div>

              {supersetCheck && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-[11px] ${
                    supersetCheck.goodPair
                      ? 'border-violet-500/35 bg-violet-500/10 text-violet-200'
                      : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      <strong>
                        Superset {ex.supersetGroup} ({supersetCheck.label}):
                      </strong>{' '}
                      {supersetCheck.note}
                    </span>
                  </div>
                </div>
              )}

              {/* Post-Muscle-Group Feedback Button */}
              {isLastOfMuscle && (() => {
                const muscleExercises = activeSession.exercises.filter(
                  (item) => item.muscle === ex.muscle
                );
                const muscleReadyToRate =
                  muscleExercises.length > 0 &&
                  muscleExercises.every((item) => {
                    const straight = item.sets.filter((s) => !s.isWarmup && !s.isDownSet);
                    return straight.length > 0 && straight.every((s) => s.completed);
                  });
                return (
                <button
                  type="button"
                  onClick={() => setFeedbackMuscle(ex.muscle)}
                  className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition ${
                    existingFeedback
                      ? 'border-emerald-500/35 bg-emerald-500/10'
                      : muscleReadyToRate
                        ? 'border-emerald-400/45 bg-emerald-500/10 ring-1 ring-emerald-400/20'
                        : 'border-[#1E2635] bg-[#141923] hover:border-emerald-500/40'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold text-white">
                      {MUSCLE_LABELS[ex.muscle]} Post-Workout Feedback
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {existingFeedback
                        ? existingFeedback.rationale
                        : muscleReadyToRate
                          ? 'All sets logged — tap to lock in next week’s volume'
                          : 'Rate soreness, pump & workload to autoregulate next week sets'}
                    </div>
                  </div>
                  <span
                    className={`ml-2 shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                      existingFeedback
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : muscleReadyToRate
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-800 text-slate-200'
                    }`}
                  >
                    {existingFeedback
                      ? `v4.1 ${existingFeedback.v4Rating > 0 ? `+${existingFeedback.v4Rating}` : existingFeedback.v4Rating}`
                      : muscleReadyToRate
                        ? 'Rate Now →'
                        : 'Rate →'}
                  </span>
                </button>
                );
              })()}
            </div>
          );
        })}
      </div>

      {/* Add Exercise to Workout */}
      {activeSession.status !== 'skipped' && (
        <button
          type="button"
          onClick={() => setShowExercisePicker(true)}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-700 bg-[#141923]/60 text-xs font-semibold text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300"
        >
          <Plus className="h-4 w-4" />
          Add Exercise to Today&apos;s Workout
        </button>
      )}

      {/* Finish / Skip / Reopen Session Controls */}
      <div className="space-y-2">
        {activeSession.status === 'skipped' ? (
          <div className="rounded-2xl border border-amber-500/35 bg-[#141923] p-4 text-center space-y-2">
            <div className="text-sm font-bold text-white">
              {activeSession.skipReason === 'auto_missed'
                ? 'Auto-Detected Missed Workout'
                : 'Session Marked Skipped'}
            </div>
            <p className="text-xs text-slate-300">
              {activeSession.skipReason === 'auto_missed'
                ? 'MesoWise automatically marked this overdue session skipped so weekly volume & progression stay accurate.'
                : "This day won't block advancing to next week. Make it up or shift it anytime."}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  onUpdateSession({
                    ...activeSession,
                    status: 'planned',
                    scheduledDate: getLocalIsoDate(),
                    madeUpOnDate: getLocalIsoDate(),
                    skipReason: undefined,
                    autoSkippedAt: undefined,
                  })
                }
                className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950"
              >
                <RotateCcw className="h-4 w-4" />
                Make Up Today
              </button>
              {onExecuteCoachAction && (
                <button
                  type="button"
                  onClick={() => {
                    const msg = onExecuteCoachAction({
                      type: 'shift_missed',
                      sessionId: activeSession.id,
                    });
                    if (msg) setCoachToast(msg);
                  }}
                  className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-sky-500/45 bg-sky-500/15 px-4 text-xs font-bold text-sky-200"
                >
                  Shift to End of Week
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={handleFinishWorkout}
              className={`flex h-13 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold transition active:scale-[0.99] ${
                activeSession.status === 'completed'
                  ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'bg-emerald-500 text-slate-950'
              }`}
            >
              <Check className="h-5 w-5" />
              {activeSession.status === 'completed'
                ? 'View Session Summary & Update'
                : 'Finish Workout'}
            </button>

            <div className="flex justify-center">
              {activeSession.status === 'completed' ? (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSession({
                      ...activeSession,
                      status: 'in_progress',
                      completedAt: undefined,
                    })
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-800 bg-[#141923] px-3.5 text-xs font-semibold text-slate-300 hover:border-emerald-500/40"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-emerald-400" />
                  Reopen Session to Edit Logs
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onSelectSessionId(activeSession.id);
                    onUpdateSession({
                      ...activeSession,
                      status: 'skipped',
                      skipReason: 'manual',
                    });
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-[#141923] px-3.5 text-xs font-semibold text-slate-300 hover:text-white"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Skip Today&apos;s Session (Travel / Rest)
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Modals */}
      {focusModeOpen && (
        <Suspense fallback={null}>
          <FocusModeOverlay
            session={activeSession}
            meso={meso}
            allMesocycles={allMesocycles}
            profile={profile}
            allExercises={allExercises}
            painHistory={painHistory}
            onUpdateSet={updateSet}
            onToggleSetComplete={(sessionExerciseId, setId, overrides) => {
              const slot = activeSession.exercises.find((e) => e.id === sessionExerciseId);
              const def = slot ? byId.get(slot.exerciseId) : undefined;
              const setObj = slot?.sets.find((s) => s.id === setId);
              if (slot && def && setObj) {
                toggleSetComplete(slot, setObj, def, undefined, overrides);
              }
            }}
            onOpenPainPicker={(sessionExerciseId, setObj, def) =>
              setPainTarget({
                sessionExerciseId,
                setId: setObj.id,
                initialScore: setObj.painScore,
                initialJoint: setObj.painJoint,
                suggestedJoints: Object.keys(def.jointStress) as JointRegion[],
              })
            }
            onRecordPainEvent={onRecordPainEvent}
            onOpenSwap={(sessionExerciseId, def) =>
              setSwapTarget({ sessionExerciseId, exercise: def })
            }
            onStartRestTimer={onStartRestTimer}
            restRemaining={restRemaining}
            overRestSec={overRestSec}
            restPaused={restPaused}
            onAdjustRest={onAdjustRest}
            onSkipRest={onSkipRest}
            onFinishWorkout={handleFinishWorkout}
            onClose={() => setFocusModeOpen(false)}
          />
        </Suspense>
      )}

      {swapTarget && (
        <SwapDrawer
          currentExercise={swapTarget.exercise}
          allExercises={allExercises}
          profile={profile}
          painHistory={painHistory}
          weekSessions={weekSessions}
          activeSessionId={activeSession.id}
          sessionExerciseId={swapTarget.sessionExerciseId}
          initialPainJoint={swapTarget.painJoint}
          initialQuery={swapTarget.initialQuery}
          onSelectSwap={(
            rep,
            reason,
            scope: SwapScope,
            impact?: SwapImpactReport
          ) => {
            if (scope === 'week') {
              onApplyGlobalSwap(swapTarget.exercise.id, rep, reason);
              setSwapTarget(null);
            } else {
              handleSwapExercise(swapTarget.sessionExerciseId, rep, reason);
            }
            if (impact && impact.lostDivisions.length > 0) {
              const lostNames = impact.lostDivisions.map((d) => d.label).join(', ');
              setCoachToast(
                `Swapped to ${rep.name} — Heads-Up: ${lostNames} now has 0 sets this week. Tap quick-fix below to cover it!`
              );
              setImprovementsOpen(true);
            } else if (impact) {
              setCoachToast(`Smart Swap → ${rep.name}: ${impact.badgeLabel}`);
            }
          }}
          onClose={() => setSwapTarget(null)}
        />
      )}

      {painTarget && (
        <PainPickerModal
          initialScore={painTarget.initialScore}
          initialJoint={painTarget.initialJoint}
          suggestedJoints={painTarget.suggestedJoints}
          onSave={(score, joint) => {
            updateSet(painTarget.sessionExerciseId, painTarget.setId, {
              painScore: score,
              painJoint: joint,
            });
            if (score >= 3 && joint) {
              const exSlot = activeSession.exercises.find(
                (e) => e.id === painTarget.sessionExerciseId
              );
              const def = exSlot ? byId.get(exSlot.exerciseId) : undefined;
              const setObj = exSlot?.sets.find((s) => s.id === painTarget.setId);
              if (exSlot && def) {
                onRecordPainEvent({
                  id: `pain-${Date.now()}`,
                  timestamp: new Date().toISOString(),
                  exerciseId: def.id,
                  exerciseName: def.name,
                  joint,
                  painScore: score,
                  weight: setObj?.weight ?? null,
                  reps: setObj?.reps ?? null,
                  actionTaken:
                    score >= 5 ? 'Flagged for high-SFR swap' : 'Amber rep/tempo guard',
                });
              }
            }
            setPainTarget(null);
          }}
          onClose={() => setPainTarget(null)}
        />
      )}

      {feedbackMuscle && (
        <FeedbackDrawer
          muscle={feedbackMuscle}
          currentWeeklySets={weeklySetsForMuscle(feedbackMuscle)}
          initialJointPainMax={maxPainForMuscleInSession(feedbackMuscle).max}
          initialPainJoint={maxPainForMuscleInSession(feedbackMuscle).joint}
          existingFeedback={activeSession.feedback[feedbackMuscle]}
          profile={profile}
          allMesocycles={allMesocycles}
          onSave={(fb) => {
            onUpdateSession({
              ...activeSession,
              feedback: {
                ...activeSession.feedback,
                [feedbackMuscle]: fb,
              },
            });
            setFeedbackMuscle(null);
          }}
          onClose={() => setFeedbackMuscle(null)}
        />
      )}

      {plateCalcTarget !== null && (
        <PlateCalculatorModal
          unit={profile.unit}
          initialWeight={plateCalcTarget.weight}
          equipment={plateCalcTarget.equipment}
          availablePlates={
            profile.unit === 'lb'
              ? profile.availablePlatesLb
              : profile.availablePlatesKg
          }
          onChangeAvailablePlates={(nextPlates) =>
            onUpdateProfile({
              ...profile,
              ...(profile.unit === 'lb'
                ? { availablePlatesLb: nextPlates }
                : { availablePlatesKg: nextPlates }),
            })
          }
          onApplyWeight={
            plateCalcTarget.sessionExerciseId && plateCalcTarget.setId
              ? (w) =>
                  updateSet(
                    plateCalcTarget.sessionExerciseId!,
                    plateCalcTarget.setId!,
                    { weight: w }
                  )
              : undefined
          }
          onClose={() => setPlateCalcTarget(null)}
        />
      )}

      {guideExercise && (
        <ExerciseGuideModal
          exercise={guideExercise}
          safety={assessExerciseSafety(guideExercise, profile, painHistory)}
          prs={getExercisePRs(guideExercise.id, allMesocycles)}
          unit={profile.unit}
          anthropometry={profile.anthropometry}
          setupNote={exerciseNotes[guideExercise.id] ?? ''}
          onSaveSetupNote={(note) => onUpdateExerciseNote(guideExercise.id, note)}
          onClose={() => setGuideExercise(null)}
        />
      )}

      {velocityTarget && (
        <Suspense fallback={null}>
          <VelocityTrackerModal
            exerciseName={velocityTarget.exercise.name}
            exerciseId={velocityTarget.exercise.id}
            muscle={velocityTarget.exercise.primaryMuscle}
            onApplyObjectiveRir={(rir, log) => {
              const slot = activeSession.exercises.find(
                (e) => e.id === velocityTarget.sessionExerciseId
              );
              if (slot) {
                const workingSets = slot.sets.filter((s) => !s.isWarmup);
                const targetSet =
                  workingSets.find((s) => !s.completed) ??
                  workingSets[workingSets.length - 1];
                if (targetSet) {
                  updateSet(slot.id, targetSet.id, { rir });
                }
              }
              onRecordVelocityLog?.(log);
            }}
            onClose={() => setVelocityTarget(null)}
          />
        </Suspense>
      )}

      {formCheckExercise && (
        <Suspense fallback={null}>
          <FormCheckModal
            exercise={formCheckExercise}
            safety={assessExerciseSafety(formCheckExercise, profile, painHistory)}
            anthropometry={profile.anthropometry}
            onClose={() => setFormCheckExercise(null)}
          />
        </Suspense>
      )}

      {historyExercise && (
        <ExerciseHistoryModal
          exercise={historyExercise}
          mesocycles={allMesocycles}
          unit={profile.unit}
          setupNote={exerciseNotes[historyExercise.id] ?? ''}
          onSaveSetupNote={(note) => onUpdateExerciseNote(historyExercise.id, note)}
          onClose={() => setHistoryExercise(null)}
        />
      )}

      {showExercisePicker && (
        <ExercisePickerModal
          allExercises={allExercises}
          profile={profile}
          painHistory={painHistory}
          weekSessions={weekSessions}
          currentSession={activeSession}
          onSelect={(ex) => addExerciseToSession(ex)}
          onClose={() => setShowExercisePicker(false)}
        />
      )}

      {summarySession && summaryStats && (
        <WorkoutSummaryModal
          dayName={summarySession.dayName}
          mesoName={meso.name}
          weekNumber={summarySession.weekNumber}
          isExpress={summarySession.isExpressSession}
          expressMinutes={summarySession.expressMinutes}
          stats={summaryStats}
          stimulus={summaryStimulus}
          unit={profile.unit}
          canAdvanceWeek={allWeekCompleted && meso.currentWeek < meso.totalWeeks}
          nextWeekNumber={meso.currentWeek + 1}
          onRateMuscle={(m) => {
            onSelectSessionId(summarySession.id);
            setSummarySessionId(null);
            setFeedbackMuscle(m);
          }}
          onAdvanceWeek={() => {
            setSummarySessionId(null);
            onAdvanceWeek(false);
          }}
          onClose={() => setSummarySessionId(null)}
        />
      )}
    </div>
  );
}
