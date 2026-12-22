// data.js - the shape of the saved data, and safe ways to change it.
// Nothing here touches the database; db.js does the saving.
//
// Saved data looks like this:
// {
//   schemaVersion: 2,
//   profile:  { name, sapId, rollNo, division, semester, school },
//   subjects: [ { id, name, shortName, total, order,
//                 sessions: [ { number, status, date, note, updatedAt,
//                               collegeKey, lectureType } ] } ]
// }
// status is always one of: 'not_marked', 'present', 'absent'.
// collegeKey: "YYYY-MM-DD HH:MM" of the college report row that filled this session ('' if none).
// lectureType: 'T1', 'W1' ... from the college report ('' if none). Not shown yet.

// Raise this number ONLY when the data shape changes, and add a step to MIGRATIONS.
export const SCHEMA_VERSION = 2;

export const STATUSES = ['not_marked', 'present', 'absent'];

export const DEFAULT_PROFILE = {
  name: '',
  sapId: '',
  rollNo: '',
  division: 'FYBBA Division J',
  semester: 'Semester II',
  school: 'NMIMS ASMSOC',
};

// shortName is used on screen. If the user renames a subject, the short name is dropped.
export const DEFAULT_SUBJECTS = [
  { id: 'cost_accounting', name: 'Cost Accounting', shortName: '', total: 60 },
  { id: 'managerial_economics', name: 'Managerial Economics', shortName: '', total: 45 },
  { id: 'business_statistics', name: 'Business Statistics with Spreadsheets', shortName: 'Business Statistics', total: 75 },
  { id: 'business_law', name: 'Business Law', shortName: '', total: 45 },
  { id: 'ob_hrm', name: 'Organization Behaviour and Human Resource Management', shortName: 'OB and HRM', total: 60 },
  { id: 'ai_prompt_engineering', name: 'AI and Prompt Engineering', shortName: '', total: 30 },
  { id: 'management_wisdom', name: 'Management Wisdom from Ancient India', shortName: 'Management Wisdom', total: 15 },
];

// The name to show on screen.
export function displayName(subject) {
  return subject.shortName || subject.name;
}

// A new, unique subject id.
export function newId() {
  return 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// One empty session. Every session starts as not marked.
export function emptySession(number) {
  return { number, status: 'not_marked', date: '', note: '', updatedAt: '', collegeKey: '', lectureType: '' };
}

// Sessions 1 to N, all not marked.
export function makeSessions(total) {
  const list = [];
  for (let n = 1; n <= total; n++) list.push(emptySession(n));
  return list;
}

// Highest session number that is present or absent (0 if none).
export function highestMarked(sessions) {
  let high = 0;
  for (const s of sessions) if (s.status !== 'not_marked' && s.number > high) high = s.number;
  return high;
}

// Change the number of sessions. Adds empty ones at the end, or removes
// unmarked ones from the end. Throws if a marked session would be removed.
export function resizeSessions(sessions, newTotal) {
  if (newTotal < highestMarked(sessions)) throw new Error('Cannot remove marked sessions');
  const kept = sessions.slice(0, newTotal);
  for (let n = kept.length + 1; n <= newTotal; n++) kept.push(emptySession(n));
  return kept;
}

// Check the subject list from the setup or settings screen.
// rows: [{ name, total (text from the input), highest (highest marked session, optional) }]
// Returns a list of error messages (empty list = all good).
export function validateSubjects(rows) {
  const errors = [];
  if (rows.length === 0) errors.push('Add at least one subject.');
  const seen = new Set();
  rows.forEach((row, i) => {
    const label = row.name.trim() || `Subject ${i + 1}`;
    if (!row.name.trim()) errors.push(`Subject ${i + 1} needs a name.`);
    const text = String(row.total).trim();
    if (!/^\d+$/.test(text) || Number(text) < 1) {
      errors.push(`${label}: lecture count must be a whole number of 1 or more.`);
    } else if (row.highest && Number(text) < row.highest) {
      errors.push(`${label}: session ${row.highest} is already marked, so the count cannot be lower than ${row.highest}.`);
    }
    const key = row.name.trim().toLowerCase();
    if (key) {
      if (seen.has(key)) errors.push(`"${row.name.trim()}" is listed twice. Subject names must be different.`);
      seen.add(key);
    }
  });
  return errors;
}

// ---------- Keeping old data working after updates ----------

// Each step upgrades data from version N to N + 1. Steps must only ADD or
// reshape fields. They must never delete attendance.
// Example for a future version 2:
//   1: (data) => { data.subjects.forEach(s => { s.colour = ''; }); return data; },
const MIGRATIONS = {
  // Version 1 -> 2: sessions get collegeKey and lectureType (empty). Nothing else changes.
  1: (data) => {
    for (const sub of data.subjects || []) {
      for (const s of sub.sessions || []) {
        if (typeof s.collegeKey !== 'string') s.collegeKey = '';
        if (typeof s.lectureType !== 'string') s.lectureType = '';
      }
    }
    return data;
  },
};

// Upgrade saved data to the current SCHEMA_VERSION, one step at a time.
export function migrate(data) {
  let version = Number(data.schemaVersion) || 1;
  if (version > SCHEMA_VERSION) {
    throw new Error('This data was made by a newer version of the app. Please update the app first.');
  }
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) throw new Error(`No migration from version ${version}`);
    data = step(data);
    version++;
  }
  data.schemaVersion = SCHEMA_VERSION;
  return data;
}

// Clean up one subject read from a file: fill missing fields, number sessions
// 1 to N, and turn any unknown status into 'not_marked' (never into present).
export function normalizeSubject(raw, order) {
  const sessionsIn = Array.isArray(raw.sessions) ? raw.sessions : [];
  const byNumber = new Map();
  for (const s of sessionsIn) {
    const n = Number(s.number);
    if (Number.isInteger(n) && n >= 1) byNumber.set(n, s);
  }
  const maxNumber = byNumber.size ? Math.max(...byNumber.keys()) : 0;
  const total = Math.max(Number(raw.total) || 0, sessionsIn.length, maxNumber);
  const sessions = [];
  for (let n = 1; n <= total; n++) {
    const s = byNumber.get(n) || {};
    sessions.push({
      number: n,
      status: STATUSES.includes(s.status) ? s.status : 'not_marked',
      date: typeof s.date === 'string' ? s.date : '',
      note: typeof s.note === 'string' ? s.note : '',
      updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : '',
      collegeKey: typeof s.collegeKey === 'string' ? s.collegeKey : '',
      lectureType: typeof s.lectureType === 'string' ? s.lectureType : '',
    });
  }
  return {
    id: String(raw.id || newId()),
    name: String(raw.name || '').trim(),
    shortName: String(raw.shortName || '').trim(),
    total,
    order,
    sessions,
  };
}

function normalizeProfile(p) {
  const out = { ...DEFAULT_PROFILE };
  for (const key of Object.keys(DEFAULT_PROFILE)) {
    if (p && typeof p[key] === 'string') out[key] = p[key];
  }
  return out;
}

// ---------- Backup files ----------

export const BACKUP_APP_ID = 'attendance-tracker-pwa';

// Make the backup object that is saved as a .json file.
// courseMatches and nuAnswers are the choices remembered for college PDF imports.
export function makeBackup(profile, subjects, courseMatches = {}, nuAnswers = {}) {
  return {
    app: BACKUP_APP_ID,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    profile,
    subjects,
    courseMatches,
    nuAnswers,
  };
}

// A plain object of text values (used for courseMatches and nuAnswers).
function textMap(value) {
  const out = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) if (typeof v === 'string') out[k] = v;
  }
  return out;
}

// Read a backup file's text. Returns { profile, subjects, exportedAt } or throws a clear error.
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not a valid backup (it is not JSON).');
  }
  if (!data || data.app !== BACKUP_APP_ID || !Array.isArray(data.subjects)) {
    throw new Error('This file is not a backup from this app.');
  }
  data = migrate(data);
  const subjects = data.subjects.map((s, i) => normalizeSubject(s, i));
  if (subjects.some((s) => !s.name)) throw new Error('A subject in this backup has no name.');
  return {
    profile: normalizeProfile(data.profile), subjects, exportedAt: data.exportedAt || '',
    courseMatches: textMap(data.courseMatches), nuAnswers: textMap(data.nuAnswers),
  };
}

// ---------- Import from the old Flask tracker (data/attendance.json) ----------

// Old file: { version, student: { name, sap_id, roll_no, division, semester, school },
//             subjects: [ { id, name, short_name, sessions: [ { number, status, date, note, extra } ] } ] }
// present -> present, absent -> absent, anything else (cancelled, not_marked) -> not marked.
export function parseOldTracker(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!data || !Array.isArray(data.subjects) || !data.student) {
    throw new Error('This does not look like the old tracker\'s attendance.json.');
  }
  const st = data.student;
  const profile = normalizeProfile({
    name: st.name, sapId: st.sap_id, rollNo: st.roll_no,
    division: st.division, semester: st.semester, school: st.school,
  });
  const subjects = data.subjects.map((old, i) => {
    const name = String(old.name || '').trim();
    const short = String(old.short_name || '').trim();
    const sessions = (old.sessions || []).map((s) => ({
      number: s.number,
      status: s.status === 'present' || s.status === 'absent' ? s.status : 'not_marked',
      date: s.date || '',
      note: s.note || '',
      updatedAt: '',
      collegeKey: '',
      lectureType: '',
    }));
    return normalizeSubject({ id: old.id, name, shortName: short !== name ? short : '', sessions }, i);
  });
  if (subjects.length === 0 || subjects.some((s) => !s.name)) {
    throw new Error('The old file has a subject with no name, or no subjects.');
  }
  return { profile, subjects };
}
