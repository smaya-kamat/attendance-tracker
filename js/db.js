// db.js - saving and loading with IndexedDB (the browser's built-in database).
//
// Two "stores" (like tables):
//   meta     - small values by key: 'profile', 'schemaVersion', 'lastBackup', 'createdAt',
//              'preMigrationSnapshot'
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
  const [profile, schemaVersion, lastBackup, createdAt, subjects] = await Promise.all([
    req(meta.get('profile')),
    req(meta.get('schemaVersion')),
    req(meta.get('lastBackup')),
    req(meta.get('createdAt')),
    req(tx.objectStore('subjects').getAll()),
  ]);
  subjects.sort((a, b) => a.order - b.order);
  return {
    profile: profile || null,
    subjects,
    meta: { schemaVersion: schemaVersion || SCHEMA_VERSION, lastBackup: lastBackup || '', createdAt: createdAt || '' },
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

// Replace the profile and the whole subject list in one go (setup, settings, restore, import).
// Either everything is saved or nothing is.
export function replaceAll(profile, subjectList) {
  return withStores('readwrite', (meta, subjects) => {
    meta.put(profile, 'profile');
    meta.put(SCHEMA_VERSION, 'schemaVersion');
    const created = meta.get('createdAt');
    created.onsuccess = () => { if (!created.result) meta.put(new Date().toISOString(), 'createdAt'); };
    subjects.clear();
    subjectList.forEach((s, i) => subjects.put({ ...s, order: i }));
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
