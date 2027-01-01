import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  Award,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Download,
  FileText,
  Gauge,
  MessageSquare,
  Plus,
  RefreshCw,
  Ruler,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { MuscleBodyMap } from '../components/MuscleBodyMap';
import { SimpleBarChart, SimpleLineChart } from '../components/SimpleCharts';
import { ALL_JOINTS, JOINT_LABELS, JOINT_STATUS_LABELS, MUSCLE_LABELS } from '../data/constants';
import {
  analyzeBodyweightTrend,
  analyzeStructuralBalance,
  calculateMastersNutritionTargets,
  calculateStimulusQuality,
  calculateWeeklyEffectiveVolume,
  getExerciseHistory,
  getJointGraduationCandidates,
  getLocalIsoDate,
  getTrainingConsistencyCalendar,
  getWeeklyMesoTrend,
  isoTimestampToLocalDate,
  summarizeMesoProgress,
} from '../engine/analytics';
import { shouldSuggestDeloadOrRecovery } from '../engine/feedback';
import {
  analyzeFiberTypeProfile,
  analyzeGrowthAttribution,
  analyzeIntraMuscularDivisions,
  analyzePersonalSfrCurves,
  fitMuscleRecoveryCurves,
  forecastAutoDeload,
} from '../engine/biomechanicsLab';
import { answerCoachQuestion, CoachAnswer } from '../engine/coachingSuite';
import {
  exportPartnerSnapshotCode,
  parsePartnerSnapshotCode,
} from '../storage/db';
import {
  analyzeFrequencyAndDiminishingReturns,
  analyzeRegionalCoverage,
  analyzeRepZoneDistribution,
  buildPeriWorkoutProtocol,
  evaluateDailyRecoveryCompliance,
  type ResistanceProfile,
} from '../engine/hypertrophyScience';
import { assessExerciseSafety, recommendJointFriendlySwaps } from '../engine/injuryAdvisor';
import { getMaxSessionSetsPerMuscle } from '../engine/landmarks';
import {
  analyzePhysiqueSymmetry,
  calculatePeriodizedMacros,
  calibratePersonalLandmarks,
  generateWeeklyCoachReview,
  getJointPainTrend,
} from '../engine/proCoach';
import {
  downloadCoachReportMarkdown,
  openPrintableCoachReport,
} from '../utils/coachReport';
import {
  type CoachExecutableAction,
  type HandsOnCoachDirective,
  type ScheduleReconcileResult,
} from '../engine/scheduleCoach';
import {
  AthleteProfile,
  BodyweightEntry,
  DailyNutritionEntry,
  DailyRecoveryEntry,
  DailySorenessEntry,
  ExerciseDefinition,
  JointRegion,
  JointStatus,
  LengthUnit,
  Mesocycle,
  MuscleGroup,
  NutritionGoal,
  PainEvent,
  PartnerSnapshot,
  PhysiqueEntry,
  ProgressPhotoEntry,
  VelocityLogEntry,
} from '../types/models';

interface CoachScreenProps {
  meso: Mesocycle | null;
  allMesocycles: Mesocycle[];
  profile: AthleteProfile;
  allExercises: ExerciseDefinition[];
  painHistory: PainEvent[];
  bodyweightLog: BodyweightEntry[];
  onLogBodyweight: (weight: number, date?: string) => void;
  onDeleteBodyweightEntry: (entryId: string) => void;
  physiqueLog: PhysiqueEntry[];
  onLogPhysique: (entry: Omit<PhysiqueEntry, 'id'>) => void;
  onDeletePhysiqueEntry: (entryId: string) => void;
  dailyRecoveryLog: DailyRecoveryEntry[];
  onToggleDailyRecovery: (pillar: keyof Omit<DailyRecoveryEntry, 'date'>) => void;
  dailySorenessLog?: DailySorenessEntry[];
  velocityLogs?: VelocityLogEntry[];
  onToggleDailySoreness?: (muscle: MuscleGroup) => void;
  dailyNutritionLog?: DailyNutritionEntry[];
  onLogDailyNutrition?: (delta: { proteinG?: number; calories?: number; reset?: boolean }) => void;
  progressPhotos?: ProgressPhotoEntry[];
  onAddProgressPhoto?: (photo: ProgressPhotoEntry) => void;
  onDeleteProgressPhoto?: (photoId: string) => void;
  partnerSnapshots?: PartnerSnapshot[];
  onImportPartnerSnapshot?: (snap: PartnerSnapshot) => void;
  onRemovePartnerSnapshot?: (partnerId: string) => void;
  onUpdateProfile: (profile: AthleteProfile) => void;
  onTriggerJointFlareUp: (joint: JointRegion, status: JointStatus, note: string) => void;
  onApplyGlobalSwap: (oldExerciseId: string, replacement: ExerciseDefinition, reason: string) => void;
  onOpenSpecializationBuilder: () => void;
  onBrowseLibraryForGap?: (
    muscle: MuscleGroup,
    profile: ResistanceProfile,
    query?: string
  ) => void;
  onTriggerEarlyDeload: () => void;
  handsOnDirectives?: HandsOnCoachDirective[];
  scheduleStatus?: ScheduleReconcileResult | null;
  onExecuteCoachAction?: (action: CoachExecutableAction) => string;
  onRemovePainEvent: (painId: string) => void;
}

const SCIENCE_PLAYBOOK: { id: string; title: string; summary: string; detail: string }[] = [
  {
    id: 'rir',
    title: '1. Proximity to Failure & RIR Efficiency (Robinson et al., 2024)',
    summary: '1–3 RIR captures 82–100% of hypertrophy stimulus at a fraction of joint/CNS wear.',
    detail:
      'MesoWise ramps mesocycles from 3 RIR down to 1 RIR (or 0 RIR when joint-safe floor is off) and scores every completed working set on Robinson et al. stimulus efficiency. Stopping 1–2 reps shy of failure preserves technique and tendon health across 4–6 weeks without sacrificing muscle growth.',
  },
  {
    id: 'fractional',
    title: '2. Direct + 0.5× Fractional Synergist Volume (Pelland / RP)',
    summary: 'Compound presses count 0.5× for front delts & triceps; rows count 0.5× for biceps & rear delts.',
    detail:
      'Counting only direct sets hides indirect stress on smaller tendons like elbows and anterior deltoids. MesoWise tracks both direct sets and 0.5× synergist volume against your age- and joint-adapted MEV, MAV, and MRV landmarks.',
  },
  {
    id: 'sfr',
    title: '3. Stimulus-to-Fatigue Ratio (SFR) & Axial Load Budgeting',
    summary: 'Prioritizes stable, chest-supported & cable movements over high-compression grinds.',
    detail:
      'Every exercise in the 143-movement library is scored 1–10 on SFR and tagged for spinal/axial load and per-joint stress (0–3). When adding weekly sets, MesoWise allocates sets to your highest-SFR, lowest-pain slots first.',
  },
  {
    id: 'rom',
    title: '4. Lengthened Tension vs. Pain-Free Active ROM',
    summary: 'Deep controlled stretches when healthy; stop 10–15° shy of pinching when flagged.',
    detail:
      'Stretch-mediated hypertrophy (e.g., seated leg curls, incline curls, deep controlled pec stretches) accelerates growth on healthy joints. When a joint is flagged sensitive or recovering, MesoWise swaps in pain-free active ROM guidance and slower 3s eccentrics.',
  },
  {
    id: 'pain',
    title: '5. Silbernagel 0–10 + 24-Hour Pain-Monitoring Model',
    summary: 'Green (0–2) progresses, Amber (3–4) shifts reps/tempo, Red (5+) swaps, >24h flare trims volume.',
    detail:
      'Rehab science shows mild discomfort (≤2/10) that settles within 24 hours is safe during tendon remodeling. Persistent >24h next-day stiffness or 5+/10 sharp pain automatically drops weekly sets (-1) and suggests joint-friendly swaps.',
  },
  {
    id: 'tendon',
    title: '6. Tendon Consolidation, Pre-Warm Order & Isometric Analgesia',
    summary: 'Curls before presses, 2–3 min pre-hab isometrics (Rio / McGill), and set-wide rep consolidation.',
    detail:
      'Collagen remodels slower than muscle fibers after age 45–50. MesoWise recommends warming joints with isolation work first, surfaces Rio patellar isometrics & McGill spine primers for flagged joints, and waits until all working sets consolidate near the rep ceiling before bumping weight.',
  },
  {
    id: 'masters',
    title: '7. Masters Anabolic Resistance, 48–72h Spacing & Deload Cadence',
    summary: 'Higher per-meal leucine (~0.42–0.50 g/kg × 4), ≥48h recovery spacing, and 4–5w blocks.',
    detail:
      'Aging skeletal muscle requires larger per-meal protein boluses and longer collagen turnaround between sessions hitting the same muscle. MesoWise alerts you if a muscle was trained <48h ago and automates proactive 4–5 week deloads.',
  },
  {
    id: 'regional',
    title: '8. Regional Biomechanics & Lengthened Hypertrophy (Maeo / Kassiano / Wolf)',
    summary: 'Sub-head completeness & stretch-biased loading maximize total hypertrophy per set.',
    detail:
      'Seated leg curls (~40% greater growth than lying; Maeo 2021), overhead triceps extensions (~40% more long-head growth; Maeo 2023), straight-knee calf raises for gastrocnemius (Kassiano 2023), and 30° incline presses for clavicular chest ensure zero regional gaps across every muscle.',
  },
  {
    id: 'frequency',
    title: '9. Frequency & Logarithmic Diminishing Returns (Pelland et al. 2024/2025)',
    summary: 'Spreading volume across 2–3×/week beats cramming 8–12 sets into one session.',
    detail:
      'Meta-regression evidence confirms diminishing marginal growth per set inside a single workout — especially past 4–6 hard sets for Masters lifters. MesoWise audits both per-session efficiency and the Schoenfeld 5–30 rep load spectrum.',
  },
  {
    id: 'pillars',
    title: '10. Sleep, Pre-Bed Protein & Tier-1 Ergogenics (Trommelen / Phillips / ISSN)',
    summary: '7h+ sleep, 30–40g pre-bed protein, 5g creatine, Omega-3 EPA/DHA & NEAT drive recovery.',
    detail:
      'Training provides the growth signal; adaptation happens outside the gym. MesoWise tracks your 5 daily recovery pillars and skips low-ROI bro-science supplements in favor of creatine monohydrate, omega-3s, vitamin D3, and sleep-safe caffeine timing.',
  },
];

export function CoachScreen({
  meso,
  allMesocycles,
  profile,
  allExercises,
  painHistory,
  bodyweightLog,
  onLogBodyweight,
  onDeleteBodyweightEntry,
  physiqueLog,
  onLogPhysique,
  onDeletePhysiqueEntry,
  dailyRecoveryLog,
  onToggleDailyRecovery,
  dailySorenessLog = [],
  velocityLogs = [],
  onToggleDailySoreness,
  dailyNutritionLog = [],
  onLogDailyNutrition,
  progressPhotos = [],
  onAddProgressPhoto,
  onDeleteProgressPhoto,
  partnerSnapshots = [],
  onImportPartnerSnapshot,
  onRemovePartnerSnapshot,
  onUpdateProfile,
  onTriggerJointFlareUp,
  onApplyGlobalSwap,
  onOpenSpecializationBuilder,
  onBrowseLibraryForGap,
  onTriggerEarlyDeload,
  handsOnDirectives = [],
  scheduleStatus = null,
  onExecuteCoachAction,
  onRemovePainEvent,
}: CoachScreenProps) {
  const byId = useMemo(
    () => new Map(allExercises.map((e) => [e.id, e])),
    [allExercises]
  );

  const currentWeekSessions = useMemo(() => {
    if (!meso) return [];
    return meso.sessions.filter((s) => s.weekNumber === meso.currentWeek);
  }, [meso]);

  // All exercises that appear in active meso or have completed history
  const trackedExercises = useMemo(() => {
    const ids = new Set<string>();
    for (const m of allMesocycles) {
      for (const s of m.sessions) {
        for (const ex of s.exercises) {
          if (ex.sets.some((set) => !set.isWarmup && set.completed)) {
            ids.add(ex.exerciseId);
          }
        }
      }
    }
    if (ids.size === 0 && meso) {
      for (const s of currentWeekSessions) {
        for (const ex of s.exercises) {
          ids.add(ex.exerciseId);
        }
      }
    }
    return Array.from(ids)
      .map((id) => byId.get(id))
      .filter((e): e is ExerciseDefinition => Boolean(e));
  }, [allMesocycles, meso, currentWeekSessions, byId]);

  const [selectedChartExId, setSelectedChartExId] = useState<string>('');
  const [coachTab, setCoachTab] = useState<'overview' | 'volume' | 'fuel' | 'joints'>('overview');
  const [expandedCoachCards, setExpandedCoachCards] = useState<Record<string, boolean>>({});
  const toggleCoachCard = (key: string, currentOpen: boolean) =>
    setExpandedCoachCards((prev) => ({ ...prev, [key]: !currentOpen }));
  const isCoachCardOpen = (key: string, defaultOpen = false) =>
    expandedCoachCards[key] ?? defaultOpen;
  const [volumeMode, setVolumeMode] = useState<'effective' | 'direct'>('effective');
  const [openPlaybookId, setOpenPlaybookId] = useState<string | null>(null);
  const [showPeriProtocol, setShowPeriProtocol] = useState<boolean>(false);
  const [weighInInput, setWeighInInput] = useState<string>(
    String(profile.bodyweight ?? (profile.unit === 'lb' ? 185 : 84))
  );

  useEffect(() => {
    setWeighInInput(String(profile.bodyweight ?? (profile.unit === 'lb' ? 185 : 84)));
  }, [profile.bodyweight, profile.unit]);
  const [showPhysiqueForm, setShowPhysiqueForm] = useState<boolean>(false);
  const [showFlareWizard, setShowFlareWizard] = useState<boolean>(false);
  const [flareJoint, setFlareJoint] = useState<JointRegion>('shoulder');
  const [flareStatus, setFlareStatus] = useState<JointStatus>('recovering');
  const [flareNote, setFlareNote] = useState<string>('');
  const [flareToast, setFlareToast] = useState<string | null>(null);
  const [tapeShoulders, setTapeShoulders] = useState<string>('');
  const [tapeChest, setTapeChest] = useState<string>('');
  const [tapeWaist, setTapeWaist] = useState<string>('');
  const [tapeArmL, setTapeArmL] = useState<string>('');
  const [tapeArmR, setTapeArmR] = useState<string>('');
  const [tapeThighL, setTapeThighL] = useState<string>('');
  const [tapeThighR, setTapeThighR] = useState<string>('');
  const [tapeCalfL, setTapeCalfL] = useState<string>('');
  const [tapeCalfR, setTapeCalfR] = useState<string>('');
  const [coachQuery, setCoachQuery] = useState<string>('');
  const [coachAnswer, setCoachAnswer] = useState<CoachAnswer | null>(null);
  const [coachActionToast, setCoachActionToast] = useState<string | null>(null);
  const [nutritionDayOverride, setNutritionDayOverride] = useState<'auto' | 'training' | 'rest'>(
    'auto'
  );
  const [photoPose, setPhotoPose] = useState<'front' | 'side' | 'back'>('front');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [partnerCodeDraft, setPartnerCodeDraft] = useState<string>('');
  const [partnerErr, setPartnerErr] = useState<string | null>(null);
  const [copiedOwnPartner, setCopiedOwnPartner] = useState<boolean>(false);

  const lengthUnit: LengthUnit = profile.unit === 'lb' ? 'in' : 'cm';
  const physiqueReport = useMemo(
    () => analyzePhysiqueSymmetry(physiqueLog, lengthUnit),
    [physiqueLog, lengthUnit]
  );
  const jointPainTrend = useMemo(
    () => getJointPainTrend(allMesocycles, painHistory),
    [allMesocycles, painHistory]
  );

  const handleSavePhysique = () => {
    const parsePos = (raw: string): number | undefined => {
      const n = Number(raw);
      return raw.trim() !== '' && Number.isFinite(n) && n > 0 ? Number(n.toFixed(2)) : undefined;
    };
    const payload: Omit<PhysiqueEntry, 'id'> = {
      date: getLocalIsoDate(),
      unitLength: lengthUnit,
      shoulders: parsePos(tapeShoulders),
      chest: parsePos(tapeChest),
      waist: parsePos(tapeWaist),
      armLeft: parsePos(tapeArmL),
      armRight: parsePos(tapeArmR),
      thighLeft: parsePos(tapeThighL),
      thighRight: parsePos(tapeThighR),
      calfLeft: parsePos(tapeCalfL),
      calfRight: parsePos(tapeCalfR),
    };
    const hasAny =
      payload.shoulders ||
      payload.chest ||
      payload.waist ||
      payload.armLeft ||
      payload.armRight ||
      payload.thighLeft ||
      payload.thighRight ||
      payload.calfLeft ||
      payload.calfRight;
    if (!hasAny) return;
    onLogPhysique(payload);
    setShowPhysiqueForm(false);
  };
  const activeChartExId =
    selectedChartExId && trackedExercises.some((e) => e.id === selectedChartExId)
      ? selectedChartExId
      : trackedExercises[0]?.id ?? '';

  const exerciseChartPoints = useMemo(() => {
    if (!activeChartExId) return [];
    const hist = getExerciseHistory(activeChartExId, allMesocycles);
    return hist.slice(-10).map((h) => ({
      label: `W${h.weekNumber}`,
      value: h.bestE1RM,
      alert: h.maxPain >= 4,
    }));
  }, [activeChartExId, allMesocycles]);

  const weeklyTrend = useMemo(
    () => (meso ? getWeeklyMesoTrend(meso) : []),
    [meso]
  );

  const structuralBalance = useMemo(
    () => analyzeStructuralBalance(currentWeekSessions, allExercises),
    [currentWeekSessions, allExercises]
  );

  const nutrition = useMemo(() => {
    const bw = profile.bodyweight ?? (profile.unit === 'lb' ? 185 : 84);
    return calculateMastersNutritionTargets(bw, profile.unit, profile.ageTier);
  }, [profile.bodyweight, profile.unit, profile.ageTier]);

  const bwTrend = useMemo(
    () => analyzeBodyweightTrend(bodyweightLog, profile.unit),
    [bodyweightLog, profile.unit]
  );

  const periodizedMacros = useMemo(() => {
    const bw = profile.bodyweight ?? (profile.unit === 'lb' ? 185 : 84);
    return calculatePeriodizedMacros(
      bw,
      profile.unit,
      profile.ageTier,
      profile.nutritionGoal ?? 'recomp',
      bwTrend
    );
  }, [profile.bodyweight, profile.unit, profile.ageTier, profile.nutritionGoal, bwTrend]);

  const weeklyReview = useMemo(
    () =>
      meso
        ? generateWeeklyCoachReview(
            meso,
            allMesocycles,
            allExercises,
            profile,
            painHistory,
            bodyweightLog
          )
        : null,
    [meso, allMesocycles, allExercises, profile, painHistory, bodyweightLog]
  );

  // Weekly volume per trained muscle (Direct + 0.5× Fractional Synergists)
  const effectiveVolumeRows = useMemo(
    () => calculateWeeklyEffectiveVolume(currentWeekSessions, allExercises, profile),
    [currentWeekSessions, allExercises, profile]
  );

  const calibratedByMuscle = useMemo(() => {
    const map = new Map<MuscleGroup, ReturnType<typeof calibratePersonalLandmarks>>();
    for (const row of effectiveVolumeRows) {
      map.set(row.muscle, calibratePersonalLandmarks(row.muscle, profile, allMesocycles));
    }
    return map;
  }, [effectiveVolumeRows, profile, allMesocycles]);

  const calibratedEffectiveVolumeRows = useMemo(
    () =>
      effectiveVolumeRows.map((r) => {
        const cal = calibratedByMuscle.get(r.muscle);
        if (!cal) return r;
        const lm = cal.calibrated;
        const status: typeof r.status =
          r.effectiveSets > lm.mrv
            ? 'over_mrv'
            : r.effectiveSets >= lm.mrv - 1.5
              ? 'near_mrv'
              : r.effectiveSets < lm.mev
                ? 'below_mev'
                : 'optimal';
        return { ...r, landmarks: lm, status };
      }),
    [effectiveVolumeRows, calibratedByMuscle]
  );

  const consistency = useMemo(
    () =>
      getTrainingConsistencyCalendar(
        allMesocycles,
        8,
        Date.now(),
        dailyRecoveryLog.map((d) => d.date)
      ),
    [allMesocycles, dailyRecoveryLog]
  );

  const todayNutrition = useMemo(() => {
    const today = getLocalIsoDate();
    return (
      dailyNutritionLog.find((n) => n.date === today) ?? {
        date: today,
        proteinG: 0,
        calories: 0,
      }
    );
  }, [dailyNutritionLog]);

  const handleAskCoach = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setCoachQuery(trimmed);
    setCoachAnswer(
      answerCoachQuestion(trimmed, {
        meso,
        allMesocycles,
        profile,
        allExercises,
        painHistory,
        bodyweightLog,
        physiqueLog,
        dailyRecoveryLog,
        dailySorenessLog,
        velocityLogs,
        dailyNutritionLog,
      })
    );
  };

  const handlePhotoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAddProgressPhoto) return;
    setPhotoError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 640;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        onAddProgressPhoto({
          id: `photo-${Date.now()}`,
          date: getLocalIsoDate(),
          pose: photoPose,
          dataUrl,
          bodyweight: profile.bodyweight,
        });
      };
      img.onerror = () => setPhotoError('Could not read selected image.');
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const mesoProgress = useMemo(
    () => (meso ? summarizeMesoProgress(meso, allExercises) : null),
    [meso, allExercises]
  );

  const weeklyStimulus = useMemo(
    () => calculateStimulusQuality(currentWeekSessions),
    [currentWeekSessions]
  );

  const regionalCoverage = useMemo(
    () => analyzeRegionalCoverage(currentWeekSessions, allExercises),
    [currentWeekSessions, allExercises]
  );

  const intraDivisions = useMemo(
    () => analyzeIntraMuscularDivisions(currentWeekSessions, allExercises),
    [currentWeekSessions, allExercises]
  );

  const fiberProfile = useMemo(
    () => analyzeFiberTypeProfile(allMesocycles, velocityLogs, allExercises),
    [allMesocycles, velocityLogs, allExercises]
  );

  const growthAttribution = useMemo(
    () => analyzeGrowthAttribution(allMesocycles, physiqueLog, allExercises, lengthUnit),
    [allMesocycles, physiqueLog, allExercises, lengthUnit]
  );

  const recoveryCurves = useMemo(
    () => fitMuscleRecoveryCurves(allMesocycles, dailySorenessLog, profile),
    [allMesocycles, dailySorenessLog, profile]
  );

  const autoDeloadForecast = useMemo(() => {
    const metrics = weeklyReview?.jointAudit.metrics ?? [];
    const jointWarningsCount = metrics.filter((m) => m.status === 'spike_warning').length;
    const acwrs = metrics
      .map((m) => m.acwr)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const maxAcwr = acwrs.length > 0 ? Math.max(...acwrs) : null;
    return forecastAutoDeload(
      meso,
      allMesocycles,
      allExercises,
      profile,
      dailyRecoveryLog,
      dailySorenessLog,
      jointWarningsCount,
      maxAcwr
    );
  }, [
    meso,
    allMesocycles,
    allExercises,
    profile,
    dailyRecoveryLog,
    dailySorenessLog,
    weeklyReview,
  ]);

  const sfrRetirementAlerts = useMemo(
    () =>
      analyzePersonalSfrCurves(meso, allMesocycles, allExercises, (ex) => {
        const candidates = recommendJointFriendlySwaps(
          ex,
          allExercises,
          profile,
          undefined,
          5,
          painHistory
        );
        return candidates[0]
          ? { exercise: candidates[0].exercise, rationale: candidates[0].rationale }
          : null;
      }),
    [meso, allMesocycles, allExercises, profile, painHistory]
  );

  const todaySorenessRatings = useMemo(
    () => dailySorenessLog.find((e) => e.date === getLocalIsoDate())?.ratings ?? {},
    [dailySorenessLog]
  );

  const repZoneDist = useMemo(
    () => analyzeRepZoneDistribution(currentWeekSessions, profile.ageTier),
    [currentWeekSessions, profile.ageTier]
  );

  const frequencyAudit = useMemo(
    () => analyzeFrequencyAndDiminishingReturns(currentWeekSessions, profile),
    [currentWeekSessions, profile]
  );

  const todayIso = getLocalIsoDate();
  const todayRecovery: DailyRecoveryEntry = useMemo(
    () =>
      dailyRecoveryLog.find((e) => e.date === todayIso) ?? {
        date: todayIso,
        sleep7h: false,
        proteinBoluses: false,
        creatine: false,
        hydration: false,
        steps7k: false,
      },
    [dailyRecoveryLog, todayIso]
  );

  const recoveryCompliance = useMemo(
    () => evaluateDailyRecoveryCompliance(dailyRecoveryLog, todayIso),
    [dailyRecoveryLog, todayIso]
  );

  const periProtocol = useMemo(() => {
    const bw = profile.bodyweight ?? (profile.unit === 'lb' ? 185 : 84);
    return buildPeriWorkoutProtocol(
      bw,
      profile.unit,
      profile.ageTier,
      profile.nutritionGoal ?? 'recomp'
    );
  }, [profile.bodyweight, profile.unit, profile.ageTier, profile.nutritionGoal]);

  const graduationCandidates = useMemo(
    () =>
      getJointGraduationCandidates(profile, allMesocycles, allExercises, painHistory),
    [profile, allMesocycles, allExercises, painHistory]
  );

  const { avgSfr, swapOpportunities } = useMemo(() => {
    let sfrSum = 0;
    let sfrCount = 0;
    const flagged = new Map<
      string,
      {
        def: ExerciseDefinition;
        reason: string;
        swap: ExerciseDefinition;
        swapRationale: string;
      }
    >();

    for (const sess of currentWeekSessions) {
      if (sess.status === 'skipped') continue;
      for (const ex of sess.exercises) {
        const def = byId.get(ex.exerciseId);
        if (!def) continue;
        sfrSum += def.sfrScore;
        sfrCount += 1;

        const safety = assessExerciseSafety(def, profile, painHistory);
        const isOlder = profile.ageTier === '50_64' || profile.ageTier === '65_plus';
        const needsBetterSfr =
          safety.level === 'avoid' ||
          safety.level === 'caution' ||
          (isOlder && def.axialLoad === 'high');

        if (needsBetterSfr && !flagged.has(def.id)) {
          const candidates = recommendJointFriendlySwaps(
            def,
            allExercises,
            profile,
            safety.affectedJoints[0],
            1,
            painHistory
          );
          if (candidates[0] && candidates[0].exercise.sfrScore >= def.sfrScore) {
            flagged.set(def.id, {
              def,
              reason:
                safety.reasons[0] ??
                'High spinal/axial fatigue — a supported variation gives better stimulus per unit fatigue.',
              swap: candidates[0].exercise,
              swapRationale: candidates[0].rationale,
            });
          }
        }
      }
    }

    return {
      avgSfr: sfrCount > 0 ? sfrSum / sfrCount : 0,
      swapOpportunities: Array.from(flagged.values()),
    };
  }, [currentWeekSessions, byId, allExercises, profile, painHistory]);

  const deloadAdvice = useMemo(
    () => (meso ? shouldSuggestDeloadOrRecovery(meso, profile) : null),
    [meso, profile]
  );

  const junkVolumeWarnings = useMemo(() => {
    const cap = getMaxSessionSetsPerMuscle(profile);
    const alerts: { dayName: string; muscle: MuscleGroup; sets: number; cap: number }[] = [];
    for (const sess of currentWeekSessions) {
      if (sess.status === 'skipped') continue;
      const perMuscle = new Map<MuscleGroup, number>();
      for (const ex of sess.exercises) {
        perMuscle.set(ex.muscle, (perMuscle.get(ex.muscle) ?? 0) + ex.numSets);
      }
      for (const [muscle, sets] of perMuscle.entries()) {
        if (sets > cap) {
          alerts.push({ dayName: sess.dayName, muscle, sets, cap });
        }
      }
    }
    return alerts;
  }, [currentWeekSessions, profile]);

  const activeJoints = (Object.keys(profile.joints) as JointRegion[]).filter(
    (j) => profile.joints[j].status !== 'healthy'
  );

  return (
    <div className="space-y-4 pb-40">
      {/* Hero Summary */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
          <Sparkles className="h-4 w-4" />
          Evidence-Based Science Coach
        </div>
        <h1 className="mt-1 text-lg font-bold text-white">
          Hypertrophy & Joint Longevity Radar
        </h1>

        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3">
            <div className="text-[11px] text-slate-400">Avg Meso SFR</div>
            <div className="mt-0.5 text-lg font-bold text-emerald-300 tabular-nums">
              {avgSfr > 0 ? `${avgSfr.toFixed(1)}/10` : '—'}
            </div>
          </div>
          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3">
            <div className="text-[11px] text-slate-400">Flagged Joints</div>
            <div className="mt-0.5 text-lg font-bold text-amber-300 tabular-nums">
              {activeJoints.length}
            </div>
          </div>
          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3">
            <div className="text-[11px] text-slate-400">Pain Events</div>
            <div className="mt-0.5 text-lg font-bold text-white tabular-nums">
              {painHistory.length}
            </div>
          </div>
        </div>
      </div>

      {/* Segmented Coach Sub-Navigation */}
      <div
        role="tablist"
        aria-label="Coach sections"
        className="grid grid-cols-4 gap-1 rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-1"
      >
        {(
          [
            { id: 'overview', label: 'Overview', dot: false },
            { id: 'volume', label: 'Volume', dot: regionalCoverage.gaps.length > 0 },
            { id: 'fuel', label: 'Fuel', dot: false },
            {
              id: 'joints',
              label: 'Joints',
              dot: activeJoints.length > 0 || painHistory.length > 0,
            },
          ] as const
        ).map((tab) => {
          const active = coachTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCoachTab(tab.id)}
              className={`relative flex h-11 items-center justify-center gap-1 whitespace-nowrap rounded-xl border text-xs font-bold transition ${
                active
                  ? 'border-emerald-400/35 bg-emerald-500/18 text-emerald-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'border-transparent text-slate-300 hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              {tab.dot && (
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    tab.id === 'joints' ? 'bg-amber-400' : 'bg-violet-400'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {coachTab === 'overview' && (
        <>
      {/* Hands-On Coach Action Queue (Live 1-Tap Interventions) */}
      {(handsOnDirectives.length > 0 || coachActionToast) && (
        <div className="rounded-3xl border border-emerald-500/40 bg-[#141923] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Sparkles className="h-4 w-4 text-emerald-400" />
              Hands-On Coach Actions
            </div>
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 tabular-nums">
              {handsOnDirectives.length} Live Call{handsOnDirectives.length === 1 ? '' : 's'}
            </span>
          </div>

          {coachActionToast && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/12 px-3 py-2 text-xs font-semibold text-emerald-100">
              <span>{coachActionToast}</span>
              <button
                type="button"
                onClick={() => setCoachActionToast(null)}
                aria-label="Dismiss action confirmation"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-emerald-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            {handsOnDirectives.slice(0, 4).map((dir) => (
              <div
                key={dir.id}
                className={`rounded-2xl border p-3 text-xs space-y-2 ${
                  dir.priority === 'urgent'
                    ? 'border-amber-500/45 bg-amber-500/10'
                    : dir.priority === 'high'
                      ? 'border-sky-500/40 bg-sky-500/10'
                      : 'border-slate-700 bg-[#0B0E14]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-white">{dir.title}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      dir.priority === 'urgent'
                        ? 'bg-amber-500/25 text-amber-200'
                        : dir.priority === 'high'
                          ? 'bg-sky-500/20 text-sky-200'
                          : 'bg-emerald-500/20 text-emerald-300'
                    }`}
                  >
                    {dir.badge}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-200">{dir.message}</p>
                {onExecuteCoachAction && (
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {dir.primaryButton && (
                      <button
                        type="button"
                        onClick={() => {
                          const msg = onExecuteCoachAction(dir.primaryButton!.action);
                          if (msg) setCoachActionToast(msg);
                        }}
                        className="flex h-11 flex-1 min-w-[140px] items-center justify-center rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950"
                      >
                        {dir.primaryButton.label}
                      </button>
                    )}
                    {dir.secondaryButton && (
                      <button
                        type="button"
                        onClick={() => {
                          const msg = onExecuteCoachAction(dir.secondaryButton!.action);
                          if (msg) setCoachActionToast(msg);
                        }}
                        className="flex h-11 items-center justify-center rounded-xl border border-slate-600 bg-[#0B0E14] px-3 text-xs font-bold text-slate-100"
                      >
                        {dir.secondaryButton.label}
                      </button>
                    )}
                    {dir.tertiaryButton && (
                      <button
                        type="button"
                        onClick={() => {
                          const msg = onExecuteCoachAction(dir.tertiaryButton!.action);
                          if (msg) setCoachActionToast(msg);
                        }}
                        className="flex h-11 items-center justify-center rounded-xl border border-slate-700 bg-transparent px-3 text-xs font-semibold text-slate-300"
                      >
                        {dir.tertiaryButton.label}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Weekly Pro Coach Check-In */}
      {meso && weeklyReview && (
        <div
          className={`rounded-3xl border bg-[#141923] p-4 space-y-3 ${
            weeklyReview.status === 'red'
              ? 'border-rose-500/45'
              : weeklyReview.status === 'amber'
                ? 'border-amber-500/40'
                : 'border-emerald-500/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <ClipboardCheck className="h-4 w-4 text-emerald-400" />
              Weekly Pro Coach Check-In
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                weeklyReview.status === 'red'
                  ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                  : weeklyReview.status === 'amber'
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {weeklyReview.statusBadge}
            </span>
          </div>

          <div>
            <div className="text-xs font-bold text-white">{weeklyReview.headline}</div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              {weeklyReview.executiveSummary}
            </p>
          </div>

          <div className="space-y-2">
            {weeklyReview.actionItems.map((item, idx) => (
              <div
                key={`${item.title}-${idx}`}
                className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">{item.title}</span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                      item.priority === 'high'
                        ? 'bg-rose-500/20 text-rose-300'
                        : item.priority === 'medium'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-sky-500/20 text-sky-300'
                    }`}
                  >
                    {item.priority}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{item.detail}</p>
              </div>
            ))}
          </div>

          {weeklyReview.nextWeekHighlights.length > 0 && (
            <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3">
              <div className="mb-1.5 text-[11px] font-semibold text-slate-400">
                Next-Week Auto-Prescription Preview
              </div>
              <div className="flex flex-wrap gap-1.5">
                {weeklyReview.nextWeekHighlights.map((h) => (
                  <span
                    key={h.muscle}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                      h.delta > 0
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : h.delta < 0
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                          : 'border-slate-700 bg-[#141923] text-slate-300'
                    }`}
                  >
                    {MUSCLE_LABELS[h.muscle]}:{' '}
                    {h.delta > 0 ? `+${h.delta} set` : h.delta < 0 ? `${h.delta} set` : 'Hold'}
                  </span>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenSpecializationBuilder}
            className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20"
          >
            <Target className="h-4 w-4" />
            Design Specialization Block (Weak-Point Architect)
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                openPrintableCoachReport({
                  meso,
                  profile,
                  weeklyReview,
                  progress: mesoProgress,
                  volumeRows: calibratedEffectiveVolumeRows,
                  bwTrend,
                  physique: physiqueReport,
                  painHistory,
                })
              }
              className="flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-[11px] font-semibold text-slate-200 hover:border-emerald-500/45"
            >
              <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              Coach Report (PDF)
            </button>
            <button
              type="button"
              onClick={() =>
                downloadCoachReportMarkdown({
                  meso,
                  profile,
                  weeklyReview,
                  progress: mesoProgress,
                  volumeRows: calibratedEffectiveVolumeRows,
                  bwTrend,
                  physique: physiqueReport,
                  painHistory,
                })
              }
              className="flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-[11px] font-semibold text-slate-200 hover:border-sky-500/45"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              Export Markdown
            </button>
          </div>
        </div>
      )}

      {/* Auto-Deload Prophet (Proactive 1-2 Week Fatigue Forecast) */}
      {/* Interactive Log-Aware AI Coach */}
      <div className="rounded-3xl border border-emerald-500/35 bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <MessageSquare className="h-4 w-4 text-emerald-400" />
            Ask MesoWise AI Coach
          </div>
          <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
            100% Local Logs
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            'Did I miss a day?',
            'Should I deload early?',
            'Any stalled lifts?',
            'Am I recovered today?',
            'What should I eat today?',
            'How are my joints?',
            'Any dormant muscle fibers?',
          ].map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => handleAskCoach(prompt)}
              className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-1 text-[10.5px] font-semibold text-slate-200 hover:border-emerald-500/50"
            >
              {prompt}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={coachQuery}
            onChange={(e) => setCoachQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAskCoach(coachQuery);
            }}
            aria-label="Ask your AI coach a question"
            placeholder="Ask about stalls, pain, macros, recovery..."
            className="h-9 min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => handleAskCoach(coachQuery)}
            aria-label="Send question to AI coach"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>

        {coachAnswer && (
          <div className="rounded-2xl border border-emerald-500/35 bg-[#0B0E14] p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-emerald-300">{coachAnswer.title}</span>
              {coachAnswer.suggestedTab && coachAnswer.suggestedTab !== coachTab && (
                <button
                  type="button"
                  onClick={() => {
                    const targetTab = coachAnswer.suggestedTab!;
                    setCoachTab(targetTab);
                    if (targetTab === 'volume') {
                      setExpandedCoachCards((prev) => ({ ...prev, intraDivisions: true }));
                    }
                  }}
                  className="shrink-0 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 capitalize"
                >
                  Open {coachAnswer.suggestedTab} →
                </button>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-200">{coachAnswer.answer}</p>
            {coachAnswer.bullets.length > 0 && (
              <ul className="space-y-1 pt-0.5 text-[11px] text-slate-400">
                {coachAnswer.bullets.map((b, i) => (
                  <li key={i}>• {b}</li>
                ))}
              </ul>
            )}
            {coachAnswer.quickAction && onExecuteCoachAction && (
              <button
                type="button"
                onClick={() => {
                  const msg = onExecuteCoachAction(coachAnswer.quickAction!.action);
                  if (msg) setCoachActionToast(msg);
                }}
                className="mt-2 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {coachAnswer.quickAction.label}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Auto-Deload Prophet (Proactive 1-2 Week Fatigue Forecast — Collapsible when Green) */}
      {(() => {
        const open = isCoachCardOpen('autoDeload', autoDeloadForecast.status !== 'green');
        return (
          <div
            className={`rounded-3xl border bg-[#141923] p-4 space-y-3 ${
              autoDeloadForecast.status === 'red'
                ? 'border-rose-500/45'
                : autoDeloadForecast.status === 'amber'
                  ? 'border-amber-500/40'
                  : 'border-[#1E2635]'
            }`}
          >
            <button
              type="button"
              onClick={() => toggleCoachCard('autoDeload', open)}
              className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Gauge className="h-4 w-4 text-sky-400" />
                Auto-Deload Prophet
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-0.5 text-[11px] font-bold text-slate-200 tabular-nums">
                  Risk {autoDeloadForecast.riskScore}/100
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
                    autoDeloadForecast.status === 'red'
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                      : autoDeloadForecast.status === 'amber'
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                        : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                  }`}
                >
                  {autoDeloadForecast.badge}
                </span>
                {open ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </div>
            </button>
            {open && (
              <>
                <div>
                  <div className="text-xs font-bold text-white">{autoDeloadForecast.headline}</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                    {autoDeloadForecast.recommendation}
                  </p>
                </div>
                {autoDeloadForecast.signals.length > 0 && (
                  <div className="space-y-1.5">
                    {autoDeloadForecast.signals.map((sig) => (
                      <div
                        key={sig.label}
                        className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-[#0B0E14] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-200">{sig.label}: </span>
                          <span className="text-slate-300">{sig.detail}</span>
                        </div>
                        {sig.score > 0 && (
                          <span className="shrink-0 font-bold text-amber-300 tabular-nums">
                            +{sig.score}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {autoDeloadForecast.weeksUntilDeload === 0 && meso && (
                  <button
                    type="button"
                    onClick={onTriggerEarlyDeload}
                    className="h-11 w-full rounded-xl bg-amber-500 text-xs font-bold text-slate-950"
                  >
                    Start Proactive Deload Week Now
                  </button>
                )}
              </>
            )}
          </div>
        );
      })()}

      {/* Weekly Joint Torque & Axial Load Audit */}
      {meso && weeklyReview && weeklyReview.jointAudit.metrics.length > 0 && (
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              Weekly Joint Torque &amp; Axial Audit
            </div>
            <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
              <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2 py-0.5 text-slate-300">
                High-Axial: <strong>{weeklyReview.jointAudit.highAxialSets}</strong> sets
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {weeklyReview.jointAudit.metrics.slice(0, 5).map((jm) => {
              const barPct = Math.min(100, Math.round((jm.currentWeekLoad / 32) * 100));
              const tone =
                jm.status === 'spike_warning'
                  ? 'bg-rose-500'
                  : jm.status === 'elevated'
                    ? 'bg-amber-400'
                    : 'bg-emerald-500';
              return (
                <div key={jm.joint} className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-white">
                      {JOINT_LABELS[jm.joint]}
                      {jm.flaggedInProfile && (
                        <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                          FLAGGED
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] text-slate-300 tabular-nums">
                      <strong>{jm.currentWeekLoad}</strong> torque units
                      {jm.acwr !== null && (
                        <span
                          className={`ml-1.5 rounded-full border px-1.5 py-0.5 text-[9px] font-bold ${
                            jm.acwr >= 1.3
                              ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                              : jm.acwr >= 1.15
                                ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                                : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                          }`}
                        >
                          {jm.acwr.toFixed(2)}× ACWR
                        </span>
                      )}
                      {jm.spikePct !== null && (
                        <span
                          className={`ml-1 font-bold ${
                            jm.spikePct >= 25
                              ? 'text-rose-400'
                              : jm.spikePct > 0
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }`}
                        >
                          ({jm.spikePct > 0 ? `+${jm.spikePct}%` : `${jm.spikePct}%`} vs Wk{' '}
                          {meso.currentWeek - 1})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#0B0E14]">
                    <div
                      className={`h-full rounded-full ${tone}`}
                      style={{ width: `${Math.max(6, barPct)}%` }}
                    />
                  </div>
                  {jm.status !== 'safe' && (
                    <p className="text-[10px] text-amber-200/90">{jm.note}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Mesocycle Scorecard & Block e1RM Gains */}
      {meso && mesoProgress && mesoProgress.completedWorkingSets > 0 && (
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Award className="h-4 w-4 text-emerald-400" />
              Block Progress Scorecard
            </div>
            <span className="text-[11px] text-slate-400 tabular-nums">
              {mesoProgress.completedSessions}/{mesoProgress.totalGeneratedSessions} sessions
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
              <div className="text-[10px] text-slate-400">Logged Sets</div>
              <div className="mt-0.5 text-sm font-bold text-emerald-300 tabular-nums">
                {mesoProgress.completedWorkingSets}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
              <div className="text-[10px] text-slate-400">Block Tonnage</div>
              <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
                {mesoProgress.totalTonnage.toLocaleString()} {profile.unit}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
              <div className="text-[10px] text-slate-400">Avg Set Pain</div>
              <div className="mt-0.5 text-sm font-bold text-sky-300 tabular-nums">
                {mesoProgress.avgPainScore}/10
              </div>
            </div>
          </div>

          {mesoProgress.topGains.length > 0 && (
            <div className="space-y-1.5 rounded-2xl border border-slate-800 bg-[#0B0E14] p-3">
              <div className="text-[11px] font-semibold text-slate-400">
                Block e1RM Strength Gains (Baseline → Peak)
              </div>
              {mesoProgress.topGains.map((g) => (
                <div
                  key={g.exerciseId}
                  className="flex items-center justify-between gap-2 text-xs tabular-nums"
                >
                  <span className="truncate font-medium text-slate-200">{g.exerciseName}</span>
                  <span
                    className={`shrink-0 font-bold ${
                      g.deltaUnits >= 0 ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {g.startE1RM} → {g.peakE1RM} {profile.unit} (
                    {g.deltaPct > 0 ? `+${g.deltaPct}%` : `${g.deltaPct}%`})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 8-Week Training Consistency Calendar & Guilt-Free Streaks */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <CalendarDays className="h-4 w-4 text-emerald-400" />
            8-Week Guilt-Free Consistency
          </div>
          <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 tabular-nums">
            {consistency.guiltFreeDaysStreak}d guilt-free
          </span>
        </div>

        <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-[11px] text-emerald-100">
          {consistency.guiltFreeSummary}
        </p>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2">
            <div className="text-[10px] text-slate-400">Total Workouts</div>
            <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
              {consistency.totalWorkouts}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2">
            <div className="text-[10px] text-slate-400">Last 30 Days</div>
            <div className="mt-0.5 text-sm font-bold text-emerald-300 tabular-nums">
              {consistency.workoutsLast30Days}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2">
            <div className="text-[10px] text-slate-400">Earned Rest</div>
            <div className="mt-0.5 text-sm font-bold text-sky-300 tabular-nums">
              {consistency.earnedRestDays30d}d (30d)
            </div>
          </div>
        </div>

        <div className="grid grid-cols-14 gap-1 rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
          {consistency.days.map((day) => {
            const cellTone =
              day.status === 'pr'
                ? 'bg-emerald-400 ring-1 ring-amber-400'
                : day.status === 'completed'
                  ? 'bg-emerald-500/80'
                  : day.status === 'deload'
                    ? 'bg-sky-500/75'
                    : day.status === 'missed'
                      ? 'bg-rose-500/45 ring-1 ring-rose-400/50'
                      : day.status === 'rest_earned'
                        ? 'bg-emerald-500/22 ring-1 ring-emerald-500/30'
                        : 'bg-slate-800/80';
            return (
              <div
                key={day.date}
                title={`${day.date}: ${
                  day.status === 'empty'
                    ? 'Inactive'
                    : day.status === 'missed'
                      ? 'Auto-Detected Missed / Skipped Scheduled Workout'
                      : day.status === 'rest_earned'
                        ? 'Earned Rest / Recovery Day (Streak Preserved!)'
                        : day.status === 'pr'
                          ? 'Workout + PR!'
                          : day.status === 'deload'
                            ? 'Deload / Recovery'
                            : 'Completed Workout'
                }`}
                className={`aspect-square w-full rounded-[4px] ${cellTone}`}
              />
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
          <span>Oldest (8w ago) → Today</span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-500/80" /> Lift
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-500/22 ring-1 ring-emerald-500/30" /> Earned Rest
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-rose-500/45 ring-1 ring-rose-400/50" /> Skipped
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-emerald-400 ring-1 ring-amber-400" /> PR
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-[3px] bg-sky-500/75" /> Deload
            </span>
          </div>
        </div>
      </div>

      {/* Accountability Circle & Friendly Consistency Leaderboard */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Users className="h-4 w-4 text-violet-400" />
            Accountability Circle &amp; Leaderboard
          </div>
          <button
            type="button"
            onClick={async () => {
              const adherence =
                mesoProgress && mesoProgress.totalGeneratedSessions > 0
                  ? Math.round(
                      (mesoProgress.completedSessions / mesoProgress.totalGeneratedSessions) *
                        100
                    )
                  : 100;
              const ownSnap: PartnerSnapshot = {
                id: 'self',
                displayName: 'You',
                exportedAt: new Date().toISOString(),
                guiltFreeStreakDays: consistency.guiltFreeDaysStreak,
                adherencePct: adherence,
                workoutsLast30d: consistency.workoutsLast30Days,
                avgStimulusPct: weeklyStimulus.efficiencyPct,
                topGainLabel: mesoProgress?.topGains[0]
                  ? `${mesoProgress.topGains[0].exerciseName} +${mesoProgress.topGains[0].deltaPct}%`
                  : 'Building momentum',
                activeMesoName: meso?.name ?? 'Hypertrophy Block',
              };
              try {
                await navigator.clipboard.writeText(exportPartnerSnapshotCode(ownSnap));
                setCopiedOwnPartner(true);
                setTimeout(() => setCopiedOwnPartner(false), 2000);
              } catch {
                setCopiedOwnPartner(false);
              }
            }}
            className="inline-flex h-8 items-center gap-1 rounded-xl border border-violet-500/40 bg-violet-500/15 px-2.5 text-[10.5px] font-bold text-violet-200"
          >
            {copiedOwnPartner ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedOwnPartner ? 'Copied!' : 'Share My Card'}
          </button>
        </div>

        <p className="text-[11px] text-slate-400">
          Ranked by guilt-free consistency (never ego-lifting). Paste a training partner&apos;s{' '}
          <code className="text-slate-300">MESOWISE_PARTNER:</code> code below:
        </p>

        {onImportPartnerSnapshot && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={partnerCodeDraft}
              onChange={(e) => {
                setPartnerCodeDraft(e.target.value);
                setPartnerErr(null);
              }}
              aria-label="Paste friend or client snapshot code"
              placeholder="Paste MESOWISE_PARTNER:... code"
              className="h-9 min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#0B0E14] px-2.5 text-xs text-white placeholder:text-slate-400"
            />
            <button
              type="button"
              onClick={() => {
                try {
                  const snap = parsePartnerSnapshotCode(partnerCodeDraft);
                  onImportPartnerSnapshot(snap);
                  setPartnerCodeDraft('');
                  setPartnerErr(null);
                } catch (err) {
                  setPartnerErr(err instanceof Error ? err.message : 'Invalid code.');
                }
              }}
              className="h-9 shrink-0 rounded-xl bg-violet-500 px-3 text-xs font-bold text-slate-950"
            >
              Add
            </button>
          </div>
        )}
        {partnerErr && <p className="text-[11px] text-rose-400">{partnerErr}</p>}

        {(() => {
          const selfAdherence =
            mesoProgress && mesoProgress.totalGeneratedSessions > 0
              ? Math.round(
                  (mesoProgress.completedSessions / mesoProgress.totalGeneratedSessions) * 100
                )
              : 100;
          const board = [
            {
              id: 'self',
              displayName: 'You',
              guiltFreeStreakDays: consistency.guiltFreeDaysStreak,
              adherencePct: selfAdherence,
              workoutsLast30d: consistency.workoutsLast30Days,
            },
            ...partnerSnapshots,
          ].sort((a, b) => b.guiltFreeStreakDays - a.guiltFreeStreakDays);

          return (
            <div className="space-y-1.5">
              {board.map((row, idx) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0B0E14] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-bold text-emerald-400 tabular-nums">#{idx + 1}</span>
                    <span className="truncate font-bold text-white">{row.displayName}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums">
                    <span className="font-bold text-emerald-300">{row.guiltFreeStreakDays}d</span>
                    <span className="text-slate-400">{row.workoutsLast30d} lifts/30d</span>
                    {row.id !== 'self' && onRemovePartnerSnapshot && (
                      <button
                        type="button"
                        onClick={() => onRemovePartnerSnapshot(row.id)}
                        aria-label={`Remove ${row.displayName}`}
                        className="text-slate-400 hover:text-rose-400"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
      </div>

      {/* Strength & e1RM Progression Chart */}
      {trackedExercises.length > 0 && (
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <TrendingUp className="h-4 w-4 text-emerald-400" />
              e1RM Strength Trend
            </div>
            <span className="text-[11px] text-slate-400">Red dot = pain ≥ 4</span>
          </div>

          <select
            value={activeChartExId}
            onChange={(e) => setSelectedChartExId(e.target.value)}
            aria-label="Select exercise for e1RM chart"
            className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs font-semibold text-white"
          >
            {trackedExercises.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({MUSCLE_LABELS[ex.primaryMuscle]})
              </option>
            ))}
          </select>

          <SimpleLineChart points={exerciseChartPoints} unit={profile.unit} />
        </div>
      )}
        </>
      )}

      {coachTab === 'volume' && (
        <>
      {/* Weekly Volume & Recovery Trend */}
      {weeklyTrend.length > 0 && (
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <h2 className="text-sm font-bold text-white">Weekly Sets & Recovery</h2>
            <span className="text-[11px] text-slate-400">v4.1 rating badge</span>
          </div>
          <SimpleBarChart
            items={weeklyTrend.map((w) => ({
              label: w.label,
              value: w.totalSets,
              badge:
                w.avgRating !== null
                  ? `${w.avgRating > 0 ? '+' : ''}${w.avgRating}`
                  : undefined,
              tone: w.isDeload ? 'sky' : 'emerald',
            }))}
          />
        </div>
      )}

      {/* Stimulus Quality & RIR Efficiency (Robinson et al., 2024) */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Gauge className="h-4 w-4 text-emerald-400" />
            Stimulus Quality &amp; RIR Efficiency
          </div>
          {weeklyStimulus.totalCompletedSets > 0 && (
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-300 tabular-nums">
              {weeklyStimulus.efficiencyPct}% efficient
            </span>
          )}
        </div>

        {weeklyStimulus.totalCompletedSets === 0 ? (
          <p className="text-xs text-slate-400">
            Log working sets with RIR in Week {meso?.currentWeek ?? 1} to score proximity-to-failure stimulus quality (0–3 RIR).
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
                <div className="text-[10px] text-slate-400">Stimulating (≤3 RIR)</div>
                <div className="mt-0.5 text-sm font-bold text-emerald-300 tabular-nums">
                  {weeklyStimulus.stimulatingSets}/{weeklyStimulus.totalCompletedSets}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
                <div className="text-[10px] text-slate-400">Avg Working RIR</div>
                <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
                  {weeklyStimulus.avgRir ?? '—'}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
                <div className="text-[10px] text-slate-400">Effective Units</div>
                <div className="mt-0.5 text-sm font-bold text-sky-300 tabular-nums">
                  {weeklyStimulus.effectiveStimulusUnits}
                </div>
              </div>
            </div>
            {(weeklyStimulus.techniqueCounts.myoRep > 0 ||
              weeklyStimulus.techniqueCounts.lengthenedPartial > 0 ||
              weeklyStimulus.techniqueCounts.dropSet > 0) && (
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {weeklyStimulus.techniqueCounts.myoRep > 0 && (
                  <span className="rounded-full border border-violet-500/35 bg-violet-500/15 px-2.5 py-0.5 font-semibold text-violet-200 tabular-nums">
                    {weeklyStimulus.techniqueCounts.myoRep} Myo-Rep
                  </span>
                )}
                {weeklyStimulus.techniqueCounts.lengthenedPartial > 0 && (
                  <span className="rounded-full border border-violet-500/35 bg-violet-500/15 px-2.5 py-0.5 font-semibold text-violet-200 tabular-nums">
                    {weeklyStimulus.techniqueCounts.lengthenedPartial} Lengthened Partial
                  </span>
                )}
                {weeklyStimulus.techniqueCounts.dropSet > 0 && (
                  <span className="rounded-full border border-sky-500/35 bg-sky-500/15 px-2.5 py-0.5 font-semibold text-sky-200 tabular-nums">
                    {weeklyStimulus.techniqueCounts.dropSet} Drop Sets
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Structural Balance Audit */}
      {structuralBalance.pushPullStatus !== 'insufficient_data' && (
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Scale className="h-4 w-4 text-emerald-400" />
            Structural Joint Balance Audit
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div
              className={`rounded-2xl border p-3 ${
                structuralBalance.pushPullStatus === 'push_heavy'
                  ? 'border-amber-500/45 bg-amber-500/10'
                  : 'border-emerald-500/30 bg-[#0B0E14]'
              }`}
            >
              <div className="text-[11px] text-slate-400">Pull : Push Ratio</div>
              <div className="mt-0.5 text-lg font-bold text-white tabular-nums">
                {structuralBalance.pullToPushRatio !== null
                  ? `${structuralBalance.pullToPushRatio}:1`
                  : '—'}
              </div>
              <div className="text-[10px] text-slate-400 tabular-nums">
                {structuralBalance.pullSets} pull vs {structuralBalance.pushSets} push sets
              </div>
            </div>

            <div
              className={`rounded-2xl border p-3 ${
                structuralBalance.legBalanceStatus === 'quad_dominant'
                  ? 'border-amber-500/45 bg-amber-500/10'
                  : 'border-emerald-500/30 bg-[#0B0E14]'
              }`}
            >
              <div className="text-[11px] text-slate-400">Posterior : Quad</div>
              <div className="mt-0.5 text-lg font-bold text-white tabular-nums">
                {structuralBalance.posteriorToQuadRatio !== null
                  ? `${structuralBalance.posteriorToQuadRatio}:1`
                  : '—'}
              </div>
              <div className="text-[10px] text-slate-400 tabular-nums">
                {structuralBalance.posteriorSets} hams/glutes vs {structuralBalance.quadSets} quads
              </div>
            </div>
          </div>

          <ul className="space-y-1 text-xs text-slate-300">
            {structuralBalance.advice.map((line, i) => (
              <li key={i}>• {line}</li>
            ))}
          </ul>
        </div>
      )}
        </>
      )}

      {coachTab === 'overview' && (
        <>
      {/* Actionable Science Recommendations */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Activity className="h-4 w-4 text-emerald-400" />
          Coach Recommendations
        </div>

        {graduationCandidates.map((cand) => (
          <div
            key={cand.joint}
            className="rounded-2xl border border-emerald-500/45 bg-emerald-500/12 p-3.5 text-xs"
          >
            <div className="flex items-center gap-1.5 font-bold text-emerald-300">
              <Award className="h-4 w-4" />
              Return-to-Training Milestone: {JOINT_LABELS[cand.joint]}
            </div>
            <p className="mt-1 text-slate-200">{cand.rationale}</p>
            <button
              type="button"
              onClick={() =>
                onUpdateProfile({
                  ...profile,
                  joints: {
                    ...profile.joints,
                    [cand.joint]: {
                      ...profile.joints[cand.joint],
                      status: cand.suggestedStatus,
                    },
                  },
                })
              }
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
            >
              Graduate {JOINT_LABELS[cand.joint]}: {JOINT_STATUS_LABELS[cand.currentStatus]} →{' '}
              {JOINT_STATUS_LABELS[cand.suggestedStatus]}
            </button>
          </div>
        ))}

        {deloadAdvice && (
          <div className="rounded-2xl border border-amber-500/45 bg-amber-500/12 p-3.5 text-xs">
            <div className="font-bold text-amber-300">
              {deloadAdvice.type === 'early_deload'
                ? 'Early Deload Recommended'
                : 'Recovery Session Suggested'}
            </div>
            <p className="mt-1 text-slate-200">{deloadAdvice.reason}</p>
            {deloadAdvice.type === 'early_deload' && (
              <button
                type="button"
                onClick={onTriggerEarlyDeload}
                className="mt-2.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950"
              >
                Start Deload Week Now
              </button>
            )}
          </div>
        )}

        {sfrRetirementAlerts.map((alert) => (
          <div
            key={`sfr-retire-${alert.exerciseId}`}
            className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-rose-300">
                <RefreshCw className="h-3.5 w-3.5" />
                Exercise Retirement Alert: {alert.exerciseName}
              </div>
              <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-200 tabular-nums">
                Net SFR {alert.latestNetSfr > 0 ? `+${alert.latestNetSfr}` : alert.latestNetSfr}
              </span>
            </div>
            <p className="mt-1 text-slate-200">{alert.reason}</p>
            {alert.recommendedSwap && (
              <button
                type="button"
                onClick={() =>
                  onApplyGlobalSwap(
                    alert.exerciseId,
                    alert.recommendedSwap!,
                    alert.swapRationale
                  )
                }
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3 py-1.5 text-[11px] font-bold text-white"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                Retire &amp; Swap → {alert.recommendedSwap.name}
              </button>
            )}
          </div>
        ))}

        {weeklyReview?.staleAlerts.map((alert) => (
          <div
            key={`stale-${alert.exerciseId}`}
            className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs"
          >
            <div className="flex items-center gap-1.5 font-bold text-amber-300">
              <RefreshCw className="h-3.5 w-3.5" />
              {alert.reason === 'repeated_pain'
                ? `Chronic Pain Rotation: ${alert.exerciseName}`
                : `Stale Plateau Rotation: ${alert.exerciseName}`}
            </div>
            <p className="mt-1 text-slate-200">{alert.detail}</p>
            {alert.recommendedSwap && (
              <button
                type="button"
                onClick={() =>
                  onApplyGlobalSwap(
                    alert.exerciseId,
                    alert.recommendedSwap!,
                    alert.swapRationale
                  )
                }
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                Rotate → {alert.recommendedSwap.name}
              </button>
            )}
          </div>
        ))}

        {swapOpportunities.map((item) => (
          <div
            key={item.def.id}
            className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5 text-xs"
          >
            <div className="font-bold text-white">
              Upgrade SFR: {item.def.name} → {item.swap.name}
            </div>
            <p className="mt-1 text-slate-400">{item.reason}</p>
            <p className="mt-1 text-emerald-300">{item.swapRationale}</p>
            <button
              type="button"
              onClick={() =>
                onApplyGlobalSwap(item.def.id, item.swap, item.swapRationale)
              }
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-bold text-emerald-300"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Apply Swap Across Week {meso?.currentWeek}
            </button>
          </div>
        ))}

        {junkVolumeWarnings.map((w) => (
          <div
            key={`${w.dayName}-${w.muscle}`}
            className="rounded-2xl border border-amber-500/40 bg-amber-500/12 p-3.5 text-xs"
          >
            <div className="font-bold text-amber-300">
              Per-Session Volume Check: {MUSCLE_LABELS[w.muscle]} ({w.sets} sets in {w.dayName})
            </div>
            <p className="mt-1 text-slate-200">
              Exceeds your {w.cap}-set single-session productive cap. Splitting volume across 2–3 weekly sessions triggers better growth with less tendon inflammation than marathon single-day sets.
            </p>
          </div>
        ))}

        {/* Masters / Older Lifter Evidence-Based Science Tips */}
        <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5 text-xs space-y-2">
          <div className="flex items-center gap-1.5 font-bold text-emerald-300">
            <ShieldCheck className="h-4 w-4" />
            Masters Bodybuilding & Injury Best Practices
          </div>
          <ul className="list-disc space-y-1.5 pl-4 text-slate-300">
            <li>
              <strong>Pre-Warm Before Compounds:</strong> Putting seated leg curls before leg presses (or face pulls/flyes before pressing) pumps blood into knees and shoulders before heavy loading.
            </li>
            <li>
              <strong>Lengthened Tension vs. Pain-Free Active ROM:</strong> Pause 1s in a deep stretch when healthy; stop 10–15° shy of pinching when a joint is flagged.
            </li>
            <li>
              <strong>Tendon-Safe Rep Consolidation:</strong> For 50+ or tempo-guarded lifts, hold load until every working set consolidates near the rep ceiling before bumping weight.
            </li>
            <li>
              <strong>1–2 RIR Proximity & 10–20+ Reps:</strong> Delivers ~95–100% of hypertrophy stimulus while slashing joint shear and CNS wear vs. 5-rep max grinding.
            </li>
          </ul>
        </div>
      </div>
        </>
      )}

      {coachTab === 'fuel' && (
        <>
      {/* Bodyweight Trend & Lean Bulk / Cut Pacing */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Scale className="h-4 w-4 text-emerald-400" />
            Bodyweight &amp; Lean Gain Tracker
          </div>
          {bwTrend.sevenDayAvg !== null && (
            <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 tabular-nums">
              7d avg: {bwTrend.sevenDayAvg} {profile.unit}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            value={weighInInput}
            onChange={(e) => setWeighInInput(e.target.value)}
            aria-label={`Log today's bodyweight in ${profile.unit}`}
            placeholder={`Weight (${profile.unit})`}
            className="h-10 flex-1 rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-sm font-bold text-white tabular-nums focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              const v = Number(weighInInput);
              if (Number.isFinite(v) && v > 0) {
                onLogBodyweight(v);
              }
            }}
            className="flex h-10 shrink-0 items-center gap-1 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950"
          >
            <Plus className="h-4 w-4" />
            Log Weigh-In
          </button>
        </div>

        <p
          className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
            bwTrend.paceStatus === 'lean_bulk' || bwTrend.paceStatus === 'optimal_cut'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
              : bwTrend.paceStatus === 'fast_gain' || bwTrend.paceStatus === 'rapid_cut'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-slate-800 bg-[#0B0E14] text-slate-300'
          }`}
        >
          {bwTrend.paceLabel}
        </p>

        {bwTrend.points.length >= 2 && (
          <SimpleLineChart points={bwTrend.points} unit={profile.unit} />
        )}

        {bodyweightLog.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {[...bodyweightLog]
              .sort((a, b) => a.date.localeCompare(b.date))
              .slice(-4)
              .reverse()
              .map((entry) => (
              <span
                key={entry.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-[#0B0E14] px-2.5 py-1 text-[11px] text-slate-300 tabular-nums"
              >
                {entry.date.slice(5)}: <strong>{entry.weight}</strong> {entry.unit}
                <button
                  type="button"
                  onClick={() => onDeleteBodyweightEntry(entry.id)}
                  aria-label={`Remove weigh-in from ${entry.date}`}
                  className="text-slate-400 hover:text-rose-400"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Physique Tape Measurements & V-Taper Symmetry */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Ruler className="h-4 w-4 text-emerald-400" />
            Physique Tape &amp; V-Taper Symmetry
          </div>
          <button
            type="button"
            onClick={() => setShowPhysiqueForm((o) => !o)}
            className="flex h-8 shrink-0 items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2.5 text-[11px] font-bold text-emerald-300"
          >
            <Plus className="h-3.5 w-3.5" />
            {showPhysiqueForm ? 'Close' : 'Log Tape'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3">
            <div className="text-[10px] text-slate-400">Shoulder : Waist Ratio</div>
            <div className="mt-0.5 text-lg font-bold text-emerald-300 tabular-nums">
              {physiqueReport.shoulderToWaistRatio !== null
                ? `${physiqueReport.shoulderToWaistRatio}:1`
                : '—'}
            </div>
            <div className="text-[10px] text-slate-400">Classic target ≥1.55:1</div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3">
            <div className="text-[10px] text-slate-400">Chest – Waist Drop</div>
            <div className="mt-0.5 text-lg font-bold text-white tabular-nums">
              {physiqueReport.chestToWaistDiff !== null
                ? `${physiqueReport.chestToWaistDiff > 0 ? '+' : ''}${physiqueReport.chestToWaistDiff} ${lengthUnit}`
                : '—'}
            </div>
            <div className="text-[10px] text-slate-400">
              {physiqueReport.entryCount} check-in{physiqueReport.entryCount === 1 ? '' : 's'} logged
            </div>
          </div>
        </div>

        <p className="rounded-xl border border-slate-800 bg-[#0B0E14] px-3 py-2 text-[11px] text-slate-300">
          {physiqueReport.vTaperLabel}
        </p>

        {physiqueReport.recompDetected && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-3 py-2 text-[11px] font-semibold text-emerald-200">
            True Body Recomposition Detected: waist tightened ({physiqueReport.deltas.waist} {lengthUnit}) while lean muscle sites expanded!
          </div>
        )}

        {physiqueReport.asymmetryAlerts.map((al) => (
          <div
            key={al.limb}
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-100"
          >
            <div className="font-bold text-amber-300">
              {al.limb} Asymmetry Alert (L {al.left} vs R {al.right} {lengthUnit})
            </div>
            <p className="mt-0.5 text-slate-200">{al.recommendation}</p>
          </div>
        ))}

        {showPhysiqueForm && (
          <div className="space-y-2.5 rounded-2xl border border-emerald-500/35 bg-[#0B0E14] p-3">
            <div className="text-[11px] font-semibold text-emerald-300">
              Enter Measurements ({lengthUnit}) — fill any sites you tracked today
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[10px] text-slate-400">
                Shoulders
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeShoulders}
                  onChange={(e) => setTapeShoulders(e.target.value)}
                  aria-label="Shoulders measurement"
                  placeholder={lengthUnit === 'in' ? '48.0' : '122'}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
              <label className="text-[10px] text-slate-400">
                Chest
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeChest}
                  onChange={(e) => setTapeChest(e.target.value)}
                  aria-label="Chest measurement"
                  placeholder={lengthUnit === 'in' ? '44.0' : '112'}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
              <label className="text-[10px] text-slate-400">
                Waist
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeWaist}
                  onChange={(e) => setTapeWaist(e.target.value)}
                  aria-label="Waist measurement"
                  placeholder={lengthUnit === 'in' ? '32.0' : '81'}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-slate-400">
                Arm Left ({lengthUnit})
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeArmL}
                  onChange={(e) => setTapeArmL(e.target.value)}
                  aria-label="Left arm measurement"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
              <label className="text-[10px] text-slate-400">
                Arm Right ({lengthUnit})
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeArmR}
                  onChange={(e) => setTapeArmR(e.target.value)}
                  aria-label="Right arm measurement"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
              <label className="text-[10px] text-slate-400">
                Thigh Left ({lengthUnit})
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeThighL}
                  onChange={(e) => setTapeThighL(e.target.value)}
                  aria-label="Left thigh measurement"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
              <label className="text-[10px] text-slate-400">
                Thigh Right ({lengthUnit})
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeThighR}
                  onChange={(e) => setTapeThighR(e.target.value)}
                  aria-label="Right thigh measurement"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
              <label className="text-[10px] text-slate-400">
                Calf Left ({lengthUnit})
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeCalfL}
                  onChange={(e) => setTapeCalfL(e.target.value)}
                  aria-label="Left calf measurement"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
              <label className="text-[10px] text-slate-400">
                Calf Right ({lengthUnit})
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={tapeCalfR}
                  onChange={(e) => setTapeCalfR(e.target.value)}
                  aria-label="Right calf measurement"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-bold text-white tabular-nums"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={handleSavePhysique}
              className="h-10 w-full rounded-xl bg-emerald-500 text-xs font-bold text-slate-950"
            >
              Save Tape Measurements
            </button>
          </div>
        )}

        {physiqueLog.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {physiqueLog.slice(-3).reverse().map((entry) => (
              <span
                key={entry.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-[#0B0E14] px-2.5 py-1 text-[11px] text-slate-300 tabular-nums"
              >
                {entry.date.slice(5)}
                {entry.waist ? ` • W ${entry.waist}` : ''}
                {entry.shoulders ? ` • S ${entry.shoulders}` : ''}
                <button
                  type="button"
                  onClick={() => onDeletePhysiqueEntry(entry.id)}
                  aria-label={`Remove physique check-in from ${entry.date}`}
                  className="text-slate-400 hover:text-rose-400"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Growth Attribution Engine (n-of-1 Lab) */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <TrendingUp className="h-4 w-4 text-violet-400" />
            Growth Attribution Engine (n-of-1 Lab)
          </div>
          <span className="rounded-full border border-violet-500/35 bg-violet-500/12 px-2.5 py-0.5 text-[10px] font-bold text-violet-200 tabular-nums">
            {growthAttribution.windowsAnalyzed} block{growthAttribution.windowsAnalyzed === 1 ? '' : 's'}
          </span>
        </div>

        <p className="rounded-xl border border-slate-800 bg-[#0B0E14] px-3 py-2 text-[11px] text-slate-300">
          {growthAttribution.pumpCorrelationNote}
        </p>

        {growthAttribution.ready ? (
          <div className="space-y-2">
            {growthAttribution.items.slice(0, 6).map((item) => (
              <div
                key={item.exerciseId}
                className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">{item.exerciseName}</span>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      item.verdict === 'top_grower'
                        ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                        : item.verdict === 'low_return'
                          ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                          : 'border-sky-500/40 bg-sky-500/12 text-sky-200'
                    }`}
                  >
                    {item.verdict === 'top_grower'
                      ? 'Top Grower'
                      : item.verdict === 'low_return'
                        ? 'Low Return'
                        : 'Solid'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">{item.summary}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-800 bg-[#0B0E14] px-3 py-2.5 text-[11px] text-slate-400">
            Log at least 2 tape check-ins above with completed workouts between them to see which
            specific exercises produced the highest measured site growth per 10 sets.
          </div>
        )}
      </div>

      {/* Periodized Macro & Calorie Coach (Training vs Rest Day Carb Cycling) */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Utensils className="h-4 w-4 text-emerald-400" />
            Periodized Macro &amp; Calorie Coach
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-[11px] text-slate-400">BW ({profile.unit})</label>
            <input
              type="number"
              inputMode="decimal"
              aria-label="Bodyweight for protein targets"
              value={profile.bodyweight ?? (profile.unit === 'lb' ? 185 : 84)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  onUpdateProfile({ ...profile, bodyweight: v });
                }
              }}
              className="h-8 w-16 rounded-lg border border-slate-700 bg-[#0B0E14] px-2 text-center text-xs font-bold text-white tabular-nums"
            />
          </div>
        </div>

        {/* Nutrition Goal Phase Selector */}
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'lean_bulk', label: 'Lean Bulk' },
              { id: 'recomp', label: 'Recomp' },
              { id: 'cut', label: 'Spare Cut' },
            ] as { id: NutritionGoal; label: string }[]
          ).map((g) => {
            const active = (profile.nutritionGoal ?? 'recomp') === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => onUpdateProfile({ ...profile, nutritionGoal: g.id })}
                className={`h-9 rounded-xl border text-xs font-bold transition ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-800 bg-[#0B0E14] text-slate-400 hover:text-slate-200'
                }`}
              >
                {g.label}
              </button>
            );
          })}
        </div>

        {/* Training Day vs Rest Day Macros */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-emerald-500/30 bg-[#0B0E14] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              Training Day
            </div>
            <div className="mt-0.5 text-base font-bold text-white tabular-nums">
              {periodizedMacros.trainingDay.calories.toLocaleString()} kcal
            </div>
            <div className="mt-1 text-[11px] text-slate-300 tabular-nums">
              P {periodizedMacros.trainingDay.proteinG}g • C{' '}
              {periodizedMacros.trainingDay.carbsG}g • F{' '}
              {periodizedMacros.trainingDay.fatG}g
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
              Rest Day
            </div>
            <div className="mt-0.5 text-base font-bold text-white tabular-nums">
              {periodizedMacros.restDay.calories.toLocaleString()} kcal
            </div>
            <div className="mt-1 text-[11px] text-slate-300 tabular-nums">
              P {periodizedMacros.restDay.proteinG}g • C {periodizedMacros.restDay.carbsG}g
              • F {periodizedMacros.restDay.fatG}g
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2">
            <div className="text-[10px] text-slate-400">Per Meal (×4)</div>
            <div className="mt-0.5 text-xs font-bold text-emerald-300 tabular-nums">
              ~{periodizedMacros.perMealProteinG}g protein
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2">
            <div className="text-[10px] text-slate-400">Hydration</div>
            <div className="mt-0.5 text-xs font-bold text-sky-300 tabular-nums">
              {periodizedMacros.hydrationLiters} L/day
            </div>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2">
            <div className="text-[10px] text-slate-400">Creatine</div>
            <div className="mt-0.5 text-xs font-bold text-white tabular-nums">
              5 g/day
            </div>
          </div>
        </div>

        {/* Today's Protein & Calorie Intake Tracker */}
        {onLogDailyNutrition && (() => {
          const todayDate = getLocalIsoDate();
          const trainedToday =
            Boolean(scheduleStatus?.isTrainingDayToday) ||
            allMesocycles.some((m) =>
              m.sessions.some(
                (s) =>
                  (isoTimestampToLocalDate(s.completedAt) === todayDate ||
                    isoTimestampToLocalDate(s.startedAt) === todayDate ||
                    s.scheduledDate === todayDate) &&
                  s.status !== 'skipped'
              )
            );
          const isTrainTarget =
            nutritionDayOverride === 'training' ||
            (nutritionDayOverride === 'auto' && trainedToday);
          const activeTarget = isTrainTarget
            ? periodizedMacros.trainingDay
            : periodizedMacros.restDay;
          const pTarget = activeTarget.proteinG;
          const cTarget = activeTarget.calories;
          const pPct = Math.min(100, Math.round((todayNutrition.proteinG / Math.max(1, pTarget)) * 100));
          const cPct = Math.min(100, Math.round((todayNutrition.calories / Math.max(1, cTarget)) * 100));
          return (
            <div className="rounded-2xl border border-emerald-500/30 bg-[#0B0E14] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-white">Today&apos;s Protein &amp; Calories</span>
                <div className="flex items-center gap-1.5">
                  <div className="flex rounded-lg border border-slate-700 bg-[#141923] p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setNutritionDayOverride('training')}
                      className={`h-9 rounded-md px-2.5 ${
                        isTrainTarget ? 'bg-emerald-500 text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      Train Day
                    </button>
                    <button
                      type="button"
                      onClick={() => setNutritionDayOverride('rest')}
                      className={`h-9 rounded-md px-2.5 ${
                        !isTrainTarget ? 'bg-sky-500 text-slate-950' : 'text-slate-300'
                      }`}
                    >
                      Rest Day
                    </button>
                  </div>
                  {(todayNutrition.proteinG > 0 || todayNutrition.calories > 0) && (
                    <button
                      type="button"
                      onClick={() => onLogDailyNutrition({ reset: true })}
                      className="text-[10px] font-semibold text-slate-400 hover:text-rose-300"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5 text-[11px] tabular-nums">
                <div>
                  <div className="flex justify-between">
                    <span className="text-slate-300">Protein</span>
                    <span className="font-bold text-emerald-300">
                      {todayNutrition.proteinG}g / {pTarget}g ({pPct}%)
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${pPct}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between">
                    <span className="text-slate-300">Calories</span>
                    <span className="font-bold text-sky-300">
                      {todayNutrition.calories} / {cTarget} kcal ({cPct}%)
                    </span>
                  </div>
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-sky-500 transition-all"
                      style={{ width: `${cPct}%` }}
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => onLogDailyNutrition({ proteinG: 30, calories: 160 })}
                  className="h-11 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-xs font-bold text-emerald-200 tabular-nums"
                >
                  +30g P
                </button>
                <button
                  type="button"
                  onClick={() => onLogDailyNutrition({ proteinG: 45, calories: 260 })}
                  className="h-11 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-xs font-bold text-emerald-200 tabular-nums"
                >
                  +45g P
                </button>
                <button
                  type="button"
                  onClick={() => onLogDailyNutrition({ calories: 300 })}
                  className="h-11 rounded-xl border border-sky-500/40 bg-sky-500/15 text-xs font-bold text-sky-200 tabular-nums"
                >
                  +300 cal
                </button>
                <button
                  type="button"
                  onClick={() => onLogDailyNutrition({ calories: 500 })}
                  className="h-11 rounded-xl border border-sky-500/40 bg-sky-500/15 text-xs font-bold text-sky-200 tabular-nums"
                >
                  +500 cal
                </button>
              </div>
            </div>
          );
        })()}

        <p className="rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-[11px] text-emerald-100">
          {periodizedMacros.adaptiveCoachNote}
        </p>
        <p className="text-[11px] text-slate-400">{nutrition.anabolicNote}</p>

        {/* Collapsible Peri-Workout Timing & Tier-1 Supplements */}
        <div className="border-t border-white/[0.06] pt-2.5">
          <button
            type="button"
            onClick={() => setShowPeriProtocol((v) => !v)}
            className="flex w-full items-center justify-between text-left text-xs font-semibold text-emerald-300"
          >
            <span>Peri-Workout Timing &amp; Tier-1 Supplements</span>
            {showPeriProtocol ? (
              <ChevronUp className="h-4 w-4 text-slate-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-400" />
            )}
          </button>
          {showPeriProtocol && (
            <div className="mt-2.5 space-y-2 text-[11px]">
              <div className="rounded-xl border border-white/[0.06] bg-[#0B0E14] p-2.5 space-y-1.5 text-slate-300">
                <div>
                  <strong className="text-white">Pre:</strong> {periProtocol.preWorkout}
                </div>
                <div>
                  <strong className="text-white">Post:</strong> {periProtocol.postWorkout}
                </div>
                <div>
                  <strong className="text-white">Pre-Bed:</strong> {periProtocol.preBed}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {periProtocol.supplements.map((sup) => (
                  <div
                    key={sup.name}
                    className="rounded-xl border border-white/[0.06] bg-[#0B0E14] px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{sup.name}</span>
                      <span className="font-semibold text-emerald-300 tabular-nums">
                        {sup.dose}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-400">{sup.note}</p>
                  </div>
                ))}
              </div>
              <p className="text-[10px] italic text-slate-400">{periProtocol.skipList}</p>
            </div>
          )}
        </div>
      </div>

      {/* Private On-Device Progress Photos Vault */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Camera className="h-4 w-4 text-violet-400" />
            Private Progress Photos
          </div>
          <span className="rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
            100% On-Device
          </span>
        </div>
        <p className="text-[11px] text-slate-400">
          Stored strictly locally in IndexedDB — never uploaded to any cloud. Compare your earliest
          vs. latest check-in side by side.
        </p>

        <div className="flex items-center justify-between gap-2">
          <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-0.5">
            {(['front', 'side', 'back'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPhotoPose(p)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize ${
                  photoPose === p ? 'bg-violet-500 text-slate-950' : 'text-slate-400'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-violet-500 px-3 text-xs font-bold text-slate-950"
          >
            <Camera className="h-3.5 w-3.5" />
            Add Photo
          </button>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handlePhotoUpload}
          />
        </div>

        {photoError && <p className="text-[11px] text-rose-400">{photoError}</p>}

        {progressPhotos.length >= 2 && (() => {
          const samePose = progressPhotos.filter((p) => p.pose === photoPose);
          const pair =
            samePose.length >= 2
              ? [samePose[0], samePose[samePose.length - 1]]
              : [progressPhotos[0], progressPhotos[progressPhotos.length - 1]];
          return (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-violet-200">
                Before / After Comparison ({samePose.length >= 2 ? `${photoPose} pose` : 'earliest vs latest'})
              </div>
              <div className="grid grid-cols-2 gap-2">
                {pair.map((ph, idx) => (
                  <div
                    key={`cmp-${ph.id}-${idx}`}
                    className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0B0E14]"
                  >
                    <img
                      src={ph.dataUrl}
                      alt={`${idx === 0 ? 'Before' : 'Latest'} ${ph.pose} progress photo`}
                      className="h-40 w-full object-cover"
                    />
                    <div className="px-2 py-1 text-[10px] text-slate-300 tabular-nums">
                      <strong>{idx === 0 ? 'Start' : 'Latest'}</strong> • {ph.date.slice(5)} ({ph.pose})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {progressPhotos.length > 0 ? (
          <div className="grid grid-cols-3 gap-2">
            {progressPhotos.slice(-6).reverse().map((ph) => (
              <div
                key={ph.id}
                className="relative overflow-hidden rounded-xl border border-slate-800 bg-[#0B0E14]"
              >
                <img
                  src={ph.dataUrl}
                  alt={`${ph.pose} check-in on ${ph.date}`}
                  className="h-24 w-full object-cover"
                />
                <div className="px-1.5 py-1 text-[9.5px] text-slate-300 tabular-nums">
                  {ph.date.slice(5)} • {ph.pose}
                </div>
                {onDeleteProgressPhoto && (
                  <button
                    type="button"
                    onClick={() => onDeleteProgressPhoto(ph.id)}
                    aria-label={`Delete photo from ${ph.date}`}
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-black/70 text-slate-200 hover:text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-800 bg-[#0B0E14] px-3 py-2.5 text-[11px] text-slate-400">
            Tap <strong>Add Photo</strong> to capture a private Front, Side, or Back check-in directly
            on your Pixel 8 Pro.
          </div>
        )}
      </div>
        </>
      )}

      {coachTab === 'volume' && (
        <>
      {/* 5-Second Daily Hypertrophy Recovery Pillars Check-In */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">Daily Recovery Pillars</h2>
            <p className="text-[11px] text-slate-400">
              Non-lifting drivers of MPS, tendon healing &amp; MRV
            </p>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-400/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 tabular-nums">
            {recoveryCompliance.daysLogged7d > 0
              ? `${recoveryCompliance.overallScorePct}% (7d)`
              : 'Log Today'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { key: 'sleep7h', label: '7h+ Sleep', pct: recoveryCompliance.sleepPct },
              { key: 'proteinBoluses', label: '3–4× Leucine Meals', pct: recoveryCompliance.proteinPct },
              { key: 'creatine', label: '5g Creatine', pct: recoveryCompliance.creatinePct },
              { key: 'hydration', label: 'Hydration Goal', pct: recoveryCompliance.hydrationPct },
              { key: 'steps7k', label: '7k+ Steps (NEAT)', pct: recoveryCompliance.stepsPct },
            ] as const
          ).map((item) => {
            const checked = todayRecovery[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onToggleDailyRecovery(item.key)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[11px] font-semibold transition ${
                  item.key === 'steps7k' ? 'col-span-2' : ''
                } ${
                  checked
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/[0.08] bg-[#0B0E14] text-slate-300 hover:border-white/[0.16]'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span className="shrink-0 text-[10px] font-bold tabular-nums opacity-85">
                  {checked ? '✓' : recoveryCompliance.daysLogged7d > 0 ? `${item.pct}%` : '○'}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] leading-relaxed text-slate-300">
          {recoveryCompliance.insight}
        </p>
      </div>

      {/* Regional Biomechanics, Rep-Zone Spectrum & Frequency Efficiency */}
      {currentWeekSessions.length > 0 && (
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3.5">
          <div>
            <h2 className="text-sm font-bold text-white">
              Biomechanics, Rep Spectrum &amp; Frequency Audit
            </h2>
            <p className="text-[11px] text-slate-400">
              Maeo (2021/2023) • Kassiano (2023) • Schoenfeld (2021) • Pelland (2024/2025)
            </p>
          </div>

          {/* Resistance Profile Mix */}
          <div className="rounded-2xl border border-white/[0.06] bg-[#0B0E14] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-200">
                Resistance Profile Mix
              </span>
              <span className="shrink-0 whitespace-nowrap font-bold text-violet-300 tabular-nums">
                {regionalCoverage.lengthenedPct}% stretched
              </span>
            </div>
            {(() => {
              const totalBio =
                regionalCoverage.lengthenedSets +
                regionalCoverage.midRangeSets +
                regionalCoverage.shortenedSets;
              const stretchW = totalBio > 0 ? Math.round((regionalCoverage.lengthenedSets / totalBio) * 100) : 0;
              const midW = totalBio > 0 ? Math.round((regionalCoverage.midRangeSets / totalBio) * 100) : 0;
              const peakW = totalBio > 0 && regionalCoverage.shortenedSets > 0 ? Math.max(0, 100 - stretchW - midW) : 0;
              return (
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  {stretchW > 0 && (
                    <div className="bg-violet-400" style={{ width: `${stretchW}%` }} />
                  )}
                  {midW > 0 && (
                    <div className="bg-sky-400" style={{ width: `${midW}%` }} />
                  )}
                  {peakW > 0 && (
                    <div className="bg-amber-400/80" style={{ width: `${peakW}%` }} />
                  )}
                </div>
              );
            })()}
            <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
              <span className="text-violet-300">
                Stretch: {regionalCoverage.lengthenedSets} sets
              </span>
              <span className="text-sky-300">
                Mid-Range: {regionalCoverage.midRangeSets} sets
              </span>
              <span className="text-amber-300">
                Peak: {regionalCoverage.shortenedSets} sets
              </span>
            </div>
          </div>

          {/* Regional Sub-Head Gaps */}
          {regionalCoverage.gaps.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-amber-300">
                Regional Sub-Head Opportunities ({regionalCoverage.gaps.length})
              </div>
              {regionalCoverage.gaps.slice(0, 4).map((gap) => (
                <div
                  key={`${gap.muscle}-${gap.missingHead}`}
                  className="rounded-xl border border-amber-400/20 bg-amber-500/8 px-3 py-2 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-200">{gap.missingHead}</span>
                    <span className="text-[9.5px] text-slate-400">{gap.citation}</span>
                  </div>
                  <p className="mt-0.5 text-slate-300">{gap.recommendation}</p>
                  {onBrowseLibraryForGap && (
                    <button
                      type="button"
                      onClick={() =>
                        onBrowseLibraryForGap(gap.muscle, 'lengthened', gap.filterQuery)
                      }
                      className="mt-2 inline-flex items-center gap-1 rounded-lg border border-violet-400/35 bg-violet-500/15 px-2.5 py-1 text-[10.5px] font-bold text-violet-200 hover:bg-violet-500/25"
                    >
                      Find {MUSCLE_LABELS[gap.muscle]} Stretch Lifts →
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/8 px-3 py-2 text-[11px] text-emerald-200">
              Complete regional sub-head coverage across all trained muscles this week!
            </div>
          )}

          {/* Rep-Zone Spectrum */}
          <div className="rounded-2xl border border-white/[0.06] bg-[#0B0E14] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-200">
                Hypertrophy Rep-Zone Spectrum (5–30)
              </span>
              <span className="text-[10px] text-slate-400 tabular-nums">
                {repZoneDist.totalSets} sets
              </span>
            </div>
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
              {repZoneDist.lowModPct > 0 && (
                <div
                  className="bg-amber-400"
                  style={{ width: `${repZoneDist.lowModPct}%` }}
                />
              )}
              {repZoneDist.classicPct > 0 && (
                <div
                  className="bg-emerald-400"
                  style={{ width: `${repZoneDist.classicPct}%` }}
                />
              )}
              {repZoneDist.metabolicPct > 0 && (
                <div
                  className="bg-sky-400"
                  style={{ width: `${repZoneDist.metabolicPct}%` }}
                />
              )}
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400 tabular-nums">
              <span className="text-amber-300">5–9r: {repZoneDist.lowModPct}%</span>
              <span className="text-emerald-300">10–15r: {repZoneDist.classicPct}%</span>
              <span className="text-sky-300">16–30r: {repZoneDist.metabolicPct}%</span>
            </div>
            <p className="text-[10.5px] text-slate-300">{repZoneDist.verdict}</p>
          </div>

          {/* Pelland Frequency & Diminishing Returns */}
          <div className="rounded-2xl border border-white/[0.06] bg-[#0B0E14] p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-200">
                Per-Session Marginal Efficiency (Pelland)
              </span>
              <span
                className={`font-bold tabular-nums ${
                  frequencyAudit.avgEfficiencyPct >= 90
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                {frequencyAudit.avgEfficiencyPct}%
              </span>
            </div>
            {frequencyAudit.alerts.length > 0 ? (
              frequencyAudit.alerts.slice(0, 3).map((al) => (
                <p key={al.muscle} className="text-[10.5px] text-amber-200">
                  • {al.advice}
                </p>
              ))
            ) : (
              <p className="text-[10.5px] text-slate-300">
                Optimal weekly volume distribution — minimal single-session diminishing returns across all muscles.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Intra-Muscular Functional Divisions Heat Map (17 Divisions — Collapsible) */}
      {(() => {
        const open = isCoachCardOpen('intraDivisions', false);
        const activeDivs = intraDivisions.reduce(
          (sum, r) => sum + r.divisions.filter((d) => d.status !== 'dormant').length,
          0
        );
        return (
          <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
            <button
              type="button"
              onClick={() => toggleCoachCard('intraDivisions', open)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
            >
              <div>
                <h2 className="text-sm font-bold text-white">
                  Intra-Muscular Functional Divisions Heat Map
                </h2>
                <p className="text-xs text-slate-400">
                  {activeDivs}/17 fiber divisions active this week
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-full border border-violet-500/35 bg-violet-500/12 px-2.5 py-0.5 text-[11px] font-bold text-violet-200 tabular-nums">
                  {activeDivs}/17
                </span>
                {open ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </div>
            </button>

            {open && (
              <div className="space-y-2.5">
                {intraDivisions.map((row) => (
                  <div
                    key={row.muscle}
                    className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white">{row.muscleLabel}</span>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {row.coveragePct}% covered • {row.totalSets} sets
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {row.divisions.map((div) => {
                        const tone =
                          div.status === 'active'
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                            : div.status === 'low'
                              ? 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                              : 'border-slate-700 bg-[#141923] text-slate-300';
                        return (
                          <div
                            key={div.id}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold ${tone}`}
                          >
                            <span>{div.label}</span>
                            <span className="opacity-85 tabular-nums">{div.sets}s</span>
                            {div.status === 'dormant' && onBrowseLibraryForGap && (
                              <button
                                type="button"
                                onClick={() =>
                                  onBrowseLibraryForGap(
                                    row.muscle,
                                    div.targetProfile === 'all' ? 'lengthened' : div.targetProfile,
                                    div.filterQuery
                                  )
                                }
                                className="ml-0.5 h-8 rounded-lg bg-violet-500/25 px-2.5 text-[11px] font-bold text-violet-200 hover:bg-violet-500/40"
                              >
                                Target →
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
        );
      })()}

      {/* Fiber-Type Decay Profiler (Collapsible) */}
      {(() => {
        const open = isCoachCardOpen('fiberProfile', false);
        return (
          <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
            <button
              type="button"
              onClick={() => toggleCoachCard('fiberProfile', open)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Activity className="h-4 w-4 text-sky-400" />
                Fiber-Type Decay Profiler
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-0.5 text-[11px] font-bold text-slate-200 tabular-nums">
                  {fiberProfile.totalSamples} sample{fiberProfile.totalSamples === 1 ? '' : 's'}
                </span>
                {open ? (
                  <ChevronUp className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                )}
              </div>
            </button>

            {open && (
              fiberProfile.items.length > 0 ? (
                <div className="space-y-2">
                  {fiberProfile.items.map((item) => (
                    <div
                      key={item.muscle}
                      className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{MUSCLE_LABELS[item.muscle]}</span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                            item.profile === 'fast_twitch'
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                              : item.profile === 'slow_twitch'
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                                : 'border-sky-500/40 bg-sky-500/15 text-sky-200'
                          }`}
                        >
                          {item.label} • {item.recommendedRepRange}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300">{item.rationale}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-slate-700 bg-[#0B0E14] px-3 py-2.5 text-xs text-slate-300">
                  Use <strong>Velocity RIR</strong> inside exercise Tools (or complete 2+ constant-load
                  working sets per muscle) to profile your fast- vs. slow-twitch fatigue curves and
                  optimal rep ranges.
                </p>
              )
            )}
          </div>
        );
      })()}

      {/* Weekly Volume Landmarks (Direct + 0.5x Fractional Synergists) */}
      {effectiveVolumeRows.length > 0 && (
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">
                Adapted Weekly Volume Landmarks
              </h2>
              <p className="text-[11px] text-slate-400">
                {volumeMode === 'effective'
                  ? 'Direct (1.0×) + Synergist (0.5×) effective sets vs. adapted MEV → MRV.'
                  : 'Direct primary sets only vs. your age & joint-adapted MEV → MRV.'}
              </p>
            </div>
            <div className="flex rounded-xl border border-slate-800 bg-[#0B0E14] p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setVolumeMode('effective')}
                className={`rounded-lg px-2 py-1 transition ${
                  volumeMode === 'effective'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400'
                }`}
              >
                Effective (1+0.5×)
              </button>
              <button
                type="button"
                onClick={() => setVolumeMode('direct')}
                className={`rounded-lg px-2 py-1 transition ${
                  volumeMode === 'direct'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400'
                }`}
              >
                Direct Only
              </button>
            </div>
          </div>

          <MuscleBodyMap
            rows={calibratedEffectiveVolumeRows}
            mode={volumeMode}
            todaySorenessRatings={todaySorenessRatings}
            recoveryCurves={recoveryCurves}
          />

          <div className="space-y-3">
            {effectiveVolumeRows
              .filter((r) => (volumeMode === 'direct' ? r.directSets > 0 : true))
              .map(({ muscle, directSets, indirectSets, effectiveSets, landmarks: baseLandmarks }) => {
                const cal = calibratedByMuscle.get(muscle);
                const landmarks = cal ? cal.calibrated : baseLandmarks;
                const shownSets =
                  volumeMode === 'effective' ? effectiveSets : directSets;
                const maxBar = Math.max(landmarks.mrv + 2, shownSets);
                const directPct = Math.min(100, (directSets / maxBar) * 100);
                const indirectPct =
                  volumeMode === 'effective'
                    ? Math.min(100 - directPct, (indirectSets / maxBar) * 100)
                    : 0;
                const mevPct = (landmarks.mev / maxBar) * 100;
                const mrvPct = (landmarks.mrv / maxBar) * 100;

                const statusColor =
                  shownSets > landmarks.mrv
                    ? 'bg-rose-500'
                    : shownSets >= landmarks.mev
                      ? 'bg-emerald-500'
                      : 'bg-amber-400';

                return (
                  <div key={muscle} className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-white">
                        {MUSCLE_LABELS[muscle]}
                        {cal && cal.sampleWeeks >= 2 && cal.mrvShift !== 0 && (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-300 tabular-nums">
                            Learned {cal.mrvShift > 0 ? `+${cal.mrvShift}` : cal.mrvShift} MRV
                          </span>
                        )}
                      </span>
                      <span className="text-slate-300 tabular-nums">
                        <strong>{shownSets}</strong>{' '}
                        {volumeMode === 'effective' && indirectSets > 0 ? (
                          <span className="text-[11px] text-emerald-300/90">
                            ({directSets}+{indirectSets})
                          </span>
                        ) : (
                          'sets'
                        )}{' '}
                        <span className="text-slate-400">
                          (MEV {landmarks.mev} • MAV {landmarks.mav} • MRV {landmarks.mrv})
                        </span>
                      </span>
                    </div>
                    <div className="relative flex h-2.5 w-full overflow-hidden rounded-full bg-[#0B0E14]">
                      <div
                        className={`h-full transition-all ${statusColor}`}
                        style={{ width: `${directPct}%` }}
                      />
                      {indirectPct > 0 && (
                        <div
                          className="h-full bg-emerald-400/45 transition-all"
                          style={{ width: `${indirectPct}%` }}
                          title={`Indirect synergist sets: +${indirectSets}`}
                        />
                      )}
                      <div
                        className="absolute top-0 h-full w-0.5 bg-slate-400/70"
                        style={{ left: `${mevPct}%` }}
                        title={`MEV ${landmarks.mev}`}
                      />
                      <div
                        className="absolute top-0 h-full w-0.5 bg-rose-400/80"
                        style={{ left: `${mrvPct}%` }}
                        title={`MRV ${landmarks.mrv}`}
                      />
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}
        </>
      )}

      {coachTab === 'joints' && (
        <>
      {/* Personal Learned Recovery Curves & 10s Daily Soreness Tap */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Activity className="h-4 w-4 text-emerald-400" />
            Learned Recovery Curves &amp; 10s Soreness Tap
          </div>
          <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2 py-0.5 text-[10px] font-bold text-slate-300">
            Today
          </span>
        </div>
        <p className="text-[11px] text-slate-400">
          Tap any muscle to cycle today&apos;s soreness (Fresh → Mild → Sore → Wrecked). MesoWise
          learns your personal recovery hours and updates session spacing alerts.
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          {recoveryCurves.map((rc) => {
            const rating = todaySorenessRatings[rc.muscle] ?? 0;
            const ratingLabel =
              rating === 0
                ? 'Fresh'
                : rating === 1
                  ? 'Mild'
                  : rating === 2
                    ? 'Sore'
                    : 'Wrecked';
            const tone =
              rating === 3
                ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                : rating === 2
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                  : rating === 1
                    ? 'border-sky-500/45 bg-sky-500/12 text-sky-200'
                    : 'border-slate-800 bg-[#0B0E14] text-slate-300';
            return (
              <button
                key={rc.muscle}
                type="button"
                onClick={() => onToggleDailySoreness?.(rc.muscle)}
                className={`flex flex-col rounded-xl border p-2.5 text-left transition ${tone}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-bold text-white">
                    {MUSCLE_LABELS[rc.muscle]}
                  </span>
                  <span className="shrink-0 text-[10px] font-bold">{ratingLabel}</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] opacity-80 tabular-nums">
                  <span>
                    ~{rc.estimatedHours}h • {rc.recommendedFrequency}
                  </span>
                  {rc.confidence === 'learned' && (
                    <span className="rounded bg-emerald-500/20 px-1 text-[9px] font-bold text-emerald-300">
                      Learned
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Joint Flags, Pain Trend & Flare-Up Wizard */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            Joint Health &amp; Pain History
          </div>
          <button
            type="button"
            onClick={() => setShowFlareWizard((o) => !o)}
            className="flex h-8 shrink-0 items-center gap-1 rounded-xl border border-amber-500/45 bg-amber-500/15 px-2.5 text-[11px] font-bold text-amber-200"
          >
            <Plus className="h-3.5 w-3.5" />
            {showFlareWizard ? 'Close' : 'Log Joint Flare-Up'}
          </button>
        </div>

        {flareToast && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-3 py-2 text-[11px] font-semibold text-emerald-200">
            {flareToast}
          </div>
        )}

        {showFlareWizard && (
          <div className="space-y-2.5 rounded-2xl border border-amber-500/40 bg-[#0B0E14] p-3 text-xs">
            <div className="font-bold text-amber-200">
              Active Rehab &amp; Flare-Up Protocol
            </div>
            <p className="text-[11px] text-slate-300">
              Temporarily flags the joint, swaps high-stress lifts in this week, and scales loading sets to a 75% Return-to-Load Ramp (+1 RIR).
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-slate-400">
                Affected Joint
                <select
                  value={flareJoint}
                  onChange={(e) => setFlareJoint(e.target.value as JointRegion)}
                  aria-label="Affected joint for flare-up"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-semibold text-white"
                >
                  {ALL_JOINTS.map((j) => (
                    <option key={j} value={j}>
                      {JOINT_LABELS[j]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[10px] text-slate-400">
                Severity Tier
                <select
                  value={flareStatus}
                  onChange={(e) => setFlareStatus(e.target.value as JointStatus)}
                  aria-label="Joint flare-up severity"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs font-semibold text-white"
                >
                  <option value="sensitive">Sensitive (Modify)</option>
                  <option value="recovering">Recovering (75% Ramp)</option>
                  <option value="avoid">Avoid (Swap Out)</option>
                </select>
              </label>
            </div>
            <input
              type="text"
              value={flareNote}
              onChange={(e) => setFlareNote(e.target.value)}
              placeholder="Optional note (e.g. tweaked front delt on incline press)..."
              className="h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2.5 text-xs text-white placeholder:text-slate-400"
            />
            <button
              type="button"
              onClick={() => {
                onTriggerJointFlareUp(flareJoint, flareStatus, flareNote);
                setShowFlareWizard(false);
                setFlareNote('');
                setFlareToast(
                  `Flare-Up Guard activated for ${JOINT_LABELS[flareJoint]} (${JOINT_STATUS_LABELS[flareStatus]} + 75% Return Ramp).`
                );
              }}
              className="h-10 w-full rounded-xl bg-amber-500 text-xs font-bold text-slate-950"
            >
              Activate Flare-Up Guard &amp; 75% Return Ramp
            </button>
          </div>
        )}

        {jointPainTrend.length >= 2 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Peak Joint Pain Trend (0–10)</span>
              <span>Red dot = ≥4/10 flare</span>
            </div>
            <SimpleLineChart
              points={jointPainTrend.map((pt) => ({
                label: pt.label,
                value: pt.maxPain,
                alert: pt.maxPain >= 4,
              }))}
              unit="/10"
              yDomain={[0, 10]}
              tone="amber"
            />
          </div>
        )}

        {activeJoints.length === 0 ? (
          <p className="text-xs text-slate-400">
            All joints currently marked Healthy. Tap any joint in Profile if flare-ups occur.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {activeJoints.map((j) => (
              <span
                key={j}
                className="rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-200"
              >
                {JOINT_LABELS[j]}: {JOINT_STATUS_LABELS[profile.joints[j].status]}
              </span>
            ))}
          </div>
        )}

        {painHistory.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {painHistory.slice(-6).reverse().map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0B0E14] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-white">{ev.exerciseName}</div>
                  <div className="text-[11px] text-slate-400">
                    {JOINT_LABELS[ev.joint]} • {ev.actionTaken ?? 'Logged'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 font-bold tabular-nums ${
                      ev.painScore >= 5
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {ev.painScore}/10
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemovePainEvent(ev.id)}
                    aria-label={`Dismiss resolved pain event for ${ev.exerciseName}`}
                    className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800 text-slate-400 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Expandable Evidence-Based Hypertrophy Science Playbook */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <BookOpen className="h-4 w-4 text-emerald-400" />
          Evidence-Based Hypertrophy Science Playbook
        </div>
        <p className="text-[11px] text-slate-400">
          The 10 peer-reviewed exercise science &amp; rehab principles powering MesoWise&apos;s coaching engine.
        </p>

        <div className="space-y-1.5">
          {SCIENCE_PLAYBOOK.map((pillar) => {
            const open = openPlaybookId === pillar.id;
            return (
              <div
                key={pillar.id}
                className="rounded-2xl border border-slate-800 bg-[#0B0E14] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenPlaybookId(open ? null : pillar.id)}
                  className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white">{pillar.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      {pillar.summary}
                    </div>
                  </div>
                  {open ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                </button>
                {open && (
                  <div className="border-t border-slate-800 px-3.5 py-2.5 text-xs leading-relaxed text-slate-300">
                    {pillar.detail}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
