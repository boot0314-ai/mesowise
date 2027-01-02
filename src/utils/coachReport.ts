import {
  AGE_TIER_LABELS,
  ALL_JOINTS,
  JOINT_LABELS,
  JOINT_STATUS_LABELS,
  MUSCLE_LABELS,
} from '../data/constants';
import {
  BodyweightTrendReport,
  EffectiveVolumeRow,
  getLocalIsoDate,
  isoTimestampToLocalDate,
  MesoProgressSummary,
} from '../engine/analytics';
import {
  PhysiqueSymmetryReport,
  WeeklyCoachReview,
} from '../engine/proCoach';
import {
  AthleteProfile,
  Mesocycle,
  PainEvent,
} from '../types/models';

export interface CoachReportInput {
  meso: Mesocycle;
  profile: AthleteProfile;
  weeklyReview: WeeklyCoachReview | null;
  progress: MesoProgressSummary | null;
  volumeRows: EffectiveVolumeRow[];
  bwTrend: BodyweightTrendReport;
  physique: PhysiqueSymmetryReport;
  painHistory: PainEvent[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a clean, structured Markdown Coach & Physio Report for archiving or sharing.
 */
export function buildCoachReportMarkdown(input: CoachReportInput): string {
  const { meso, profile, weeklyReview, progress, volumeRows, bwTrend, physique, painHistory } =
    input;
  const dateStr = getLocalIsoDate();
  const flaggedJoints = ALL_JOINTS.filter((j) => profile.joints[j].status !== 'healthy');

  const lines: string[] = [
    `# MesoWise Coach & Physio Report`,
    `**Generated:** ${dateStr} | **Mesocycle:** ${meso.name} (Week ${meso.currentWeek}/${meso.totalWeeks})`,
    `**Athlete Tier:** ${AGE_TIER_LABELS[profile.ageTier].label} | **Unit:** ${profile.unit.toUpperCase()} | **Joint-Safe 1 RIR Floor:** ${profile.jointSafeRirFloor ? 'On' : 'Off'}`,
    '',
  ];

  if (weeklyReview) {
    lines.push(
      `## Executive Coach Check-In (${weeklyReview.statusBadge})`,
      `**${weeklyReview.headline}**`,
      weeklyReview.executiveSummary,
      ''
    );
    if (weeklyReview.actionItems.length > 0) {
      lines.push('### Priority Action Items');
      weeklyReview.actionItems.forEach((item) => {
        lines.push(`- **[${item.priority.toUpperCase()}] ${item.title}:** ${item.detail}`);
      });
      lines.push('');
    }
  }

  if (progress) {
    lines.push(
      '## Block Progress Scorecard',
      `- **Sessions Completed:** ${progress.completedSessions} / ${progress.totalGeneratedSessions}`,
      `- **Working Sets Logged:** ${progress.completedWorkingSets}`,
      `- **Block Tonnage:** ${Math.round(progress.totalTonnage).toLocaleString()} ${profile.unit}`,
      `- **Average Joint Pain:** ${progress.avgPainScore}/10`,
      ''
    );
    if (progress.topGains.length > 0) {
      lines.push('### Top Strength (e1RM) Gains');
      progress.topGains.slice(0, 5).forEach((g) => {
        const sign = g.deltaPct > 0 ? '+' : '';
        lines.push(
          `- **${g.exerciseName}:** ${g.startE1RM} → ${g.peakE1RM} ${profile.unit} (${sign}${g.deltaPct}%)`
        );
      });
      lines.push('');
    }
  }

  if (volumeRows.length > 0) {
    lines.push('## Weekly Effective Volume vs. Adapted Landmarks');
    lines.push('| Muscle | Direct | Synergist (0.5×) | Effective | MEV / MAV / MRV |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    volumeRows.forEach((r) => {
      lines.push(
        `| ${MUSCLE_LABELS[r.muscle]} | ${r.directSets} | +${r.indirectSets} | **${r.effectiveSets}** | ${r.landmarks.mev} / ${r.landmarks.mav} / ${r.landmarks.mrv} |`
      );
    });
    lines.push('');
  }

  lines.push('## Bodyweight & Physique Symmetry');
  lines.push(
    `- **Bodyweight Trend:** ${
      bwTrend.sevenDayAvg !== null
        ? `7-day avg ${bwTrend.sevenDayAvg} ${profile.unit} — ${bwTrend.paceLabel}`
        : 'No weigh-ins logged yet.'
    }`
  );
  if (physique.shoulderToWaistRatio !== null) {
    lines.push(
      `- **Shoulder : Waist V-Taper:** ${physique.shoulderToWaistRatio}:1 (${physique.vTaperLabel})`
    );
  }
  if (physique.asymmetryAlerts.length > 0) {
    physique.asymmetryAlerts.forEach((al) => {
      lines.push(`- **${al.limb} Asymmetry:** ${al.recommendation}`);
    });
  }
  lines.push('');

  lines.push('## Joint Health & Physio Notes');
  if (flaggedJoints.length === 0) {
    lines.push('- All 8 joint regions currently marked **Healthy**.');
  } else {
    flaggedJoints.forEach((j) => {
      const entry = profile.joints[j];
      lines.push(
        `- **${JOINT_LABELS[j]}:** ${JOINT_STATUS_LABELS[entry.status]}${
          entry.returnRampWeeksRemaining
            ? ` (${entry.returnRampWeeksRemaining}w Return-to-Load Ramp active)`
            : ''
        }${entry.notes ? ` — ${entry.notes}` : ''}`
      );
    });
  }
  if (painHistory.length > 0) {
    lines.push('', '### Recent Pain / Flare-Up Events');
    painHistory
      .slice(-8)
      .reverse()
      .forEach((ev) => {
        lines.push(
          `- ${isoTimestampToLocalDate(ev.timestamp)} • **${JOINT_LABELS[ev.joint]} (${ev.painScore}/10)** on ${ev.exerciseName} — ${ev.actionTaken ?? 'Logged'}`
        );
      });
  }

  return lines.join('\n');
}

/**
 * Triggers instant `.md` download of the Coach & Physio Report.
 */
export function downloadCoachReportMarkdown(input: CoachReportInput): void {
  const md = buildCoachReportMarkdown(input);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mesowise-coach-report-${getLocalIsoDate()}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Opens a clean print-ready HTML Coach & Physio Report tab (tap Print -> Save as PDF on Android/desktop).
 */
export function openPrintableCoachReport(input: CoachReportInput): boolean {
  if (typeof window === 'undefined') return false;
  // Do NOT pass 'noopener,noreferrer' here: by spec it forces window.open() to return null
  // so document.write() could never run. Clear opener manually right after opening instead.
  const win = window.open('', '_blank');
  if (!win) {
    downloadCoachReportMarkdown(input);
    return false;
  }
  try {
    win.opener = null;
  } catch {
    // Ignore read-only opener environments
  }

  const { meso, profile, weeklyReview, progress, volumeRows, bwTrend, physique, painHistory } =
    input;
  const flaggedJoints = ALL_JOINTS.filter((j) => profile.joints[j].status !== 'healthy');
  const dateStr = new Date().toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>MesoWise Coach & Physio Report — ${escapeHtml(meso.name)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 820px; margin: 24px auto; padding: 0 20px 48px; line-height: 1.5; }
  h1 { margin: 0; font-size: 24px; color: #065f46; }
  h2 { margin-top: 24px; font-size: 16px; border-bottom: 2px solid #e2e8f0; padding-bottom: 4px; color: #0f172a; }
  .meta { color: #475569; font-size: 13px; margin-top: 4px; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 14px 0; }
  .card { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 12px; background: #f8fafc; }
  .card .lbl { font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 700; }
  .card .val { font-size: 18px; font-weight: 800; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-size: 11px; text-transform: uppercase; color: #475569; }
  .print-btn { background: #10b981; color: #052e16; border: none; border-radius: 8px; padding: 10px 16px; font-weight: 700; cursor: pointer; margin-bottom: 16px; }
  @media print { .print-btn { display: none; } body { margin: 0; } }
</style>
</head>
<body>
  <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  <h1>MesoWise Coach &amp; Physio Report</h1>
  <div class="meta">${escapeHtml(meso.name)} • Week ${meso.currentWeek} of ${meso.totalWeeks} • ${escapeHtml(AGE_TIER_LABELS[profile.ageTier].label)} • Generated ${escapeHtml(dateStr)}</div>

  ${
    progress
      ? `<div class="grid">
          <div class="card"><div class="lbl">Sessions</div><div class="val">${progress.completedSessions}/${progress.totalGeneratedSessions}</div></div>
          <div class="card"><div class="lbl">Working Sets</div><div class="val">${progress.completedWorkingSets}</div></div>
          <div class="card"><div class="lbl">Tonnage</div><div class="val">${Math.round(progress.totalTonnage).toLocaleString()} ${escapeHtml(profile.unit)}</div></div>
          <div class="card"><div class="lbl">Avg Pain</div><div class="val">${progress.avgPainScore}/10</div></div>
        </div>`
      : ''
  }

  ${
    weeklyReview
      ? `<h2>Weekly Pro Coach Summary (${escapeHtml(weeklyReview.statusBadge)})</h2>
         <p><strong>${escapeHtml(weeklyReview.headline)}</strong><br/>${escapeHtml(weeklyReview.executiveSummary)}</p>
         <ul>${weeklyReview.actionItems
           .map(
             (a) =>
               `<li><strong>[${escapeHtml(a.priority.toUpperCase())}] ${escapeHtml(a.title)}:</strong> ${escapeHtml(a.detail)}</li>`
           )
           .join('')}</ul>`
      : ''
  }

  ${
    volumeRows.length > 0
      ? `<h2>Weekly Effective Volume (Direct + 0.5× Synergists)</h2>
         <table><thead><tr><th>Muscle</th><th>Direct</th><th>Synergist</th><th>Effective</th><th>MEV / MAV / MRV</th></tr></thead><tbody>
         ${volumeRows
           .map(
             (r) =>
               `<tr><td>${escapeHtml(MUSCLE_LABELS[r.muscle])}</td><td>${r.directSets}</td><td>+${r.indirectSets}</td><td><strong>${r.effectiveSets}</strong></td><td>${r.landmarks.mev} / ${r.landmarks.mav} / ${r.landmarks.mrv}</td></tr>`
           )
           .join('')}
         </tbody></table>`
      : ''
  }

  <h2>Bodyweight &amp; Physique Symmetry</h2>
  <p><strong>Bodyweight:</strong> ${
    bwTrend.sevenDayAvg !== null
      ? `7-day avg ${bwTrend.sevenDayAvg} ${escapeHtml(profile.unit)} (${escapeHtml(bwTrend.paceLabel)})`
      : 'No weigh-ins logged.'
  }</p>
  ${
    physique.shoulderToWaistRatio !== null
      ? `<p><strong>V-Taper Ratio:</strong> ${physique.shoulderToWaistRatio}:1 — ${escapeHtml(physique.vTaperLabel)}</p>`
      : ''
  }

  <h2>Joint Health &amp; Physio Log</h2>
  ${
    flaggedJoints.length === 0
      ? '<p>All 8 joint regions currently marked Healthy.</p>'
      : `<ul>${flaggedJoints
          .map(
            (j) =>
              `<li><strong>${escapeHtml(JOINT_LABELS[j])}:</strong> ${escapeHtml(JOINT_STATUS_LABELS[profile.joints[j].status])}${
                profile.joints[j].notes ? ` — ${escapeHtml(profile.joints[j].notes)}` : ''
              }</li>`
          )
          .join('')}</ul>`
  }
  ${
    painHistory.length > 0
      ? `<ul>${painHistory
          .slice(-8)
          .reverse()
          .map(
            (ev) =>
              `<li>${escapeHtml(isoTimestampToLocalDate(ev.timestamp))} • <strong>${escapeHtml(JOINT_LABELS[ev.joint])} (${ev.painScore}/10)</strong> on ${escapeHtml(ev.exerciseName)} — ${escapeHtml(ev.actionTaken ?? 'Logged')}</li>`
          )
          .join('')}</ul>`
      : ''
  }
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
