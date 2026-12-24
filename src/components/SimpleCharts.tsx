import { useId } from 'react';

export interface LineChartPoint {
  label: string;
  value: number;
  sublabel?: string;
  alert?: boolean;
}

export function SimpleLineChart({
  points,
  unit = '',
  height = 152,
  yDomain,
  tone = 'emerald',
}: {
  points: LineChartPoint[];
  unit?: string;
  height?: number;
  yDomain?: [number, number];
  tone?: 'emerald' | 'amber';
}) {
  const reactId = useId();
  const gradientId = `mwArea-${reactId.replace(/:/g, '')}`;

  if (points.length === 0) {
    return (
      <div className="flex h-28 items-center justify-center rounded-2xl border border-slate-800 bg-[#0B0E14] text-xs text-slate-500">
        Log completed working sets to chart your trend.
      </div>
    );
  }

  const strokeColor = tone === 'amber' ? '#F59E0B' : '#10B981';

  const width = 340;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 22;
  const padBottom = 26;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const vals = points.map((p) => p.value);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = Math.max(5, rawMax - rawMin);
  const minY = yDomain ? yDomain[0] : Math.max(0, Math.floor(rawMin - span * 0.15));
  const maxY = yDomain ? yDomain[1] : Math.max(minY + 2, Math.ceil(rawMax + span * 0.15));
  const ySpan = Math.max(1, maxY - minY);

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (points.length - 1)) * plotW;
    const clampedNorm = Math.max(0, Math.min(1, (p.value - minY) / ySpan));
    const y = padTop + plotH - clampedNorm * plotH;
    return { ...p, x, y };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const midY = Math.round((minY + maxY) / 2);

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-2.5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label="Progression trend chart"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[maxY, midY, minY].map((val, idx) => {
          const y = padTop + (idx / 2) * plotH;
          return (
            <g key={`${val}-${idx}`}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#1E2635"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 text-[9px] tabular-nums"
              >
                {val}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
        {coords.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map((c, idx) => (
          <g key={`${c.label}-${idx}`}>
            <circle
              cx={c.x}
              cy={c.y}
              r={c.alert ? 5 : 4}
              fill={c.alert ? '#F43F5E' : strokeColor}
              stroke="#0B0E14"
              strokeWidth="2"
            />
            {(idx === 0 || idx === coords.length - 1 || coords.length <= 6) && (() => {
              const anchor =
                coords.length > 1 && idx === coords.length - 1
                  ? 'end'
                  : coords.length > 1 && idx === 0
                    ? 'start'
                    : 'middle';
              return (
                <>
                  <text
                    x={c.x}
                    y={c.y - 8}
                    textAnchor={anchor}
                    className="fill-slate-200 text-[9px] font-bold tabular-nums"
                  >
                    {c.value}
                    {unit ? ` ${unit}` : ''}
                  </text>
                  <text
                    x={c.x}
                    y={height - 6}
                    textAnchor={anchor}
                    className="fill-slate-400 text-[9px]"
                  >
                    {c.label}
                  </text>
                </>
              );
            })()}
          </g>
        ))}
      </svg>
    </div>
  );
}

export interface BarChartItem {
  label: string;
  value: number;
  badge?: string;
  tone?: 'emerald' | 'sky' | 'amber';
}

export function SimpleBarChart({ items }: { items: BarChartItem[] }) {
  if (items.length === 0) return null;
  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0B0E14] p-3">
      <div className="flex h-32 items-end justify-around gap-2">
        {items.map((item) => {
          const pct = Math.max(8, Math.round((item.value / maxVal) * 100));
          const barColor =
            item.tone === 'sky'
              ? 'bg-sky-400'
              : item.tone === 'amber'
                ? 'bg-amber-400'
                : 'bg-emerald-500';
          return (
            <div key={item.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[10px] font-bold text-slate-200 tabular-nums">
                {item.value}
              </span>
              <div className="flex w-full max-w-[36px] flex-1 items-end">
                <div
                  className={`w-full rounded-t-lg transition-all ${barColor}`}
                  style={{ height: `${pct}%` }}
                />
              </div>
              <span className="text-[10px] font-semibold text-slate-400">{item.label}</span>
              {item.badge && (
                <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] font-semibold text-slate-300 tabular-nums">
                  {item.badge}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
