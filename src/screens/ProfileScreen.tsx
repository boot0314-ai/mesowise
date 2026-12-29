import {
  Activity,
  Bell,
  Download,
  Dumbbell,
  Eye,
  FileSpreadsheet,
  HardDrive,
  Plus,
  RotateCcw,
  Ruler,
  ShieldAlert,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { ChangeEvent, useRef, useState } from 'react';
import {
  AGE_TIER_LABELS,
  ALL_EQUIPMENT,
  ALL_JOINTS,
  BUILTIN_GYM_PRESETS,
  EQUIPMENT_LABELS,
  JOINT_LABELS,
  JOINT_STATUS_LABELS,
} from '../data/constants';
import {
  exportWorkoutsToCsv,
  getLocalIsoDate,
  isoTimestampToLocalDate,
} from '../engine/analytics';
import { deriveAnthropometryFromMeasurements } from '../engine/biomechanicsLab';
import { exportHealthWorkoutsCsv, parseHealthSyncImport } from '../engine/coachingSuite';
import { getDefaultWeekdaysForCount, WEEKDAY_SHORT } from '../engine/scheduleCoach';
import { exportStateJson, importStateJson } from '../storage/db';
import {
  AgeTier,
  AnthropometryProfile,
  AppState,
  AthleteProfile,
  BodyweightEntry,
  DailyRecoveryEntry,
  EffortDisplayMode,
  EquipmentType,
  ExerciseDefinition,
  ExperienceLevel,
  GymProfilePreset,
  JointRegion,
  JointStatus,
  LimbRatioTier,
  RibcageTier,
  WeightUnit,
} from '../types/models';
import {
  requestNotificationPermission,
  usePersistentStorageStatus,
  usePwaInstall,
} from '../utils/device';

interface ProfileScreenProps {
  appState: AppState;
  allExercises: ExerciseDefinition[];
  customGymPresets: GymProfilePreset[];
  onSaveCustomGymPreset: (preset: GymProfilePreset) => void;
  onDeleteCustomGymPreset: (presetId: string) => void;
  onUpdateProfile: (profile: AthleteProfile) => void;
  onUpdateTrainingWeekdays?: (weekdays: number[]) => void;
  onMarkBackupExported: () => void;
  onImportState: (imported: AppState) => void;
  onImportHealthData?: (
    bwEntries: BodyweightEntry[],
    recoveryUpdates: DailyRecoveryEntry[]
  ) => void;
  onResetAll: () => void;
}

const STATUS_CYCLE: JointStatus[] = ['healthy', 'sensitive', 'recovering', 'avoid'];

const STATUS_TONE: Record<JointStatus, string> = {
  healthy: 'border-slate-700 bg-[#0B0E14] text-slate-300',
  sensitive: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
  recovering: 'border-orange-500/60 bg-orange-500/20 text-orange-200',
  avoid: 'border-rose-500/60 bg-rose-500/20 text-rose-200',
};

const INJURY_PRESETS: {
  label: string;
  apply: (joints: AthleteProfile['joints']) => AthleteProfile['joints'];
}[] = [
  {
    label: 'Rotator Cuff / Shoulder',
    apply: (joints) => ({
      ...joints,
      shoulder: {
        status: 'recovering',
        notes: 'Anterior shoulder impingement — prefer neutral grips & converging presses',
        painBaseline: 2,
      },
    }),
  },
  {
    label: 'Lower Back / Disc',
    apply: (joints) => ({
      ...joints,
      lower_back: {
        status: 'recovering',
        notes: 'Avoid heavy axial spinal loading — use chest-supported rows & leg press',
        painBaseline: 2,
      },
    }),
  },
  {
    label: 'Patellar / Knee Ache',
    apply: (joints) => ({
      ...joints,
      knee: {
        status: 'sensitive',
        notes: 'Warm knees with seated leg curls first; stop shy of painful deep flexion',
        painBaseline: 2,
      },
    }),
  },
  {
    label: 'Golfer / Tennis Elbow',
    apply: (joints) => ({
      ...joints,
      elbow: {
        status: 'sensitive',
        notes: 'Prefer neutral/cable handles & 3s controlled eccentrics',
        painBaseline: 2,
      },
    }),
  },
  {
    label: 'All Healthy',
    apply: (joints) => {
      const next = { ...joints };
      for (const j of ALL_JOINTS) {
        next[j] = { status: 'healthy', notes: '', painBaseline: 0 };
      }
      return next;
    },
  },
];

export function ProfileScreen({
  appState,
  allExercises,
  customGymPresets,
  onSaveCustomGymPreset,
  onDeleteCustomGymPreset,
  onUpdateProfile,
  onUpdateTrainingWeekdays,
  onMarkBackupExported,
  onImportState,
  onImportHealthData,
  onResetAll,
}: ProfileScreenProps) {
  const { profile } = appState;
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();
  const { persisted, usageKb, ensurePersisted } = usePersistentStorageStatus();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const healthFileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [newGymName, setNewGymName] = useState('');
  const [showTapeCalc, setShowTapeCalc] = useState(false);
  const [tapeHeight, setTapeHeight] = useState('');
  const [tapeArmSpan, setTapeArmSpan] = useState('');
  const [tapeFemur, setTapeFemur] = useState('');
  const [tapeTorso, setTapeTorso] = useState('');

  const curAnthro: AnthropometryProfile = profile.anthropometry ?? {
    femurRatio: 'average',
    armSpan: 'average',
    ribcageDepth: 'average',
  };

  const updateAnthro = (patch: Partial<AnthropometryProfile>) => {
    onUpdateProfile({
      ...profile,
      anthropometry: { ...curAnthro, ...patch },
    });
  };

  const allGymPresets = [...BUILTIN_GYM_PRESETS, ...customGymPresets];

  const findMatchingPresetId = (equip: EquipmentType[]): string | undefined => {
    const sortedKey = [...equip].sort().join(',');
    return allGymPresets.find(
      (p) => [...p.equipment].sort().join(',') === sortedKey
    )?.id;
  };

  const completedWorkoutsCount = appState.mesocycles.reduce(
    (sum, m) => sum + m.sessions.filter((s) => s.status === 'completed').length,
    0
  );

  const cycleJoint = (joint: JointRegion) => {
    const cur = profile.joints[joint].status;
    const next = STATUS_CYCLE[(STATUS_CYCLE.indexOf(cur) + 1) % STATUS_CYCLE.length];
    onUpdateProfile({
      ...profile,
      joints: {
        ...profile.joints,
        [joint]: { ...profile.joints[joint], status: next },
      },
    });
  };

  const toggleEquipment = (eq: EquipmentType) => {
    const exists = profile.equipment.includes(eq);
    const next = exists
      ? profile.equipment.filter((e) => e !== eq)
      : [...profile.equipment, eq];
    const finalEquip: EquipmentType[] = next.length > 0 ? next : ['bodyweight'];
    onUpdateProfile({
      ...profile,
      equipment: finalEquip,
      activeGymPresetId: findMatchingPresetId(finalEquip),
    });
  };

  const handleDownloadBackup = () => {
    const json = exportStateJson(appState);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mesowise-backup-${getLocalIsoDate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onMarkBackupExported();
    setStatusMsg('Backup JSON downloaded.');
  };

  const handleDownloadCsv = () => {
    const csv = exportWorkoutsToCsv(appState.mesocycles, allExercises, profile.unit);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mesowise-workouts-${getLocalIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Workout log CSV downloaded.');
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const restored = importStateJson(text);
      onImportState(restored);
      setStatusMsg('Backup restored successfully.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to import backup.');
    }
    e.target.value = '';
  };

  const handleHealthImportChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = parseHealthSyncImport(text, profile.unit);
      onImportHealthData?.(res.bodyweightEntries, res.recoveryUpdates);
      setStatusMsg(
        `Synced ${res.bodyweightEntries.length} weigh-ins & ${res.recoveryUpdates.length} sleep/step logs.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to parse health file.');
    }
    e.target.value = '';
  };

  const handleDownloadHealthCsv = () => {
    const csv = exportHealthWorkoutsCsv(appState.mesocycles, profile.unit);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mesowise-health-sync-${getLocalIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Health Connect / Apple Health workouts CSV exported.');
  };

  const flaggedJoints = ALL_JOINTS.filter((j) => profile.joints[j].status !== 'healthy');

  return (
    <div className="space-y-4 pb-40">
      {/* Pixel 8 Pro PWA Install Card */}
      <div className="rounded-3xl border border-emerald-500/35 bg-[#141923] p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
            <Smartphone className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h2 className="text-sm font-bold text-white">Pixel 8 Pro Offline PWA</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {isInstalled
                ? 'Installed and running in standalone offline mode.'
                : 'Install to your Android home screen for full-screen gym mode & offline storage.'}
            </p>
            {canInstall && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="mt-2.5 h-10 rounded-xl bg-emerald-500 px-4 text-xs font-bold text-slate-950"
              >
                Install App to Home Screen
              </button>
            )}
            {!canInstall && !isInstalled && (
              <p className="mt-2 text-[11px] text-slate-300">
                In Chrome on Pixel 8 Pro: tap <strong>⋮</strong> →{' '}
                <strong>Add to Home screen</strong> / <strong>Install app</strong>.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Age & Unit Settings */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-4">
        <h2 className="text-sm font-bold text-white">Age Tier & Training Guardrails</h2>

        <div>
          <label className="mb-1.5 block text-xs text-slate-400">Age / Recovery Tier</label>
          <select
            value={profile.ageTier}
            onChange={(e) =>
              onUpdateProfile({ ...profile, ageTier: e.target.value as AgeTier })
            }
            className="h-11 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-sm font-medium text-white"
          >
            {(Object.keys(AGE_TIER_LABELS) as AgeTier[]).map((tier) => (
              <option key={tier} value={tier}>
                {AGE_TIER_LABELS[tier].label} — {AGE_TIER_LABELS[tier].subtitle}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <span className="text-xs font-semibold text-slate-200">Weight Units</span>
            <p className="text-[10px] text-slate-400">Auto-converts active meso targets</p>
          </div>
          <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-1">
            {(['lb', 'kg'] as WeightUnit[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => onUpdateProfile({ ...profile, unit: u })}
                className={`min-w-[48px] rounded-lg px-3 py-1 text-xs font-bold uppercase ${
                  profile.unit === u ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">Default Rest Timer</span>
          <select
            value={profile.defaultRestSec}
            onChange={(e) =>
              onUpdateProfile({ ...profile, defaultRestSec: Number(e.target.value) })
            }
            className="h-11 rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs font-semibold text-white"
          >
            {[60, 90, 120, 150, 180].map((s) => (
              <option key={s} value={s}>
                {s}s ({Math.floor(s / 60)}:{(s % 60).toString().padStart(2, '0')})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold text-slate-200">Dumbbell Rack Step</span>
            <p className="text-[10px] text-slate-400">
              Auto-bridges reps + tempo when next DB jump &gt;10%
            </p>
          </div>
          <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-1">
            {profile.unit === 'lb'
              ? ([2.5, 5] as const).map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() =>
                      onUpdateProfile({ ...profile, dumbbellRackStepLb: step })
                    }
                    className={`min-w-[54px] whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums ${
                      (profile.dumbbellRackStepLb ?? 5) === step
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    {step} lb
                  </button>
                ))
              : ([1, 2, 2.5] as const).map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() =>
                      onUpdateProfile({ ...profile, dumbbellRackStepKg: step })
                    }
                    className={`min-w-[50px] whitespace-nowrap rounded-lg px-2 py-1 text-xs font-bold tabular-nums ${
                      (profile.dumbbellRackStepKg ?? 2) === step
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    {step} kg
                  </button>
                ))}
          </div>
        </div>

        <label className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-xs text-slate-200">
          <span>10-Second &ldquo;Get Ready&rdquo; Rest Warning</span>
          <input
            type="checkbox"
            checked={profile.restWarning10s !== false}
            onChange={(e) =>
              onUpdateProfile({ ...profile, restWarning10s: e.target.checked })
            }
            className="h-6 w-6 shrink-0 accent-emerald-500"
          />
        </label>

        <label className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-xs text-slate-200">
          <span>Joint-Safe 1 RIR Floor (no 0 RIR failure)</span>
          <input
            type="checkbox"
            checked={profile.jointSafeRirFloor}
            onChange={(e) =>
              onUpdateProfile({ ...profile, jointSafeRirFloor: e.target.checked })
            }
            className="h-6 w-6 shrink-0 accent-emerald-500"
          />
        </label>

        <label className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-xs text-slate-200">
          <span>Auto Down-Set Mode (v4.1 drop sets)</span>
          <input
            type="checkbox"
            checked={profile.autoDownSetMode}
            onChange={(e) =>
              onUpdateProfile({ ...profile, autoDownSetMode: e.target.checked })
            }
            className="h-6 w-6 shrink-0 accent-emerald-500"
          />
        </label>

        <label className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-xs text-slate-200">
          <span>Tendon Ramp-Up Warm-Up Sets</span>
          <input
            type="checkbox"
            checked={profile.includeWarmups}
            onChange={(e) =>
              onUpdateProfile({ ...profile, includeWarmups: e.target.checked })
            }
            className="h-6 w-6 shrink-0 accent-emerald-500"
          />
        </label>

        {/* Smart Schedule & Automatic Missed-Day Detection */}
        <div className="space-y-2.5 border-t border-[#1E2635] pt-3">
          <div className="text-xs font-bold text-emerald-300">
            Smart Schedule &amp; Auto-Skip Detection
          </div>

          <label className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-xs text-slate-200">
            <div>
              <div>Auto-Detect Skipped Days</div>
              <p className="text-[10px] text-slate-400">
                Automatically flags untouched overdue workouts so volume &amp; Coach stay accurate
              </p>
            </div>
            <input
              type="checkbox"
              checked={profile.autoSkipMissedDays !== false}
              onChange={(e) =>
                onUpdateProfile({ ...profile, autoSkipMissedDays: e.target.checked })
              }
              className="h-6 w-6 shrink-0 accent-emerald-500"
            />
          </label>

          {profile.autoSkipMissedDays !== false && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">Missed-Day Grace Window</span>
              <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-1">
                {([1, 2] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => onUpdateProfile({ ...profile, autoSkipGraceDays: days })}
                    className={`min-w-[68px] rounded-lg px-2.5 py-1 text-xs font-bold ${
                      (profile.autoSkipGraceDays ?? 1) === days
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-slate-400'
                    }`}
                  >
                    {days === 1 ? 'Next Day' : '2 Days'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(() => {
            const activeMeso = appState.mesocycles.find(
              (m) => m.id === appState.activeMesoId
            );
            const activeDaysCount = activeMeso
              ? activeMeso.sessions.filter(
                  (s) =>
                    s.weekNumber === activeMeso.currentWeek &&
                    s.rescheduledFromDayIndex === undefined
                ).length || 4
              : 4;
            const selectedDays =
              profile.trainingWeekdays && profile.trainingWeekdays.length > 0
                ? profile.trainingWeekdays
                : getDefaultWeekdaysForCount(activeDaysCount);
            const daySet = new Set(selectedDays);
            return (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-300">
                    Preferred Weekly Training Days
                  </span>
                  <span className="font-semibold text-emerald-300 tabular-nums">
                    {selectedDays.length} selected
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {WEEKDAY_SHORT.map((lbl, idx) => {
                    const active = daySet.has(idx);
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() => {
                          const next = new Set(daySet);
                          if (next.has(idx)) {
                            if (next.size <= 1) return;
                            next.delete(idx);
                          } else {
                            next.add(idx);
                          }
                          const sorted = Array.from(next).sort((a, b) => a - b);
                          if (onUpdateTrainingWeekdays) {
                            onUpdateTrainingWeekdays(sorted);
                          } else {
                            onUpdateProfile({ ...profile, trainingWeekdays: sorted });
                          }
                        }}
                        className={`h-11 rounded-xl border text-[11px] font-bold ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-slate-800 bg-[#0B0E14] text-slate-400'
                        }`}
                      >
                        {lbl}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>

        <div className="flex min-h-[44px] items-center justify-between gap-2 border-t border-[#1E2635] pt-3 text-xs text-slate-200">
          <div className="flex items-center gap-1.5">
            <Bell className="h-4 w-4 text-sky-400" />
            <span>Background Lock-Screen Rest Alerts</span>
          </div>
          <button
            type="button"
            onClick={async () => {
              if (profile.restNotificationsEnabled) {
                onUpdateProfile({ ...profile, restNotificationsEnabled: false });
              } else {
                const granted = await requestNotificationPermission();
                onUpdateProfile({ ...profile, restNotificationsEnabled: granted });
                if (!granted) {
                  setStatusMsg('Allow notifications in Chrome settings to enable lock-screen timer alerts.');
                }
              }
            }}
            className={`h-10 rounded-xl border px-3.5 text-xs font-bold ${
              profile.restNotificationsEnabled
                ? 'border-emerald-500/45 bg-emerald-500/20 text-emerald-300'
                : 'border-slate-700 bg-[#0B0E14] text-slate-300'
            }`}
          >
            {profile.restNotificationsEnabled ? 'Enabled' : 'Enable'}
          </button>
        </div>
      </div>

      {/* Biomechanical Anthropometry & Leverage Profile */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Ruler className="h-4 w-4 text-violet-400" />
            Biomechanical Anthropometry &amp; Leverage
          </div>
          <button
            type="button"
            onClick={() => setShowTapeCalc((v) => !v)}
            className="rounded-full border border-violet-500/35 bg-violet-500/12 px-2.5 py-1 text-[10px] font-bold text-violet-200"
          >
            {showTapeCalc ? 'Hide Tape Calc' : 'Auto-Compute from Tape'}
          </button>
        </div>
        <p className="text-[11px] text-slate-400">
          Tailors moment-arm scoring, exercise swap rankings, and leverage cues to your
          individual bone ratios.
        </p>

        {showTapeCalc && (
          <div className="rounded-2xl border border-violet-500/25 bg-[#0B0E14] p-3 space-y-2.5">
            <div className="text-[11px] font-semibold text-violet-200">
              Enter ratios in cm or inches (units cancel out):
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-400">Height</label>
                <input
                  type="number"
                  step="0.5"
                  value={tapeHeight}
                  onChange={(e) => setTapeHeight(e.target.value)}
                  placeholder="e.g. 180"
                  className="mt-0.5 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs text-white tabular-nums"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Arm Span</label>
                <input
                  type="number"
                  step="0.5"
                  value={tapeArmSpan}
                  onChange={(e) => setTapeArmSpan(e.target.value)}
                  placeholder="e.g. 186"
                  className="mt-0.5 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs text-white tabular-nums"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Femur (opt.)</label>
                <input
                  type="number"
                  step="0.5"
                  value={tapeFemur}
                  onChange={(e) => setTapeFemur(e.target.value)}
                  placeholder="e.g. 46"
                  className="mt-0.5 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs text-white tabular-nums"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400">Torso (opt.)</label>
                <input
                  type="number"
                  step="0.5"
                  value={tapeTorso}
                  onChange={(e) => setTapeTorso(e.target.value)}
                  placeholder="e.g. 52"
                  className="mt-0.5 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-xs text-white tabular-nums"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={!Number(tapeHeight) || !Number(tapeArmSpan)}
              onClick={() => {
                const h = Number(tapeHeight);
                const as = Number(tapeArmSpan);
                const fm = Number(tapeFemur) || undefined;
                const tr = Number(tapeTorso) || undefined;
                if (h > 0 && as > 0) {
                  const derived = deriveAnthropometryFromMeasurements(h, as, fm, tr);
                  const nextAnthro: AnthropometryProfile = {
                    ...curAnthro,
                    armSpan: derived.armSpan,
                    femurRatio: derived.femurRatio ?? curAnthro.femurRatio,
                  };
                  onUpdateProfile({ ...profile, anthropometry: nextAnthro });
                  setShowTapeCalc(false);
                  setStatusMsg(
                    `Computed leverage: ${nextAnthro.femurRatio} femur/torso, ${nextAnthro.armSpan} arm span.`
                  );
                }
              }}
              className="h-9 w-full rounded-xl bg-violet-500 text-xs font-bold text-slate-950 disabled:opacity-40"
            >
              Compute Moment-Arm Profile
            </button>
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-200">Femur-to-Torso</div>
              <div className="text-[10px] text-slate-400">Squat depth &amp; lumbar lever</div>
            </div>
            <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-1">
              {(['short', 'average', 'long'] as LimbRatioTier[]).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => updateAnthro({ femurRatio: tier })}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize ${
                    curAnthro.femurRatio === tier
                      ? 'bg-violet-500 text-slate-950'
                      : 'text-slate-400'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-200">Arm Span</div>
              <div className="text-[10px] text-slate-400">Press ROM &amp; pull leverage</div>
            </div>
            <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-1">
              {(['short', 'average', 'long'] as LimbRatioTier[]).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => updateAnthro({ armSpan: tier })}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize ${
                    curAnthro.armSpan === tier
                      ? 'bg-violet-500 text-slate-950'
                      : 'text-slate-400'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-slate-200">Ribcage Depth</div>
              <div className="text-[10px] text-slate-400">Pec stretch vs. shoulder stress</div>
            </div>
            <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-1">
              {(['shallow', 'average', 'deep'] as RibcageTier[]).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => updateAnthro({ ribcageDepth: tier })}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize ${
                    curAnthro.ribcageDepth === tier
                      ? 'bg-violet-500 text-slate-950'
                      : 'text-slate-400'
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Injury & Joint Profile */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          Injury & Joint Profile (tap to cycle)
        </div>

        <div>
          <div className="mb-1.5 text-[11px] font-medium text-slate-400">
            Quick Common Presets:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {INJURY_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() =>
                  onUpdateProfile({
                    ...profile,
                    joints: preset.apply(profile.joints),
                  })
                }
                className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-amber-500/50"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {ALL_JOINTS.map((joint) => {
            const entry = profile.joints[joint];
            return (
              <button
                key={joint}
                type="button"
                onClick={() => cycleJoint(joint)}
                className={`flex min-h-[54px] flex-col justify-between rounded-2xl border p-3 text-left ${STATUS_TONE[entry.status]}`}
              >
                <span className="text-xs font-bold">{JOINT_LABELS[joint]}</span>
                <span className="text-[11px] opacity-90">
                  {JOINT_STATUS_LABELS[entry.status]}
                </span>
              </button>
            );
          })}
        </div>

        {flaggedJoints.length > 0 && (
          <div className="space-y-2 border-t border-[#1E2635] pt-3">
            <div className="text-xs font-semibold text-amber-300">
              Joint / Injury Notes
            </div>
            {flaggedJoints.map((j) => (
              <div key={j} className="space-y-1">
                <label className="text-[11px] font-medium text-slate-400">
                  {JOINT_LABELS[j]} ({JOINT_STATUS_LABELS[profile.joints[j].status]})
                </label>
                <input
                  type="text"
                  value={profile.joints[j].notes}
                  placeholder={`Notes for ${JOINT_LABELS[j].toLowerCase()}...`}
                  onChange={(e) =>
                    onUpdateProfile({
                      ...profile,
                      joints: {
                        ...profile.joints,
                        [j]: { ...profile.joints[j], notes: e.target.value },
                      },
                    })
                  }
                  className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Equipment & Multi-Gym Presets */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Dumbbell className="h-4 w-4 text-emerald-400" />
          Gym Equipment &amp; Multi-Gym Presets
        </div>
        <div>
          <div className="mb-1.5 text-[11px] font-medium text-slate-400">
            1-Tap Gym Profiles:
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {allGymPresets.map((preset) => {
              const isCustom = customGymPresets.some((c) => c.id === preset.id);
              const active = profile.activeGymPresetId === preset.id;
              return (
                <div
                  key={preset.id}
                  className={`relative rounded-xl border p-2.5 text-left transition ${
                    active
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-800 bg-[#0B0E14] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateProfile({
                        ...profile,
                        activeGymPresetId: preset.id,
                        equipment: [...preset.equipment],
                      })
                    }
                    className="w-full pr-5 text-left"
                  >
                    <div className="truncate text-xs font-bold text-white">{preset.name}</div>
                    <div className="mt-0.5 truncate text-[10px] text-slate-400">
                      {preset.subtitle}
                    </div>
                  </button>
                  {isCustom && (
                    <button
                      type="button"
                      onClick={() => onDeleteCustomGymPreset(preset.id)}
                      aria-label={`Delete custom gym ${preset.name}`}
                      className="absolute right-1.5 top-1.5 rounded-md p-1 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Save Current Gear as Custom Gym Preset */}
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={newGymName}
            onChange={(e) => setNewGymName(e.target.value)}
            placeholder="Save current gear as gym (e.g. Basement Gym)..."
            aria-label="Custom gym preset name"
            className="h-9 flex-1 rounded-xl border border-slate-700 bg-[#0B0E14] px-2.5 text-xs text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={!newGymName.trim()}
            onClick={() => {
              const trimmed = newGymName.trim();
              if (!trimmed) return;
              const id = `custom-gym-${Date.now()}`;
              onSaveCustomGymPreset({
                id,
                name: trimmed,
                subtitle: profile.equipment
                  .slice(0, 3)
                  .map((eq) => EQUIPMENT_LABELS[eq])
                  .join(', '),
                equipment: [...profile.equipment],
              });
              onUpdateProfile({ ...profile, activeGymPresetId: id });
              setNewGymName('');
              setStatusMsg(`Saved custom gym profile "${trimmed}".`);
            }}
            className="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Save Gym
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ALL_EQUIPMENT.map((eq) => {
            const active = profile.equipment.includes(eq);
            return (
              <button
                key={eq}
                type="button"
                onClick={() => toggleEquipment(eq)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${
                  active
                    ? 'border-emerald-500/45 bg-emerald-500/20 text-emerald-300'
                    : 'border-slate-700 bg-[#0B0E14] text-slate-400'
                }`}
              >
                {EQUIPMENT_LABELS[eq]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Deload Ratios */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <h2 className="text-sm font-bold text-white">Deload Ratios (Liftosaur v4.1)</h2>
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-xl border border-slate-800 bg-[#0B0E14] p-2.5">
            <label className="text-[11px] text-slate-400">Load %</label>
            <input
              type="number"
              value={Math.round(profile.deloadConfig.weightRatio * 100)}
              onChange={(e) => {
                const raw = Number(e.target.value);
                if (!Number.isFinite(raw) || raw <= 0) return;
                onUpdateProfile({
                  ...profile,
                  deloadConfig: {
                    ...profile.deloadConfig,
                    weightRatio: Math.max(0.3, Math.min(0.9, raw / 100)),
                  },
                });
              }}
              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-center font-bold text-white tabular-nums"
            />
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0B0E14] p-2.5">
            <label className="text-[11px] text-slate-400">Reps %</label>
            <input
              type="number"
              value={Math.round(profile.deloadConfig.repsRatio * 100)}
              onChange={(e) => {
                const raw = Number(e.target.value);
                if (!Number.isFinite(raw) || raw <= 0) return;
                onUpdateProfile({
                  ...profile,
                  deloadConfig: {
                    ...profile.deloadConfig,
                    repsRatio: Math.max(0.4, Math.min(1, raw / 100)),
                  },
                });
              }}
              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-center font-bold text-white tabular-nums"
            />
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#0B0E14] p-2.5">
            <label className="text-[11px] text-slate-400">Sets %</label>
            <input
              type="number"
              value={Math.round(profile.deloadConfig.setsRatio * 100)}
              onChange={(e) => {
                const raw = Number(e.target.value);
                if (!Number.isFinite(raw) || raw <= 0) return;
                onUpdateProfile({
                  ...profile,
                  deloadConfig: {
                    ...profile.deloadConfig,
                    setsRatio: Math.max(0.25, Math.min(1, raw / 100)),
                  },
                });
              }}
              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#141923] px-2 text-center font-bold text-white tabular-nums"
            />
          </div>
        </div>
        <label className="flex items-center justify-between text-xs text-slate-300">
          <span>Drop low-priority isolation muscles during Deload</span>
          <input
            type="checkbox"
            checked={profile.deloadConfig.dropLowPriority}
            onChange={(e) =>
              onUpdateProfile({
                ...profile,
                deloadConfig: {
                  ...profile.deloadConfig,
                  dropLowPriority: e.target.checked,
                },
              })
            }
            className="h-5 w-5 accent-emerald-500"
          />
        </label>
      </div>

      {/* Display, Effort Scale & Accessibility */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3.5">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Eye className="h-4 w-4 text-sky-400" />
          Display, Effort Scale &amp; Accessibility
        </div>

        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-slate-200">Effort Scale</div>
            <div className="text-[10px] text-slate-400">Show RIR, RPE (10−RIR), or both</div>
          </div>
          <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-1">
            {(['rir', 'rpe', 'both'] as EffortDisplayMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onUpdateProfile({ ...profile, effortDisplay: m })}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase ${
                  (profile.effortDisplay ?? 'rir') === m
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-slate-200">Experience Tier</div>
            <div className="text-[10px] text-slate-400">Used by Smart Plan Generator</div>
          </div>
          <div className="flex rounded-xl border border-slate-700 bg-[#0B0E14] p-1">
            {(['beginner', 'intermediate', 'advanced'] as ExperienceLevel[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onUpdateProfile({ ...profile, experienceLevel: lvl })}
                className={`rounded-lg px-2 py-1 text-[10px] font-bold capitalize ${
                  (profile.experienceLevel ?? 'intermediate') === lvl
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-400'
                }`}
              >
                {lvl.slice(0, 5)}
              </button>
            ))}
          </div>
        </div>

        <label className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-xs text-slate-200">
          <span>Large Text Mode (114% gym-floor readability)</span>
          <input
            type="checkbox"
            checked={profile.largeTextMode === true}
            onChange={(e) =>
              onUpdateProfile({ ...profile, largeTextMode: e.target.checked })
            }
            className="h-6 w-6 shrink-0 accent-emerald-500"
          />
        </label>

        <label className="flex min-h-[44px] items-center justify-between gap-3 py-1 text-xs text-slate-200">
          <span>High Contrast Borders &amp; Labels</span>
          <input
            type="checkbox"
            checked={profile.highContrastMode === true}
            onChange={(e) =>
              onUpdateProfile({ ...profile, highContrastMode: e.target.checked })
            }
            className="h-6 w-6 shrink-0 accent-emerald-500"
          />
        </label>
      </div>

      {/* Health Connect & Apple Health Sync Bridge */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Activity className="h-4 w-4 text-emerald-400" />
          Health Connect &amp; Apple Health Sync
        </div>
        <p className="text-[11px] text-slate-400">
          Import bodyweight, sleep hours, and daily steps from Health Connect / Apple Health
          CSV or JSON exports, or export strength workouts for your health dashboard.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => healthFileInputRef.current?.click()}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-xs font-semibold text-emerald-300"
          >
            <Upload className="h-3.5 w-3.5" />
            Import Health CSV
          </button>
          <button
            type="button"
            onClick={handleDownloadHealthCsv}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/12 text-xs font-semibold text-sky-300"
          >
            <Download className="h-3.5 w-3.5" />
            Export Health CSV
          </button>
          <input
            ref={healthFileInputRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            className="hidden"
            onChange={(e) => void handleHealthImportChange(e)}
          />
        </div>
      </div>

      {/* Offline Data Backup & Spreadsheet Export */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white">Offline Data &amp; Durable Storage</h2>
          <button
            type="button"
            onClick={() => void ensurePersisted()}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
              persisted
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-700 bg-[#0B0E14] text-slate-300'
            }`}
          >
            <HardDrive className="h-3 w-3" />
            {persisted ? 'Durable Storage Locked ✓' : 'Lock Durable Storage'}
            {usageKb !== null ? ` (${usageKb} KB)` : ''}
          </button>
        </div>

        <p className="text-[11px] text-slate-400">
          {appState.lastExportedAt
            ? `Last JSON backup exported on ${isoTimestampToLocalDate(appState.lastExportedAt)}.`
            : completedWorkoutsCount >= 3
              ? `You have ${completedWorkoutsCount} logged workouts stored locally — export a quick JSON backup periodically.`
              : 'All training data lives 100% locally in IndexedDB on your device.'}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] text-xs font-semibold text-white"
          >
            <Download className="h-4 w-4 text-emerald-400" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] text-xs font-semibold text-white"
          >
            <Upload className="h-4 w-4 text-sky-400" />
            Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />
        </div>

        <button
          type="button"
          onClick={handleDownloadCsv}
          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/12 text-xs font-semibold text-emerald-300"
        >
          <FileSpreadsheet className="h-4 w-4" />
          Export Workout Log to CSV (Sheets / Excel)
        </button>

        <button
          type="button"
          onClick={() => {
            if (confirmReset) {
              setConfirmReset(false);
              onResetAll();
            } else {
              setConfirmReset(true);
            }
          }}
          className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
            confirmReset
              ? 'border-rose-500 bg-rose-500 text-white'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {confirmReset
            ? 'Tap Again to Permanently Delete All Local Data'
            : 'Delete All Local Data & Reset Account'}
        </button>
        {statusMsg && (
          <p className="text-center text-xs font-medium text-emerald-300">{statusMsg}</p>
        )}
      </div>
    </div>
  );
}
