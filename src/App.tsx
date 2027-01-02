import {
  Activity,
  BookOpen,
  Calendar,
  Dumbbell,
  RefreshCw,
  User,
  WifiOff,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { RestTimerBar } from './components/RestTimerBar';
import { BUILTIN_EXERCISES } from './data/exercises';
import { MESO_TEMPLATES } from './data/templates';
import { getLocalIsoDate, getSeedWeightFromHistory } from './engine/analytics';
import { autoRescheduleWeek, buildTimedExpressSession } from './engine/coachingSuite';
import {
  applyJointFlareUpToWeek,
  buildRecoverySession,
  generateNextMesocycle,
} from './engine/deload';
import type { ResistanceProfile } from './engine/hypertrophyScience';
import { assessExerciseSafety } from './engine/injuryAdvisor';
import { advanceToNextWeek, createMesocycleFromTemplate } from './engine/mesoGenerator';
import {
  convertWeight,
  generateWarmupSets,
  getEffectiveExerciseIncrement,
} from './engine/progression';
import { getAgeAdjustedRepRange } from './engine/rirAndMeso';
import {
  acknowledgeSkippedSession,
  applyCoachReEntryBuffer,
  applyCoachTrimSoreMuscles,
  buildHandsOnCoachDirectives,
  type CoachExecutableAction,
  reconcileMesocycleSchedule,
  remapActiveWeekSchedule,
  unskipAndMakeUpSession,
} from './engine/scheduleCoach';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { WorkoutScreen } from './screens/WorkoutScreen';
import {
  createInitialAppState,
  loadAppState,
  saveAppState,
  wipeAllLocalData,
} from './storage/db';
import {
  AppState,
  AthleteProfile,
  BodyweightEntry,
  DailyNutritionEntry,
  DailyRecoveryEntry,
  DailySorenessEntry,
  ExerciseDefinition,
  GymProfilePreset,
  JointRegion,
  JointStatus,
  Mesocycle,
  MesoTemplate,
  MuscleGroup,
  MusclePriority,
  PainEvent,
  PartnerSnapshot,
  PhysiqueEntry,
  ProgressPhotoEntry,
  SessionExercise,
  VelocityLogEntry,
  WorkoutSession,
} from './types/models';
import {
  releaseWakeLock,
  requestWakeLock,
  triggerRestCompleteFeedback,
  triggerRestWarningFeedback,
  unlockAudioContext,
  useAutoWakeLock,
  useOnlineStatus,
  useSwUpdateAvailable,
} from './utils/device';

// Lazy-load non-initial screens & builder to shrink cold-start JS bundle on Pixel 8 Pro
const MesoScreen = lazy(() =>
  import('./screens/MesoScreen').then((m) => ({ default: m.MesoScreen }))
);
const CoachScreen = lazy(() =>
  import('./screens/CoachScreen').then((m) => ({ default: m.CoachScreen }))
);
const LibraryScreen = lazy(() =>
  import('./screens/LibraryScreen').then((m) => ({ default: m.LibraryScreen }))
);
const ProfileScreen = lazy(() =>
  import('./screens/ProfileScreen').then((m) => ({ default: m.ProfileScreen }))
);
const MesoBuilderModal = lazy(() =>
  import('./components/MesoBuilderModal').then((m) => ({
    default: m.MesoBuilderModal,
  }))
);
const SpecializationBuilderModal = lazy(() =>
  import('./components/SpecializationBuilderModal').then((m) => ({
    default: m.SpecializationBuilderModal,
  }))
);

type TabId = 'workout' | 'meso' | 'coach' | 'library' | 'profile';

function TabLoadingFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center text-xs text-slate-400">
      Loading view...
    </div>
  );
}

const VALID_TABS: TabId[] = ['workout', 'meso', 'coach', 'library', 'profile'];

function getInitialTabFromUrl(): TabId {
  try {
    if (typeof window === 'undefined') return 'workout';
    const param = new URLSearchParams(window.location.search).get('tab');
    if (param && VALID_TABS.includes(param as TabId)) {
      return param as TabId;
    }
  } catch {
    // Ignore URL parsing errors
  }
  return 'workout';
}

export function App() {
  const [appState, setAppState] = useState<AppState | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>(getInitialTabFromUrl);
  const [libraryPresetFilter, setLibraryPresetFilter] = useState<{
    muscle?: MuscleGroup | 'all';
    profile?: ResistanceProfile | 'all';
    query?: string;
    nonce: number;
  } | null>(null);
  const [selectedWorkoutSessionId, setSelectedWorkoutSessionId] = useState<string | null>(null);
  const [showMesoBuilder, setShowMesoBuilder] = useState(false);
  const [showSpecBuilder, setShowSpecBuilder] = useState(false);
  const [backupNudgeDismissed, setBackupNudgeDismissed] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [coachBannerToast, setCoachBannerToast] = useState<string | null>(null);
  const [todayIso, setTodayIso] = useState<string>(() => getLocalIsoDate());

  // Wake Lock state (auto-reacquires on Android Chrome visibilitychange)
  const [wakeLockEnabled, setWakeLockEnabled] = useState(false);
  useAutoWakeLock(wakeLockEnabled);
  const isOnline = useOnlineStatus();
  const { updateReady, applyUpdate } = useSwUpdateAvailable();

  // Wall-clock timestamp-accurate rest timer (immune to Android Chrome background throttling)
  const [restEndTimeMs, setRestEndTimeMs] = useState<number | null>(null);
  const [restCompletedAtMs, setRestCompletedAtMs] = useState<number | null>(null);
  const [pausedRemainingSec, setPausedRemainingSec] = useState<number | null>(null);
  const [restTotal, setRestTotal] = useState<number>(120);
  const [restLabel, setRestLabel] = useState<string>('Rest Timer');
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const warned10sEndRef = useRef<number | null>(null);

  const restSoundEnabled = appState?.profile.restSoundEnabled !== false;
  const restNotificationsEnabled = appState?.profile.restNotificationsEnabled === true;
  const restWarning10s = appState?.profile.restWarning10s !== false;

  // Load persisted state from IndexedDB / localStorage & request durable storage
  useEffect(() => {
    void loadAppState().then((loaded) => {
      setAppState(loaded);
    });
    try {
      void navigator.storage?.persist?.();
    } catch {
      // Ignore storage persistence errors
    }
  }, []);

  // Auto-save on state changes & sync Accessibility display preferences
  useEffect(() => {
    if (!appState) return;
    void saveAppState(appState);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.textScale = appState.profile.largeTextMode
        ? 'large'
        : 'normal';
      document.documentElement.dataset.contrast = appState.profile.highContrastMode
        ? 'high'
        : 'normal';
    }
  }, [appState]);

  // High-precision wall-clock timer tick
  useEffect(() => {
    if (restEndTimeMs === null || pausedRemainingSec !== null) return;
    const check = () => {
      const now = Date.now();
      setNowTick(now);
      const remSec = Math.ceil((restEndTimeMs - now) / 1000);
      if (
        restWarning10s &&
        restTotal >= 25 &&
        remSec <= 10 &&
        remSec > 0 &&
        warned10sEndRef.current !== restEndTimeMs
      ) {
        warned10sEndRef.current = restEndTimeMs;
        triggerRestWarningFeedback(restSoundEnabled);
      }
      if (now >= restEndTimeMs) {
        triggerRestCompleteFeedback(
          restSoundEnabled,
          restNotificationsEnabled,
          restLabel
        );
        setRestCompletedAtMs(now);
        setRestEndTimeMs(null);
      }
    };
    const id = window.setInterval(check, 250);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        check();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [restEndTimeMs, pausedRemainingSec, restSoundEnabled, restNotificationsEnabled, restWarning10s, restTotal, restLabel]);

  // Keep pulsing "Rest Complete — Ready to Lift!" banner ticking up to 60s so phone-in-pocket glances stay clear
  useEffect(() => {
    if (restCompletedAtMs === null) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now - restCompletedAtMs >= 60000) {
        setRestCompletedAtMs(null);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [restCompletedAtMs]);

  const restRemaining: number | null =
    pausedRemainingSec !== null
      ? pausedRemainingSec
      : restEndTimeMs !== null
        ? Math.max(0, Math.ceil((restEndTimeMs - nowTick) / 1000))
        : null;

  const overRestSec: number | null =
    restRemaining === null && restCompletedAtMs !== null
      ? Math.max(0, Math.floor((nowTick - restCompletedAtMs) / 1000))
      : null;

  const restPaused = pausedRemainingSec !== null;

  // Live document title countdown for quick browser/switcher glance
  useEffect(() => {
    if (restRemaining !== null && restRemaining > 0) {
      const m = Math.floor(restRemaining / 60);
      const s = (restRemaining % 60).toString().padStart(2, '0');
      document.title = `⏱ ${m}:${s} — MesoWise`;
    } else if (overRestSec !== null) {
      document.title = '✅ Ready to Lift — MesoWise';
    } else {
      document.title = 'MesoWise — Hypertrophy Coach';
    }
  }, [restRemaining, overRestSec]);

  const startRestTimer = (seconds: number, label = 'Rest Timer') => {
    unlockAudioContext();
    const safeSec = Math.max(10, Math.round(seconds));
    const now = Date.now();
    setRestTotal(safeSec);
    setRestLabel(label);
    setPausedRemainingSec(null);
    setRestCompletedAtMs(null);
    setNowTick(now);
    setRestEndTimeMs(now + safeSec * 1000);
  };

  const adjustRestTimer = (deltaSec: number) => {
    unlockAudioContext();
    if (overRestSec !== null && deltaSec > 0) {
      startRestTimer(deltaSec, restLabel);
      return;
    }
    if (pausedRemainingSec !== null) {
      setPausedRemainingSec((prev) => Math.max(5, (prev ?? 0) + deltaSec));
      return;
    }
    if (restEndTimeMs !== null) {
      const now = Date.now();
      const curRem = Math.max(0, Math.ceil((restEndTimeMs - now) / 1000));
      const nextRem = Math.max(5, curRem + deltaSec);
      setNowTick(now);
      setRestEndTimeMs(now + nextRem * 1000);
      if (nextRem > restTotal) setRestTotal(nextRem);
    }
  };

  const togglePauseRestTimer = () => {
    if (pausedRemainingSec !== null) {
      unlockAudioContext();
      const now = Date.now();
      setNowTick(now);
      setRestEndTimeMs(now + pausedRemainingSec * 1000);
      setPausedRemainingSec(null);
    } else if (restEndTimeMs !== null) {
      const rem = Math.max(1, Math.ceil((restEndTimeMs - Date.now()) / 1000));
      setPausedRemainingSec(rem);
      setRestEndTimeMs(null);
    }
  };

  const skipRestTimer = () => {
    setRestEndTimeMs(null);
    setPausedRemainingSec(null);
    setRestCompletedAtMs(null);
  };

  const allExercises = useMemo(() => {
    if (!appState) return BUILTIN_EXERCISES;
    return [...BUILTIN_EXERCISES, ...appState.customExercises];
  }, [appState]);

  const activeMeso = useMemo(() => {
    if (!appState || !appState.activeMesoId) return null;
    return appState.mesocycles.find((m) => m.id === appState.activeMesoId) ?? null;
  }, [appState]);

  // Keep local calendar day fresh across midnight or phone wake so auto-skip detection runs automatically
  useEffect(() => {
    const syncDay = () => {
      const next = getLocalIsoDate();
      setTodayIso((cur) => (cur === next ? cur : next));
    };
    const id = window.setInterval(syncDay, 60000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncDay();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Automatically assign calendar dates and detect overdue/out-of-order skipped days
  const scheduleReconcile = useMemo(() => {
    if (!appState || !activeMeso) return null;
    return reconcileMesocycleSchedule(
      activeMeso,
      appState.mesocycles,
      appState.profile,
      todayIso
    );
  }, [appState, activeMeso, todayIso]);

  useEffect(() => {
    if (!scheduleReconcile || !scheduleReconcile.changed) return;
    const reconciledMeso = scheduleReconcile.meso;
    const newlySkippedCount = scheduleReconcile.newlyAutoSkipped.length;
    setAppState((prev) => {
      if (!prev || prev.activeMesoId !== reconciledMeso.id) return prev;
      return {
        ...prev,
        mesocycles: prev.mesocycles.map((m) =>
          m.id === reconciledMeso.id ? reconciledMeso : m
        ),
      };
    });
    if (newlySkippedCount > 0) {
      setLiveAnnouncement(
        `MesoWise auto-detected ${newlySkippedCount} missed workout${newlySkippedCount > 1 ? 's' : ''} and updated your schedule.`
      );
    }
  }, [scheduleReconcile]);

  const activeWorkoutSession = useMemo(() => {
    if (!activeMeso) return null;
    const weekSess = activeMeso.sessions
      .filter((s) => s.weekNumber === activeMeso.currentWeek)
      .sort((a, b) => a.dayIndex - b.dayIndex);
    if (weekSess.length === 0) return null;
    if (selectedWorkoutSessionId) {
      const found = weekSess.find((s) => s.id === selectedWorkoutSessionId);
      if (found) return found;
    }
    return (
      weekSess.find((s) => s.status !== 'completed' && s.status !== 'skipped') ??
      weekSess[0]
    );
  }, [activeMeso, selectedWorkoutSessionId]);

  const openWorkoutSession = useMemo(() => {
    if (!activeMeso) return null;
    if (
      activeWorkoutSession &&
      activeWorkoutSession.status !== 'completed' &&
      activeWorkoutSession.status !== 'skipped'
    ) {
      return activeWorkoutSession;
    }
    return (
      activeMeso.sessions
        .filter((s) => s.weekNumber === activeMeso.currentWeek)
        .sort((a, b) => a.dayIndex - b.dayIndex)
        .find((s) => s.status !== 'completed' && s.status !== 'skipped') ?? null
    );
  }, [activeMeso, activeWorkoutSession]);

  const handsOnDirectives = useMemo(() => {
    if (!appState || !activeMeso) return [];
    return buildHandsOnCoachDirectives({
      meso: activeMeso,
      activeSession: openWorkoutSession,
      allMesocycles: appState.mesocycles,
      profile: appState.profile,
      allExercises,
      painHistory: appState.painHistory,
      dailyRecoveryLog: appState.dailyRecoveryLog ?? [],
      dailySorenessLog: appState.dailySorenessLog ?? [],
      scheduleStatus: scheduleReconcile,
      todayIso,
    });
  }, [
    appState,
    activeMeso,
    openWorkoutSession,
    allExercises,
    scheduleReconcile,
    todayIso,
  ]);

  if (!appState) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0E14] text-sm text-slate-400">
        Loading MesoWise...
      </div>
    );
  }

  const handleToggleWakeLock = async () => {
    if (wakeLockEnabled) {
      await releaseWakeLock();
      setWakeLockEnabled(false);
    } else {
      const ok = await requestWakeLock();
      setWakeLockEnabled(ok);
    }
  };

  const handleToggleRestSound = () => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            profile: {
              ...prev.profile,
              restSoundEnabled: prev.profile.restSoundEnabled === false,
            },
          }
        : prev
    );
  };

  const handleCompleteOnboarding = (
    profile: AthleteProfile,
    template: MesoTemplate,
    mesoName: string,
    totalWeeks: number
  ) => {
    const newMeso = createMesocycleFromTemplate(
      template,
      { name: mesoName, totalWeeks },
      allExercises,
      profile,
      appState.painHistory
    );
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            profile,
            mesocycles: [newMeso, ...prev.mesocycles],
            activeMesoId: newMeso.id,
          }
        : prev
    );
    setSelectedWorkoutSessionId(null);
    setActiveTab('workout');
  };

  const handleUpdateActiveMeso = (updater: (meso: Mesocycle) => Mesocycle) => {
    if (!activeMeso) return;
    setAppState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        mesocycles: prev.mesocycles.map((m) =>
          m.id === activeMeso.id ? updater(m) : m
        ),
      };
    });
  };

  const handleUpdateSession = (updatedSession: WorkoutSession) => {
    handleUpdateActiveMeso((meso) => ({
      ...meso,
      sessions: meso.sessions.map((s) =>
        s.id === updatedSession.id ? updatedSession : s
      ),
    }));
  };

  const handleAdvanceWeek = (forceDeload = false) => {
    setAppState((prev) => {
      if (!prev || !prev.activeMesoId) return prev;
      const updatedMesos = prev.mesocycles.map((m) =>
        m.id === prev.activeMesoId
          ? advanceToNextWeek(m, allExercises, prev.profile, forceDeload)
          : m
      );
      // Decrement any active Joint Flare-Up return-to-load ramp counters on accumulation week advance
      let nextProfile = prev.profile;
      if (!forceDeload) {
        const nextJoints = { ...prev.profile.joints };
        let changed = false;
        for (const j of Object.keys(nextJoints) as JointRegion[]) {
          const rem = nextJoints[j].returnRampWeeksRemaining ?? 0;
          if (rem > 0) {
            nextJoints[j] = {
              ...nextJoints[j],
              returnRampWeeksRemaining: rem - 1 > 0 ? rem - 1 : undefined,
            };
            changed = true;
          }
        }
        if (changed) {
          nextProfile = { ...prev.profile, joints: nextJoints };
        }
      }
      return {
        ...prev,
        profile: nextProfile,
        mesocycles: updatedMesos,
      };
    });
    setSelectedWorkoutSessionId(null);
  };

  const handleStartNextMeso = (
    completedMeso: Mesocycle,
    rotateExerciseIds: string[] = []
  ) => {
    const allTemplates = [...(appState.savedTemplates ?? []), ...MESO_TEMPLATES];
    const tpl =
      allTemplates.find((t) => t.id === completedMeso.templateId) ??
      MESO_TEMPLATES[0];
    const nextMeso = generateNextMesocycle(
      completedMeso,
      tpl,
      allExercises,
      appState.profile,
      rotateExerciseIds,
      appState.painHistory,
      appState.mesocycles
    );
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            mesocycles: prev.mesocycles
              .map((m) =>
                m.id === completedMeso.id ? { ...m, status: 'completed' as const } : m
              )
              .concat(nextMeso),
            activeMesoId: nextMeso.id,
          }
        : prev
    );
    setSelectedWorkoutSessionId(null);
    setActiveTab('workout');
  };

  const handleCreateMeso = (
    template: MesoTemplate,
    name: string,
    totalWeeks: number,
    priorities: Partial<Record<MuscleGroup, MusclePriority>>
  ) => {
    const newMeso = createMesocycleFromTemplate(
      template,
      { name, totalWeeks, musclePriorities: priorities },
      allExercises,
      appState.profile,
      appState.painHistory,
      appState.mesocycles
    );
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            mesocycles: [newMeso, ...prev.mesocycles],
            activeMesoId: newMeso.id,
          }
        : prev
    );
    setShowMesoBuilder(false);
    setSelectedWorkoutSessionId(null);
    setActiveTab('workout');
  };

  const handleImportSharedTemplate = (template: MesoTemplate) => {
    const newMeso = createMesocycleFromTemplate(
      template,
      {
        name: template.name,
        totalWeeks: template.recommendedWeeks,
        musclePriorities: template.defaultPriorities,
      },
      allExercises,
      appState.profile,
      appState.painHistory,
      appState.mesocycles
    );
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            savedTemplates: [template, ...(prev.savedTemplates ?? [])],
            mesocycles: [newMeso, ...prev.mesocycles],
            activeMesoId: newMeso.id,
          }
        : prev
    );
    setSelectedWorkoutSessionId(null);
    setActiveTab('workout');
  };

  const handleDeleteMesocycle = (mesoId: string) => {
    setAppState((prev) => {
      if (!prev) return prev;
      const remaining = prev.mesocycles.filter((m) => m.id !== mesoId);
      const nextActiveId =
        prev.activeMesoId === mesoId ? (remaining[0]?.id ?? null) : prev.activeMesoId;
      return {
        ...prev,
        mesocycles: remaining,
        activeMesoId: nextActiveId,
      };
    });
    setSelectedWorkoutSessionId(null);
  };

  const handleRenameMesocycle = (mesoId: string, nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            mesocycles: prev.mesocycles.map((m) =>
              m.id === mesoId ? { ...m, name: trimmed } : m
            ),
          }
        : prev
    );
  };

  const handleUpdateProfile = (nextProfile: AthleteProfile) => {
    setAppState((prev) => {
      if (!prev) return prev;
      const unitChanged = prev.profile.unit !== nextProfile.unit;
      const dbStepChanged =
        prev.profile.dumbbellRackStepLb !== nextProfile.dumbbellRackStepLb ||
        prev.profile.dumbbellRackStepKg !== nextProfile.dumbbellRackStepKg;
      if (!unitChanged && !dbStepChanged) {
        return { ...prev, profile: nextProfile };
      }

      const byId = new Map(allExercises.map((e) => [e.id, e]));

      if (!unitChanged && dbStepChanged) {
        const syncDbInc = (exercises: SessionExercise[]): SessionExercise[] =>
          exercises.map((ex) => {
            const def = byId.get(ex.exerciseId);
            if (!def || def.equipment !== 'dumbbell') return ex;
            return {
              ...ex,
              increment: getEffectiveExerciseIncrement(def, nextProfile),
            };
          });
        const syncedMesos = prev.mesocycles.map((m) =>
          m.id !== prev.activeMesoId
            ? m
            : {
                ...m,
                sessions: m.sessions.map((sess) =>
                  sess.weekNumber !== m.currentWeek || sess.status === 'completed'
                    ? sess
                    : {
                        ...sess,
                        exercises: syncDbInc(sess.exercises),
                        preAdapterExercises: sess.preAdapterExercises
                          ? syncDbInc(sess.preAdapterExercises)
                          : undefined,
                      }
                ),
              }
        );
        return { ...prev, profile: nextProfile, mesocycles: syncedMesos };
      }

      const fromUnit = prev.profile.unit;
      const toUnit = nextProfile.unit;

      const convertedBodyweight =
        nextProfile.bodyweight && nextProfile.bodyweight > 0
          ? convertWeight(nextProfile.bodyweight, fromUnit, toUnit, 0.5)
          : nextProfile.bodyweight;

      const convertExerciseList = (exercises: SessionExercise[]): SessionExercise[] =>
        exercises.map((ex) => {
          const def = byId.get(ex.exerciseId);
          const newInc = def
            ? getEffectiveExerciseIncrement(def, nextProfile)
            : toUnit === 'lb'
              ? 5
              : 2.5;
          return {
            ...ex,
            increment: newInc,
            lastWeight:
              ex.lastWeight !== null && ex.lastWeight > 0
                ? convertWeight(ex.lastWeight, fromUnit, toUnit, newInc)
                : ex.lastWeight,
            sets: ex.sets.map((s) =>
              s.completed
                ? s
                : {
                    ...s,
                    targetWeight:
                      s.targetWeight > 0
                        ? convertWeight(s.targetWeight, fromUnit, toUnit, newInc)
                        : 0,
                    weight:
                      s.weight !== null && s.weight > 0
                        ? convertWeight(s.weight, fromUnit, toUnit, newInc)
                        : s.weight,
                  }
            ),
          };
        });

      const updatedMesos = prev.mesocycles.map((m) => {
        if (m.id !== prev.activeMesoId) return m;
        return {
          ...m,
          sessions: m.sessions.map((sess) => {
            if (sess.weekNumber !== m.currentWeek || sess.status === 'completed') {
              return sess;
            }
            return {
              ...sess,
              exercises: convertExerciseList(sess.exercises),
              preAdapterExercises: sess.preAdapterExercises
                ? convertExerciseList(sess.preAdapterExercises)
                : undefined,
            };
          }),
        };
      });

      return {
        ...prev,
        profile: { ...nextProfile, bodyweight: convertedBodyweight },
        mesocycles: updatedMesos,
      };
    });
  };

  const handleLogBodyweight = (weight: number, date?: string) => {
    const isoDate = date ?? getLocalIsoDate();
    setAppState((prev) => {
      if (!prev) return prev;
      const existing = prev.bodyweightLog ?? [];
      const entry: BodyweightEntry = {
        id: `bw-${Date.now()}`,
        date: isoDate,
        weight: Number(weight.toFixed(1)),
        unit: prev.profile.unit,
      };
      // Replace any entry from the exact same date to keep daily log clean
      const filtered = existing.filter((e) => e.date !== isoDate);
      return {
        ...prev,
        profile: { ...prev.profile, bodyweight: entry.weight },
        bodyweightLog: [...filtered, entry],
      };
    });
  };

  const handleDeleteBodyweightEntry = (entryId: string) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            bodyweightLog: (prev.bodyweightLog ?? []).filter((e) => e.id !== entryId),
          }
        : prev
    );
  };

  const handleLogPhysique = (entry: Omit<PhysiqueEntry, 'id'>) => {
    setAppState((prev) => {
      if (!prev) return prev;
      const existing = prev.physiqueLog ?? [];
      const newEntry: PhysiqueEntry = {
        ...entry,
        id: `phys-${Date.now()}`,
      };
      const filtered = existing.filter((e) => e.date !== entry.date);
      return {
        ...prev,
        physiqueLog: [...filtered, newEntry],
      };
    });
  };

  const handleDeletePhysiqueEntry = (entryId: string) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            physiqueLog: (prev.physiqueLog ?? []).filter((e) => e.id !== entryId),
          }
        : prev
    );
  };

  const handleToggleDailyRecovery = (
    pillar: keyof Omit<DailyRecoveryEntry, 'date'>
  ) => {
    const today = getLocalIsoDate();
    setAppState((prev) => {
      if (!prev) return prev;
      const existing = prev.dailyRecoveryLog ?? [];
      const cur = existing.find((e) => e.date === today) ?? {
        date: today,
        sleep7h: false,
        proteinBoluses: false,
        creatine: false,
        hydration: false,
        steps7k: false,
      };
      const updated: DailyRecoveryEntry = { ...cur, [pillar]: !cur[pillar] };
      const filtered = existing.filter((e) => e.date !== today);
      const anyChecked =
        updated.sleep7h ||
        updated.proteinBoluses ||
        updated.creatine ||
        updated.hydration ||
        updated.steps7k;
      return {
        ...prev,
        dailyRecoveryLog: anyChecked ? [...filtered, updated].slice(-60) : filtered,
      };
    });
  };

  const handleToggleDailySoreness = (muscle: MuscleGroup) => {
    const today = getLocalIsoDate();
    setAppState((prev) => {
      if (!prev) return prev;
      const existing = prev.dailySorenessLog ?? [];
      const cur = existing.find((e) => e.date === today) ?? {
        date: today,
        ratings: {},
      };
      const curVal = cur.ratings[muscle] ?? 0;
      const nextVal = ((curVal + 1) % 4) as 0 | 1 | 2 | 3;
      const nextRatings = { ...cur.ratings };
      if (nextVal === 0) {
        delete nextRatings[muscle];
      } else {
        nextRatings[muscle] = nextVal;
      }
      const filtered = existing.filter((e) => e.date !== today);
      const hasAny = Object.keys(nextRatings).length > 0;
      const nextEntry: DailySorenessEntry = { date: today, ratings: nextRatings };
      return {
        ...prev,
        dailySorenessLog: hasAny ? [...filtered, nextEntry].slice(-90) : filtered,
      };
    });
  };

  const handleRecordVelocityLog = (entry: VelocityLogEntry) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            velocityLogs: [...(prev.velocityLogs ?? []), entry].slice(-120),
          }
        : prev
    );
  };

  const handleLogDailyNutrition = (delta: {
    proteinG?: number;
    calories?: number;
    reset?: boolean;
  }) => {
    const today = getLocalIsoDate();
    setAppState((prev) => {
      if (!prev) return prev;
      const existing = prev.dailyNutritionLog ?? [];
      const filtered = existing.filter((e) => e.date !== today);
      if (delta.reset) {
        return { ...prev, dailyNutritionLog: filtered };
      }
      const cur = existing.find((e) => e.date === today) ?? {
        date: today,
        proteinG: 0,
        calories: 0,
      };
      const next: DailyNutritionEntry = {
        ...cur,
        proteinG: Math.max(0, Math.round(cur.proteinG + (delta.proteinG ?? 0))),
        calories: Math.max(0, Math.round(cur.calories + (delta.calories ?? 0))),
      };
      return {
        ...prev,
        dailyNutritionLog: [...filtered, next].slice(-90),
      };
    });
  };

  const handleAddProgressPhoto = (photo: ProgressPhotoEntry) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            progressPhotos: [...(prev.progressPhotos ?? []), photo].slice(-24),
          }
        : prev
    );
  };

  const handleDeleteProgressPhoto = (photoId: string) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            progressPhotos: (prev.progressPhotos ?? []).filter((p) => p.id !== photoId),
          }
        : prev
    );
  };

  const handleImportPartnerSnapshot = (snap: PartnerSnapshot) => {
    setAppState((prev) => {
      if (!prev) return prev;
      const existing = (prev.partnerSnapshots ?? []).filter((p) => p.id !== snap.id);
      return {
        ...prev,
        partnerSnapshots: [snap, ...existing].slice(0, 20),
      };
    });
  };

  const handleRemovePartnerSnapshot = (partnerId: string) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            partnerSnapshots: (prev.partnerSnapshots ?? []).filter((p) => p.id !== partnerId),
          }
        : prev
    );
  };

  const handleAutoRescheduleWeek = (
    mode: 'compress' | 'shift',
    targetSessionId?: string
  ): string => {
    if (!activeMeso) return 'No active mesocycle.';
    const res = autoRescheduleWeek(activeMeso, mode, allExercises, targetSessionId);
    handleUpdateActiveMeso(() => res.meso);
    setLiveAnnouncement(res.summary);
    return res.summary;
  };

  const handleUpdateTrainingWeekdays = (weekdays: number[]) => {
    const clean = Array.from(
      new Set(weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
    if (clean.length === 0) return;
    setAppState((prev) => {
      if (!prev) return prev;
      const nextProfile: AthleteProfile = {
        ...prev.profile,
        trainingWeekdays: clean,
      };
      const nextMesos = prev.mesocycles.map((m) =>
        m.id === prev.activeMesoId
          ? remapActiveWeekSchedule(m, clean, todayIso)
          : m
      );
      return {
        ...prev,
        profile: nextProfile,
        mesocycles: nextMesos,
      };
    });
    setLiveAnnouncement('Updated weekly training days and refreshed schedule.');
  };

  const handleExecuteCoachAction = (
    action: CoachExecutableAction,
    jumpToWorkout = false
  ): string => {
    if (!activeMeso) return 'Start a mesocycle first.';
    const targetSess = openWorkoutSession;

    let msg = '';
    let switchedToWorkout = false;
    switch (action.type) {
      case 'makeup_missed': {
        const updatedMeso = unskipAndMakeUpSession(
          activeMeso,
          action.sessionId,
          todayIso
        );
        handleUpdateActiveMeso(() => updatedMeso);
        setSelectedWorkoutSessionId(action.sessionId);
        setActiveTab('workout');
        switchedToWorkout = true;
        msg = 'Restored missed workout for today — ready to lift!';
        break;
      }
      case 'shift_missed': {
        msg = handleAutoRescheduleWeek('shift', action.sessionId);
        if (jumpToWorkout) {
          setActiveTab('workout');
          switchedToWorkout = true;
        }
        break;
      }
      case 'compress_missed': {
        msg = handleAutoRescheduleWeek('compress', action.sessionId);
        if (jumpToWorkout) {
          setActiveTab('workout');
          switchedToWorkout = true;
        }
        break;
      }
      case 'dismiss_missed': {
        handleUpdateActiveMeso((m) => acknowledgeSkippedSession(m, action.sessionId));
        msg = 'Marked skipped — moving ahead cleanly with zero guilt.';
        break;
      }
      case 'apply_reentry': {
        if (!targetSess) return 'All workouts this week are already completed or skipped.';
        handleUpdateSession(applyCoachReEntryBuffer(targetSess));
        setSelectedWorkoutSessionId(targetSess.id);
        if (jumpToWorkout) {
          setActiveTab('workout');
          switchedToWorkout = true;
        }
        msg = 'Applied Coach Re-Entry Buffer (-10% load, +1 RIR) for today.';
        break;
      }
      case 'trim_sore_sets': {
        if (!targetSess) return 'All workouts this week are already completed or skipped.';
        const trimmedSess = applyCoachTrimSoreMuscles(targetSess, action.muscles);
        if (trimmedSess !== targetSess) {
          handleUpdateSession(trimmedSess);
          msg = 'Coach trimmed 1 set on sore/under-recovered muscles today (1-tap Undo available).';
        } else {
          const bufferedRir = Math.min(4, targetSess.targetRir + 1);
          handleUpdateSession({
            ...targetSess,
            stiffToday: true,
            exercises: targetSess.exercises.map((ex) => ({
              ...ex,
              sets: ex.sets.map((s) =>
                s.completed || s.isWarmup
                  ? s
                  : { ...s, targetRir: Math.max(s.targetRir, bufferedRir) }
              ),
            })),
          });
          msg = 'Sore-muscle lifts are already at minimum sets — enabled +1 RIR buffer instead.';
        }
        setSelectedWorkoutSessionId(targetSess.id);
        if (jumpToWorkout) {
          setActiveTab('workout');
          switchedToWorkout = true;
        }
        break;
      }
      case 'enable_stiff_buffer': {
        if (!targetSess) return 'All workouts this week are already completed or skipped.';
        const bufferedRir = Math.min(4, targetSess.targetRir + 1);
        handleUpdateSession({
          ...targetSess,
          stiffToday: true,
          exercises: targetSess.exercises.map((ex) => ({
            ...ex,
            sets: ex.sets.map((s) =>
              s.completed || s.isWarmup
                ? s
                : { ...s, targetRir: Math.max(s.targetRir, bufferedRir) }
            ),
          })),
        });
        setSelectedWorkoutSessionId(targetSess.id);
        if (jumpToWorkout) {
          setActiveTab('workout');
          switchedToWorkout = true;
        }
        msg = 'Enabled +1 RIR joint buffer on today’s session.';
        break;
      }
      case 'switch_recovery_day': {
        if (!targetSess) return 'All workouts this week are already completed or skipped.';
        handleUpdateSession(buildRecoverySession(targetSess, allExercises));
        setSelectedWorkoutSessionId(targetSess.id);
        if (jumpToWorkout) {
          setActiveTab('workout');
          switchedToWorkout = true;
        }
        msg = 'Switched today to a Recovery Day (50% sets / 70% load @ 4 RIR).';
        break;
      }
      case 'apply_express': {
        if (!targetSess) return 'All workouts this week are already completed or skipped.';
        handleUpdateSession(
          buildTimedExpressSession(targetSess, action.minutes, allExercises)
        );
        setSelectedWorkoutSessionId(targetSess.id);
        if (jumpToWorkout) {
          setActiveTab('workout');
          switchedToWorkout = true;
        }
        msg = `Applied ${action.minutes}-minute Express superset plan for today.`;
        break;
      }
      case 'swap_exercise': {
        handleApplyGlobalSwap(action.oldExerciseId, action.replacement, action.reason);
        if (jumpToWorkout) {
          setActiveTab('workout');
          switchedToWorkout = true;
        }
        msg = `Swapped to ${action.replacement.name} across this week.`;
        break;
      }
      case 'add_exercise_today': {
        if (!targetSess) return 'All workouts this week are already completed or skipped.';
        handleAddExerciseToActiveWorkout(
          action.exercise,
          action.sets,
          action.reason,
          jumpToWorkout,
          true
        );
        if (jumpToWorkout) switchedToWorkout = true;
        msg = `Added ${action.exercise.name} (${action.sets} sets · Today Bonus) — next week stays clean.`;
        break;
      }
      case 'start_early_deload': {
        handleAdvanceWeek(true);
        setActiveTab('workout');
        switchedToWorkout = true;
        msg = 'Proactive Deload Week generated — recover and rebound stronger.';
        break;
      }
      case 'advance_week': {
        handleAdvanceWeek(false);
        setActiveTab('workout');
        switchedToWorkout = true;
        msg = `Generated Week ${activeMeso.currentWeek + 1} prescriptions.`;
        break;
      }
    }
    if (msg) {
      setLiveAnnouncement(msg);
      if (switchedToWorkout) setCoachBannerToast(msg);
    }
    return msg;
  };

  const handleImportHealthData = (
    bwEntries: BodyweightEntry[],
    recoveryUpdates: DailyRecoveryEntry[]
  ) => {
    setAppState((prev) => {
      if (!prev) return prev;
      const bwMap = new Map((prev.bodyweightLog ?? []).map((e) => [e.date, e]));
      for (const b of bwEntries) bwMap.set(b.date, b);
      const nextBw = Array.from(bwMap.values()).sort((a, b) => a.date.localeCompare(b.date));

      const recMap = new Map((prev.dailyRecoveryLog ?? []).map((e) => [e.date, e]));
      for (const r of recoveryUpdates) {
        const existing = recMap.get(r.date);
        recMap.set(
          r.date,
          existing
            ? {
                ...existing,
                sleep7h: existing.sleep7h || r.sleep7h,
                steps7k: existing.steps7k || r.steps7k,
              }
            : r
        );
      }
      const nextRec = Array.from(recMap.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-90);
      const latestBw = nextBw[nextBw.length - 1]?.weight;
      return {
        ...prev,
        profile: latestBw ? { ...prev.profile, bodyweight: latestBw } : prev.profile,
        bodyweightLog: nextBw,
        dailyRecoveryLog: nextRec,
      };
    });
  };

  const handlePermanentWipeAll = async () => {
    void releaseWakeLock();
    skipRestTimer();
    setSelectedWorkoutSessionId(null);
    await wipeAllLocalData();
    setAppState(createInitialAppState());
    setLiveAnnouncement('All local MesoWise data permanently deleted.');
  };

  const handleTriggerJointFlareUp = (
    joint: JointRegion,
    status: JointStatus,
    note: string
  ) => {
    setAppState((prev) => {
      if (!prev) return prev;
      const nextProfile: AthleteProfile = {
        ...prev.profile,
        joints: {
          ...prev.profile.joints,
          [joint]: {
            ...prev.profile.joints[joint],
            status,
            notes: note.trim() || prev.profile.joints[joint].notes,
            returnRampWeeksRemaining: 2,
          },
        },
      };
      const flareEvent: PainEvent = {
        id: `flare-${Date.now()}`,
        timestamp: new Date().toISOString(),
        exerciseId: 'flare_up_wizard',
        exerciseName: `Flare-Up Protocol (${status})`,
        joint,
        painScore: status === 'avoid' ? 6 : status === 'recovering' ? 5 : 3,
        weight: null,
        reps: null,
        actionTaken: note.trim()
          ? `75% Return Ramp + ${note.trim()}`
          : 'Activated 75% Return-to-Load Ramp & joint swap guard',
      };
      const nextPainHistory = [...prev.painHistory, flareEvent];
      const nextMesos = prev.mesocycles.map((m) => {
        if (m.id !== prev.activeMesoId) return m;
        return applyJointFlareUpToWeek(
          m,
          joint,
          allExercises,
          nextProfile,
          nextPainHistory,
          prev.mesocycles
        ).meso;
      });
      return {
        ...prev,
        profile: nextProfile,
        painHistory: nextPainHistory,
        mesocycles: nextMesos,
      };
    });
  };

  const handleSaveCustomGymPreset = (preset: GymProfilePreset) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            customGymPresets: [...(prev.customGymPresets ?? []), preset],
          }
        : prev
    );
  };

  const handleDeleteCustomGymPreset = (presetId: string) => {
    setAppState((prev) =>
      prev
        ? {
            ...prev,
            customGymPresets: (prev.customGymPresets ?? []).filter(
              (p) => p.id !== presetId
            ),
            profile:
              prev.profile.activeGymPresetId === presetId
                ? { ...prev.profile, activeGymPresetId: undefined }
                : prev.profile,
          }
        : prev
    );
  };

  const handleUpdateExerciseNote = (exerciseId: string, note: string) => {
    setAppState((prev) => {
      if (!prev) return prev;
      const nextNotes = { ...(prev.exerciseNotes ?? {}) };
      if (note.trim()) {
        nextNotes[exerciseId] = note.trim();
      } else {
        delete nextNotes[exerciseId];
      }
      return { ...prev, exerciseNotes: nextNotes };
    });
  };

  const handleAddExerciseToActiveWorkout = (
    exercise: ExerciseDefinition,
    setsCount = 3,
    customCoachNote?: string,
    switchToWorkoutTab = true,
    isOneOffBonus = false
  ) => {
    if (!activeMeso) return;
    const weekSessions = activeMeso.sessions
      .filter((s) => s.weekNumber === activeMeso.currentWeek)
      .sort((a, b) => a.dayIndex - b.dayIndex);
    const selectedSess = selectedWorkoutSessionId
      ? weekSessions.find((s) => s.id === selectedWorkoutSessionId)
      : undefined;
    const targetSession =
      (selectedSess &&
      selectedSess.status !== 'completed' &&
      selectedSess.status !== 'skipped'
        ? selectedSess
        : undefined) ??
      weekSessions.find((s) => s.status !== 'completed' && s.status !== 'skipped') ??
      weekSessions[0];
    if (!targetSession) return;

    const safety = assessExerciseSafety(exercise, appState.profile, appState.painHistory);
    const adjRange = getAgeAdjustedRepRange(
      exercise.defaultRepRange,
      appState.profile.ageTier,
      safety.level
    );
    const inc = getEffectiveExerciseIncrement(exercise, appState.profile);
    const targetRir = targetSession.stiffToday
      ? Math.min(4, targetSession.targetRir + 1)
      : targetSession.targetRir;
    const seed = getSeedWeightFromHistory(exercise.id, appState.mesocycles, inc, 1.0);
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
          : `Added to session: target ${adjRange.min}–${adjRange.max} reps @ ${targetRir} RIR.`),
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

    handleUpdateSession({
      ...targetSession,
      exercises: [...targetSession.exercises, newSlot],
    });
    setSelectedWorkoutSessionId(targetSession.id);
    if (switchToWorkoutTab) setActiveTab('workout');
  };

  const handleApplyGlobalSwap = (
    oldExerciseId: string,
    replacement: ExerciseDefinition,
    reason: string
  ) => {
    const safety = assessExerciseSafety(replacement, appState.profile, appState.painHistory);
    const adjRange = getAgeAdjustedRepRange(
      replacement.defaultRepRange,
      appState.profile.ageTier,
      safety.level
    );
    const newInc = getEffectiveExerciseIncrement(replacement, appState.profile);
    const seed = getSeedWeightFromHistory(replacement.id, appState.mesocycles, newInc, 1.0);
    const seedWt = seed?.weight ?? 0;
    const swapList = (exercises: SessionExercise[]): SessionExercise[] =>
      exercises.map((ex) => {
        if (ex.exerciseId !== oldExerciseId) return ex;
        const keptSets = ex.sets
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
                  painScore: 0,
                  leftReps: undefined,
                  rightReps: undefined,
                  technique: undefined,
                }
          );
        const hasAnyCompleted = keptSets.some((s) => s.completed);
        const warmups =
          !hasAnyCompleted && seedWt > 0
            ? generateWarmupSets(seedWt, newInc, replacement, appState.profile)
            : [];
        const straightCount = keptSets.filter((s) => !s.isDownSet).length;
        return {
          ...ex,
          exerciseId: replacement.id,
          muscle: replacement.primaryMuscle,
          targetMinReps: adjRange.min,
          targetMaxReps: adjRange.max,
          increment: newInc,
          numSets: Math.max(1, straightCount),
          lastWeight: seedWt > 0 ? seedWt : null,
          swappedFromId: oldExerciseId,
          swapReason: reason,
          eccentricOverride:
            safety.level !== 'safe' ? safety.tempoCue : replacement.eccentricCue,
          coachNote: seed
            ? `Swapped to ${replacement.name} (seeded from prior ${seed.sourceLabel}): ${reason}`
            : `Swapped to ${replacement.name}: ${reason}`,
          sets: [...warmups, ...keptSets],
        };
      });

    handleUpdateActiveMeso((meso) => ({
      ...meso,
      sessions: meso.sessions.map((sess) => {
        if (sess.weekNumber !== meso.currentWeek || sess.status === 'completed') {
          return sess;
        }
        return {
          ...sess,
          exercises: swapList(sess.exercises),
          preAdapterExercises: sess.preAdapterExercises
            ? swapList(sess.preAdapterExercises)
            : undefined,
        };
      }),
    }));
  };

  if (!appState.profile.onboardingComplete) {
    return (
      <OnboardingScreen
        initialProfile={appState.profile}
        allExercises={allExercises}
        onComplete={handleCompleteOnboarding}
      />
    );
  }

  const navItems: { id: TabId; label: string; icon: typeof Dumbbell }[] = [
    { id: 'workout', label: 'Workout', icon: Dumbbell },
    { id: 'meso', label: 'Meso', icon: Calendar },
    { id: 'coach', label: 'Coach', icon: Activity },
    { id: 'library', label: 'Library', icon: BookOpen },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  const totalCompletedSessions = appState.mesocycles.reduce(
    (sum, m) => sum + m.sessions.filter((s) => s.status === 'completed').length,
    0
  );
  const daysSinceBackup = appState.lastExportedAt
    ? (Date.now() - new Date(appState.lastExportedAt).getTime()) / (24 * 3600000)
    : Infinity;
  const showBackupNudge =
    !backupNudgeDismissed &&
    activeTab !== 'profile' &&
    totalCompletedSessions >= 8 &&
    daysSinceBackup >= 30;

  return (
    <div className="relative mx-auto min-h-screen w-full max-w-[460px] bg-[#080B10]/60 sm:border-x sm:border-white/[0.06] sm:shadow-[0_0_90px_rgba(0,0,0,0.75)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-xl focus:bg-emerald-500 focus:px-3 focus:py-2 focus:text-xs focus:font-bold focus:text-slate-950"
      >
        Skip to main content
      </a>
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>
      {/* Studio Brand Header Bar */}
      <header className="safe-top sticky top-0 z-30 flex items-center justify-between border-b border-white/[0.065] bg-[#080B10]/85 px-4 pb-2.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-500/12 text-emerald-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
            <Dumbbell className="h-3.5 w-3.5 stroke-[2.2]" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[15px] font-bold tracking-[-0.025em] text-white">
              MesoWise
            </span>
            <span className="hidden text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 min-[360px]:inline">
              Masters Pro
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {activeMeso && (
            <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.02em] text-slate-300 tabular-nums">
              Wk {activeMeso.currentWeek}/{activeMeso.totalWeeks}
            </span>
          )}
          <span className="rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-emerald-300">
            {activeTab === 'workout'
              ? 'Train'
              : activeTab === 'meso'
                ? 'Block'
                : activeTab === 'coach'
                  ? 'Coach'
                  : activeTab === 'library'
                    ? 'Library'
                    : 'Settings'}
          </span>
        </div>
      </header>

      <main id="main-content" className="px-3.5 pt-3.5">
      {(!isOnline || updateReady || showBackupNudge) && (
        <div className="mb-3 space-y-2">
          {!isOnline && (
            <div className="flex items-center justify-center gap-1.5 rounded-2xl border border-amber-500/35 bg-amber-500/12 px-3 py-1.5 text-[11px] font-semibold text-amber-200">
              <WifiOff className="h-3.5 w-3.5" />
              Offline Mode — All workouts saving locally on device
            </div>
          )}
          {updateReady && (
            <button
              type="button"
              onClick={applyUpdate}
              className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-emerald-500/45 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              New MesoWise Update Ready — Tap to Refresh
            </button>
          )}
          {showBackupNudge && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-100">
              <span>
                <strong>{totalCompletedSessions} workouts logged</strong> — save a quick JSON backup.
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className="rounded-lg bg-sky-500 px-2.5 py-1 text-[10px] font-bold text-slate-950"
                >
                  Back Up
                </button>
                <button
                  type="button"
                  onClick={() => setBackupNudgeDismissed(true)}
                  aria-label="Dismiss backup reminder"
                  className="px-1 text-slate-400 hover:text-white"
                >
                  ×
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'workout' && (
        <WorkoutScreen
          meso={activeMeso}
          allMesocycles={appState.mesocycles}
          profile={appState.profile}
          allExercises={allExercises}
          painHistory={appState.painHistory}
          dailySorenessLog={appState.dailySorenessLog ?? []}
          exerciseNotes={appState.exerciseNotes ?? {}}
          customGymPresets={appState.customGymPresets ?? []}
          selectedSessionId={selectedWorkoutSessionId}
          onSelectSessionId={setSelectedWorkoutSessionId}
          wakeLockEnabled={wakeLockEnabled}
          soundEnabled={restSoundEnabled}
          onToggleWakeLock={() => void handleToggleWakeLock()}
          onUpdateSession={handleUpdateSession}
          onUpdateProfile={handleUpdateProfile}
          onApplyGlobalSwap={handleApplyGlobalSwap}
          onUpdateExerciseNote={handleUpdateExerciseNote}
          onRecordVelocityLog={handleRecordVelocityLog}
          onRecordPainEvent={(ev: PainEvent) =>
            setAppState((prev) =>
              prev ? { ...prev, painHistory: [...prev.painHistory, ev] } : prev
            )
          }
          onStartRestTimer={startRestTimer}
          restRemaining={restRemaining}
          overRestSec={overRestSec}
          restPaused={restPaused}
          onAdjustRest={adjustRestTimer}
          onSkipRest={skipRestTimer}
          onAdvanceWeek={handleAdvanceWeek}
          onOpenMesoBuilder={() => setShowMesoBuilder(true)}
          handsOnDirectives={handsOnDirectives}
          scheduleStatus={scheduleReconcile}
          externalCoachToast={coachBannerToast}
          onDismissExternalCoachToast={() => setCoachBannerToast(null)}
          onExecuteCoachAction={(action) => handleExecuteCoachAction(action, false)}
        />
      )}

      <Suspense fallback={<TabLoadingFallback />}>
        {activeTab === 'meso' && (
          <MesoScreen
            meso={activeMeso}
            allMesocycles={appState.mesocycles}
            profile={appState.profile}
            allExercises={allExercises}
            painHistory={appState.painHistory}
            dailyRecoveryLog={appState.dailyRecoveryLog ?? []}
            onAdvanceWeek={handleAdvanceWeek}
            onStartNextMeso={handleStartNextMeso}
            onAutoRescheduleWeek={handleAutoRescheduleWeek}
            onUpdateTrainingWeekdays={handleUpdateTrainingWeekdays}
            onExecuteCoachAction={(action) => handleExecuteCoachAction(action, true)}
            onOpenMesoBuilder={() => setShowMesoBuilder(true)}
            onOpenSpecializationBuilder={() => setShowSpecBuilder(true)}
            onLaunchResensitization={(tpl) =>
              handleCreateMeso(tpl, tpl.name, tpl.recommendedWeeks, tpl.defaultPriorities)
            }
            onImportSharedTemplate={handleImportSharedTemplate}
            onSelectMeso={(id) => {
              setAppState((prev) => (prev ? { ...prev, activeMesoId: id } : prev));
              setSelectedWorkoutSessionId(null);
            }}
            onRenameMeso={handleRenameMesocycle}
            onDeleteMeso={handleDeleteMesocycle}
            onJumpToWorkout={(sessionId) => {
              if (sessionId) setSelectedWorkoutSessionId(sessionId);
              setActiveTab('workout');
            }}
          />
        )}

        {activeTab === 'coach' && (
          <CoachScreen
            meso={activeMeso}
            allMesocycles={appState.mesocycles}
            profile={appState.profile}
            allExercises={allExercises}
            painHistory={appState.painHistory}
            bodyweightLog={appState.bodyweightLog ?? []}
            onLogBodyweight={handleLogBodyweight}
            onDeleteBodyweightEntry={handleDeleteBodyweightEntry}
            physiqueLog={appState.physiqueLog ?? []}
            onLogPhysique={handleLogPhysique}
            onDeletePhysiqueEntry={handleDeletePhysiqueEntry}
            dailyRecoveryLog={appState.dailyRecoveryLog ?? []}
            onToggleDailyRecovery={handleToggleDailyRecovery}
            dailySorenessLog={appState.dailySorenessLog ?? []}
            velocityLogs={appState.velocityLogs ?? []}
            onToggleDailySoreness={handleToggleDailySoreness}
            dailyNutritionLog={appState.dailyNutritionLog ?? []}
            onLogDailyNutrition={handleLogDailyNutrition}
            progressPhotos={appState.progressPhotos ?? []}
            onAddProgressPhoto={handleAddProgressPhoto}
            onDeleteProgressPhoto={handleDeleteProgressPhoto}
            partnerSnapshots={appState.partnerSnapshots ?? []}
            onImportPartnerSnapshot={handleImportPartnerSnapshot}
            onRemovePartnerSnapshot={handleRemovePartnerSnapshot}
            onUpdateProfile={handleUpdateProfile}
            onTriggerJointFlareUp={handleTriggerJointFlareUp}
            onApplyGlobalSwap={handleApplyGlobalSwap}
            onOpenSpecializationBuilder={() => setShowSpecBuilder(true)}
            onBrowseLibraryForGap={(muscle, bioProfile, query) => {
              setLibraryPresetFilter({ muscle, profile: bioProfile, query, nonce: Date.now() });
              setActiveTab('library');
            }}
            onTriggerEarlyDeload={() => {
              handleAdvanceWeek(true);
              setActiveTab('workout');
            }}
            handsOnDirectives={handsOnDirectives}
            scheduleStatus={scheduleReconcile}
            onExecuteCoachAction={(action) => handleExecuteCoachAction(action, true)}
            onRemovePainEvent={(painId) =>
              setAppState((prev) =>
                prev
                  ? {
                      ...prev,
                      painHistory: prev.painHistory.filter((p) => p.id !== painId),
                    }
                  : prev
              )
            }
          />
        )}

        {activeTab === 'library' && (
          <LibraryScreen
            allExercises={allExercises}
            allMesocycles={appState.mesocycles}
            hasActiveMeso={activeMeso !== null}
            profile={appState.profile}
            painHistory={appState.painHistory}
            exerciseNotes={appState.exerciseNotes ?? {}}
            presetFilter={libraryPresetFilter}
            onConsumePresetFilter={() => setLibraryPresetFilter(null)}
            onUpdateExerciseNote={handleUpdateExerciseNote}
            onAddCustomExercise={(ex) =>
              setAppState((prev) =>
                prev
                  ? { ...prev, customExercises: [...prev.customExercises, ex] }
                  : prev
              )
            }
            onUpdateCustomExercise={(ex) =>
              setAppState((prev) =>
                prev
                  ? {
                      ...prev,
                      customExercises: prev.customExercises.map((item) =>
                        item.id === ex.id ? ex : item
                      ),
                    }
                  : prev
              )
            }
            onDeleteCustomExercise={(id) =>
              setAppState((prev) =>
                prev
                  ? {
                      ...prev,
                      customExercises: prev.customExercises.filter((e) => e.id !== id),
                    }
                  : prev
              )
            }
            onAddToWorkout={handleAddExerciseToActiveWorkout}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileScreen
            appState={appState}
            allExercises={allExercises}
            customGymPresets={appState.customGymPresets ?? []}
            onSaveCustomGymPreset={handleSaveCustomGymPreset}
            onDeleteCustomGymPreset={handleDeleteCustomGymPreset}
            onUpdateProfile={handleUpdateProfile}
            onUpdateTrainingWeekdays={handleUpdateTrainingWeekdays}
            onMarkBackupExported={() =>
              setAppState((prev) =>
                prev ? { ...prev, lastExportedAt: new Date().toISOString() } : prev
              )
            }
            onImportState={(imported) => {
              setAppState(imported);
              setSelectedWorkoutSessionId(null);
            }}
            onImportHealthData={handleImportHealthData}
            onResetAll={() => void handlePermanentWipeAll()}
          />
        )}

        {showMesoBuilder && (
          <MesoBuilderModal
            allExercises={allExercises}
            profile={appState.profile}
            painHistory={appState.painHistory}
            savedTemplates={appState.savedTemplates ?? []}
            onSaveCustomTemplate={(tpl) =>
              setAppState((prev) =>
                prev
                  ? {
                      ...prev,
                      savedTemplates: [tpl, ...(prev.savedTemplates ?? [])],
                    }
                  : prev
              )
            }
            onDeleteSavedTemplate={(tplId) =>
              setAppState((prev) =>
                prev
                  ? {
                      ...prev,
                      savedTemplates: (prev.savedTemplates ?? []).filter(
                        (t) => t.id !== tplId
                      ),
                    }
                  : prev
              )
            }
            onCreate={handleCreateMeso}
            onClose={() => setShowMesoBuilder(false)}
          />
        )}

        {showSpecBuilder && (
          <SpecializationBuilderModal
            allExercises={allExercises}
            profile={appState.profile}
            painHistory={appState.painHistory}
            onLaunch={(tpl, name, totalWeeks) => {
              setShowSpecBuilder(false);
              handleCreateMeso(tpl, name, totalWeeks, tpl.defaultPriorities);
            }}
            onClose={() => setShowSpecBuilder(false)}
          />
        )}
      </Suspense>

      {/* Sticky Rest Timer */}
      {(restRemaining !== null || overRestSec !== null) && (
        <RestTimerBar
          remainingSec={restRemaining ?? 0}
          totalSec={restTotal}
          paused={restPaused}
          overRestSec={overRestSec}
          label={restLabel}
          soundEnabled={restSoundEnabled}
          onToggleSound={handleToggleRestSound}
          onAdjust={adjustRestTimer}
          onTogglePause={togglePauseRestTimer}
          onSkip={skipRestTimer}
        />
      )}

      {/* Bottom 5-Tab Navigation */}
      <nav
        aria-label="Primary Navigation"
        className="safe-bottom fixed bottom-0 left-1/2 z-40 w-full max-w-[460px] -translate-x-1/2 border-t border-white/[0.07] bg-[#080B10]/88 px-2 pt-1 backdrop-blur-xl"
      >
        <div className="grid grid-cols-5">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === 'library') setLibraryPresetFilter(null);
                  setActiveTab(id);
                }}
                className={`relative flex h-[56px] flex-col items-center justify-center gap-0.5 rounded-xl transition ${
                  active ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-[2.5px] w-7 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.6)]" />
                )}
                <Icon className={`h-[20px] w-[20px] ${active ? 'stroke-[2.3]' : 'stroke-[1.9]'}`} />
                <span className={`text-[11px] tracking-[0.01em] ${active ? 'font-bold' : 'font-semibold'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
      </main>
    </div>
  );
}

export default App;
