// db.js - saving and loading with IndexedDB (the browser's built-in database).
//
// Two "stores" (like tables):
//   meta     - small values by key:
//              'profile', 'schemaVersion', 'lastBackup', 'createdAt', 'preMigrationSnapshot',
//              'courseMatches'     { college course name: subject id or 'skip' }
//              'nuAnswers'         { course|date|start: 'present' | 'absent' | 'none' }
//              'preImportSnapshot' everything as it was just before the last college PDF import
//              'welcomeDone'       false right after setup, true once the welcome choice is made
//   subjects - one record per subject, including all its sessions
//
// App updates never touch this database. Only the user's own actions change it.

import { SCHEMA_VERSION, migrate } from './data.js';

const DB_NAME = 'attendanceTracker';
// The database layout version. This is NOT the data schemaVersion.
// Only raise it to add new stores, and never delete a store in onupgradeneeded.
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        if (!db.objectStoreNames.contains('subjects')) db.createObjectStore('subjects', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

// Run some work inside one transaction. Resolves only when the data is safely written.
// If anything fails, the whole transaction is cancelled and nothing changes.
async function withStores(mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['meta', 'subjects'], mode);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Save was cancelled'));
    result = work(tx.objectStore('meta'), tx.objectStore('subjects'));
  });
}

// Turn an IndexedDB request into a promise.
function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

// Read everything. Returns { profile, subjects, meta } (profile is null before setup).
async function readAll() {
  const db = await openDb();
  const tx = db.transaction(['meta', 'subjects'], 'readonly');
  const meta = tx.objectStore('meta');
  const keys = ['profile', 'schemaVersion', 'lastBackup', 'createdAt', 'courseMatches', 'nuAnswers', 'preImportSnapshot', 'welcomeDone'];
  const values = await Promise.all([...keys.map((k) => req(meta.get(k))), req(tx.objectStore('subjects').getAll())]);
  const v = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
  const subjects = values[keys.length];
  subjects.sort((a, b) => a.order - b.order);
  return {
    profile: v.profile || null,
    subjects,
    meta: {
      schemaVersion: v.schemaVersion || 1,
      lastBackup: v.lastBackup || '',
      createdAt: v.createdAt || '',
      courseMatches: v.courseMatches || {},
      nuAnswers: v.nuAnswers || {},
      // Only the date is kept in memory; the snapshot itself is read when undoing.
      lastImportAt: v.preImportSnapshot ? v.preImportSnapshot.takenAt : '',
      // Users from before the welcome screen existed have no value here: they never see it.
      welcomeDone: v.welcomeDone !== false,
    },
  };
}

// Load the data, upgrading it first if it was saved by an older version of the app.
// Before upgrading, a copy of the old data is kept in 'preMigrationSnapshot'.
export async function loadAll() {
  const state = await readAll();
  if (state.profile && state.meta.schemaVersion < SCHEMA_VERSION) {
    const snapshot = structuredClone({ schemaVersion: state.meta.schemaVersion, profile: state.profile, subjects: state.subjects });
    const upgraded = migrate(structuredClone(snapshot));
    await withStores('readwrite', (meta, subjects) => {
      meta.put(snapshot, 'preMigrationSnapshot');
      meta.put(upgraded.profile, 'profile');
      meta.put(SCHEMA_VERSION, 'schemaVersion');
      subjects.clear();
      upgraded.subjects.forEach((s) => subjects.put(s));
    });
    return readAll();
  }
  return state;
}

// Save one subject (used after marking a session).
export function saveSubject(subject) {
  return withStores('readwrite', (meta, subjects) => { subjects.put(subject); });
}

export function saveProfile(profile) {
  return withStores('readwrite', (meta) => { meta.put(profile, 'profile'); });
}

export function saveLastBackup(isoDate) {
  return withStores('readwrite', (meta) => { meta.put(isoDate, 'lastBackup'); });
}

export function setWelcomeDone(done) {
  return withStores('readwrite', (meta) => { meta.put(done, 'welcomeDone'); });
}

export function saveCourseMatches(matches) {
  return withStores('readwrite', (meta) => { meta.put(matches, 'courseMatches'); });
}

// Replace the profile and the whole subject list in one go (setup, settings, restore, import).
// extra: optional { welcomeDone, courseMatches, nuAnswers } to save in the same step.
// Either everything is saved or nothing is.
export function replaceAll(profile, subjectList, extra = {}) {
  return withStores('readwrite', (meta, subjects) => {
    meta.put(profile, 'profile');
    meta.put(SCHEMA_VERSION, 'schemaVersion');
    const created = meta.get('createdAt');
    created.onsuccess = () => { if (!created.result) meta.put(new Date().toISOString(), 'createdAt'); };
    for (const key of ['welcomeDone', 'courseMatches', 'nuAnswers']) {
      if (extra[key] !== undefined) meta.put(extra[key], key);
    }
    subjects.clear();
    subjectList.forEach((s, i) => subjects.put({ ...s, order: i }));
  });
}

// Save a college PDF import. The snapshot of everything before it is written in the
// SAME transaction, so either both are saved or neither is.
export function applyImport({ snapshot, subjectList, courseMatches, nuAnswers }) {
  return withStores('readwrite', (meta, subjects) => {
    meta.put(snapshot, 'preImportSnapshot');
    meta.put(courseMatches, 'courseMatches');
    meta.put(nuAnswers, 'nuAnswers');
    subjects.clear();
    subjectList.forEach((s, i) => subjects.put({ ...s, order: i }));
  });
}

// Put everything back the way it was before the last college PDF import.
export async function undoLastImport() {
  const db = await openDb();
  const snap = await req(db.transaction('meta').objectStore('meta').get('preImportSnapshot'));
  if (!snap) throw new Error('There is no import to undo.');
  await withStores('readwrite', (meta, subjects) => {
    meta.put(snap.profile, 'profile');
    meta.put(snap.courseMatches || {}, 'courseMatches');
    meta.put(snap.nuAnswers || {}, 'nuAnswers');
    meta.delete('preImportSnapshot');
    subjects.clear();
    snap.subjects.forEach((s, i) => subjects.put({ ...s, order: i }));
  });
}

// Delete everything (only after the user typed RESET).
export function resetAll() {
  return withStores('readwrite', (meta, subjects) => {
    meta.clear();
    subjects.clear();
  });
}

// Ask the browser to keep this data even when the device is low on space.
export async function askPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      const already = await navigator.storage.persisted();
      if (!already) await navigator.storage.persist();
    }
  } catch {
    // Not supported on this browser. Nothing else to do.
  }
}
