// college-parse.js - turns the text of the NMIMS attendance report into rows.
// It only works with text. Reading the PDF file itself happens in pdf-read.js.
// Nothing here is ever sent anywhere.

// ---------- 1. Text pieces -> lines ----------

// items: [{ str, x, y, page }]. Pieces at (almost) the same height on a page form one line.
// Returns lines as plain text, top to bottom, page by page.
export function groupIntoLines(items) {
  const lines = [];
  const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);
  for (const page of pages) {
    const rows = []; // { y, items }
    for (const it of items) {
      if (it.page !== page || !it.str.trim()) continue;
      let row = rows.find((r) => Math.abs(r.y - it.y) <= 2);
      if (!row) { row = { y: it.y, items: [] }; rows.push(row); }
      row.items.push(it);
    }
    rows.sort((a, b) => b.y - a.y); // PDF heights count from the bottom, so bigger y is higher up
    for (const r of rows) {
      lines.push(r.items.sort((a, b) => a.x - b.x).map((i) => i.str.trim()).join(' ').replace(/\s+/g, ' ').trim());
    }
  }
  return lines;
}

// ---------- 2. Lines -> header and table rows ----------

// One table row, for example:
// "1 AI and Prompt Engineering-7414-T1-J Dec 9, 2026 9:10:01 AM 10:10:00 AM P"
const ROW = /^(\d+) (.+?)-(\d{4})-([A-Z]+\d*)-([A-Z]+) ([A-Z][a-z]{2}) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2}):\d{2} ([AP]M) (\d{1,2}):(\d{2}):\d{2} ([AP]M) (P|A|E|L|NU)$/;
// A line that starts like a row (a number, then text, then a date) but may be broken.
const LOOKS_LIKE_ROW = /^\d+ .*[A-Z][a-z]{2} \d{1,2}, \d{4}/;

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };

function pad(n) { return String(n).padStart(2, '0'); }

// "1", "30", "PM" -> "13:30"
function to24h(h, m, ampm) {
  let hour = Number(h) % 12;
  if (ampm === 'PM') hour += 12;
  return `${pad(hour)}:${m}`;
}

function parseRow(line) {
  const m = ROW.exec(line);
  if (!m || !MONTHS[m[6]]) return null;
  return {
    sr: Number(m[1]),
    course: m[2].trim(),            // "Bus. Stats with Spreadsheets"
    lectureType: m[4],              // "T1" or "W1"
    date: `${m[8]}-${pad(MONTHS[m[6]])}-${pad(m[7])}`, // "2026-12-09"
    start: to24h(m[9], m[10], m[11]),
    end: to24h(m[12], m[13], m[14]),
    code: m[15],                    // P, A, E, L or NU
  };
}

// "02.12.2026" -> "2026-12-02"
function dotDate(text) {
  const m = /(\d{2})\.(\d{2})\.(\d{4})/.exec(text);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// Read the whole report.
// Returns { header, rows, problems, looksLikeReport }.
// problems lists anything that could not be read; if it is not empty, nothing should be imported.
export function parseReport(lines) {
  const header = { name: '', number: '', rollNo: '', session: '', from: '', to: '' };
  const rows = [];
  const unread = []; // lines that look like rows but did not match the pattern

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if ((m = /^Student Name (.+)$/.exec(line))) header.name = m[1].trim();
    else if ((m = /^Student Number (\d+)/.exec(line))) header.number = m[1];
    else if ((m = /^Roll No\.? (\S+)/.exec(line))) header.rollNo = m[1];
    else if ((m = /^Academic Year & Academic Session (.+)$/.exec(line))) header.session = m[1].trim();
    else if (/Attendance Report Duration/.test(line)) {
      const d = /From (\S+) to (\S+)/.exec(line);
      if (d) { header.from = dotDate(d[1]); header.to = dotDate(d[2]); }
    } else if (/^\d+ /.test(line)) {
      let row = parseRow(line);
      // A long course name may wrap onto the next line: try joining up to two lines.
      if (!row && LOOKS_LIKE_ROW.test(line) === false && i + 1 < lines.length) {
        for (let extra = 1; extra <= 2 && !row && i + extra < lines.length; extra++) {
          const joined = lines.slice(i, i + extra + 1).join(' ');
          row = parseRow(joined);
          if (row) i += extra;
        }
      }
      if (row) rows.push(row);
      else if (LOOKS_LIKE_ROW.test(line)) unread.push(line);
    }
  }

  // Sr numbers must run 1, 2, 3 ... with no gaps or repeats.
  const problems = [];
  const seen = new Set(rows.map((r) => r.sr));
  const max = rows.length ? Math.max(...rows.map((r) => r.sr)) : 0;
  const missing = [];
  for (let n = 1; n <= max; n++) if (!seen.has(n)) missing.push(n);
  if (missing.length) problems.push(`Rows that could not be read: Sr No. ${missing.join(', ')}`);
  if (seen.size !== rows.length) problems.push('Some Sr numbers appear twice.');
  unread.forEach((l) => problems.push(`Could not read this line: "${l}"`));

  rows.sort((a, b) => a.sr - b.sr);
  const looksLikeReport = rows.length > 0 || Boolean(header.number || header.name || header.to);
  return { header, rows, problems, looksLikeReport };
}

// ---------- 3. Course names -> the user's subjects ----------

// Built-in names from the college report, and the subject names they mean.
export const COURSE_ALIASES = {
  'ai and prompt engineering': ['AI and Prompt Engineering'],
  'bus. stats with spreadsheets': ['Business Statistics', 'Business Statistics with Spreadsheets'],
  'business law': ['Business Law'],
  'managerial economics': ['Managerial Economics'],
  'cost accounting': ['Cost Accounting'],
  'mgmt wisdom from ancient ind.': ['Management Wisdom', 'Management Wisdom from Ancient India'],
  'org. beh. and human res mgmt.': ['OB and HRM', 'Organization Behaviour and Human Resource Management'],
};

// "Bus. Stats with  Spreadsheets" -> "bus. stats with spreadsheets"
export function courseKey(course) {
  return course.trim().replace(/\s+/g, ' ').toLowerCase();
}

// Find the subject for a college course name.
// savedMatches: { courseKey: subjectId or 'skip' } chosen by the user earlier.
// Returns a subject id, 'skip', or null (unknown: ask the user).
export function matchCourse(course, subjects, savedMatches = {}) {
  const key = courseKey(course);
  const saved = savedMatches[key];
  if (saved === 'skip') return 'skip';
  if (saved && subjects.some((s) => s.id === saved)) return saved;
  const sameName = (s, name) => [s.name, s.shortName].some((n) => n && n.trim().toLowerCase() === name.toLowerCase());
  for (const target of COURSE_ALIASES[key] || []) {
    const hit = subjects.find((s) => sameName(s, target));
    if (hit) return hit.id;
  }
  const exact = subjects.find((s) => sameName(s, course.trim()));
  return exact ? exact.id : null;
}

// ---------- 4. Identity check ----------

const norm = (t) => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase();
const digits = (t) => String(t || '').replace(/\D/g, '').replace(/^0+/, '');

// Returns a list of differences between the report and the profile (empty = same person).
// Fields the profile leaves empty are not compared.
export function identityDifferences(header, profile) {
  const diffs = [];
  if (profile.name && header.name && norm(profile.name) !== norm(header.name)) diffs.push('name');
  if (profile.sapId && header.number && digits(profile.sapId) !== digits(header.number)) diffs.push('number');
  if (profile.rollNo && header.rollNo && digits(profile.rollNo) !== digits(header.rollNo)) diffs.push('roll');
  return diffs;
}
