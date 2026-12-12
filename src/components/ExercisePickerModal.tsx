import { Plus, Search, ShieldCheck, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ALL_EQUIPMENT,
  ALL_MUSCLES,
  EQUIPMENT_LABELS,
  MUSCLE_LABELS,
} from '../data/constants';
import { assessExerciseSafety } from '../engine/injuryAdvisor';
import {
  AthleteProfile,
  EquipmentType,
  ExerciseDefinition,
  MuscleGroup,
  PainEvent,
} from '../types/models';
import { SafetyBadge, SfrBadge } from './SafetyBadge';

interface ExercisePickerModalProps {
  allExercises: ExerciseDefinition[];
  profile: AthleteProfile;
  painHistory: PainEvent[];
  title?: string;
  subtitle?: string;
  onSelect: (exercise: ExerciseDefinition) => void;
  onClose: () => void;
}

export function ExercisePickerModal({
  allExercises,
  profile,
  painHistory,
  title = 'Choose Exercise',
  subtitle = 'Add To Active Session',
  onSelect,
  onClose,
}: ExercisePickerModalProps) {
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<MuscleGroup | 'all'>('all');
  const [equip, setEquip] = useState<EquipmentType | 'all'>('all');
  const [safeOnly, setSafeOnly] = useState(true);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allExercises
      .map((ex) => ({
        ex,
        safety: assessExerciseSafety(ex, profile, painHistory),
      }))
      .filter(({ ex, safety }) => {
        if (q && !ex.name.toLowerCase().includes(q)) return false;
        if (muscle !== 'all' && ex.primaryMuscle !== muscle) return false;
        if (equip !== 'all' && ex.equipment !== equip) return false;
        if (safeOnly && (safety.level === 'avoid' || safety.level === 'caution')) return false;
        return true;
      })
      .sort((a, b) => b.ex.sfrScore - a.ex.sfrScore);
  }, [allExercises, profile, painHistory, query, muscle, equip, safeOnly]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center">
      <div className="flex max-h-[88vh] w-full max-w-[460px] flex-col rounded-t-3xl border border-[#1E2635] bg-[#141923] shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-[#1E2635] px-5 py-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {subtitle}
            </div>
            <h3 className="text-base font-bold text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close exercise picker"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-2.5 border-b border-[#1E2635] p-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="Search exercise name..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-700 bg-[#0B0E14] pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <select
              value={muscle}
              onChange={(e) => setMuscle(e.target.value as MuscleGroup | 'all')}
              className="h-9 rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-xs text-slate-200"
            >
              <option value="all">All Muscles</option>
              {ALL_MUSCLES.map((m) => (
                <option key={m} value={m}>
                  {MUSCLE_LABELS[m]}
                </option>
              ))}
            </select>
            <select
              value={equip}
              onChange={(e) => setEquip(e.target.value as EquipmentType | 'all')}
              className="h-9 rounded-xl border border-slate-700 bg-[#0B0E14] px-2 text-xs text-slate-200"
            >
              <option value="all">All Gear</option>
              {ALL_EQUIPMENT.map((e) => (
                <option key={e} value={e}>
                  {EQUIPMENT_LABELS[e]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSafeOnly((s) => !s)}
              className={`flex h-9 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold ${
                safeOnly
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-700 bg-[#0B0E14] text-slate-300'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Joint Safe
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {results.map(({ ex, safety }) => (
            <button
              key={ex.id}
              type="button"
              onClick={() => onSelect(ex)}
              className="w-full rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-3 text-left transition hover:border-emerald-500/45"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-white">{ex.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {MUSCLE_LABELS[ex.primaryMuscle]} • {EQUIPMENT_LABELS[ex.equipment]}
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <Plus className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <SfrBadge score={ex.sfrScore} />
                <SafetyBadge level={safety.level} />
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
