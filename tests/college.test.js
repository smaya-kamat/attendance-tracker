// Tests for the college PDF import. Run with:  node --test tests/
// The sample-PDF tests use test-data/sample-attendance.pdf, which is never committed.
// Without it they are skipped with a message; the merge-rule tests always run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { groupIntoLines, parseReport, matchCourse, identityDifferences } from '../js/college-parse.js';
import { planImport, resolveStatus, EXEMPTION_NOTE, LATE_NOTE } from '../js/college-merge.js';
import { DEFAULT_SUBJECTS, makeSessions, migrate } from '../js/data.js';
import { subjectStats, statusLine } from '../js/calc.js';

const SAMPLE = fileURLToPath(new URL('../test-data/sample-attendance.pdf', import.meta.url));
const HAVE_SAMPLE = fs.existsSync(SAMPLE);
if (!HAVE_SAMPLE) console.log('NOTE: test-data/sample-attendance.pdf not found - sample PDF tests skipped.');

// Read a PDF in Node with the same bundled pdf.js the app uses.
async function readPdfLines(file) {
  const pdfjs = await import('../lib/pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(fileURLToPath(new URL('../lib/pdfjs/pdf.worker.min.mjs', import.meta.url))).href;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
  const items = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    tc.items.forEach((it) => items.push({ str: it.str, x: it.transform[4], y: it.transform[5], page: p }));
  }
  return groupIntoLines(items);
}

// The app's default subjects, ready to use.
function freshSubjects() {
  return DEFAULT_SUBJECTS.map((s, i) => ({ ...s, order: i, sessions: makeSessions(s.total) }));
}

// Give each row its subject and status, like the import screen does.
function resolve(rows, subjects, nuAnswers = {}) {
  return rows.map((r) => ({ ...r, subjectId: matchCourse(r.course, subjects) }))
    .filter((r) => r.subjectId && r.subjectId !== 'skip')
    .map((r) => ({ ...r, resolved: resolveStatus(r.code, nuAnswers[r.date + r.start] || '') }));
}

const row = (sr, course, date, start, code, type = 'T1') => ({ sr, course, lectureType: type, date, start, end: '', code });

// ---------- The sample PDF ----------

test('Sample PDF: header, 35 rows, Sr 1-35, exact counts per subject', { skip: !HAVE_SAMPLE }, async () => {
  const report = parseReport(await readPdfLines(SAMPLE));
  assert.deepEqual(report.problems, []);
  assert.equal(report.header.name, 'SMAYA KAMAT');
  assert.equal(report.header.number, '74142600557');
  assert.equal(report.header.rollNo, 'J052');
  assert.equal(report.header.session, '2026-2027, Semester II');
  assert.equal(report.header.from, '2026-12-02');
  assert.equal(report.header.to, '2026-12-22');
  assert.equal(report.rows.length, 35);
  assert.deepEqual(report.rows.map((r) => r.sr), Array.from({ length: 35 }, (_, i) => i + 1));

  // Lectures cover 9 Dec to 22 Dec, from the rows themselves (not the header's "From 02.12").
  const dates = report.rows.map((r) => r.date).sort();
  assert.equal(dates[0], '2026-12-09');
  assert.equal(dates[dates.length - 1], '2026-12-22');

  const codes = { P: 0, A: 0, NU: 0, E: 0, L: 0 };
  report.rows.forEach((r) => { codes[r.code]++; });
  assert.deepEqual(codes, { P: 24, A: 7, NU: 4, E: 0, L: 0 });

  const subjects = freshSubjects();
  const per = {};
  for (const r of report.rows) {
    const id = matchCourse(r.course, subjects);
    assert.ok(id, `course not matched: ${r.course}`);
    const name = subjects.find((s) => s.id === id).shortName || subjects.find((s) => s.id === id).name;
    per[name] = per[name] || { P: 0, A: 0, NU: 0 };
    per[name][r.code]++;
  }
  assert.deepEqual(per, {
    'Business Statistics': { P: 7, A: 1, NU: 1 },
    'Cost Accounting': { P: 6, A: 2, NU: 0 },
    'Managerial Economics': { P: 3, A: 1, NU: 1 },
    'Business Law': { P: 4, A: 2, NU: 0 },
    'AI and Prompt Engineering': { P: 3, A: 0, NU: 1 },
    'Management Wisdom': { P: 1, A: 0, NU: 1 },
    'OB and HRM': { P: 0, A: 1, NU: 0 },
  });
  assert.ok(report.rows.some((r) => r.lectureType === 'W1'), 'workshop rows keep their W1 type');
});

test('Sample PDF import: Business Law 66.67%, attend next 4; re-import changes nothing', { skip: !HAVE_SAMPLE }, async () => {
  const report = parseReport(await readPdfLines(SAMPLE));
  const subjects = freshSubjects();
  const first = planImport(subjects, resolve(report.rows, subjects), report.header);
  const law = first.subjects.find((s) => s.id === 'business_law');
  const st = subjectStats(law.sessions);
  assert.equal(st.percent, 66.67);
  assert.equal(statusLine(st).text, 'Below 80% - attend next 4 to recover');
  assert.equal(law.total, 45); // total unchanged
  assert.equal(first.overflow, 0);

  const again = planImport(first.subjects, resolve(report.rows, first.subjects), report.header);
  assert.deepEqual(again.subjects, first.subjects); // identical, down to every updatedAt
  for (const p of again.plans) {
    assert.equal(p.added.length, 0, `${p.subject.name}: nothing added on re-import`);
    assert.equal(p.changes.length, 0, `${p.subject.name}: nothing changed on re-import`);
  }
  // Same sessions, same order, same statuses.
  for (const s of again.subjects) {
    const before = first.subjects.find((x) => x.id === s.id);
    assert.deepEqual(s.sessions.map((x) => [x.status, x.date, x.collegeKey]), before.sessions.map((x) => [x.status, x.date, x.collegeKey]));
  }
});

test('Not a report / zero lectures', () => {
  const notReport = parseReport(['Hello world', 'Some other PDF']);
  assert.equal(notReport.looksLikeReport, false);
  const empty = parseReport(['Student Name SMAYA KAMAT', 'Student Number 74142600557', 'Attendance Report Duration : From 01.12.2026 to 02.12.2026']);
  assert.equal(empty.looksLikeReport, true);
  assert.equal(empty.rows.length, 0);
  assert.deepEqual(empty.problems, []);
});

test('Missing Sr numbers stop the import', () => {
  const r = parseReport([
    '1 Business Law-7414-T1-J Dec 9, 2026 9:10:01 AM 10:10:00 AM P',
    '3 Business Law-7414-T1-J Dec 10, 2026 9:10:01 AM 10:10:00 AM A',
  ]);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /Sr No\. 2/);
});

test('A course name wrapped onto two lines is joined', () => {
  const r = parseReport(['1 Org. Beh. and Human', 'Res Mgmt.-7414-T1-J Dec 9, 2026 1:30:01 PM 2:30:00 PM A']);
  assert.deepEqual(r.problems, []);
  assert.equal(r.rows[0].course, 'Org. Beh. and Human Res Mgmt.');
  assert.equal(r.rows[0].start, '13:30');
});

test('Identity check: roll numbers compared by digits only', () => {
  const h = { name: 'SMAYA KAMAT', number: '74142600557', rollNo: 'J052' };
  assert.deepEqual(identityDifferences(h, { name: 'Smaya Kamat', sapId: '74142600557', rollNo: '52' }), []);
  assert.deepEqual(identityDifferences(h, { name: 'Someone Else', sapId: '1', rollNo: '52' }), ['name', 'number']);
});

test('Course matching: built-in list, own names, saved choices', () => {
  const subjects = freshSubjects();
  assert.equal(matchCourse('Bus. Stats with Spreadsheets', subjects), 'business_statistics');
  assert.equal(matchCourse('MGMT WISDOM FROM ANCIENT IND.', subjects), 'management_wisdom');
  assert.equal(matchCourse('Business Law', subjects), 'business_law');
  assert.equal(matchCourse('Marketing', subjects), null);
  assert.equal(matchCourse('Marketing', subjects, { marketing: 'skip' }), 'skip');
  assert.equal(matchCourse('Marketing', subjects, { marketing: 'business_law' }), 'business_law');
});

// ---------- Merge rules ----------

function lawWith(marks) {
  // marks: [[date, status, note]] marked by the user in session order
  const sessions = makeSessions(10);
  marks.forEach(([date, status, note = ''], i) => Object.assign(sessions[i], { date, status, note }));
  return [{ id: 'business_law', name: 'Business Law', shortName: '', total: 10, order: 0, sessions }];
}
const H = (to) => ({ to });

test('Manual Present on a date the PDF says Absent: PDF wins, note kept, change listed', () => {
  const subjects = lawWith([['2026-12-10', 'present', 'front row']]);
  const rows = resolve([row(1, 'Business Law', '2026-12-10', '09:10', 'A')], subjects);
  const plan = planImport(subjects, rows, H('2026-12-10'));
  const s = plan.subjects[0].sessions[0];
  assert.equal(s.status, 'absent');
  assert.equal(s.note, 'front row');
  assert.equal(s.collegeKey, '2026-12-10 09:10');
  assert.deepEqual(plan.plans[0].changes, [{ date: '2026-12-10', start: '09:10', from: 'present', to: 'absent' }]);
});

test('Manual mark after the report\'s last date is kept untouched', () => {
  const subjects = lawWith([['2026-12-30', 'present', '']]);
  const rows = resolve([row(1, 'Business Law', '2026-12-10', '09:10', 'P')], subjects);
  const plan = planImport(subjects, rows, H('2026-12-22'));
  const later = plan.subjects[0].sessions.find((s) => s.date === '2026-12-30');
  assert.equal(later.status, 'present');
  assert.equal(plan.plans[0].unmatched.length, 0);
  // Sessions are ordered by date: the 10 Dec lecture comes first.
  assert.equal(plan.subjects[0].sessions[0].date, '2026-12-10');
  assert.equal(plan.subjects[0].sessions[1].date, '2026-12-30');
});

test('Unmatched marks inside the window: Keep by default, Clear when chosen', () => {
  const subjects = lawWith([['2026-12-11', 'absent', '']]);
  const rows = resolve([row(1, 'Business Law', '2026-12-10', '09:10', 'P')], subjects);
  const keep = planImport(subjects, rows, H('2026-12-22'));
  assert.equal(keep.plans[0].unmatched.length, 1);
  assert.ok(keep.subjects[0].sessions.some((s) => s.date === '2026-12-11' && s.status === 'absent'));
  const clear = planImport(subjects, rows, H('2026-12-22'), { 'business_law#1': 'clear' });
  assert.ok(!clear.subjects[0].sessions.some((s) => s.date === '2026-12-11'));
});

test('Later-week report after a full import: only those days merge', () => {
  const subjects = lawWith([]);
  const week1 = resolve([row(1, 'Business Law', '2026-12-09', '09:10', 'P'), row(2, 'Business Law', '2026-12-10', '09:10', 'A')], subjects);
  const first = planImport(subjects, week1, H('2026-12-10')).subjects;
  const week2 = resolve([row(1, 'Business Law', '2026-12-16', '09:10', 'P')], first);
  const second = planImport(first, week2, H('2026-12-17'));
  const s = second.subjects[0].sessions;
  assert.deepEqual(s.slice(0, 3).map((x) => [x.date, x.status]), [['2026-12-09', 'present'], ['2026-12-10', 'absent'], ['2026-12-16', 'present']]);
  assert.equal(second.plans[0].unmatched.length, 0);
  assert.equal(second.plans[0].changes.length, 0);
});

test('Two lectures on one day match manual marks in time order', () => {
  const subjects = lawWith([['2026-12-10', 'present', 'first'], ['2026-12-10', 'present', 'second']]);
  const rows = resolve([row(1, 'Business Law', '2026-12-10', '13:30', 'A'), row(2, 'Business Law', '2026-12-10', '09:10', 'P')], subjects);
  const plan = planImport(subjects, rows, H('2026-12-10'));
  const [a, b] = plan.subjects[0].sessions;
  assert.deepEqual([a.note, a.status, a.collegeKey], ['first', 'present', '2026-12-10 09:10']);
  assert.deepEqual([b.note, b.status, b.collegeKey], ['second', 'absent', '2026-12-10 13:30']);
});

test('NU answers: Didn\'t happen uses no session; E and L kept as not marked with a note', () => {
  const subjects = lawWith([]);
  const rows = resolve([
    row(1, 'Business Law', '2026-12-09', '09:10', 'NU'),
    row(2, 'Business Law', '2026-12-10', '09:10', 'E'),
    row(3, 'Business Law', '2026-12-11', '09:10', 'L'),
  ], subjects, { '2026-12-0909:10': 'none' });
  const plan = planImport(subjects, rows, H('2026-12-11'));
  const s = plan.subjects[0].sessions;
  assert.equal(s.filter((x) => x.collegeKey).length, 2);
  assert.deepEqual([s[0].status, s[0].note], ['not_marked', EXEMPTION_NOTE]);
  assert.deepEqual([s[1].status, s[1].note], ['not_marked', LATE_NOTE]);
  assert.equal(plan.subjects[0].total, 10);
});

test('NU answered Present, later the college says Absent: college wins', () => {
  const subjects = lawWith([]);
  const first = planImport(subjects, resolve([row(1, 'Business Law', '2026-12-09', '09:10', 'NU')], subjects, { '2026-12-0909:10': 'present' }), H('2026-12-09'));
  assert.equal(first.subjects[0].sessions[0].status, 'present');
  const later = planImport(first.subjects, resolve([row(1, 'Business Law', '2026-12-09', '09:10', 'A')], first.subjects), H('2026-12-09'));
  assert.equal(later.subjects[0].sessions[0].status, 'absent');
  assert.equal(later.plans[0].changes.length, 1);
});

test('More rows than sessions: overflow is reported and the total grows', () => {
  const subjects = [{ id: 'business_law', name: 'Business Law', shortName: '', total: 1, order: 0, sessions: makeSessions(1) }];
  const rows = resolve([row(1, 'Business Law', '2026-12-09', '09:10', 'P'), row(2, 'Business Law', '2026-12-10', '09:10', 'P')], subjects);
  const plan = planImport(subjects, rows, H('2026-12-10'));
  assert.equal(plan.overflow, 1);
  assert.equal(plan.subjects[0].total, 2);
});

test('Subjects not in the report are untouched', () => {
  const subjects = freshSubjects();
  subjects[0].sessions[0] = { ...subjects[0].sessions[0], status: 'present', date: '2026-12-10' };
  const rows = resolve([row(1, 'Business Law', '2026-12-10', '09:10', 'P')], subjects);
  const plan = planImport(subjects, rows, H('2026-12-22'));
  assert.equal(plan.subjects[0], subjects[0]);
});

test('Migration 1 -> 2 adds collegeKey and lectureType and keeps every mark', () => {
  const old = { schemaVersion: 1, profile: {}, subjects: [{ sessions: [{ number: 1, status: 'present', date: '2026-12-10', note: 'x', updatedAt: '' }] }] };
  const out = migrate(structuredClone(old));
  assert.equal(out.schemaVersion, 2);
  assert.deepEqual(out.subjects[0].sessions[0], { number: 1, status: 'present', date: '2026-12-10', note: 'x', updatedAt: '', collegeKey: '', lectureType: '' });
});
