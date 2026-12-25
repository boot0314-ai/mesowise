import { ExternalLink, Pencil, Plus, StickyNote, Trash2, Trophy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { EQUIPMENT_LABELS, JOINT_LABELS, MUSCLE_LABELS } from '../data/constants';
import { ExercisePRStats } from '../engine/analytics';
import { assessAnthropometryFit } from '../engine/biomechanicsLab';
import { classifyExerciseBiomechanics } from '../engine/hypertrophyScience';
import {
  AnthropometryProfile,
  ExerciseDefinition,
  JointRegion,
  SafetyAssessment,
  WeightUnit,
} from '../types/models';
import { SafetyBadge, SfrBadge } from './SafetyBadge';

interface ExerciseGuideModalProps {
  exercise: ExerciseDefinition;
  safety: SafetyAssessment;
  prs: ExercisePRStats;
  unit: WeightUnit;
  anthropometry?: AnthropometryProfile;
  setupNote: string;
  onSaveSetupNote: (note: string) => void;
  onAddToWorkout?: (exercise: ExerciseDefinition) => void;
  onEditCustom?: (exercise: ExerciseDefinition) => void;
  onDeleteCustom?: (exerciseId: string) => void;
  onClose: () => void;
}

export function ExerciseGuideModal({
  exercise,
  safety,
  prs,
  unit,
  anthropometry,
  setupNote,
  onSaveSetupNote,
  onAddToWorkout,
  onEditCustom,
  onDeleteCustom,
  onClose,
}: ExerciseGuideModalProps) {
  const [noteDraft, setNoteDraft] = useState(setupNote);

  useEffect(() => {
    setNoteDraft(setupNote);
  }, [exercise.id, setupNote]);

  const youtubeSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${exercise.name} proper form hypertrophy`
  )}`;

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
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {MUSCLE_LABELS[exercise.primaryMuscle]} • {EQUIPMENT_LABELS[exercise.equipment]}
              {exercise.equipment === 'dumbbell' ? ' (per DB)' : ''}
            </div>
            <h3 className="mt-0.5 text-base font-bold text-white">{exercise.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close exercise guide"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex flex-wrap gap-1.5">
            <SfrBadge score={exercise.sfrScore} />
            <SafetyBadge level={safety.level} />
            <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-0.5 text-[11px] text-slate-300">
              Axial Load: {exercise.axialLoad}
            </span>
            <span className="rounded-full border border-slate-700 bg-[#0B0E14] px-2.5 py-0.5 text-[11px] text-slate-300 tabular-nums">
              {exercise.defaultRepRange.min}–{exercise.defaultRepRange.max} base reps
            </span>
            {exercise.unilateral && (
              <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
                Unilateral (Weak Side First)
              </span>
            )}
          </div>

          {/* Direct & 0.5x Fractional Synergists + Strength-Curve Profile */}
          {(() => {
            const bio = classifyExerciseBiomechanics(exercise);
            const anthroFit = assessAnthropometryFit(exercise, anthropometry);
            return (
              <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] px-3.5 py-2.5 text-xs space-y-1.5">
                <div>
                  <span className="font-semibold text-slate-300">Direct Target (1.0×):</span>{' '}
                  <span className="font-bold text-emerald-300">
                    {MUSCLE_LABELS[exercise.primaryMuscle]}
                  </span>
                </div>
                {exercise.secondaryMuscles.length > 0 && (
                  <div>
                    <span className="font-semibold text-slate-300">
                      Fractional Synergists (0.5×):
                    </span>{' '}
                    <span className="text-sky-300">
                      {exercise.secondaryMuscles.map((m) => MUSCLE_LABELS[m]).join(', ')}
                    </span>
                  </div>
                )}
                <div className="border-t border-white/[0.06] pt-1.5">
                  <span className="font-semibold text-slate-300">Resistance Profile:</span>{' '}
                  <span className="font-semibold text-violet-200">
                    {bio.profileLabel} • {bio.regionTag}
                  </span>
                  <p className="mt-0.5 text-[11px] text-slate-400">{bio.scienceCue}</p>
                </div>
                {anthropometry && (
                  <div className="border-t border-white/[0.06] pt-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-300">
                        Skeletal Leverage Fit:
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                          anthroFit.tier === 'elite'
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                            : anthroFit.tier === 'suboptimal'
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                              : 'border-slate-700 bg-slate-800/70 text-slate-300'
                        }`}
                      >
                        {anthroFit.leverageScore}/10
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {anthroFit.momentArmNote}
                    </p>
                    {anthroFit.recommendation && (
                      <p className="mt-0.5 text-[11px] text-amber-300">
                        {anthroFit.recommendation}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {prs.bestE1RM > 0 && (
            <div className="flex items-center justify-between rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs">
              <span className="flex items-center gap-1.5 font-bold text-amber-300">
                <Trophy className="h-4 w-4" />
                Personal Best e1RM: {prs.bestE1RM} {unit}
              </span>
              <span className="text-slate-300 tabular-nums">{prs.bestSetLabel}</span>
            </div>
          )}

          {/* Joint Stress Profile (0–3 Bars) */}
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5 space-y-2">
            <div className="text-xs font-bold text-white">Joint Stress Profile</div>
            {Object.keys(exercise.jointStress).length === 0 ? (
              <p className="text-xs text-emerald-300">
                Minimal joint stress across all regions.
              </p>
            ) : (
              <div className="space-y-1.5">
                {(Object.entries(exercise.jointStress) as [JointRegion, number][]).map(
                  ([joint, val]) => (
                    <div key={joint} className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">{JOINT_LABELS[joint]}</span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3].map((dot) => (
                          <span
                            key={dot}
                            className={`h-2 w-6 rounded-full ${
                              dot <= val
                                ? val >= 3
                                  ? 'bg-rose-500'
                                  : val === 2
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-500'
                                : 'bg-slate-800'
                            }`}
                          />
                        ))}
                        <span className="ml-1 w-6 text-right text-[11px] text-slate-400 tabular-nums">
                          {val}/3
                        </span>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          {/* Structured Setup, Tempo & Injury Modification Cues */}
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5 space-y-2 text-xs">
            <div className="text-xs font-bold text-white">
              Biomechanics &amp; Joint-Protection Checkpoints
            </div>
            <p className="text-slate-200">
              <strong>Eccentric Tempo:</strong> {safety.tempoCue}
            </p>
            {safety.romGuidance && (
              <p className="text-slate-300">
                <strong>Pain-Free ROM:</strong> {safety.romGuidance}
              </p>
            )}
            <p className="text-slate-400">
              <strong>Execution Cue:</strong> {exercise.formNotes}
            </p>
            {safety.finisherTip && (
              <p className="text-emerald-300">{safety.finisherTip}</p>
            )}
          </div>

          {/* Quick Form Demo Video Search (opens only when tapped online) */}
          <a
            href={youtubeSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-sky-500/40 bg-sky-500/12 text-xs font-bold text-sky-200 hover:bg-sky-500/20"
          >
            <ExternalLink className="h-3.5 w-3.5 text-sky-400" />
            Watch Form Demo (YouTube)
          </a>

          {/* Persistent Machine Setup / Seat Pin Note */}
          <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3.5">
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <StickyNote className="h-3.5 w-3.5 text-emerald-400" />
              Machine Setup / Seat Pin Note
            </label>
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onBlur={() => {
                if (noteDraft.trim() !== setupNote) {
                  onSaveSetupNote(noteDraft.trim());
                }
              }}
              placeholder="e.g. Seat pin 4, chest pad 2, neutral grip..."
              className="h-10 w-full rounded-xl border border-slate-700 bg-[#141923] px-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex gap-2 border-t border-[#1E2635] p-4">
          {onAddToWorkout && (
            <button
              type="button"
              onClick={() => {
                onAddToWorkout(exercise);
                onClose();
              }}
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-500 text-xs font-bold text-slate-950"
            >
              <Plus className="h-4 w-4" />
              Add to Workout
            </button>
          )}
          {!onAddToWorkout && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 flex-1 items-center justify-center rounded-2xl bg-slate-800 text-xs font-bold text-white"
            >
              Close Guide
            </button>
          )}
          {exercise.isCustom && onEditCustom && (
            <button
              type="button"
              onClick={() => onEditCustom(exercise)}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-sky-500/40 bg-sky-500/15 px-3.5 text-xs font-bold text-sky-300"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
          )}
          {exercise.isCustom && onDeleteCustom && (
            <button
              type="button"
              onClick={() => {
                onDeleteCustom(exercise.id);
                onClose();
              }}
              aria-label={`Delete ${exercise.name}`}
              className="flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-rose-500/40 bg-rose-500/15 px-3.5 text-xs font-bold text-rose-300"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
