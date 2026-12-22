// college-merge.js - works out what a college report changes, WITHOUT saving anything.
// The import screen shows the result as a preview; it is only saved after "Apply import".
//
// Rules (the college record wins, because it is what officially counts):
//  - Each college row is identified by date + start time, stored on the session as collegeKey.
//  - Same key already on a session -> update that session in place (no duplicates).
//  - Otherwise, a marked session on the same date without a key -> the college status wins, the note is kept.
//  - Otherwise -> the row uses a free (unmarked, undated) session.
//  - Marks inside the report's dates that match no row are listed for Keep or Clear.
//  - Sessions dated outside the report's dates are never touched.

import { courseKey } from './college-parse.js';
import { emptySession } from './data.js';
import { subjectStats } from './calc.js';

export const EXEMPTION_NOTE = 'Exemption (college record)';
export const LATE_NOTE = 'Late admission (college record)';
const COLLEGE_NOTES = [EXEMPTION_NOTE, LATE_NOTE];

// Key used to remember the user's answer for an NU row (course + date + start).
export function nuKey(row) {
  return `${courseKey(row.course)}|${row.date}|${row.start}`;
}

// The key stored on a session for one college row.
export function collegeKeyFor(row) {
  return `${row.date} ${row.start}`;
}

// Turn a college code into what the session should become.
// nuAnswer: 'present', 'absent' or 'none' (didn't happen) for NU rows.
// Returns { status, collegeNote } or null when no session should be used.
export function resolveStatus(code, nuAnswer) {
  if (code === 'P') return { status: 'present', collegeNote: '' };
  if (code === 'A') return { status: 'absent', collegeNote: '' };
  if (code === 'E') return { status: 'not_marked', collegeNote: EXEMPTION_NOTE };
  if (code === 'L') return { status: 'not_marked', collegeNote: LATE_NOTE };
  if (code === 'NU') {
    if (nuAnswer === 'present' || nuAnswer === 'absent') return { status: nuAnswer, collegeNote: '' };
    return null; // "Didn't happen" (or not answered): no session is used
  }
  return null;
}

// Keep the user's own note. A college note is only used when there is no user note.
function mergeNote(oldNote, collegeNote) {
  const userNote = COLLEGE_NOTES.includes(oldNote) ? '' : oldNote;
  return userNote || collegeNote;
}

// A session that is free to be used for a new row.
function isFree(s) {
  return s.status === 'not_marked' && !s.date && !s.collegeKey;
}

// Time of day for sorting: college sessions have one, manual ones sort after them on the same day.
function timeOf(s) {
  return s.collegeKey ? s.collegeKey.slice(11) : '99:99';
}

// Plan the import for one subject.
// rows: this subject's college rows (already resolved: each has .resolved = {status, collegeNote} or null).
// window: { from, to } the dates the report covers.
// decisions: { "<subjectId>#<sessionNumber>": 'keep' | 'clear' } for unmatched marks.
export function planSubject(subject, rows, window, decisions = {}) {
  const sessions = subject.sessions.map((s) => ({ ...s, oldNumber: s.number }));
  const used = new Set(); // sessions already matched to a row in this import
  const changes = []; // { date, start, from, to }
  const added = [];   // { date, start, status }
  const removed = []; // keyed sessions whose row now "didn't happen"
  let overflow = 0;

  const sortedRows = [...rows].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  for (const row of sortedRows) {
    const key = collegeKeyFor(row);
    let target = sessions.find((s) => s.collegeKey === key);

    if (!row.resolved) {
      // "Didn't happen": if an earlier import used a session for it, free that session.
      if (target) {
        removed.push({ date: row.date, start: row.start, from: target.status });
        Object.assign(target, { status: 'not_marked', date: '', collegeKey: '', lectureType: '', updatedAt: new Date().toISOString() });
        used.add(target);
      }
      continue;
    }

    if (!target) {
      // Same date, marked by the user, not yet linked to a college row. Lowest session number first.
      target = sessions
        .filter((s) => !used.has(s) && !s.collegeKey && s.date === row.date && s.status !== 'not_marked')
        .sort((a, b) => a.oldNumber - b.oldNumber)[0];
    }

    const { status, collegeNote } = row.resolved;
    if (target) {
      if (target.status !== status) changes.push({ date: row.date, start: row.start, from: target.status, to: status });
      const note = mergeNote(target.note, collegeNote);
      const changed = target.status !== status || target.collegeKey !== key || target.note !== note;
      Object.assign(target, {
        status, date: row.date, note, collegeKey: key, lectureType: row.lectureType,
        updatedAt: changed ? new Date().toISOString() : target.updatedAt,
      });
    } else {
      // A new session: use a free one, or add one past the total (needs the user's OK).
      target = sessions.find((s) => !used.has(s) && isFree(s));
      if (!target) {
        target = { ...emptySession(0), oldNumber: Infinity };
        sessions.push(target);
        overflow++;
      }
      Object.assign(target, {
        status, date: row.date, note: mergeNote(target.note, collegeNote), collegeKey: key,
        lectureType: row.lectureType, updatedAt: new Date().toISOString(),
      });
      added.push({ date: row.date, start: row.start, status });
    }
    used.add(target);
  }

  // Marks inside the report's dates that no college row matched.
  const unmatched = [];
  for (const s of sessions) {
    if (used.has(s) || s.status === 'not_marked' || !s.date) continue;
    if (s.date < window.from || s.date > window.to) continue; // outside: never touched
    const id = `${subject.id}#${s.oldNumber}`;
    const decision = decisions[id] || 'keep';
    unmatched.push({ id, number: s.oldNumber, date: s.date, status: s.status, decision });
    if (decision === 'clear') {
      Object.assign(s, { status: 'not_marked', date: '', collegeKey: '', updatedAt: new Date().toISOString() });
    }
  }

  // Number again: dated sessions by date and time, then undated marked ones, then free ones.
  const dated = sessions.filter((s) => s.date)
    .sort((a, b) => a.date.localeCompare(b.date) || timeOf(a).localeCompare(timeOf(b)) || a.oldNumber - b.oldNumber);
  const undatedMarked = sessions.filter((s) => !s.date && s.status !== 'not_marked').sort((a, b) => a.oldNumber - b.oldNumber);
  const rest = sessions.filter((s) => !s.date && s.status === 'not_marked').sort((a, b) => a.oldNumber - b.oldNumber);
  const finalSessions = [...dated, ...undatedMarked, ...rest].map((s, i) => {
    const { oldNumber, ...clean } = s;
    return { ...clean, number: i + 1 };
  });

  return {
    subject: { ...subject, total: finalSessions.length, sessions: finalSessions },
    changes, added, removed, unmatched, overflow,
    before: subjectStats(subject.sessions),
    after: subjectStats(finalSessions),
  };
}

// Plan the whole import.
// rows: all college rows with .subjectId ('skip' or an id) and .resolved set.
// Returns { subjects (new list), plans (per subject with rows), window, overflow }.
export function planImport(subjects, rows, header, decisions = {}) {
  const dates = rows.map((r) => r.date).sort();
  const window = { from: dates[0] || '', to: [header.to || '', dates[dates.length - 1] || ''].sort().pop() };
  const plans = [];
  const next = subjects.map((sub) => {
    const mine = rows.filter((r) => r.subjectId === sub.id);
    // Subjects that are not in this report at all are left exactly as they are.
    if (mine.length === 0) return sub;
    const plan = planSubject(sub, mine, window, decisions);
    plan.rows = mine;
    plans.push(plan);
    return plan.subject;
  });
  return { subjects: next, plans, window, overflow: plans.reduce((n, p) => n + p.overflow, 0) };
}
