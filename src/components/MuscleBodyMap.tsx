import { useState } from 'react';
import { MUSCLE_LABELS } from '../data/constants';
import { EffectiveVolumeRow } from '../engine/analytics';
import { MuscleRecoveryCurve } from '../engine/biomechanicsLab';
import { MuscleGroup } from '../types/models';

interface MuscleBodyMapProps {
  rows: EffectiveVolumeRow[];
  mode: 'effective' | 'direct';
  todaySorenessRatings?: Partial<Record<MuscleGroup, 0 | 1 | 2 | 3>>;
  recoveryCurves?: MuscleRecoveryCurve[];
}

const RECOVERY_FILL: Record<0 | 1 | 2 | 3, string> = {
  0: '#10B981', // Fresh / Ready
  1: '#38BDF8', // Mild
  2: '#F59E0B', // Sore
  3: '#F43F5E', // Wrecked
};

const RECOVERY_TEXT: Record<0 | 1 | 2 | 3, string> = {
  0: 'Fresh & Ready to Train',
  1: 'Mildly Worked — Ready',
  2: 'Sore — Consider +1 RIR or Extra Rest',
  3: 'Fatigued / Wrecked — Prioritize Recovery',
};

const STATUS_FILL: Record<EffectiveVolumeRow['status'] | 'untrained', string> = {
  untrained: '#1E2635',
  below_mev: '#F59E0B',
  optimal: '#10B981',
  near_mrv: '#38BDF8',
  over_mrv: '#F43F5E',
};

const STATUS_TEXT: Record<EffectiveVolumeRow['status'] | 'untrained', string> = {
  untrained: 'No weekly sets scheduled',
  below_mev: 'Below MEV (maintenance / low stimulus)',
  optimal: 'Optimal Hypertrophy Zone (MEV → MAV)',
  near_mrv: 'High Volume / Near Adapted MRV',
  over_mrv: 'Over Adapted MRV — Watch Recovery & Tendons',
};

export function MuscleBodyMap({
  rows,
  mode,
  todaySorenessRatings = {},
  recoveryCurves = [],
}: MuscleBodyMapProps) {
  const byMuscle = new Map<MuscleGroup, EffectiveVolumeRow>(
    rows.map((r) => [r.muscle, r])
  );
  const curveByMuscle = new Map<MuscleGroup, MuscleRecoveryCurve>(
    recoveryCurves.map((c) => [c.muscle, c])
  );
  const [mapLayer, setMapLayer] = useState<'volume' | 'recovery'>('volume');
  const [selected, setSelected] = useState<MuscleGroup | null>(
    rows[0]?.muscle ?? 'chest'
  );

  const getMuscleStatus = (m: MuscleGroup): EffectiveVolumeRow['status'] | 'untrained' => {
    const row = byMuscle.get(m);
    if (!row) return 'untrained';
    const val = mode === 'effective' ? row.effectiveSets : row.directSets;
    if (val <= 0) return 'untrained';
    if (val > row.landmarks.mrv) return 'over_mrv';
    if (val >= row.landmarks.mrv - 1.5) return 'near_mrv';
    if (val < row.landmarks.mev) return 'below_mev';
    return 'optimal';
  };

  const regionProps = (m: MuscleGroup) => {
    const isSel = selected === m;
    if (mapLayer === 'recovery') {
      const rating = (todaySorenessRatings[m] ?? 0) as 0 | 1 | 2 | 3;
      return {
        fill: RECOVERY_FILL[rating],
        fillOpacity: isSel ? 1 : 0.8,
        stroke: isSel ? '#FFFFFF' : '#0B0E14',
        strokeWidth: isSel ? 1.8 : 1,
        className: 'cursor-pointer transition-opacity hover:opacity-100',
        onClick: () => setSelected(m),
      };
    }
    const status = getMuscleStatus(m);
    return {
      fill: STATUS_FILL[status],
      fillOpacity: status === 'untrained' ? 0.55 : isSel ? 1 : 0.82,
      stroke: isSel ? '#FFFFFF' : '#0B0E14',
      strokeWidth: isSel ? 1.8 : 1,
      className: 'cursor-pointer transition-opacity hover:opacity-100',
      onClick: () => setSelected(m),
    };
  };

  const activeRow = selected ? byMuscle.get(selected) : undefined;
  const activeStatus = selected ? getMuscleStatus(selected) : 'untrained';
  const activeSoreness = selected ? ((todaySorenessRatings[selected] ?? 0) as 0 | 1 | 2 | 3) : 0;
  const activeCurve = selected ? curveByMuscle.get(selected) : undefined;

  return (
    <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-[#0B0E14] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        <div className="flex rounded-lg border border-slate-800 bg-[#141923] p-0.5 text-[10px] font-bold">
          <button
            type="button"
            onClick={() => setMapLayer('volume')}
            className={`rounded-md px-2 py-0.5 transition ${
              mapLayer === 'volume' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
            }`}
          >
            Volume
          </button>
          <button
            type="button"
            onClick={() => setMapLayer('recovery')}
            className={`rounded-md px-2 py-0.5 transition ${
              mapLayer === 'recovery' ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
            }`}
          >
            Recovery
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mapLayer === 'volume' ? (
            <>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" /> &lt;MEV
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" /> Optimal
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full bg-sky-400" /> Near MRV
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" /> &gt;MRV
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" /> Fresh
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full bg-sky-400" /> Mild
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" /> Sore
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500" /> Wrecked
              </span>
            </>
          )}
        </div>
      </div>

      <svg
        viewBox="0 0 260 205"
        className="mx-auto h-auto w-full max-w-[340px]"
        role="img"
        aria-label="Front and back anatomical muscle volume map"
      >
        {/* Labels */}
        <text
          x="65"
          y="13"
          textAnchor="middle"
          className="fill-slate-500 text-[8px] font-bold uppercase tracking-widest"
        >
          Front
        </text>
        <text
          x="195"
          y="13"
          textAnchor="middle"
          className="fill-slate-500 text-[8px] font-bold uppercase tracking-widest"
        >
          Back
        </text>

        {/* ==================== FRONT SILHOUETTE (center x=65) ==================== */}
        {/* Head & Neck neutral */}
        <circle cx="65" cy="27" r="9" fill="#1E2635" />
        <rect x="61" y="36" width="8" height="6" rx="2" fill="#1E2635" />

        {/* Side Delts (outer caps) */}
        <ellipse cx="36" cy="50" rx="6" ry="9" {...regionProps('side_delts')} />
        <ellipse cx="94" cy="50" rx="6" ry="9" {...regionProps('side_delts')} />

        {/* Front Delts (inner anterior caps) */}
        <ellipse cx="43" cy="49" rx="5.5" ry="7.5" {...regionProps('front_delts')} />
        <ellipse cx="87" cy="49" rx="5.5" ry="7.5" {...regionProps('front_delts')} />

        {/* Chest (Pectorals L/R) */}
        <path
          d="M46 44 L64 44 L64 64 Q53 67 45 59 Z"
          {...regionProps('chest')}
        />
        <path
          d="M84 44 L66 44 L66 64 Q77 67 85 59 Z"
          {...regionProps('chest')}
        />

        {/* Biceps (L/R) */}
        <rect x="31" y="61" width="9" height="23" rx="4.5" {...regionProps('biceps')} />
        <rect x="90" y="61" width="9" height="23" rx="4.5" {...regionProps('biceps')} />

        {/* Forearms neutral */}
        <rect x="28" y="86" width="8" height="22" rx="4" fill="#1E2635" />
        <rect x="94" y="86" width="8" height="22" rx="4" fill="#1E2635" />

        {/* Abs / Core */}
        <rect x="52" y="66" width="26" height="34" rx="5" {...regionProps('abs')} />

        {/* Quads (L/R) */}
        <path
          d="M47 103 L63 103 L61 150 L46 150 Q43 126 47 103 Z"
          {...regionProps('quads')}
        />
        <path
          d="M67 103 L83 103 Q87 126 84 150 L69 150 Z"
          {...regionProps('quads')}
        />

        {/* Shins / Front Calves */}
        <rect x="47" y="154" width="12" height="36" rx="5" {...regionProps('calves')} />
        <rect x="71" y="154" width="12" height="36" rx="5" {...regionProps('calves')} />

        {/* ==================== BACK SILHOUETTE (center x=195) ==================== */}
        {/* Head & Neck neutral */}
        <circle cx="195" cy="27" r="9" fill="#1E2635" />
        <rect x="191" y="36" width="8" height="6" rx="2" fill="#1E2635" />

        {/* Side Delts (outer caps back view) */}
        <ellipse cx="166" cy="50" rx="5.5" ry="8.5" {...regionProps('side_delts')} />
        <ellipse cx="224" cy="50" rx="5.5" ry="8.5" {...regionProps('side_delts')} />

        {/* Rear Delts */}
        <ellipse cx="173" cy="50" rx="5.5" ry="7" {...regionProps('rear_delts')} />
        <ellipse cx="217" cy="50" rx="5.5" ry="7" {...regionProps('rear_delts')} />

        {/* Upper Back (Traps & Rhomboids diamond) */}
        <polygon
          points="195,41 212,48 205,69 195,73 185,69 178,48"
          {...regionProps('back_upper')}
        />

        {/* Lats (V-taper wings L/R) */}
        <path
          d="M176 56 L186 70 L189 96 L181 94 Q173 76 176 56 Z"
          {...regionProps('back_lats')}
        />
        <path
          d="M214 56 Q217 76 209 94 L201 96 L204 70 Z"
          {...regionProps('back_lats')}
        />

        {/* Triceps (L/R) */}
        <rect x="161" y="61" width="9" height="23" rx="4.5" {...regionProps('triceps')} />
        <rect x="220" y="61" width="9" height="23" rx="4.5" {...regionProps('triceps')} />

        {/* Forearms neutral */}
        <rect x="158" y="86" width="8" height="22" rx="4" fill="#1E2635" />
        <rect x="224" y="86" width="8" height="22" rx="4" fill="#1E2635" />

        {/* Glutes (L/R) */}
        <rect x="178" y="98" width="16" height="19" rx="7" {...regionProps('glutes')} />
        <rect x="196" y="98" width="16" height="19" rx="7" {...regionProps('glutes')} />

        {/* Hamstrings (L/R) */}
        <rect x="177" y="119" width="15" height="31" rx="6" {...regionProps('hamstrings')} />
        <rect x="198" y="119" width="15" height="31" rx="6" {...regionProps('hamstrings')} />

        {/* Calves (Gastrocnemius L/R) */}
        <ellipse cx="184" cy="171" rx="7" ry="18" {...regionProps('calves')} />
        <ellipse cx="206" cy="171" rx="7" ry="18" {...regionProps('calves')} />
      </svg>

      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E2635] bg-[#141923] px-3 py-2 text-xs">
          <div>
            <div className="font-bold text-white">{MUSCLE_LABELS[selected]}</div>
            <div className="text-[11px] text-slate-400">
              {mapLayer === 'recovery'
                ? RECOVERY_TEXT[activeSoreness]
                : STATUS_TEXT[activeStatus]}
            </div>
          </div>
          {mapLayer === 'recovery' ? (
            <div className="text-right text-[11px] tabular-nums">
              <div className="font-bold text-sky-300">
                {activeCurve ? `~${activeCurve.estimatedHours}h recovery` : '~48h baseline'}
              </div>
              <div className="text-slate-400">
                {activeCurve ? `${activeCurve.recommendedFrequency} optimal` : '2×/wk'}
              </div>
            </div>
          ) : activeRow ? (
            <div className="text-right text-[11px] tabular-nums">
              <div className="font-bold text-emerald-300">
                {mode === 'effective' ? activeRow.effectiveSets : activeRow.directSets} sets
              </div>
              <div className="text-slate-400">
                {activeRow.directSets}d + {activeRow.indirectSets}i • MEV {activeRow.landmarks.mev} / MRV{' '}
                {activeRow.landmarks.mrv}
              </div>
            </div>
          ) : (
            <span className="text-[11px] text-slate-500">0 sets this week</span>
          )}
        </div>
      )}
    </div>
  );
}
