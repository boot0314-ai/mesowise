export type WeightUnit = 'lb' | 'kg';

export type LengthUnit = 'in' | 'cm';

export type MesoPhaseType = 'accumulation' | 'specialization' | 'resensitization';

export type NutritionGoal = 'lean_bulk' | 'recomp' | 'cut';

export type AgeTier = 'under_35' | '35_49' | '50_64' | '65_plus';

export type LimbRatioTier = 'short' | 'average' | 'long';

export type RibcageTier = 'shallow' | 'average' | 'deep';

export interface AnthropometryProfile {
  femurRatio: LimbRatioTier;
  armSpan: LimbRatioTier;
  ribcageDepth: RibcageTier;
  heightCm?: number;
  wingspanCm?: number;
  femurCm?: number;
  torsoCm?: number;
}

export type JointRegion =
  | 'shoulder'
  | 'lower_back'
  | 'knee'
  | 'elbow'
  | 'wrist'
  | 'hip'
  | 'neck'
  | 'ankle';

export type JointStatus = 'healthy' | 'sensitive' | 'recovering' | 'avoid';

export interface JointEntry {
  status: JointStatus;
  notes: string;
  painBaseline: number;
  /** Optional active return-to-load ramp weeks remaining after a logged joint flare-up */
  returnRampWeeksRemaining?: number;
}

export interface GymProfilePreset {
  id: string;
  name: string;
  subtitle: string;
  equipment: EquipmentType[];
}

export type EquipmentType =
  | 'barbell'
  | 'dumbbell'
  | 'cable'
  | 'machine'
  | 'smith'
  | 'bodyweight'
  | 'bands';

export type MuscleGroup =
  | 'chest'
  | 'back_lats'
  | 'back_upper'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'side_delts'
  | 'rear_delts'
  | 'front_delts'
  | 'biceps'
  | 'triceps'
  | 'calves'
  | 'abs';

export type ProgressionType = 'double' | 'weight' | 'rep' | 'none';

export type SetTechnique = 'straight' | 'myo_rep' | 'lengthened_partial' | 'drop_set';

export type ReadinessLevel = 'great' | 'normal' | 'low';

export interface SessionReadiness {
  sleep: ReadinessLevel;
  energy: ReadinessLevel;
  joints: ReadinessLevel;
  /** 0 (lowest) to 6 (highest) */
  score: number;
}

export interface BodyweightEntry {
  id: string;
  /** ISO date string YYYY-MM-DD */
  date: string;
  weight: number;
  unit: WeightUnit;
}

export interface PhysiqueEntry {
  id: string;
  /** ISO date string YYYY-MM-DD */
  date: string;
  unitLength: LengthUnit;
  shoulders?: number;
  chest?: number;
  waist?: number;
  armLeft?: number;
  armRight?: number;
  thighLeft?: number;
  thighRight?: number;
  calfLeft?: number;
  calfRight?: number;
}

export interface DailyRecoveryEntry {
  /** Local ISO date string YYYY-MM-DD */
  date: string;
  /** Hit 7+ hours of sleep */
  sleep7h: boolean;
  /** Hit target evenly spaced leucine-threshold protein meals (3-4+) */
  proteinBoluses: boolean;
  /** Took 5g creatine monohydrate */
  creatine: boolean;
  /** Hit daily hydration target */
  hydration: boolean;
  /** Hit 7,000+ daily steps / NEAT */
  steps7k: boolean;
}

export interface DailySorenessEntry {
  /** Local ISO date string YYYY-MM-DD */
  date: string;
  /** 0 = fresh, 1 = mild, 2 = sore, 3 = wrecked */
  ratings: Partial<Record<MuscleGroup, 0 | 1 | 2 | 3>>;
}

export interface VelocityLogEntry {
  id: string;
  timestamp: string;
  exerciseId: string;
  muscle: MuscleGroup;
  mode: 'camera' | 'tap';
  repsDetected: number;
  peakVelocity: number;
  velocityLossPct: number;
  objectiveRir: number;
  repVelocities: number[];
}

export type AxialLoadLevel = 'none' | 'low' | 'moderate' | 'high';

export type MusclePriority = 'grow' | 'maintain' | 'low';

export interface ExerciseDefinition {
  id: string;
  name: string;
  primaryMuscle: MuscleGroup;
  secondaryMuscles: MuscleGroup[];
  equipment: EquipmentType;
  unilateral: boolean;
  defaultRepRange: {
    min: number;
    max: number;
  };
  defaultIncrementLb: number;
  defaultIncrementKg: number;
  /** Stimulus-to-Fatigue Ratio from 1 (poor) to 10 (elite local stimulus, low systemic/joint fatigue). */
  sfrScore: number;
  axialLoad: AxialLoadLevel;
  /** 0 = negligible, 1 = mild, 2 = moderate, 3 = high stress on joint */
  jointStress: Partial<Record<JointRegion, 0 | 1 | 2 | 3>>;
  /** Joints where 'recovering' or 'avoid' status triggers strong contraindication */
  contraindications: JointRegion[];
  swapGroup: string;
  eccentricCue: string;
  formNotes: string;
  isCustom?: boolean;
}

export interface DeloadConfig {
  weightRatio: number;
  repsRatio: number;
  setsRatio: number;
  dropLowPriority: boolean;
}

export interface AthleteProfile {
  unit: WeightUnit;
  ageTier: AgeTier;
  bodyweight?: number;
  /** Nutrition periodization phase for Training/Rest day calorie & macro coaching */
  nutritionGoal?: NutritionGoal;
  /** Caps final accumulation week at 1 RIR instead of 0 RIR to protect joints & CNS. */
  jointSafeRirFloor: boolean;
  joints: Record<JointRegion, JointEntry>;
  equipment: EquipmentType[];
  autoDownSetMode: boolean;
  includeWarmups: boolean;
  defaultRestSec: number;
  /** Whether the rest timer plays an audible chime (default true; vibration stays active). */
  restSoundEnabled?: boolean;
  /** Whether to fire a system Web Notification when the rest timer finishes in background. */
  restNotificationsEnabled?: boolean;
  /** Optional 10-second pre-rest "Get Ready" haptic & soft tone alert (default true). */
  restWarning10s?: boolean;
  /** Fixed dumbbell rack step size for micro-load rep/tempo bridging (default 5 lb / 2 kg). */
  dumbbellRackStepLb?: 2.5 | 5;
  dumbbellRackStepKg?: 1 | 2 | 2.5;
  /** Active gym equipment preset id (e.g. 'commercial', 'home_db', 'home_garage', 'hotel_travel'). */
  activeGymPresetId?: string;
  /** Custom gym plate inventory for the Plate Calculator (includes optional fractional micro-plates). */
  availablePlatesLb?: number[];
  availablePlatesKg?: number[];
  /** Individual skeletal leverage ratios for personalized moment-arm exercise scoring. */
  anthropometry?: AnthropometryProfile;
  /** Training experience tier used by the Smart Plan Generator. */
  experienceLevel?: ExperienceLevel;
  /** Preferred target workout duration in minutes for Smart Plan Generator. */
  targetSessionMinutes?: 30 | 45 | 60 | 75;
  /** Preferred effort readout scale: RIR, RPE, or both. */
  effortDisplay?: EffortDisplayMode;
  /** Accessibility: scales UI typography cleanly for easier gym-floor reading. */
  largeTextMode?: boolean;
  /** Accessibility: boosts card border & secondary text contrast. */
  highContrastMode?: boolean;
  /** Preferred training days of the week (0=Sun .. 6=Sat) for automatic schedule & missed-day tracking. */
  trainingWeekdays?: number[];
  /** Automatically detects and marks overdue untouched sessions as missed/skipped (default true). */
  autoSkipMissedDays?: boolean;
  /** Calendar days past scheduledDate before an untouched session is auto-marked missed (default 1). */
  autoSkipGraceDays?: 1 | 2;
  /** Local YYYY-MM-DD of the most recent completed Hands-On Daily Coach Check-In. */
  coachCheckInDate?: string;
  deloadConfig: DeloadConfig;
  onboardingComplete: boolean;
}

export interface SetLog {
  id: string;
  setNumber: number;
  isWarmup?: boolean;
  isDownSet?: boolean;
  technique?: SetTechnique;
  side?: 'both' | 'left' | 'right';
  targetWeight: number;
  targetRepsMin: number;
  targetRepsMax: number;
  targetRir: number;
  weight: number | null;
  reps: number | null;
  /** Optional independent left/right reps on unilateral exercises for symmetry & rehab tracking */
  leftReps?: number | null;
  rightReps?: number | null;
  rir: number | null;
  painScore: number;
  painJoint?: JointRegion;
  completed: boolean;
  completedAt?: string;
}

export interface MuscleGroupFeedback {
  muscle: MuscleGroup;
  /** 0: Never sore, 1: Mild healed fast, 2: Noticeable healed on time, 3: Still sore for next session */
  soreness: 0 | 1 | 2 | 3;
  /** 0: No pump, 1: Light pump, 2: Solid pump, 3: Huge skin-splitting pump */
  pump: 0 | 1 | 2 | 3;
  /** 0: Easy / Could do more, 1: Sweet spot, 2: Challenging, 3: Too much / Crushed */
  workload: 0 | 1 | 2 | 3;
  jointPainMax: number;
  painJoint?: JointRegion;
  /** Silbernagel 24-hour pain-monitoring check: false flags a next-day flare-up */
  settledWithin24h?: boolean;
  /** Liftosaur v4.1 normalized feedback scale (-2 to +2) */
  v4Rating: -2 | -1 | 0 | 1 | 2;
  /** Resulting weekly set adjustment */
  setsModifier: number;
  rationale: string;
}

export interface SessionExercise {
  id: string;
  exerciseId: string;
  muscle: MuscleGroup;
  progressionType: ProgressionType;
  targetMinReps: number;
  targetMaxReps: number;
  increment: number;
  startNumSets: number;
  numSets: number;
  lastWeight: number | null;
  weightIncreasedThisWeek: boolean;
  sets: SetLog[];
  swappedFromId?: string;
  swapReason?: string;
  coachNote?: string;
  eccentricOverride?: string;
  setupNotes?: string;
  /** Optional antagonist superset pair identifier (e.g. 'A', 'B') */
  supersetGroup?: string;
  /** Optional 1-tap local muscle pump / disruption rating (1-5) for personal SFR decay & growth attribution */
  pumpRating?: 1 | 2 | 3 | 4 | 5;
  /** Optional 1-tap joint wear / axial fatigue rating (1-5) for personal SFR decay & retirement */
  jointFatigueRating?: 1 | 2 | 3 | 4 | 5;
  /** True when added as a same-day Coach quick-fix/finisher so it won't permanently bloat Week 2+ unless promoted */
  isOneOffBonus?: boolean;
}

export interface WorkoutSession {
  id: string;
  mesoId: string;
  weekNumber: number;
  dayIndex: number;
  /** Original canonical dayIndex when this session was created by rescheduling a missed day */
  rescheduledFromDayIndex?: number;
  /** Local calendar date (YYYY-MM-DD) scheduled for this workout session */
  scheduledDate?: string;
  /** Tracks why a session was marked skipped so analytics & Coach treat auto-missed days accurately */
  skipReason?: 'auto_missed' | 'manual' | 'rescheduled_shift' | 'rescheduled_compress';
  /** ISO timestamp when MesoWise automatically detected & marked this session skipped */
  autoSkippedAt?: string;
  /** Local YYYY-MM-DD when user explicitly reopened/made up a skipped session (prevents same-day re-skip) */
  madeUpOnDate?: string;
  dayName: string;
  isDeload: boolean;
  isRecoverySession: boolean;
  isExpressSession?: boolean;
  expressMinutes?: 20 | 30 | 45;
  gymModeLabel?: string;
  /** Snapshot of original exercises before Recovery / Express / Today-Only Gym Mode */
  preAdapterExercises?: SessionExercise[];
  preAdapterTargetRir?: number;
  preAdapterStiffToday?: boolean;
  stiffToday?: boolean;
  readiness?: SessionReadiness;
  targetRir: number;
  status: 'planned' | 'in_progress' | 'completed' | 'skipped';
  startedAt?: string;
  completedAt?: string;
  sessionNote?: string;
  exercises: SessionExercise[];
  feedback: Record<string, MuscleGroupFeedback>;
}

export interface Mesocycle {
  id: string;
  name: string;
  templateId: string;
  totalWeeks: number;
  currentWeek: number;
  createdAt: string;
  status: 'active' | 'completed';
  phaseType?: MesoPhaseType;
  musclePriorities: Partial<Record<MuscleGroup, MusclePriority>>;
  sessions: WorkoutSession[];
}

export interface PainEvent {
  id: string;
  timestamp: string;
  exerciseId: string;
  exerciseName: string;
  joint: JointRegion;
  painScore: number;
  weight: number | null;
  reps: number | null;
  actionTaken?: string;
}

export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced';

export type EffortDisplayMode = 'rir' | 'rpe' | 'both';

export interface DailyNutritionEntry {
  date: string;
  proteinG: number;
  calories: number;
  carbsG?: number;
  fatG?: number;
}

export interface ProgressPhotoEntry {
  id: string;
  date: string;
  pose: 'front' | 'side' | 'back';
  dataUrl: string;
  bodyweight?: number;
  note?: string;
}

export interface PartnerSnapshot {
  id: string;
  displayName: string;
  exportedAt: string;
  guiltFreeStreakDays: number;
  adherencePct: number;
  workoutsLast30d: number;
  avgStimulusPct: number;
  topGainLabel: string;
  activeMesoName: string;
}

export interface AppState {
  profile: AthleteProfile;
  customExercises: ExerciseDefinition[];
  mesocycles: Mesocycle[];
  activeMesoId: string | null;
  painHistory: PainEvent[];
  exerciseNotes?: Record<string, string>;
  bodyweightLog?: BodyweightEntry[];
  physiqueLog?: PhysiqueEntry[];
  dailyRecoveryLog?: DailyRecoveryEntry[];
  dailySorenessLog?: DailySorenessEntry[];
  velocityLogs?: VelocityLogEntry[];
  dailyNutritionLog?: DailyNutritionEntry[];
  progressPhotos?: ProgressPhotoEntry[];
  partnerSnapshots?: PartnerSnapshot[];
  savedTemplates?: MesoTemplate[];
  customGymPresets?: GymProfilePreset[];
  lastExportedAt?: string;
}

export interface TemplateExerciseSlot {
  exerciseId: string;
  muscle: MuscleGroup;
  sets: number;
  progressionType: ProgressionType;
  repRange?: { min: number; max: number };
  supersetGroup?: string;
}

export interface TemplateDay {
  dayName: string;
  focusSummary: string;
  slots: TemplateExerciseSlot[];
}

export interface MesoTemplate {
  id: string;
  name: string;
  subtitle: string;
  daysPerWeek: number;
  recommendedWeeks: number;
  olderLifterFriendly: boolean;
  phaseType?: MesoPhaseType;
  description: string;
  defaultPriorities: Partial<Record<MuscleGroup, MusclePriority>>;
  days: TemplateDay[];
}

export interface VolumeLandmarks {
  mv: number;
  mev: number;
  mav: number;
  mrv: number;
  scaleFactor: number;
  notes: string;
}

export type SafetyLevel = 'safe' | 'modify' | 'caution' | 'avoid';

export interface SafetyAssessment {
  level: SafetyLevel;
  score: number;
  affectedJoints: JointRegion[];
  reasons: string[];
  tempoCue: string;
  repRangeShift: number;
  romGuidance?: string;
  finisherTip?: string;
}

export interface SwapCandidate {
  exercise: ExerciseDefinition;
  safety: SafetyAssessment;
  rankScore: number;
  rationale: string;
}

export interface SessionBriefingItem {
  exerciseId: string;
  exerciseName: string;
  level: SafetyLevel;
  headline: string;
  detail: string;
  topSwap?: SwapCandidate;
}

export interface SessionBriefing {
  overallStatus: SafetyLevel;
  headline: string;
  items: SessionBriefingItem[];
  deloadPrompt: { type: 'recovery_session' | 'early_deload'; reason: string } | null;
}
