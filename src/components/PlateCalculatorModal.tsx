import { Calculator, X } from 'lucide-react';
import { useState } from 'react';
import { calculatePlatesPerSide } from '../engine/analytics';
import { WeightUnit } from '../types/models';

interface PlateCalculatorModalProps {
  unit: WeightUnit;
  initialWeight?: number;
  onClose: () => void;
}

function plateVisualStyle(plate: number, unit: WeightUnit): { h: string; color: string } {
  if (unit === 'lb') {
    if (plate >= 45) return { h: 'h-20', color: 'bg-sky-500/85 border-sky-300 text-slate-950' };
    if (plate >= 35) return { h: 'h-17', color: 'bg-amber-400/90 border-amber-200 text-slate-950' };
    if (plate >= 25) return { h: 'h-15', color: 'bg-emerald-500/85 border-emerald-300 text-slate-950' };
    if (plate >= 10) return { h: 'h-12', color: 'bg-slate-200 border-white text-slate-950' };
    return { h: 'h-10', color: 'bg-slate-400 border-slate-200 text-slate-950' };
  }
  if (plate >= 20) return { h: 'h-20', color: 'bg-sky-500/85 border-sky-300 text-slate-950' };
  if (plate >= 15) return { h: 'h-17', color: 'bg-amber-400/90 border-amber-200 text-slate-950' };
  if (plate >= 10) return { h: 'h-15', color: 'bg-emerald-500/85 border-emerald-300 text-slate-950' };
  if (plate >= 5) return { h: 'h-12', color: 'bg-slate-200 border-white text-slate-950' };
  return { h: 'h-10', color: 'bg-slate-400 border-slate-200 text-slate-950' };
}

export function PlateCalculatorModal({
  unit,
  initialWeight,
  onClose,
}: PlateCalculatorModalProps) {
  const defaultBar = unit === 'lb' ? 45 : 20;
  const [targetWeight, setTargetWeight] = useState<string>(
    initialWeight && initialWeight > 0 ? String(initialWeight) : unit === 'lb' ? '135' : '60'
  );
  const [barWeight, setBarWeight] = useState<number>(defaultBar);

  const numericTarget = Number(targetWeight) || 0;
  const breakdown = calculatePlatesPerSide(numericTarget, unit, barWeight);

  const barPresets =
    unit === 'lb'
      ? [
          { label: '45 lb Bar', weight: 45 },
          { label: '25 lb Smith', weight: 25 },
          { label: 'Machine / Sled (0)', weight: 0 },
        ]
      : [
          { label: '20 kg Bar', weight: 20 },
          { label: '15 kg Smith', weight: 15 },
          { label: 'Machine / Sled (0)', weight: 0 },
        ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-xs sm:items-center">
      <div className="w-full max-w-[440px] rounded-t-3xl border border-[#1E2635] bg-[#141923] p-5 shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calculator className="h-5 w-5 text-emerald-400" />
            <h3 className="text-base font-bold text-white">Plate & Bar Calculator</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plate calculator"
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-400">
              Target Total Weight ({unit})
            </label>
            <input
              type="number"
              inputMode="decimal"
              value={targetWeight}
              onChange={(e) => setTargetWeight(e.target.value)}
              className="h-12 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-3 text-center text-lg font-bold text-white tabular-nums focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <div className="mb-1.5 text-xs font-medium text-slate-400">Bar / Carriage Weight</div>
            <div className="grid grid-cols-3 gap-1.5">
              {barPresets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setBarWeight(preset.weight)}
                  className={`h-10 rounded-xl border px-2 text-[11px] font-semibold ${
                    barWeight === preset.weight
                      ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                      : 'border-slate-700 bg-[#0B0E14] text-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#1E2635] bg-[#0B0E14] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-400">Load Per Side</span>
              <span className="font-bold text-emerald-300 tabular-nums">
                Total: {breakdown.achievableWeight} {unit}
              </span>
            </div>

            {breakdown.perSide.length === 0 ? (
              <p className="mt-4 text-center text-xs text-slate-400">
                {numericTarget <= barWeight
                  ? `Empty bar / sled (${barWeight} ${unit})`
                  : 'Enter a weight above the bar weight'}
              </p>
            ) : (
              <>
                <div className="mt-4 flex min-h-[88px] items-center justify-center gap-1">
                  <div className="h-3 w-8 rounded-l bg-slate-600" />
                  <div className="h-7 w-2 rounded-xs bg-slate-500" />
                  {breakdown.perSide.map((p, i) => {
                    const style = plateVisualStyle(p, unit);
                    return (
                      <div
                        key={`${p}-${i}`}
                        className={`flex min-w-[26px] items-center justify-center rounded-md border px-1 text-[10px] font-extrabold tabular-nums ${style.h} ${style.color}`}
                      >
                        {p}
                      </div>
                    );
                  })}
                  <div className="h-3 w-6 rounded-r bg-slate-600" />
                </div>

                <div className="mt-3 text-center text-xs font-semibold text-white tabular-nums">
                  Each side: {breakdown.perSide.join(' + ')} {unit}
                </div>
              </>
            )}

            {breakdown.remainder > 0 && (
              <p className="mt-2 text-center text-[11px] text-amber-300">
                Closest standard plate combo is {breakdown.achievableWeight} {unit} ({breakdown.remainder} {unit} under target).
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
