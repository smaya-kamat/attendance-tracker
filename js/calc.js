// calc.js - every attendance formula lives here.
// These functions only do maths. They never read or save data,
// so the tests in tests/calc.test.js can check them directly.
//
// To avoid rounding errors, "is it 80% or more?" is checked with whole
// numbers:  present / marked >= 80/100  is the same as  5 x present >= 4 x marked.

// College rule: 80% attendance in every subject. Not editable.
export const MIN_PERCENT = 80;

// Count the sessions of one subject by status.
export function countSessions(sessions) {
  let present = 0;
  let absent = 0;
  for (const s of sessions) {
    if (s.status === 'present') present++;
    else if (s.status === 'absent') absent++;
  }
  const total = sessions.length;
  const marked = present + absent;
  return { total, present, absent, marked, notMarked: total - marked };
}

// present / marked x 100, rounded to 2 decimals. Returns null when nothing is marked.
// present * 10000 / marked gives the percent x 100, so one Math.round gives 2 decimals.
export function percent(present, marked) {
  if (marked === 0) return null;
  return Math.round((present * 10000) / marked) / 100;
}

// The 20% of sessions a student may miss.
export function maxAbsences(total) {
  return Math.floor(total / 5);
}

// How many more classes can be missed. Negative means 80% can no longer be reached.
export function canMiss(total, absent) {
  return maxAbsences(total) - absent;
}

// True when present / marked is below 80%. Nothing marked counts as "not below".
export function isBelow80(present, marked) {
  return 5 * present < 4 * marked;
}

// Classes to attend in a row to get back to 80%.
// After K more presents: (present + K) / (marked + K) >= 0.8  ->  K >= 4 x marked - 5 x present
export function classesToRecover(present, marked) {
  return Math.max(0, 4 * marked - 5 * present);
}

// All the numbers for one subject in one object.
export function subjectStats(sessions) {
  const c = countSessions(sessions);
  return {
    ...c,
    percent: percent(c.present, c.marked),
    maxAbsences: maxAbsences(c.total),
    canMiss: canMiss(c.total, c.absent),
    below80: isBelow80(c.present, c.marked),
    toRecover: classesToRecover(c.present, c.marked),
  };
}

// Overall % = sum of present / sum of marked across all subjects.
export function overallStats(subjects) {
  let present = 0;
  let marked = 0;
  for (const sub of subjects) {
    const c = countSessions(sub.sessions);
    present += c.present;
    marked += c.marked;
  }
  return { present, marked, percent: percent(present, marked), below80: isBelow80(present, marked) };
}

// Colour name for a percentage: green 85+, amber 80 to 85, red below 80, grey when nothing marked.
// Uses whole numbers: p/m >= 85% is 20p >= 17m.
export function colourFor(present, marked) {
  if (marked === 0) return 'grey';
  if (20 * present >= 17 * marked) return 'green';
  if (5 * present >= 4 * marked) return 'amber';
  return 'red';
}

// The status line shown on each subject card.
// kind: 'ok' (normal) or 'bad' (shown in red).
export function statusLine(stats) {
  if (stats.canMiss < 0) {
    return { kind: 'bad', text: "Can't reach 80% this term" };
  }
  if (stats.below80) {
    return { kind: 'bad', text: `Below 80% - attend next ${stats.toRecover} to recover` };
  }
  return { kind: 'ok', text: `Can miss ${stats.canMiss} more` };
}

// Plan to miss: projected final % if the user attends every remaining class
// except the ones they plan to miss.
// (present + not marked - planned misses) / total x 100
export function projectFinal(total, present, notMarked, planned) {
  const miss = Math.min(Math.max(0, Math.floor(Number(planned) || 0)), notMarked);
  const attended = present + notMarked - miss;
  return {
    planned: miss,
    percent: total === 0 ? 0 : Math.round((attended * 10000) / total) / 100,
    ok: 5 * attended >= 4 * total,
  };
}

// Show a percentage without trailing zeros: 92 -> "92%", 86.96 -> "86.96%", null -> "-".
export function formatPercent(p) {
  if (p === null || p === undefined) return '-';
  return `${Number(p.toFixed(2))}%`;
}
