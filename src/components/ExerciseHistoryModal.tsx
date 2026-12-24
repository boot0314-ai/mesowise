import { History, StickyNote, Trophy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { EQUIPMENT_LABELS, MUSCLE_LABELS } from '../data/constants';
import { getExerciseHistory, getExercisePRs } from '../engine/analytics';
import { ExerciseDefinition, Mesocycle, WeightUnit } from '../types/models';
import { SimpleLineChart } from './SimpleCharts';

interface ExerciseHistoryModalProps {
  exercise: ExerciseDefinition;
  mesocycles: Mesocycle[];
  unit: WeightUnit;
  setupNote: string;
  onSaveSetupNote: (note: string) => void;
  onClose: () => void;
}

export function ExerciseHistoryModal({
  exercise,
  mesocycles,
  unit,
  setupNote,
  onSaveSetupNote,
  onClose,
}: ExerciseHistoryModalProps) {
  const [noteDraft, setNoteDraft] = useState(setupNote);

  useEffect(() => {
    setNoteDraft(setupNote);
  }, [exercise.id, setupNote]);
  const history = getExerciseHistory(exercise.id, mesocycles);
  const prs = getExercisePRs(exercise.id, mesocycles);

  const chartPoints = history.slice(-10).map((h) => ({
    label: `W${h.weekNumber}`,
    value: h.bestE1RM,
    alert: h.maxPain >= 4,
  }));

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center"
    >
      <div className="flex max-h-[88vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between border-b border-[#1E2635] px-5 py-4">
          <div className="pr-3">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <History className="h-3.5 w-3.5" />
              Exercise History & PRs
            </div>
            <h3 className="mt-0.5 text-base font-bold text-white">{exercise.name}</h3>
            <p className="text-xs text-slate-400">
              {MUSCLE_LABELS[exercise.primaryMuscle]} • {EQUIPMENT_LABELS[exercise.equipment]}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close exercise history"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* PR Stats */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3">
              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase text-slate-400">
                <Trophy className="h-3 w-3 text-amber-400" />
                Best e1RM
              </div>
              <div className="mt-1 text-base font-bold text-emerald-300 tabular-nums">
                {prs.bestE1RM > 0 ? `${prs.bestE1RM} ${unit}` : '—'}
              </div>
            </div>
            <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3">
              <div className="text-[10px] font-semibold uppercase text-slate-400">Heaviest</div>
              <div className="mt-1 text-base font-bold text-white tabular-nums">
                {prs.heaviestWeight > 0 ? `${prs.heaviestWeight} ${unit}` : '—'}
              </div>
            </div>
            <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3">
              <div className="text-[10px] font-semibold uppercase text-slate-400">Sessions</div>
              <div className="mt-1 text-base font-bold text-white tabular-nums">
                {prs.totalSessions}
              </div>
            </div>
          </div>

          {/* Machine Setup / Pin Note */}
          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3.5">
            <div className="mb-1.5 flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <StickyNote className="h-3.5 w-3.5 text-emerald-400" />
                Persistent Setup / Seat Pin Notes
              </label>
              {noteDraft !== setupNote && (
                <button
                  type="button"
                  onClick={() => onSaveSetupNote(noteDraft.trim())}
                  className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                >
                  Save Note
                </button>
              )}
            </div>
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onBlur={() => {
                if (noteDraft.trim() !== setupNote) {
                  onSaveSetupNote(noteDraft.trim());
                }
              }}
              placeholder="e.g. Seat pin 4, chest pad 2, neutral mag grip..."
              className="h-10 w-full rounded-xl border border-slate-700 bg-[#141923] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          {/* e1RM Progression Chart */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-300">Estimated 1RM Progression</span>
              <span className="text-[11px] text-slate-500">Red dot = pain ≥ 4/10</span>
            </div>
            <SimpleLineChart points={chartPoints} unit={unit} />
          </div>

          {/* Session Log */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">Past Sessions</div>
            {history.length === 0 ? (
              <p className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-4 text-center text-xs text-slate-400">
                No completed sets logged for this movement yet.
              </p>
            ) : (
              [...history].reverse().map((h) => (
                <div
                  key={h.sessionId}
                  className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-white">
                      Week {h.weekNumber} • {h.mesoName}
                    </div>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {h.date.slice(0, 10)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-300 tabular-nums">
                    <span className="font-semibold text-emerald-300">
                      e1RM {h.bestE1RM} {unit}
                    </span>
                    <span>•</span>
                    <span>Vol {h.totalVolume.toLocaleString()} {unit}</span>
                    {h.maxPain >= 3 && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-bold ${
                          h.maxPain >= 5
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        Pain {h.maxPain}/10
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                    Sets: {h.setsSummary}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
