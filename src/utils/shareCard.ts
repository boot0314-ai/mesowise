import {
  formatElapsedMinutes,
  getLocalIsoDate,
  SessionSummaryStats,
  StimulusQualityReport,
} from '../engine/analytics';
import { WeightUnit } from '../types/models';

export interface WorkoutRecapCardInput {
  dayName: string;
  mesoName: string;
  weekNumber: number;
  stats: SessionSummaryStats;
  stimulus?: StimulusQualityReport | null;
  unit: WeightUnit;
  isExpress?: boolean;
  expressMinutes?: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 3 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

/**
 * Renders a high-DPI 1080×1350 (4:5 portrait) dark-mode MesoWise Session & PR Recap Card PNG Blob.
 */
export async function renderWorkoutRecapBlob(
  input: WorkoutRecapCardInput
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#0B0E14');
  bg.addColorStop(1, '#111827');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle emerald glow accent
  const glow = ctx.createRadialGradient(width * 0.85, 160, 40, width * 0.85, 160, 520);
  glow.addColorStop(0, 'rgba(16, 185, 129, 0.18)');
  glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Outer card border
  drawRoundedRect(ctx, 48, 48, width - 96, height - 96, 44);
  ctx.fillStyle = 'rgba(20, 25, 35, 0.92)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
  ctx.stroke();

  // Top brand header
  ctx.fillStyle = '#10B981';
  ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('MESOWISE  •  PRO HYPERTROPHY COACH', 96, 126);

  const dateLabel = new Date().toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const dateWidth = ctx.measureText(dateLabel).width;
  ctx.fillText(dateLabel, width - 96 - dateWidth, 126);

  // Session Title & Meso Subtitle
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 58px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(truncateText(ctx, input.dayName, width - 192), 96, 226);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const durationText =
    formatElapsedMinutes(input.stats.durationMinutes) ??
    (input.stats.durationMinutes >= 720 ? '>12h' : '<1m');
  const sub = `${input.mesoName}  •  Week ${input.weekNumber}${
    input.isExpress ? `  •  Express ${input.expressMinutes ?? 30}m` : ''
  }`;
  ctx.fillText(truncateText(ctx, sub, width - 192), 96, 278);

  // 2x2 Metrics Grid
  const tiles = [
    {
      label: 'WORKING SETS',
      value: `${input.stats.completedSets} / ${input.stats.totalPlannedSets}`,
      color: '#FFFFFF',
    },
    {
      label: 'TOTAL TONNAGE',
      value: `${input.stats.totalVolume.toLocaleString()} ${input.unit}`,
      color: '#34D399',
    },
    {
      label: 'STIMULUS QUALITY',
      value:
        input.stimulus && input.stimulus.totalCompletedSets > 0
          ? `${input.stimulus.efficiencyPct}%`
          : durationText,
      color: '#38BDF8',
    },
    {
      label: 'AVG SESSION SFR',
      value: `${input.stats.avgSfr.toFixed(1)} / 10`,
      color: '#FBBF24',
    },
  ];

  const tileW = 426;
  const tileH = 190;
  const startX = 96;
  const startY = 340;
  const gap = 36;

  tiles.forEach((tile, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = startX + col * (tileW + gap);
    const y = startY + row * (tileH + gap);

    drawRoundedRect(ctx, x, y, tileW, tileH, 28);
    ctx.fillStyle = '#0B0E14';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#1E2635';
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(tile.label, x + 32, y + 58);

    ctx.fillStyle = tile.color;
    ctx.font = '800 50px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(truncateText(ctx, tile.value, tileW - 64), x + 32, y + 136);
  });

  // PR Highlights / Execution Box
  const prBoxY = 796;
  const prBoxH = 380;
  drawRoundedRect(ctx, 96, prBoxY, width - 192, prBoxH, 32);
  if (input.stats.prsHit.length > 0) {
    ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    ctx.stroke();

    ctx.fillStyle = '#FCD34D';
    ctx.font = '800 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(
      `NEW STRENGTH PR${input.stats.prsHit.length > 1 ? 'S' : ''} LOGGED TODAY`,
      134,
      prBoxY + 64
    );

    input.stats.prsHit.slice(0, 4).forEach((pr, i) => {
      const lineY = prBoxY + 128 + i * 62;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(
        truncateText(ctx, `★  ${pr.exerciseName} — ${pr.detail}`, width - 268),
        134,
        lineY
      );
    });
  } else {
    ctx.fillStyle = 'rgba(16, 185, 129, 0.10)';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
    ctx.stroke();

    ctx.fillStyle = '#34D399';
    ctx.font = '800 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('JOINT-SAFE HYPERTROPHY EXECUTION', 134, prBoxY + 86);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(
      `Duration: ${durationText}  •  Controlled Eccentrics`,
      134,
      prBoxY + 156
    );
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(
      'Consistent high-SFR volume beats ego lifting every mesocycle.',
      134,
      prBoxY + 216
    );
  }

  // Footer
  ctx.fillStyle = '#64748B';
  ctx.font = '600 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Science-Based Masters Hypertrophy  •  100% Offline PWA', 96, height - 96);

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

/**
 * Shares the generated PNG recap card via native Web Share API (Pixel 8 Pro) or downloads as `.png`.
 */
export async function shareOrDownloadWorkoutCard(
  input: WorkoutRecapCardInput
): Promise<'shared' | 'downloaded' | 'unavailable'> {
  const blob = await renderWorkoutRecapBlob(input);
  if (!blob) return 'unavailable';

  const dateSlug = getLocalIsoDate();
  const filename = `mesowise-recap-${dateSlug}.png`;

  try {
    if (
      typeof navigator !== 'undefined' &&
      'share' in navigator &&
      'canShare' in navigator &&
      typeof File !== 'undefined'
    ) {
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `MesoWise Recap: ${input.dayName}`,
          text: `${input.stats.completedSets} working sets • ${input.stats.totalVolume.toLocaleString()} ${input.unit} tonnage`,
          files: [file],
        });
        return 'shared';
      }
    }
  } catch {
    // Fall back to direct PNG download if user cancels or share fails
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
