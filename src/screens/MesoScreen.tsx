import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  FastForward,
  Layers,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { MUSCLE_LABELS } from '../data/constants';
import {
  calculateStimulusQuality,
  getTrainingConsistencyCalendar,
  summarizeMesoProgress,
} from '../engine/analytics';
import {
  analyzeMacrocycleSeason,
  buildResensitizationTemplate,
  detectStaleOrPainfulExercises,
} from '../engine/proCoach';
import { getWeekTargetRir, isDeloadWeek } from '../engine/rirAndMeso';
import {
  type CoachExecutableAction,
  formatShortScheduleDate,
  getDefaultWeekdaysForCount,
  WEEKDAY_SHORT,
} from '../engine/scheduleCoach';
import {
  exportMesoToShareCode,
  exportPartnerSnapshotCode,
  parseTemplateFromShareCode,
} from '../storage/db';
import {
  AthleteProfile,
  DailyRecoveryEntry,
  ExerciseDefinition,
  Mesocycle,
  MesoTemplate,
  PainEvent,
  PartnerSnapshot,
} from '../types/models';

interface MesoScreenProps {
  meso: Mesocycle | null;
  allMesocycles: Mesocycle[];
  profile: AthleteProfile;
  allExercises: ExerciseDefinition[];
  painHistory: PainEvent[];
  dailyRecoveryLog?: DailyRecoveryEntry[];
  onAdvanceWeek: (forceDeload?: boolean) => void;
  onStartNextMeso: (completedMeso: Mesocycle, rotateExerciseIds?: string[]) => void;
  onAutoRescheduleWeek?: (mode: 'compress' | 'shift', targetSessionId?: string) => string;
  onUpdateTrainingWeekdays?: (weekdays: number[]) => void;
  onExecuteCoachAction?: (action: CoachExecutableAction) => string;
  onOpenMesoBuilder: () => void;
  onOpenSpecializationBuilder: () => void;
  onLaunchResensitization: (template: MesoTemplate) => void;
  onImportSharedTemplate: (template: MesoTemplate) => void;
  onSelectMeso: (mesoId: string) => void;
  onRenameMeso: (mesoId: string, newName: string) => void;
  onDeleteMeso: (mesoId: string) => void;
  onJumpToWorkout: (sessionId?: string) => void;
}

export function MesoScreen({
  meso,
  allMesocycles,
  profile,
  allExercises,
  painHistory,
  dailyRecoveryLog = [],
  onAdvanceWeek,
  onStartNextMeso,
  onAutoRescheduleWeek,
  onUpdateTrainingWeekdays,
  onExecuteCoachAction,
  onOpenMesoBuilder,
  onOpenSpecializationBuilder,
  onLaunchResensitization,
  onImportSharedTemplate,
  onSelectMeso,
  onRenameMeso,
  onDeleteMeso,
  onJumpToWorkout,
}: MesoScreenProps) {
  const [viewingWeek, setViewingWeek] = useState<number>(meso?.currentWeek ?? 1);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<boolean>(false);
  const [nameDraft, setNameDraft] = useState<string>(meso?.name ?? '');
  const [autoRotateStale, setAutoRotateStale] = useState<boolean>(true);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [importCode, setImportCode] = useState<string>('');
  const [importError, setImportError] = useState<string | null>(null);
  const [showReschedule, setShowReschedule] = useState<boolean>(false);
  const [rescheduleToast, setRescheduleToast] = useState<string | null>(null);
  const [showTrainerModal, setShowTrainerModal] = useState<boolean>(false);
  const [trainerName, setTrainerName] = useState<string>('Athlete');
  const [copiedPartnerCode, setCopiedPartnerCode] = useState<boolean>(false);

  useEffect(() => {
    if (meso) {
      setViewingWeek(meso.currentWeek);
    }
  }, [meso?.id, meso?.currentWeek]);

  const byId = useMemo(
    () => new Map(allExercises.map((e) => [e.id, e])),
    [allExercises]
  );

  const staleOrPainful = useMemo(
    () =>
      meso
        ? detectStaleOrPainfulExercises(meso, allMesocycles, allExercises, profile, painHistory)
        : [],
    [meso, allMesocycles, allExercises, profile, painHistory]
  );

  const seasonAdvice = useMemo(
    () => analyzeMacrocycleSeason(allMesocycles),
    [allMesocycles]
  );

  const shareCode = useMemo(() => {
    if (!meso || !showShareModal) return '';
    return exportMesoToShareCode(meso);
  }, [meso, showShareModal]);

  const parsedImportPreview = useMemo(() => {
    if (!importCode.trim()) return null;
    try {
      return parseTemplateFromShareCode(importCode);
    } catch {
      return null;
    }
  }, [importCode]);

  const handleCopyShareCode = async () => {
    if (!shareCode) return;
    try {
      await navigator.clipboard.writeText(shareCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleNativeShare = async () => {
    if (!shareCode || !meso || !('share' in navigator)) return;
    try {
      await navigator.share({
        title: `MesoWise Split: ${meso.name}`,
        text: `Import my MesoWise hypertrophy split (open Meso tab → Import Split):\n\n${shareCode}`,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  const handleConfirmImport = () => {
    try {
      const tpl = parseTemplateFromShareCode(importCode);
      setImportError(null);
      setImportCode('');
      setShowImportModal(false);
      onImportSharedTemplate(tpl);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Invalid split code.');
    }
  };

  if (!meso) {
    return (
      <div className="space-y-4 pb-40">
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-6 text-center">
          <Layers className="mx-auto h-10 w-10 text-emerald-400" />
          <h2 className="mt-3 text-lg font-bold text-white">Build Your First Mesocycle</h2>
          <p className="mt-1 text-xs text-slate-400">
            Structure 4–8 weeks of progressive overload ending in an automated deload.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={onOpenMesoBuilder}
              className="h-11 rounded-xl bg-emerald-500 px-5 text-sm font-bold text-slate-950"
            >
              Open Meso Builder
            </button>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] px-4 text-xs font-bold text-slate-200"
            >
              <Upload className="h-4 w-4 text-emerald-400" />
              Import Shared Split
            </button>
          </div>
        </div>

        {showImportModal && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowImportModal(false);
            }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
          >
            <div className="w-full max-w-[460px] rounded-t-3xl border border-[#1E2635] bg-[#141923] p-5 shadow-2xl sm:rounded-3xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white">Import Shared Split</h3>
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  aria-label="Close import modal"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <textarea
                rows={4}
                value={importCode}
                onChange={(e) => {
                  setImportCode(e.target.value);
                  setImportError(null);
                }}
                placeholder="Paste MESOWISE_SPLIT:... code here"
                className="mt-3 w-full rounded-xl border border-slate-700 bg-[#0B0E14] p-3 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
              {importError && (
                <p className="mt-1.5 text-xs text-rose-400">{importError}</p>
              )}
              <button
                type="button"
                onClick={handleConfirmImport}
                className="mt-3 h-11 w-full rounded-xl bg-emerald-500 text-xs font-bold text-slate-950"
              >
                Import &amp; Launch Split
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const weeks = Array.from({ length: meso.totalWeeks }, (_, i) => i + 1);
  const generatedWeeks = new Set(meso.sessions.map((s) => s.weekNumber));

  const currentSessions = meso.sessions
    .filter((s) => s.weekNumber === meso.currentWeek)
    .sort((a, b) => a.dayIndex - b.dayIndex);

  const displayedSessions = meso.sessions
    .filter((s) => s.weekNumber === viewingWeek)
    .sort((a, b) => a.dayIndex - b.dayIndex);

  const completedCount = currentSessions.filter(
    (s) => s.status === 'completed' || s.status === 'skipped'
  ).length;
  const isFinalWeek = meso.currentWeek >= meso.totalWeeks;
  const canLaunchNextMeso =
    isFinalWeek &&
    currentSessions.every((s) => s.status === 'completed' || s.status === 'skipped');

  const actualDaysPerWeek =
    currentSessions.filter((s) => s.rescheduledFromDayIndex === undefined).length ||
    currentSessions.length;

  return (
    <div className="space-y-4 pb-40">
      {/* Meso Header */}
      <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Active Mesocycle
            </div>
            {editingName ? (
              <div className="mt-1 flex items-center gap-1.5">
                <input
                  type="text"
                  autoFocus
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && nameDraft.trim()) {
                      onRenameMeso(meso.id, nameDraft);
                      setEditingName(false);
                    } else if (e.key === 'Escape') {
                      setEditingName(false);
                    }
                  }}
                  aria-label="Rename mesocycle"
                  className="h-9 flex-1 rounded-xl border border-emerald-500/60 bg-[#0B0E14] px-2.5 text-sm font-bold text-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (nameDraft.trim()) onRenameMeso(meso.id, nameDraft);
                    setEditingName(false);
                  }}
                  className="h-9 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950"
                >
                  Save
                </button>
              </div>
            ) : (
              <div className="mt-0.5 flex items-center gap-1.5">
                <h1 className="truncate text-lg font-bold text-white">{meso.name}</h1>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(meso.name);
                    setEditingName(true);
                  }}
                  aria-label="Rename active mesocycle"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-white/[0.06] hover:text-emerald-300"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              </div>
            )}
            <p className="text-xs text-slate-400 tabular-nums">
              {actualDaysPerWeek} {actualDaysPerWeek === 1 ? 'day' : 'days'}/wk • Week{' '}
              {meso.currentWeek} of {meso.totalWeeks}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenMesoBuilder}
            className="flex h-10 shrink-0 items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 text-xs font-bold text-emerald-300"
          >
            <Plus className="h-4 w-4" />
            New Meso
          </button>
        </div>

        {/* Share / Import / Specialization / Trainer View Bar (44px targets) */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onOpenSpecializationBuilder}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/12 text-xs font-bold text-emerald-300"
          >
            <Sparkles className="h-4 w-4" />
            Specialize
          </button>
          <button
            type="button"
            onClick={() => {
              setCopiedPartnerCode(false);
              setShowTrainerModal(true);
            }}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-violet-500/35 bg-violet-500/12 text-xs font-bold text-violet-200"
          >
            <Eye className="h-4 w-4 text-violet-300" />
            Trainer View
          </button>
          <button
            type="button"
            onClick={() => {
              setCopiedCode(false);
              setShowShareModal(true);
            }}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] text-xs font-semibold text-slate-200 hover:border-emerald-500/40"
          >
            <Share2 className="h-4 w-4 text-emerald-400" />
            Share Split
          </button>
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setShowImportModal(true);
            }}
            className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] text-xs font-semibold text-slate-200 hover:border-sky-500/40"
          >
            <Upload className="h-4 w-4 text-sky-400" />
            Import Split
          </button>
        </div>

        {/* Interactive Training Days Schedule (Powers Automatic Missed-Day Detection) */}
        {onUpdateTrainingWeekdays && (() => {
          const activeDays =
            profile.trainingWeekdays && profile.trainingWeekdays.length > 0
              ? profile.trainingWeekdays
              : getDefaultWeekdaysForCount(actualDaysPerWeek);
          const activeSet = new Set(activeDays);
          return (
            <div className="mt-3 rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-slate-200">
                  Your Training Days (Auto-Skip Watch)
                </span>
                <span className="text-emerald-300 font-semibold tabular-nums">
                  {activeDays.length}/{actualDaysPerWeek}d •{' '}
                  {profile.autoSkipMissedDays !== false ? 'Auto-Detect On' : 'Manual'}
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {WEEKDAY_SHORT.map((lbl, idx) => {
                  const selected = activeSet.has(idx);
                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => {
                        const next = new Set(activeSet);
                        if (next.has(idx)) {
                          if (next.size <= 1) return;
                          next.delete(idx);
                        } else {
                          next.add(idx);
                        }
                        onUpdateTrainingWeekdays(Array.from(next).sort((a, b) => a - b));
                      }}
                      className={`h-10 rounded-xl border text-[11px] font-bold transition ${
                        selected
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-800 bg-[#141923] text-slate-400'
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

        {/* Interactive Week Timeline */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>Tap any logged week to inspect history</span>
            <span className="text-emerald-300">Viewing Wk {viewingWeek}</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-6">
            {weeks.map((wk) => {
              const deload = isDeloadWeek(wk, meso.totalWeeks);
              const targetRir = getWeekTargetRir(wk, meso.totalWeeks, profile);
              const isGenerated = generatedWeeks.has(wk);
              const isSelected = wk === viewingWeek;
              const isCurrent = wk === meso.currentWeek;

              return (
                <button
                  key={wk}
                  type="button"
                  disabled={!isGenerated}
                  onClick={() => setViewingWeek(wk)}
                  className={`rounded-2xl border p-2 text-center transition ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-500/18'
                      : isCurrent
                        ? 'border-emerald-500/40 bg-[#0B0E14]'
                        : isGenerated
                          ? 'border-slate-700 bg-[#0B0E14] hover:border-slate-500'
                          : 'border-[#1E2635] bg-[#0B0E14] opacity-45'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase text-slate-400">
                    {deload ? 'Deload' : `Wk ${wk}`}
                  </div>
                  <div className="mt-0.5 text-xs font-bold text-white tabular-nums">
                    {targetRir} RIR
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Progression Controls */}
        <div className="mt-4 flex flex-wrap gap-2">
          {!isFinalWeek && (
            <button
              type="button"
              onClick={() => onAdvanceWeek(false)}
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 active:scale-[0.98]"
            >
              <ArrowRight className="h-4 w-4" />
              Generate Week {meso.currentWeek + 1} ({completedCount}/{currentSessions.length} done)
            </button>
          )}

          {!isFinalWeek && (
            <button
              type="button"
              onClick={() => onAdvanceWeek(true)}
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-bold text-amber-300"
            >
              <FastForward className="h-3.5 w-3.5" />
              Early Deload
            </button>
          )}

          {/* Auto-Reschedule After Missed Days */}
          {onAutoRescheduleWeek && completedCount < currentSessions.length && (
            <div className="w-full space-y-2 pt-1">
              <button
                type="button"
                onClick={() => setShowReschedule((v) => !v)}
                className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-500/10 text-xs font-bold text-sky-200"
              >
                <Calendar className="h-4 w-4 text-sky-400" />
                {showReschedule
                  ? 'Hide Auto-Reschedule Options'
                  : 'Missed a Day? Auto-Reschedule Week'}
              </button>
              {showReschedule && (
                <div className="rounded-2xl border border-sky-500/30 bg-[#0B0E14] p-3 text-xs space-y-2">
                  <p className="text-[11px] text-slate-300">
                    Life happens — adapt Week {meso.currentWeek} without losing momentum or
                    breaking your guilt-free streak:
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const msg = onAutoRescheduleWeek('compress');
                        setRescheduleToast(msg);
                        setShowReschedule(false);
                      }}
                      className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-2.5 text-left"
                    >
                      <div className="text-[11px] font-bold text-emerald-300">
                        Compress Week
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        Merge priority lifts into remaining days
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const msg = onAutoRescheduleWeek('shift');
                        setRescheduleToast(msg);
                        setShowReschedule(false);
                      }}
                      className="rounded-xl border border-sky-500/40 bg-sky-500/15 p-2.5 text-left"
                    >
                      <div className="text-[11px] font-bold text-sky-200">
                        Shift Forward
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        Move missed day to end of week (no guilt)
                      </div>
                    </button>
                  </div>
                </div>
              )}
              {rescheduleToast && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-[11px] font-semibold text-emerald-200">
                  {rescheduleToast}
                </div>
              )}
            </div>
          )}

          {isFinalWeek && (
            <div className="w-full space-y-2.5">
              {staleOrPainful.length > 0 && (
                <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs">
                  <div className="font-bold text-amber-300">
                    End-of-Block Coach Debrief ({staleOrPainful.length} Rotation Flag
                    {staleOrPainful.length > 1 ? 's' : ''})
                  </div>
                  <ul className="mt-1 space-y-1 text-[11px] text-slate-200">
                    {staleOrPainful.map((item) => (
                      <li key={item.exerciseId}>
                        • <strong>{item.exerciseName}</strong>
                        {item.recommendedSwap ? ` → ${item.recommendedSwap.name}` : ''} (
                        {item.reason === 'repeated_pain' ? 'pain' : 'plateau'})
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 flex items-center gap-2 text-[11px] font-semibold text-emerald-200">
                    <input
                      type="checkbox"
                      checked={autoRotateStale}
                      onChange={(e) => setAutoRotateStale(e.target.checked)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    Auto-rotate flagged lifts for fresh stimulus in next block
                  </label>
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  onStartNextMeso(
                    meso,
                    autoRotateStale ? staleOrPainful.map((s) => s.exerciseId) : []
                  )
                }
                className={`flex h-11 w-full items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
                  canLaunchNextMeso
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                }`}
              >
                <RefreshCw className="h-4 w-4" />
                Start Next Meso (Seeded at 87.5% Peak)
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Selected Week Schedule / History */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-bold text-white">
            Week {viewingWeek} {viewingWeek < meso.currentWeek ? 'Log Archive' : 'Schedule'}
          </h2>
          <span className="text-xs text-slate-400 tabular-nums">
            Target {getWeekTargetRir(viewingWeek, meso.totalWeeks, profile)} RIR
          </span>
        </div>

        {displayedSessions.map((sess) => {
          const totalSets = sess.exercises.reduce((acc, ex) => acc + ex.numSets, 0);
          const done = sess.status === 'completed';
          const skipped = sess.status === 'skipped';
          const feedbackEntries = Object.values(sess.feedback);
          const isCurrentWeekSession = viewingWeek === meso.currentWeek;

          let sessionVol = 0;
          for (const ex of sess.exercises) {
            for (const s of ex.sets) {
              if (!s.isWarmup && s.completed) {
                sessionVol += (s.weight ?? 0) * (s.reps ?? 0);
              }
            }
          }

          return (
            <div
              key={sess.id}
              className="rounded-2xl border border-[#1E2635] bg-[#141923] p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">{sess.dayName}</span>
                    {done && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
                  </div>
                  <div className="mt-1 text-xs text-slate-400 tabular-nums">
                    {sess.scheduledDate ? `${formatShortScheduleDate(sess.scheduledDate)} • ` : ''}
                    {sess.exercises.length} exercises • {totalSets} sets
                    {sessionVol > 0 ? ` • ${Math.round(sessionVol).toLocaleString()} ${profile.unit}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      done
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : skipped && sess.skipReason === 'auto_missed'
                          ? 'bg-amber-500/20 text-amber-200'
                          : skipped
                            ? 'bg-slate-800 text-slate-400'
                            : sess.status === 'in_progress'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {done
                      ? 'Completed'
                      : skipped && sess.skipReason === 'auto_missed'
                        ? 'Auto-Skipped'
                        : skipped
                          ? 'Skipped'
                          : sess.status === 'in_progress'
                            ? 'In Progress'
                            : 'Planned'}
                  </span>
                </div>
              </div>

              {sess.sessionNote && (
                <p className="mt-2 rounded-xl border border-slate-800 bg-[#0B0E14] px-2.5 py-1.5 text-[11px] italic text-slate-300">
                  &ldquo;{sess.sessionNote}&rdquo;
                </p>
              )}

              <div className="mt-2.5 space-y-1">
                {sess.exercises.map((ex) => {
                  const def = byId.get(ex.exerciseId);
                  const completedWorking = ex.sets.filter((s) => !s.isWarmup && s.completed);
                  const logSummary =
                    completedWorking.length > 0
                      ? completedWorking.map((s) => `${s.weight ?? 0}×${s.reps ?? 0}`).join(', ')
                      : `${ex.numSets} × ${ex.targetMinReps}–${ex.targetMaxReps}`;
                  return (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0B0E14] px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {ex.supersetGroup && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-bold text-violet-200">
                            <Link2 className="h-2.5 w-2.5" />
                            {ex.supersetGroup}
                          </span>
                        )}
                        <span className="truncate font-medium text-slate-200">
                          {def?.name ?? ex.exerciseId}
                        </span>
                      </div>
                      <span className="shrink-0 text-slate-400 tabular-nums">{logSummary}</span>
                    </div>
                  );
                })}
              </div>

              {feedbackEntries.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {feedbackEntries.map((fb) => (
                    <span
                      key={fb.muscle}
                      className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 tabular-nums"
                    >
                      {MUSCLE_LABELS[fb.muscle]}: v4.1 {fb.v4Rating > 0 ? `+${fb.v4Rating}` : fb.v4Rating}
                    </span>
                  ))}
                </div>
              )}

              {isCurrentWeekSession && skipped && onExecuteCoachAction ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onExecuteCoachAction({ type: 'makeup_missed', sessionId: sess.id })
                    }
                    className="flex h-10 items-center justify-center rounded-xl bg-emerald-500 text-xs font-bold text-slate-950"
                  >
                    Make Up Today
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const msg = onExecuteCoachAction({
                        type: 'shift_missed',
                        sessionId: sess.id,
                      });
                      if (msg) setRescheduleToast(msg);
                    }}
                    className="flex h-10 items-center justify-center rounded-xl border border-sky-500/40 bg-sky-500/15 text-xs font-bold text-sky-200"
                  >
                    Shift to End
                  </button>
                </div>
              ) : isCurrentWeekSession ? (
                <button
                  type="button"
                  onClick={() => onJumpToWorkout(sess.id)}
                  className="mt-3 flex h-10 w-full items-center justify-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/12 text-xs font-bold text-emerald-300"
                >
                  Open {sess.dayName.split('—')[0].trim()}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Macrocycle Season Roadmap & RP Resensitization Advisor */}
      <div
        className={`rounded-3xl border bg-[#141923] p-4 space-y-3 ${
          seasonAdvice.recommendedNextPhase === 'resensitization'
            ? 'border-amber-500/45'
            : 'border-[#1E2635]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Layers className="h-4 w-4 text-emerald-400" />
            Macrocycle Season Roadmap
          </div>
          <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-0.5 text-[10px] font-bold text-slate-300 tabular-nums">
            {seasonAdvice.consecutiveGrowthBlocks} growth block
            {seasonAdvice.consecutiveGrowthBlocks === 1 ? '' : 's'} in a row
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {seasonAdvice.timeline.slice(-4).map((item, idx) => (
            <span
              key={item.id}
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                item.phase === 'resensitization'
                  ? 'border-sky-500/45 bg-sky-500/15 text-sky-200'
                  : item.phase === 'specialization'
                    ? 'border-violet-500/45 bg-violet-500/15 text-violet-200'
                    : 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
              }`}
            >
              {idx + 1}.{' '}
              {item.phase === 'resensitization'
                ? 'MV Resensitization'
                : item.phase === 'specialization'
                  ? 'Specialization'
                  : 'Accumulation'}{' '}
              ({item.weeks}w)
            </span>
          ))}
        </div>

        <div>
          <div className="text-xs font-bold text-white">{seasonAdvice.headline}</div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
            {seasonAdvice.rationale}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            const tpl = buildResensitizationTemplate(
              meso,
              allExercises,
              profile,
              painHistory
            );
            onLaunchResensitization(tpl);
          }}
          className={`flex h-10 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition ${
            seasonAdvice.recommendedNextPhase === 'resensitization'
              ? 'bg-amber-500 text-slate-950'
              : 'border border-sky-500/40 bg-sky-500/12 text-sky-200 hover:bg-sky-500/20'
          }`}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Launch 4-Week MV Resensitization Block
        </button>
      </div>

      {/* Saved / Past Mesocycles */}
      {allMesocycles.length > 1 && (
        <div className="rounded-3xl border border-[#1E2635] bg-[#141923] p-4">
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
            <Calendar className="h-3.5 w-3.5" />
            All Mesocycles ({allMesocycles.length})
          </div>
          <div className="space-y-2">
            {allMesocycles.map((m) => {
              const completedSessions = m.sessions.filter((s) => s.status === 'completed').length;
              const generatedSessions = m.sessions.length;
              let blockVolume = 0;
              for (const s of m.sessions) {
                for (const ex of s.exercises) {
                  for (const st of ex.sets) {
                    if (!st.isWarmup && st.completed) {
                      blockVolume += (st.weight ?? 0) * (st.reps ?? 0);
                    }
                  }
                }
              }
              const phaseLabel =
                m.phaseType === 'resensitization'
                  ? 'MV Reset'
                  : m.phaseType === 'specialization'
                    ? 'Spec'
                    : 'Accum';
              return (
              <div
                key={m.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  m.id === meso.id
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-white'
                    : 'border-slate-800 bg-[#0B0E14] text-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectMeso(m.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{m.name}</span>
                    <span className="shrink-0 text-slate-400 tabular-nums">
                      Wk {m.currentWeek}/{m.totalWeeks}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 tabular-nums">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-semibold text-slate-300">
                      {phaseLabel}
                    </span>
                    <span>
                      {completedSessions}/{generatedSessions} sessions
                    </span>
                    {blockVolume > 0 && (
                      <span className="text-emerald-300">
                        • {Math.round(blockVolume).toLocaleString()} {profile.unit}
                      </span>
                    )}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDeleteId === m.id) {
                      onDeleteMeso(m.id);
                      setConfirmDeleteId(null);
                    } else {
                      setConfirmDeleteId(m.id);
                    }
                  }}
                  aria-label={`Delete ${m.name}`}
                  className={`flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold ${
                    confirmDeleteId === m.id
                      ? 'bg-rose-500 text-white'
                      : 'text-slate-400 hover:text-rose-400'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {confirmDeleteId === m.id ? 'Confirm' : ''}
                </button>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Share Split Modal */}
      {showShareModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowShareModal(false);
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
        >
          <div className="w-full max-w-[460px] rounded-t-3xl border border-[#1E2635] bg-[#141923] p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Privacy-Safe Template Export
                </div>
                <h3 className="mt-0.5 text-base font-bold text-white">Share Your Split</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Shares days, exercises, sets &amp; supersets only — zero weights, injuries, or personal logs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                aria-label="Close share modal"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <textarea
              readOnly
              rows={4}
              value={shareCode}
              aria-label="Shareable split code"
              className="mt-3 w-full rounded-xl border border-slate-700 bg-[#0B0E14] p-3 font-mono text-[11px] text-emerald-300 focus:outline-none"
            />

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => void handleCopyShareCode()}
                className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-bold text-slate-950"
              >
                {copiedCode ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedCode ? 'Copied to Clipboard!' : 'Copy Split Code'}
              </button>
              {typeof navigator !== 'undefined' && 'share' in navigator && (
                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-[#0B0E14] px-4 text-xs font-bold text-white"
                >
                  <Share2 className="h-4 w-4 text-emerald-400" />
                  Send
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Import Split Modal */}
      {showImportModal && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowImportModal(false);
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
        >
          <div className="w-full max-w-[460px] rounded-t-3xl border border-[#1E2635] bg-[#141923] p-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-sky-400">
                  Import Friend&apos;s Template
                </div>
                <h3 className="mt-0.5 text-base font-bold text-white">Import Shared Split</h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  MesoWise automatically adapts imported exercises to your joint injuries &amp; gym gear.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                aria-label="Close import modal"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <textarea
              rows={4}
              value={importCode}
              onChange={(e) => {
                setImportCode(e.target.value);
                setImportError(null);
              }}
              placeholder="Paste MESOWISE_SPLIT:... code here"
              aria-label="Paste shared split code"
              className="mt-3 w-full rounded-xl border border-slate-700 bg-[#0B0E14] p-3 font-mono text-[11px] text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
            />

            {parsedImportPreview && (
              <div className="mt-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs">
                <div className="font-bold text-emerald-300">
                  Ready to Import: {parsedImportPreview.name}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-300 tabular-nums">
                  {parsedImportPreview.days.length} days/wk •{' '}
                  {parsedImportPreview.days.reduce((s, d) => s + d.slots.length, 0)} exercises •{' '}
                  {parsedImportPreview.recommendedWeeks} weeks
                </div>
              </div>
            )}

            {importError && (
              <p className="mt-2 text-xs font-medium text-rose-400">{importError}</p>
            )}

            <button
              type="button"
              onClick={handleConfirmImport}
              className="mt-4 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-bold text-slate-950"
            >
              <Upload className="h-4 w-4" />
              Launch Joint-Adapted Mesocycle
            </button>
          </div>
        </div>
      )}

      {/* Read-Only Trainer & Accountability Partner View Modal */}
      {showTrainerModal && (() => {
        const progress = summarizeMesoProgress(meso, allExercises);
        const consistency = getTrainingConsistencyCalendar(
          allMesocycles,
          8,
          Date.now(),
          dailyRecoveryLog.map((d) => d.date)
        );
        const stim = calculateStimulusQuality(
          meso.sessions.filter((s) => s.status === 'completed')
        );
        const adherencePct =
          progress.totalGeneratedSessions > 0
            ? Math.round(
                (progress.completedSessions / progress.totalGeneratedSessions) * 100
              )
            : 0;
        const topGain = progress.topGains[0];
        const snap: PartnerSnapshot = {
          id: `partner-${meso.id}`,
          displayName: trainerName.trim() || 'Athlete',
          exportedAt: new Date().toISOString(),
          guiltFreeStreakDays: consistency.guiltFreeDaysStreak,
          adherencePct,
          workoutsLast30d: consistency.workoutsLast30Days,
          avgStimulusPct: stim.efficiencyPct,
          topGainLabel: topGain
            ? `${topGain.exerciseName} ${topGain.deltaPct >= 0 ? '+' : ''}${topGain.deltaPct}%`
            : 'Building baseline',
          activeMesoName: meso.name,
        };
        const partnerCode = exportPartnerSnapshotCode(snap);

        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowTrainerModal(false);
            }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
          >
            <div className="w-full max-w-[460px] rounded-t-3xl border border-[#1E2635] bg-[#141923] p-5 shadow-2xl sm:rounded-3xl space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-violet-400">
                    Read-Only Trainer &amp; Partner Snapshot
                  </div>
                  <h3 className="text-base font-bold text-white">{meso.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTrainerModal(false)}
                  aria-label="Close trainer view"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
                  <div className="text-[10px] text-slate-400">Adherence</div>
                  <div className="mt-0.5 text-sm font-bold text-emerald-300 tabular-nums">
                    {adherencePct}%
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
                  <div className="text-[10px] text-slate-400">Guilt-Free</div>
                  <div className="mt-0.5 text-sm font-bold text-sky-300 tabular-nums">
                    {consistency.guiltFreeDaysStreak}d
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
                  <div className="text-[10px] text-slate-400">Avg Pain</div>
                  <div className="mt-0.5 text-sm font-bold text-white tabular-nums">
                    {progress.avgPainScore}/10
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3 text-xs space-y-1">
                <div className="font-bold text-white">Coach / Partner Highlights</div>
                <p className="text-[11px] text-slate-300">
                  • Block Progress: {progress.completedSessions}/{progress.totalGeneratedSessions} sessions • {progress.completedWorkingSets} working sets
                </p>
                <p className="text-[11px] text-slate-300">
                  • Top e1RM Trend: {snap.topGainLabel}
                </p>
                <p className="text-[11px] text-slate-300">
                  • Stimulus Efficiency: {stim.efficiencyPct}% • {consistency.workoutsLast30Days} sessions in last 30d
                </p>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  Display Name on Shared Card
                </label>
                <input
                  type="text"
                  value={trainerName}
                  onChange={(e) => setTrainerName(e.target.value)}
                  className="h-9 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-xs text-white"
                />
              </div>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(partnerCode);
                    setCopiedPartnerCode(true);
                    setTimeout(() => setCopiedPartnerCode(false), 2000);
                  } catch {
                    setCopiedPartnerCode(false);
                  }
                }}
                className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-violet-500 text-xs font-bold text-slate-950"
              >
                {copiedPartnerCode ? (
                  <>
                    <Check className="h-4 w-4" />
                    Copied Partner Snapshot Code!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Copy Partner / Trainer Snapshot Code
                  </>
                )}
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
