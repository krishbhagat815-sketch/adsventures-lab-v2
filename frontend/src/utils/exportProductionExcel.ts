import type { ProjectDetailsBundle, ProjectReelItem, TaskItem } from '../types';

function fmtDmyDash(iso?: string | null): string {
  if (!iso) return '-';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
}

function fmtIstNow(): string {
  const now = new Date();
  const datePart = now.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }).replace(/\//g, '-');
  const timePart = now.toLocaleTimeString('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} ${timePart} IST`;
}

type CellTone = 'done' | 'active' | 'delayed' | 'pending';

interface ResolvedCell {
  label: string;
  tone: CellTone;
  date: string;
}

function resolveSequentialRow(
  r: ProjectReelItem,
  tasks: TaskItem[],
  projectStartDate: string
): {
  cFloor: ResolvedCell;
  cScript: ResolvedCell;
  cShoot: ResolvedCell;
  cEditDesign: ResolvedCell;
  cReview: ResolvedCell;
  cPublish: ResolvedCell;
  graphicComplete: boolean;
} {
  const done = r.uploadStatus === 'Completed' && r.stage === 'completed';
  const delayed = r.stage === 'delayed';
  const isPost = r.contentType === 'post';

  const resolveCell = (cats: string[], fallbackStatus?: string | null, fallbackDate?: string | null): ResolvedCell => {
    const normCats = cats.map((c) => c.toLowerCase());
    const match = tasks.filter(
      (t) =>
        normCats.includes((t.taskCategory || '').trim().toLowerCase()) &&
        t.status !== 'rejected' &&
        (normCats.includes('floor plan') ||
          (t.reelIds || []).includes(r.id) ||
          t.reelId === r.id ||
          (t.reelNumbers || []).includes(r.reelNumber) ||
          t.reelNumber === r.reelNumber)
    );
    const approvedTask = match.find((t) => t.status === 'approved' || t.status === 'completed');
    if (approvedTask) {
      return {
        label: normCats.includes('floor plan') || normCats.includes('review / qa') ? 'Approved' : 'Completed',
        tone: 'done',
        date: fmtDmyDash(approvedTask.reviewedAt || approvedTask.completedAt || approvedTask.updatedAt),
      };
    }
    const reviewTask = match.find((t) => t.status === 'completed_pending_review');
    if (reviewTask) {
      return {
        label: 'Under Review',
        tone: 'active',
        date: fmtDmyDash(reviewTask.completedAt || reviewTask.updatedAt),
      };
    }
    const revTask = match.find((t) => t.status === 'revision_required');
    if (revTask) {
      return {
        label: 'Revision',
        tone: 'delayed',
        date: fmtDmyDash(revTask.updatedAt),
      };
    }
    if (match.length > 0) {
      return {
        label: 'In Progress',
        tone: 'active',
        date: fmtDmyDash(match[0].startDate || match[0].createdAt),
      };
    }
    const fb = (fallbackStatus || '').trim();
    if (/approved/i.test(fb)) return { label: 'Approved', tone: 'done', date: fmtDmyDash(fallbackDate) };
    if (/completed|uploaded/i.test(fb)) return { label: 'Completed', tone: 'done', date: fmtDmyDash(fallbackDate) };
    if (/delay/i.test(fb)) return { label: 'Delayed', tone: 'delayed', date: fmtDmyDash(fallbackDate) };
    if (/progress|review/i.test(fb)) return { label: 'In Progress', tone: 'active', date: fmtDmyDash(fallbackDate) };
    return { label: 'Pending', tone: 'pending', date: '-' };
  };

  const isNamed = Boolean(r.title && !/^(reel|post)\s*\d+$/i.test(r.title.trim()));
  const cFloor = resolveCell(['Floor Plan'], isNamed ? 'Approved' : 'Pending', projectStartDate);

  const rawSteps: { cell: ResolvedCell; doneLabel: string }[] = [
    { cell: resolveCell(['Scripting'], r.scriptStatus, r.updatedAt), doneLabel: 'Completed' },
    { cell: resolveCell(['Shooting'], r.shootingStatus, r.updatedAt), doneLabel: 'Completed' },
    { cell: resolveCell(['Editing', 'Graphic Design'], r.editingStatus, r.updatedAt), doneLabel: 'Completed' },
    { cell: resolveCell(['Review / QA'], r.reviewStatus, r.updatedAt), doneLabel: 'Approved' },
    {
      cell: delayed && !done
        ? { label: 'Delayed', tone: 'delayed', date: '-' }
        : done
          ? { label: 'Completed', tone: 'done', date: fmtDmyDash(r.uploadedAt || r.updatedAt) }
          : resolveCell(['Publishing / Upload'], r.uploadStatus, r.scheduledUploadDate || r.uploadedAt),
      doneLabel: 'Completed',
    },
  ];

  // Exact sequential dependency cascade (matches UI & backend!)
  let highestDoneIdx = -1;
  rawSteps.forEach((s, i) => {
    if (s.cell.tone === 'done') highestDoneIdx = i;
  });
  const cascaded = rawSteps.map((s, i) => {
    if (i < highestDoneIdx && s.cell.tone !== 'done') {
      const fillDate = s.cell.date !== '-' ? s.cell.date : rawSteps[highestDoneIdx].cell.date;
      return { label: s.doneLabel, tone: 'done' as const, date: fillDate };
    }
    return s.cell;
  });
  const firstIncompleteIdx = cascaded.findIndex((c) => c.tone !== 'done');
  const seqCells = cascaded.map((c, i) => {
    if (firstIncompleteIdx !== -1 && i > firstIncompleteIdx) {
      return { label: 'Pending', tone: 'pending' as const, date: '-' };
    }
    return c;
  });

  const graphicComplete =
    isPost &&
    (tasks.some(
      (t) =>
        (t.taskCategory || '').trim().toLowerCase() === 'graphic design' &&
        (t.status === 'approved' || t.status === 'completed') &&
        ((t.reelIds || []).includes(r.id) ||
          t.reelId === r.id ||
          (t.reelNumbers || []).includes(r.reelNumber) ||
          t.reelNumber === r.reelNumber)
    ) ||
      r.editingStatus === 'Completed');

  return {
    cFloor,
    cScript: seqCells[0],
    cShoot: seqCells[1],
    cEditDesign: seqCells[2],
    cReview: seqCells[3],
    cPublish: seqCells[4],
    graphicComplete,
  };
}

const THIN_BORDER = {
  top: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin' as const, color: { argb: 'FFCBD5E1' } },
};

const TONE_STYLE: Record<CellTone, { bg: string; fg: string }> = {
  done: { bg: 'FFE6F7ED', fg: 'FF15803D' },
  active: { bg: 'FFE8F0FE', fg: 'FF1D4ED8' },
  delayed: { bg: 'FFFDECEC', fg: 'FFB91C1C' },
  pending: { bg: 'FFF1F5F9', fg: 'FF475569' },
};

export async function exportProductionExcel(bundle: ProjectDetailsBundle): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const { project, reels, tasks, delays } = bundle;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'AdsVentures Lab';
  wb.created = new Date();

  // =========================================================================
  // SHEET 1: REEL PRODUCTION TRACKER (Fully styled with colours & title!)
  // =========================================================================
  const ws = wb.addWorksheet('Reel Production Tracker', {
    views: [{ state: 'frozen', ySplit: 7 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  // Title Banner
  ws.mergeCells('A1:M1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `ADSVENTURES LAB — PRODUCTION & REEL TRACKER REPORT`;
  titleCell.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163052' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 38;

  // Subtitle / Project Meta Banner
  ws.mergeCells('A2:M2');
  const subCell = ws.getCell('A2');
  subCell.value = `Project: ${project.name}   |   Client: ${project.clientName}   |   ID: ${project.id}   |   Start: ${fmtDmyDash(project.startDate)}   |   Deadline: ${fmtDmyDash(project.productionDeadline)}   |   Exported: ${fmtIstNow()}`;
  subCell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1E3A5F' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0FE' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  subCell.border = THIN_BORDER;
  ws.getRow(2).height = 24;

  ws.getRow(3).height = 10;

  // KPI Summary Cards Row (Rows 4 & 5)
  const kpis = [
    { range: ['A', 'B'], label: 'TOTAL DELIVERABLES', value: `${project.stats.totalReels}`, bg: 'FFEFF6FF', fg: 'FF1D4ED8' },
    { range: ['C', 'D'], label: 'PRODUCTION READY', value: `${project.stats.productionReadyReels}`, bg: 'FFE6F7F5', fg: 'FF0F766E' },
    { range: ['E', 'F'], label: 'UPLOADED / DONE', value: `${project.stats.completedReels}`, bg: 'FFE6F7ED', fg: 'FF15803D' },
    { range: ['G', 'H'], label: 'PENDING', value: `${project.stats.pendingReels}`, bg: 'FFFEF3C7', fg: 'FF92400E' },
    { range: ['I', 'J'], label: 'DELAYED', value: `${project.stats.delayedReels}`, bg: 'FFFDECEC', fg: 'FFB91C1C' },
    { range: ['K', 'M'], label: 'UPLOAD PROGRESS', value: `${project.stats.uploadProgressPct}%`, bg: 'FFF3E8FD', fg: 'FF6D28D9' },
  ];
  ws.getRow(4).height = 18;
  ws.getRow(5).height = 28;
  for (const k of kpis) {
    ws.mergeCells(`${k.range[0]}4:${k.range[1]}4`);
    ws.mergeCells(`${k.range[0]}5:${k.range[1]}5`);
    const lblCell = ws.getCell(`${k.range[0]}4`);
    lblCell.value = k.label;
    lblCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: k.fg } };
    lblCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: k.bg } };
    lblCell.alignment = { vertical: 'middle', horizontal: 'center' };
    lblCell.border = { top: THIN_BORDER.top, left: THIN_BORDER.left, right: THIN_BORDER.right };

    const valCell = ws.getCell(`${k.range[0]}5`);
    valCell.value = k.value;
    valCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: k.fg } };
    valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: k.bg } };
    valCell.alignment = { vertical: 'middle', horizontal: 'center' };
    valCell.border = { bottom: THIN_BORDER.bottom, left: THIN_BORDER.left, right: THIN_BORDER.right };
  }

  ws.getRow(6).height = 10;

  // Table Headers (Row 7)
  const headers = [
    'Type',
    'Item',
    'Name / Title',
    'Floor Plan',
    'Scripting / Sub Content',
    'Shooting',
    'Editing / Designer',
    'Review / QA',
    'Publishing / Upload',
    'Assigned To',
    'Deadline',
    'Upload Date',
    'Reason / Report',
  ];
  const headerRow = ws.getRow(7);
  headerRow.values = headers;
  headerRow.height = 32;
  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163052' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F233D' } },
      left: { style: 'thin', color: { argb: 'FF2E4B73' } },
      bottom: { style: 'medium', color: { argb: 'FF0F233D' } },
      right: { style: 'thin', color: { argb: 'FF2E4B73' } },
    };
  });

  ws.autoFilter = 'A7:M7';

  // Data Rows
  reels.forEach((r, idx) => {
    const isPost = r.contentType === 'post';
    const seq = resolveSequentialRow(r, tasks, project.startDate);
    const numStr = String(r.reelNumber).padStart(2, '0');
    const nameDisplay = seq.graphicComplete ? `✓ Graphic Complete\n${r.title}` : r.title;
    const zebraBg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';

    const fromBundle = (delays || [])
      .filter((d) => d.reelId === r.id || d.reelNumber === r.reelNumber)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    const fromReel = [...(r.delayHistory || [])].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
    const allDelays = fromBundle.length > 0 ? fromBundle : fromReel;
    const latestDelay = allDelays[0];
    const reasonCellVal = latestDelay
      ? `${latestDelay.combinedReason || [latestDelay.reasonCategory, latestDelay.reasonDetail].filter(Boolean).join(': ')}\n(${latestDelay.reportedByName} • ${fmtDmyDash(latestDelay.createdAt)})`
      : '-';

    const row = ws.addRow([
      isPost ? 'Post' : 'Reel',
      `${isPost ? 'Post' : 'Reel'} ${numStr}`,
      nameDisplay,
      `${seq.cFloor.label}${seq.cFloor.date !== '-' ? `\n${seq.cFloor.date}` : ''}`,
      `${seq.cScript.label}${seq.cScript.date !== '-' ? `\n${seq.cScript.date}` : ''}`,
      `${seq.cShoot.label}${seq.cShoot.date !== '-' ? `\n${seq.cShoot.date}` : ''}`,
      `${seq.cEditDesign.label}${seq.cEditDesign.date !== '-' ? `\n${seq.cEditDesign.date}` : ''}`,
      `${seq.cReview.label}${seq.cReview.date !== '-' ? `\n${seq.cReview.date}` : ''}`,
      `${seq.cPublish.label}${seq.cPublish.date !== '-' ? `\n${seq.cPublish.date}` : ''}`,
      r.assignedEmployeeName || 'Unassigned',
      fmtDmyDash(r.deadline),
      fmtDmyDash(r.scheduledUploadDate || r.uploadedAt),
      reasonCellVal,
    ]);
    row.height = seq.graphicComplete || latestDelay ? 44 : 34;

    row.eachCell((cell, colNum) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNum === 3 || (colNum === 13 && latestDelay) ? 'left' : 'center',
        wrapText: true,
      };

      if (colNum === 1) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: isPost ? 'FF6D28D9' : 'FF1D4ED8' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: isPost ? 'FFEFE8FF' : 'FFE6F0FF' } };
      } else if (colNum === 2) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
      } else if (colNum === 3 && seq.graphicComplete) {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF15803D' } };
      } else if (colNum >= 4 && colNum <= 9) {
        const tone = [seq.cFloor, seq.cScript, seq.cShoot, seq.cEditDesign, seq.cReview, seq.cPublish][colNum - 4].tone;
        const st = TONE_STYLE[tone];
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
        cell.font = { name: 'Calibri', size: 9.5, bold: tone !== 'pending', color: { argb: st.fg } };
      } else if (colNum === 11 || colNum === 12) {
        cell.font = { name: 'Calibri', size: 10, bold: colNum === 11, color: { argb: 'FF1E3A5F' } };
      } else if (colNum === 13 && latestDelay) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: latestDelay.status === 'active' ? 'FFFDECEC' : 'FFF1F5F9' } };
        cell.font = { name: 'Calibri', size: 9.5, bold: latestDelay.status === 'active', color: { argb: latestDelay.status === 'active' ? 'FFB91C1C' : 'FF334155' } };
      }
    });
  });

  // Generous Column Widths
  ws.columns = [
    { width: 9 },
    { width: 12 },
    { width: 32 },
    { width: 16 },
    { width: 20 },
    { width: 16 },
    { width: 18 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 14 },
    { width: 14 },
    { width: 34 },
  ];

  // =========================================================================
  // SHEET 2: PRODUCTION VIEW SHEET (Matches Google Sheet Template!)
  // =========================================================================
  const ws2 = wb.addWorksheet('Production View Sheet', {
    views: [{ state: 'frozen', ySplit: 7 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });

  ws2.mergeCells('A1:N1');
  const s2Title = ws2.getCell('A1');
  s2Title.value = `ADSVENTURES LAB — PRODUCTION VIEW SHEET (${project.clientName.toUpperCase()})`;
  s2Title.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
  s2Title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF163052' } };
  s2Title.alignment = { vertical: 'middle', horizontal: 'center' };
  ws2.getRow(1).height = 34;

  ws2.getRow(2).height = 8;

  // PROJECT & POSTING Red/Yellow Summary Boxes
  ws2.mergeCells('C3:D3');
  ws2.getCell('C3').value = 'PROJECT';
  ws2.getCell('C3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE06666' } };
  ws2.getCell('C3').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF111827' } };
  ws2.getCell('C3').alignment = { horizontal: 'center', vertical: 'middle' };
  ws2.getCell('C3').border = THIN_BORDER;

  ws2.getCell('C4').value = 'START';
  ws2.getCell('D4').value = 'END';
  ['C4', 'D4'].forEach((ref) => {
    const c = ws2.getCell(ref);
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE599' } };
    c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF111827' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = THIN_BORDER;
  });
  ws2.mergeCells('C5:D5');
  ws2.getCell('C5').value = project.productionCycleLabel || '1 to 14';
  ws2.getCell('C5').font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF111827' } };
  ws2.getCell('C5').alignment = { horizontal: 'center', vertical: 'middle' };
  ws2.getCell('C5').border = THIN_BORDER;

  ws2.mergeCells('F3:G3');
  ws2.getCell('F3').value = 'POSTING';
  ws2.getCell('F3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE06666' } };
  ws2.getCell('F3').font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF111827' } };
  ws2.getCell('F3').alignment = { horizontal: 'center', vertical: 'middle' };
  ws2.getCell('F3').border = THIN_BORDER;

  ws2.getCell('F4').value = 'START';
  ws2.getCell('G4').value = 'END';
  ['F4', 'G4'].forEach((ref) => {
    const c = ws2.getCell(ref);
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE599' } };
    c.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF111827' } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = THIN_BORDER;
  });
  ws2.mergeCells('F5:G5');
  ws2.getCell('F5').value = project.postingCycleLabel || '15 to 13';
  ws2.getCell('F5').font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF111827' } };
  ws2.getCell('F5').alignment = { horizontal: 'center', vertical: 'middle' };
  ws2.getCell('F5').border = THIN_BORDER;

  ws2.getRow(6).height = 10;

  const sheetHeaders = [
    'MEETING DATE',
    'PROJECT MONTH',
    'PROJECT DATE',
    'PROJECT STARTED ON TIME',
    'IF NO, DATE',
    'CONTENT FLOOR PLAN',
    'SHOOTING',
    'PENDING SHOOT',
    'REELS WORK PROGRESS',
    'GRAPHICS WORK PROGRESS',
    'ANY DELAY IN PROJECT',
    'PROJECT COMPLETION EXPECTED DATE',
    'REASON FOR DELAY',
    'NOTE',
  ];
  const shRow = ws2.getRow(7);
  shRow.values = sheetHeaders;
  shRow.height = 32;
  shRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF9FC5E8' } };
    cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF111827' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  const reelItems = reels.filter((r) => r.contentType !== 'post');
  const postItems = reels.filter((r) => r.contentType === 'post');
  const autoReelsText = `Total reel: ${reelItems.length} reel\n${reelItems.filter((r) => r.uploadStatus === 'Completed' || r.stage === 'completed').length} reel done\n${reelItems.filter((r) => r.uploadStatus !== 'Completed' && r.stage !== 'completed').length} reel pending`;
  const autoPostsText = `Total post: ${postItems.length}\n${postItems.filter((r) => r.uploadStatus === 'Completed' || r.stage === 'completed').length} posted\n${postItems.filter((r) => r.uploadStatus !== 'Completed' && r.stage !== 'completed').length} post pending`;

  const sheetRows = project.productionSheetRows && project.productionSheetRows.length > 0
    ? project.productionSheetRows
    : [{
        id: 'auto',
        meetingDate: '',
        projectMonth: '',
        projectDateRange: `${fmtDmyDash(project.startDate)} to ${fmtDmyDash(project.productionDeadline)}`,
        startedOnTime: '' as const,
        ifNoDate: '',
        contentFloorPlan: '' as const,
        shooting: '' as const,
        pendingShoot: '',
        reelsWorkProgress: autoReelsText,
        graphicsWorkProgress: autoPostsText,
        delayStatus: (project.status === 'delayed' ? 'Delay' : 'On Track') as 'On Track' | 'Delay',
        expectedCompletionDate: project.productionDeadline,
        reasonForDelay: '',
        note: '',
      }];

  sheetRows.forEach((sr) => {
    const r2 = ws2.addRow([
      fmtDmyDash(sr.meetingDate),
      sr.projectMonth || '-',
      sr.projectDateRange || '-',
      sr.startedOnTime || '-',
      fmtDmyDash(sr.ifNoDate),
      sr.contentFloorPlan || '-',
      sr.shooting || '-',
      sr.pendingShoot || '-',
      sr.reelsWorkProgress || autoReelsText,
      sr.graphicsWorkProgress || autoPostsText,
      sr.delayStatus || '-',
      fmtDmyDash(sr.expectedCompletionDate),
      sr.reasonForDelay || '-',
      sr.note || '-',
    ]);
    r2.height = 46;
    r2.eachCell((cell, colNum) => {
      cell.border = THIN_BORDER;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'middle', horizontal: colNum === 9 || colNum === 10 || colNum === 13 || colNum === 14 ? 'left' : 'center', wrapText: true };
      if (colNum === 11) {
        if (sr.delayStatus === 'On Track') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF137333' } };
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        } else if (sr.delayStatus === 'Delay') {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB31412' } };
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        }
      } else if ((colNum === 4 || colNum === 6 || colNum === 7) && cell.value === 'Yes') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F7ED' } };
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF15803D' } };
      } else if ((colNum === 4 || colNum === 6 || colNum === 7) && cell.value === 'No') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDECEC' } };
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFB91C1C' } };
      }
    });
  });

  ws2.columns = [
    { width: 14 }, { width: 14 }, { width: 20 }, { width: 15 }, { width: 13 }, { width: 15 }, { width: 12 },
    { width: 15 }, { width: 24 }, { width: 26 }, { width: 15 }, { width: 18 }, { width: 26 }, { width: 22 },
  ];

  // Trigger instant browser download
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const safeClient = (project.clientName || project.name || 'Project').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const todayTag = fmtDmyDash(new Date().toISOString());
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeClient}_Production_Tracker_${todayTag}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
