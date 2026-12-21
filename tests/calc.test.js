// Tests for every formula. Run with:  node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countSessions, percent, maxAbsences, canMiss, isBelow80, classesToRecover,
  subjectStats, overallStats, colourFor, statusLine, projectFinal, formatPercent,
} from '../js/calc.js';
import {
  makeSessions, resizeSessions, validateSubjects, migrate, parseBackup, makeBackup,
  parseOldTracker, SCHEMA_VERSION, DEFAULT_SUBJECTS,
} from '../js/data.js';

// Build a session list: p present, a absent, the rest not marked.
function sessions(total, p, a) {
  return makeSessions(total).map((s, i) => ({
    ...s, status: i < p ? 'present' : i < p + a ? 'absent' : 'not_marked',
  }));
}

test('Worked example 1: Cost Accounting 60 sessions, 20 present, 3 absent', () => {
  const st = subjectStats(sessions(60, 20, 3));
  assert.equal(st.marked, 23);
  assert.equal(st.notMarked, 37);
  assert.equal(st.percent, 86.96);
  assert.equal(st.maxAbsences, 12);
  assert.equal(st.canMiss, 9);
  assert.deepEqual(statusLine(st), { kind: 'ok', text: 'Can miss 9 more' });
  assert.equal(colourFor(st.present, st.marked), 'green');
  const plan = projectFinal(60, 20, 37, 5);
  assert.equal(plan.percent, 86.67);
  assert.equal(plan.ok, true);
});

test('Worked example 2: Business Law 45 sessions, 10 present, 4 absent', () => {
  const st = subjectStats(sessions(45, 10, 4));
  assert.equal(st.percent, 71.43);
  assert.equal(st.below80, true);
  assert.equal(st.toRecover, 6);
  assert.equal(percent(10 + 6, 14 + 6), 80); // 16 / 20 = 80%
  assert.equal(isBelow80(16, 20), false);
  assert.equal(isBelow80(15, 19), true); // one fewer is still below
  assert.deepEqual(statusLine(st), { kind: 'bad', text: 'Below 80% - attend next 6 to recover' });
  assert.equal(colourFor(10, 14), 'red');
});

test('Marked and current %', () => {
  assert.deepEqual(countSessions(sessions(10, 3, 2)), { total: 10, present: 3, absent: 2, marked: 5, notMarked: 5 });
  assert.equal(percent(0, 0), null);
  assert.equal(formatPercent(null), '-');
  assert.equal(percent(11, 12), 91.67);
  assert.equal(percent(2, 3), 66.67);
  assert.equal(formatPercent(92), '92%');
  assert.equal(formatPercent(86.96), '86.96%');
});

test('Max absences and can miss', () => {
  assert.equal(maxAbsences(60), 12);
  assert.equal(maxAbsences(45), 9);
  assert.equal(maxAbsences(75), 15);
  assert.equal(maxAbsences(15), 3);
  assert.equal(maxAbsences(17), 3); // floor
  assert.equal(canMiss(45, 4), 5);
  assert.equal(canMiss(15, 4), -1);
});

test('Classes needed to recover', () => {
  assert.equal(classesToRecover(10, 14), 6);
  assert.equal(classesToRecover(0, 1), 4);
  assert.equal(classesToRecover(8, 10), 0); // exactly 80%
  assert.equal(classesToRecover(20, 23), 0);
});

test('Status line when 80% can no longer be reached', () => {
  const st = subjectStats(sessions(15, 1, 4)); // max absences 3, absent 4
  assert.equal(st.canMiss, -1);
  assert.deepEqual(statusLine(st), { kind: 'bad', text: "Can't reach 80% this term" });
});

test('Status line with nothing marked', () => {
  const st = subjectStats(sessions(30, 0, 0));
  assert.equal(st.percent, null);
  assert.equal(colourFor(0, 0), 'grey');
  assert.deepEqual(statusLine(st), { kind: 'ok', text: 'Can miss 6 more' });
});

test('Colours: green 85+, amber 80 to 85, red below 80', () => {
  assert.equal(colourFor(17, 20), 'green'); // 85%
  assert.equal(colourFor(84, 100), 'amber');
  assert.equal(colourFor(4, 5), 'amber'); // 80%
  assert.equal(colourFor(79, 100), 'red');
});

test('Overall % across subjects', () => {
  const o = overallStats([{ sessions: sessions(60, 20, 3) }, { sessions: sessions(45, 10, 4) }]);
  assert.equal(o.present, 30);
  assert.equal(o.marked, 37);
  assert.equal(o.percent, 81.08);
  assert.equal(overallStats([{ sessions: sessions(5, 0, 0) }]).percent, null);
});

test('Plan to miss projection', () => {
  assert.deepEqual(projectFinal(60, 20, 37, 0), { planned: 0, percent: 95, ok: true });
  assert.equal(projectFinal(45, 10, 31, 6).percent, 77.78); // (10+31-6)/45
  assert.equal(projectFinal(45, 10, 31, 6).ok, false);
  assert.equal(projectFinal(45, 10, 31, 99).planned, 31); // cannot miss more than remain
  assert.equal(projectFinal(45, 10, 31, '').planned, 0);
});

test('New subjects start with every session not marked', () => {
  const list = makeSessions(75);
  assert.equal(list.length, 75);
  assert.ok(list.every((s, i) => s.status === 'not_marked' && s.number === i + 1));
  const total = DEFAULT_SUBJECTS.reduce((sum, s) => sum + s.total, 0);
  assert.equal(total, 330);
});

test('Changing a lecture count keeps marks and blocks removing marked sessions', () => {
  const list = sessions(10, 3, 2); // sessions 1-5 marked
  assert.equal(resizeSessions(list, 12).length, 12);
  assert.equal(resizeSessions(list, 12)[11].status, 'not_marked');
  assert.equal(resizeSessions(list, 5).length, 5);
  assert.throws(() => resizeSessions(list, 4));
});

test('Subject validation', () => {
  assert.deepEqual(validateSubjects([{ name: 'A', total: '10' }]), []);
  assert.equal(validateSubjects([{ name: '', total: '10' }]).length, 1);
  assert.equal(validateSubjects([{ name: 'A', total: '0' }]).length, 1);
  assert.equal(validateSubjects([{ name: 'A', total: '2.5' }]).length, 1);
  assert.equal(validateSubjects([{ name: 'A', total: '10' }, { name: ' a ', total: '5' }]).length, 1);
  assert.equal(validateSubjects([{ name: 'A', total: '4', highest: 5 }]).length, 1);
  assert.equal(validateSubjects([]).length, 1);
});

test('Migration keeps data and refuses newer versions', () => {
  const data = { schemaVersion: SCHEMA_VERSION, profile: { name: 'X' }, subjects: [{ sessions: sessions(3, 1, 1) }] };
  const out = migrate(structuredClone(data));
  assert.deepEqual(out.subjects, data.subjects);
  assert.equal(migrate({ subjects: [] }).schemaVersion, SCHEMA_VERSION); // missing version = 1
  assert.throws(() => migrate({ schemaVersion: SCHEMA_VERSION + 1, subjects: [] }));
});

test('Backup round trip keeps every session', () => {
  const subjects = [{ id: 'a', name: 'Cost Accounting', shortName: '', total: 60, order: 0, sessions: sessions(60, 20, 3) }];
  const text = JSON.stringify(makeBackup({ name: 'Smaya' }, subjects));
  const back = parseBackup(text);
  assert.equal(back.profile.name, 'Smaya');
  assert.deepEqual(back.subjects, subjects);
  assert.throws(() => parseBackup('not json'));
  assert.throws(() => parseBackup('{"hello":1}'));
});

test('Import from old Flask tracker', () => {
  const old = {
    version: 1,
    student: { name: 'Smaya', sap_id: '1', roll_no: '52', division: 'D', semester: 'S', school: 'X' },
    subjects: [{
      id: 'ob_hrm', name: 'Organization Behaviour', short_name: 'OB and HRM',
      sessions: [
        { number: 1, status: 'present', date: '2026-12-10', note: '' },
        { number: 2, status: 'absent', date: '2026-12-11', note: 'ill' },
        { number: 3, status: 'cancelled', date: '2026-12-12', note: '' },
        { number: 4, status: 'not_marked', date: '', note: '' },
      ],
    }],
  };
  const { profile, subjects } = parseOldTracker(JSON.stringify(old));
  assert.equal(profile.sapId, '1');
  assert.equal(profile.rollNo, '52');
  assert.equal(subjects[0].shortName, 'OB and HRM');
  assert.equal(subjects[0].total, 4);
  assert.deepEqual(subjects[0].sessions.map((s) => s.status), ['present', 'absent', 'not_marked', 'not_marked']);
  assert.equal(subjects[0].sessions[1].note, 'ill');
});
