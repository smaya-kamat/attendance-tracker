// export.js - Excel workbooks made with ExcelJS (bundled in lib/, loaded only when needed).

import { displayName } from './data.js';
import { subjectStats, overallStats, formatPercent, statusLine } from './calc.js';
import { downloadBlob, safeFileName, todayIso, dateTime } from './ui.js';

const GREEN_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
const RED_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
const HEAD_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
const GREEN_TEXT = { color: { argb: 'FF166534' }, bold: true };
const RED_TEXT = { color: { argb: 'FF991B1B' }, bold: true };
const THIN = { style: 'thin', color: { argb: 'FFCBD5E1' } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };

// Load lib/exceljs.min.js the first time an export is made.
function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './lib/exceljs.min.js';
    script.onload = () => resolve(window.ExcelJS);
    script.onerror = () => reject(new Error('Could not load the Excel library.'));
    document.head.appendChild(script);
  });
}

// Sheet names: at most 31 characters, no []:*?/\ and no repeats.
function sheetName(text, used) {
  const base = text.replace(/[[\]:*?/\\]/g, '').slice(0, 31) || 'Sheet';
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 27)} (${n})`;
  used.add(name.toLowerCase());
  return name;
}

// "2026-12-10" -> a real Excel date (built in UTC so the day never shifts).
function excelDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : '';
}

// The header block at the top of every sheet. Returns the next free row number.
function addHeaderBlock(ws, title, profile, createdAt, extraLines, width) {
  ws.mergeCells(1, 1, 1, width);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { bold: true, size: 14 };
  const lines = [
    ['Name', profile.name], ['SAP ID', profile.sapId], ['Roll No', profile.rollNo],
    ['Division', profile.division], ['Semester', profile.semester], ['School', profile.school],
    ['Created', dateTime(createdAt)], ...extraLines,
  ];
  lines.forEach(([label, value], i) => {
    const r = i + 2;
    ws.getCell(r, 1).value = label;
    ws.getCell(r, 1).font = { bold: true };
    if (width > 2) ws.mergeCells(r, 2, r, width);
    ws.getCell(r, 2).value = value || '';
    ws.getCell(r, 2).alignment = { horizontal: 'left' };
  });
  return lines.length + 3; // one empty row, then the table
}

// Style a table: bold shaded header row, borders, frozen header, print setup.
function finishTable(ws, headRow, lastRow, colCount, minWidths) {
  const head = ws.getRow(headRow);
  head.font = { bold: true };
  for (let c = 1; c <= colCount; c++) {
    head.getCell(c).fill = HEAD_FILL;
    for (let r = headRow; r <= lastRow; r++) ws.getCell(r, c).border = BORDER;
  }
  ws.views = [{ state: 'frozen', ySplit: headRow }];
  // Fit column widths to the longest value in the table.
  for (let c = 1; c <= colCount; c++) {
    let longest = minWidths[c - 1] || 8;
    for (let r = headRow; r <= lastRow; r++) {
      const v = ws.getCell(r, c).value;
      const len = v instanceof Date ? 11 : String(v ?? '').length;
      longest = Math.max(longest, Math.min(len + 2, 60));
    }
    ws.getColumn(c).width = longest;
  }
  ws.pageSetup = {
    paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    printTitlesRow: `${headRow}:${headRow}`,
  };
}

// Current % as a fraction for Excel's % format (86.96 -> 0.8696), or "-".
// Rounding to whole numbers first keeps the value exact (no 0.86959999...).
function pctCell(p) { return p === null ? '-' : Math.round(p * 100) / 10000; }

// One sheet listing every session of a subject.
function addSubjectSheet(wb, used, sub, profile, createdAt) {
  const st = subjectStats(sub.sessions);
  const ws = wb.addWorksheet(sheetName(displayName(sub), used));
  const summary = `${formatPercent(st.percent)} · ${st.present} present, ${st.absent} absent, `
    + `${st.notMarked} not marked of ${st.total} · ${statusLine(st).text}`;
  const headRow = addHeaderBlock(ws, `Attendance - ${sub.name}`, profile, createdAt,
    [['Subject', sub.name], ['Summary', summary]], 4);
  ws.getRow(headRow).values = ['Session', 'Date', 'Status', 'Note'];
  sub.sessions.forEach((s, i) => {
    const row = ws.getRow(headRow + 1 + i);
    row.values = [s.number, excelDate(s.date), { present: 'Present', absent: 'Absent' }[s.status] || 'Not marked', s.note];
    row.getCell(2).numFmt = 'dd-mmm-yyyy';
    row.getCell(1).alignment = { horizontal: 'center' };
    const status = row.getCell(3);
    if (s.status === 'present') { status.fill = GREEN_FILL; status.font = GREEN_TEXT; }
    if (s.status === 'absent') { status.fill = RED_FILL; status.font = RED_TEXT; }
  });
  finishTable(ws, headRow, headRow + sub.sessions.length, 4, [10, 13, 12, 30]);
}

// The Summary sheet for "Export all".
function addSummarySheet(wb, used, subjects, profile, createdAt) {
  const ws = wb.addWorksheet(sheetName('Summary', used));
  const headRow = addHeaderBlock(ws, 'Attendance Summary', profile, createdAt, [], 9);
  ws.getRow(headRow).values = ['Subject', 'Total sessions', 'Marked', 'Present', 'Absent',
    'Not marked', 'Current %', 'Can miss', 'Status'];
  const t = { total: 0, marked: 0, present: 0, absent: 0, notMarked: 0 };
  subjects.forEach((sub, i) => {
    const st = subjectStats(sub.sessions);
    Object.keys(t).forEach((k) => { t[k] += st[k]; });
    const row = ws.getRow(headRow + 1 + i);
    row.values = [sub.name, st.total, st.marked, st.present, st.absent, st.notMarked,
      pctCell(st.percent), st.canMiss, st.below80 || st.canMiss < 0 ? 'Below 80%' : 'OK'];
    styleRow(row, st.below80 || st.canMiss < 0);
  });
  const o = overallStats(subjects);
  const last = ws.getRow(headRow + 1 + subjects.length);
  last.values = ['Overall', t.total, t.marked, t.present, t.absent, t.notMarked, pctCell(o.percent), '',
    o.below80 ? 'Below 80%' : 'OK'];
  styleRow(last, o.below80);
  last.font = { bold: true };
  finishTable(ws, headRow, headRow + 1 + subjects.length, 9, [30, 14, 9, 9, 9, 12, 11, 10, 11]);
}

function styleRow(row, bad) {
  row.getCell(7).numFmt = '0.00%';
  for (let c = 2; c <= 9; c++) row.getCell(c).alignment = { horizontal: 'center' };
  const status = row.getCell(9);
  status.fill = bad ? RED_FILL : GREEN_FILL;
  status.font = bad ? RED_TEXT : GREEN_TEXT;
}

async function saveWorkbook(wb, fileName) {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  downloadBlob(blob, fileName);
}

function newWorkbook(ExcelJS, profile, createdAt) {
  const wb = new ExcelJS.Workbook();
  wb.creator = profile.name || 'Attendance Tracker';
  wb.created = new Date(createdAt);
  return wb;
}

// "Export all": Summary sheet + one sheet per subject.
export async function exportAll(profile, subjects) {
  const ExcelJS = await loadExcelJS();
  const createdAt = new Date().toISOString();
  const wb = newWorkbook(ExcelJS, profile, createdAt);
  const used = new Set();
  addSummarySheet(wb, used, subjects, profile, createdAt);
  subjects.forEach((sub) => addSubjectSheet(wb, used, sub, profile, createdAt));
  await saveWorkbook(wb, `${safeFileName(profile.name)}_Attendance_All_${todayIso()}.xlsx`);
}

// One subject only.
export async function exportSubject(profile, sub) {
  const ExcelJS = await loadExcelJS();
  const createdAt = new Date().toISOString();
  const wb = newWorkbook(ExcelJS, profile, createdAt);
  addSubjectSheet(wb, new Set(), sub, profile, createdAt);
  await saveWorkbook(wb, `${safeFileName(profile.name)}_Attendance_${safeFileName(displayName(sub))}_${todayIso()}.xlsx`);
}
