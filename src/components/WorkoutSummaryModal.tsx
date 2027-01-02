import { ArrowRight, Check, CheckCircle2, Clock, Copy, Flame, Share2, Sparkles, Trophy, X } from 'lucide-react';
import { useState } from 'react';
import { MUSCLE_LABELS } from '../data/constants';
import { formatElapsedMinutes, SessionSummaryStats, StimulusQualityReport } from '../engine/analytics';
import { MuscleGroup, WeightUnit } from '../types/models';
import { shareOrDownloadWorkoutCard } from '../utils/shareCard';

interface WorkoutSummaryModalProps {
  dayName: string;
  mesoName?: string;
  weekNumber?: number;
  isExpress?: boolean;
  expressMinutes?: number;
  stats: SessionSummaryStats;
  stimulus?: StimulusQualityReport | null;
  unit: WeightUnit;
  canAdvanceWeek: boolean;
  nextWeekNumber: number;
  onRateMuscle: (muscle: MuscleGroup) => void;
  onAdvanceWeek: () => void;
  onClose: () => void;
}

export function WorkoutSummaryModal({
  dayName,
  mesoName = 'Active Mesocycle',
  weekNumber = 1,
  isExpress = false,
  expressMinutes,
  stats,
  stimulus,
  unit,
  canAdvanceWeek,
  nextWeekNumber,
  onRateMuscle,
  onAdvanceWeek,
  onClose,
}: WorkoutSummaryModalProps) {
  const [cardStatus, setCardStatus] = useState<'idle' | 'working' | 'shared' | 'downloaded'>('idle');
  const [textCopied, setTextCopied] = useState(false);

  const formattedDuration =
    formatElapsedMinutes(stats.durationMinutes) ??
    (stats.durationMinutes >= 720 ? '>12h' : '<1m');
  const expressLabel = isExpress ? `Express ${expressMinutes ?? 30}m` : '';

  const handleCopyTextSummary = async () => {
    const lines = [
      `MesoWise · Week ${weekNumber} · ${dayName}${expressLabel ? ` (${expressLabel})` : ''}`,
      `${mesoName}`,
      `Working Sets: ${stats.completedSets}/${stats.totalPlannedSets} | Tonnage: ${stats.totalVolume.toLocaleString()} ${unit}`,
      `Duration: ${formattedDuration} | Avg SFR: ${stats.avgSfr.toFixed(1)}/10${
        stimulus && stimulus.totalCompletedSets > 0
          ? ` | Stimulus Quality: ${stimulus.efficiencyPct}%`
          : ''
      }`,
    ];
    if (stats.prsHit.length > 0) {
      lines.push(
        `PRs Hit: ${stats.prsHit.map((p) => `${p.exerciseName} (${p.detail})`).join('; ')}`
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setTextCopied(true);
      window.setTimeout(() => setTextCopied(false), 2200);
    } catch {
      setTextCopied(false);
    }
  };

  const handleShareRecapCard = async () => {
    setCardStatus('working');
    const result = await shareOrDownloadWorkoutCard({
      dayName,
      mesoName,
      weekNumber,
      stats,
      stimulus,
      unit,
      isExpress,
      expressMinutes,
    });
    if (result === 'shared' || result === 'downloaded') {
      setCardStatus(result);
      window.setTimeout(() => setCardStatus('idle'), 2500);
    } else {
      setCardStatus('idle');
    }
  };
  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
    >
      <div className="max-h-[90vh] w-full max-w-[460px] overflow-y-auto rounded-t-3xl border border-emerald-500/35 bg-[#141923] p-5 shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              Session Complete
            </div>
            <h3 className="mt-0.5 text-lg font-bold text-white">{dayName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close summary"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3.5">
            <div className="text-[11px] text-slate-400">Working Sets</div>
            <div className="mt-0.5 text-xl font-bold text-white tabular-nums">
              {stats.completedSets}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {stats.totalPlannedSets}
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3.5">
            <div className="text-[11px] text-slate-400">Total Tonnage</div>
            <div className="mt-0.5 text-xl font-bold text-emerald-300 tabular-nums">
              {stats.totalVolume.toLocaleString()} {unit}
            </div>
          </div>
          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-slate-400">
              <Clock className="h-3.5 w-3.5 text-sky-400" />
              Duration
            </div>
            <div className="mt-0.5 text-lg font-bold text-white tabular-nums">
              {formattedDuration}
            </div>
          </div>
          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-slate-400">
              <Flame className="h-3.5 w-3.5 text-amber-400" />
              Avg Session SFR
            </div>
            <div className="mt-0.5 text-lg font-bold text-white tabular-nums">
              {stats.avgSfr.toFixed(1)}/10
            </div>
          </div>
        </div>

        {stimulus && stimulus.totalCompletedSets > 0 && (
          <div className="mt-3 rounded-2xl border border-emerald-500/30 bg-[#0B0E14] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" />
                Stimulus Quality (RIR Efficiency)
              </div>
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs font-bold text-emerald-300 tabular-nums">
                {stimulus.efficiencyPct}%
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300 tabular-nums">
              <span>
                <strong>{stimulus.stimulatingSets}</strong>/{stimulus.totalCompletedSets}{' '}
                stimulating sets (≤3 RIR)
              </span>
              {stimulus.avgRir !== null && (
                <span>
                  Avg RIR: <strong>{stimulus.avgRir}</strong>
                </span>
              )}
              {stimulus.techniqueCounts.myoRep > 0 && (
                <span className="text-violet-300">
                  {stimulus.techniqueCounts.myoRep} Myo-Rep
                </span>
              )}
              {stimulus.techniqueCounts.lengthenedPartial > 0 && (
                <span className="text-violet-300">
                  {stimulus.techniqueCounts.lengthenedPartial} Partial
                </span>
              )}
            </div>
          </div>
        )}

        {stats.prsHit.length > 0 && (
          <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/12 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
              <Trophy className="h-4 w-4" />
              New Strength PR{stats.prsHit.length > 1 ? 's' : ''} Today!
            </div>
            <ul className="mt-2 space-y-1 text-xs text-slate-200">
              {stats.prsHit.map((pr) => (
                <li key={pr.exerciseId}>
                  <strong>{pr.exerciseName}:</strong> {pr.detail}
                </li>
              ))}
            </ul>
          </div>
        )}

        {stats.unratedMuscles.length > 0 && (
          <div className="mt-4 rounded-2xl border border-sky-500/35 bg-sky-500/10 p-3.5">
            <div className="text-xs font-bold text-sky-300">
              Quick RP Recovery Rating Missing
            </div>
            <p className="mt-0.5 text-[11px] text-slate-300">
              Tap a muscle below to rate soreness, pump & workload so next week auto-regulates sets:
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {stats.unratedMuscles.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onRateMuscle(m)}
                  className="rounded-xl border border-sky-400/45 bg-[#0B0E14] px-3 py-1.5 text-xs font-semibold text-sky-200"
                >
                  Rate {MUSCLE_LABELS[m]} →
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={cardStatus === 'working'}
            onClick={() => void handleShareRecapCard()}
            className="flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-emerald-500/40 bg-emerald-500/12 px-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-60"
          >
            <Share2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span className="truncate">
              {cardStatus === 'working'
                ? 'Rendering...'
                : cardStatus === 'shared'
                  ? 'Shared PNG ✓'
                  : cardStatus === 'downloaded'
                    ? 'Saved PNG ✓'
                    : 'Share PNG Card'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyTextSummary()}
            className="flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-slate-700 bg-[#0B0E14] px-2 text-xs font-bold text-slate-200 hover:border-sky-400/45"
          >
            {textCopied ? (
              <Check className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <Copy className="h-4 w-4 shrink-0 text-sky-400" />
            )}
            <span className="truncate">{textCopied ? 'Copied ✓' : 'Copy Text'}</span>
          </button>
        </div>

        <div className="mt-3 flex gap-2">
          {canAdvanceWeek && (
            <button
              type="button"
              onClick={onAdvanceWeek}
              className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 text-sm font-bold text-slate-950"
            >
              Generate Week {nextWeekNumber}
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`h-12 rounded-2xl text-sm font-bold ${
              canAdvanceWeek
                ? 'border border-slate-700 bg-slate-800 px-5 text-slate-200'
                : 'flex-1 bg-emerald-500 text-slate-950'
            }`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
