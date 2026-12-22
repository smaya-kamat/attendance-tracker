// app.js - starts the app, loads the data, moves between screens,
// and shows "Update available" when a new version has been downloaded.
//
// Screens are chosen by the part of the address after #:
//   #/home, #/subject/<id>, #/plan, #/settings, #/setup, #/welcome, #/import
// This makes the phone's Back button work as expected.

import { loadAll, saveLastBackup, askPersistentStorage } from './db.js';
import { makeBackup } from './data.js';
import { esc, toast, alertDialog, downloadBlob, safeFileName, todayIso } from './ui.js';
import { renderSetup } from './setup.js';
import { renderHome } from './home.js';
import { renderSubject } from './subject.js';
import { renderPlan } from './plan.js';
import { renderSettings } from './settings.js';
import { renderWelcome } from './welcome.js';
import { exportAll, exportSubject } from './export.js';

const main = document.getElementById('app');

// Everything the screens need, passed to each render function.
const ctx = {
  state: { profile: null, subjects: [], meta: {} },

  // A college PDF read on the setup screen, waiting for the welcome screen (or null).
  pendingPdf: null,

  // The college PDF import in progress (or null). It draws its own screens.
  importFlow: null,

  // Re-read everything from the database.
  async reload() { ctx.state = { ...ctx.state, ...(await loadAll()) }; },

  // Go to another screen.
  go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  },

  // Draw the current screen again with the latest numbers.
  rerender() { render({ keepScroll: true }); },

  // Swap in one subject after it was saved.
  replaceSubject(updated) {
    ctx.state.subjects = ctx.state.subjects.map((s) => (s.id === updated.id ? updated : s));
  },

  async exportAll() {
    await runExport(() => exportAll(ctx.state.profile, ctx.state.subjects));
  },

  async exportSubject(sub) {
    await runExport(() => exportSubject(ctx.state.profile, sub));
  },

  // Download a .json file with everything, then remember the date.
  async backupNow() {
    const { meta } = ctx.state;
    const backup = makeBackup(ctx.state.profile, ctx.state.subjects, meta.courseMatches, meta.nuAnswers);
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    downloadBlob(blob, `${safeFileName(ctx.state.profile.name)}_Attendance_Backup_${todayIso()}.json`);
    await saveLastBackup(backup.exportedAt);
    ctx.state.meta.lastBackup = backup.exportedAt;
    toast('Backup downloaded');
    if (location.hash === '#/home' || location.hash === '') render({ keepScroll: true });
  },
};

async function runExport(work) {
  toast('Preparing Excel file...');
  try {
    await work();
    toast('Excel file downloaded');
  } catch (err) {
    await alertDialog('Export failed', `<p>${esc(err.message)}</p>`);
  }
}

// Draw the screen that matches the address.
function render({ keepScroll = false } = {}) {
  const scrollY = window.scrollY;
  const hash = location.hash || '#/home';

  // No profile yet means setup has not been done.
  if (!ctx.state.profile) {
    if (hash !== '#/setup') { location.replace('#/setup'); return; }
    renderSetup(main, ctx);
  } else if (!ctx.state.meta.welcomeDone && hash !== '#/import') {
    // Right after setup: the one-time "How do you want to start?" screen.
    if (hash !== '#/welcome') { location.replace('#/welcome'); return; }
    renderWelcome(main, ctx);
  } else if (hash === '#/import') {
    if (!ctx.importFlow) { location.replace('#/home'); return; }
    ctx.importFlow.render();
  } else if (hash.startsWith('#/subject/')) {
    renderSubject(main, ctx, decodeURIComponent(hash.slice('#/subject/'.length)));
  } else if (hash === '#/plan') {
    renderPlan(main, ctx);
  } else if (hash === '#/settings') {
    renderSettings(main, ctx);
  } else {
    if (hash !== '#/home') { location.replace('#/home'); return; }
    renderHome(main, ctx);
  }
  window.scrollTo(0, keepScroll ? scrollY : 0);
}

window.addEventListener('hashchange', () => render());

// ---------- Offline support and updates ----------

function showUpdateBar(worker) {
  const bar = document.getElementById('update-bar');
  bar.hidden = false;
  bar.onclick = () => {
    bar.textContent = 'Updating...';
    worker.postMessage('SKIP_WAITING'); // the new version takes over, then the page reloads
  };
}

async function setUpServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  let userAskedToUpdate = false;
  document.getElementById('update-bar').addEventListener('click', () => { userAskedToUpdate = true; });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (userAskedToUpdate) location.reload();
  });

  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    // A new version was already downloaded and is waiting.
    if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar(reg.waiting);
    // A new version starts downloading while the app is open.
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateBar(worker);
      });
    });
    // Check for a new version whenever the app is opened again.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  } catch {
    // Offline support is not available (for example, opened as a plain file). The app still works.
  }
}

// ---------- Start ----------

async function start() {
  try {
    await ctx.reload();
  } catch (err) {
    main.innerHTML = `<div class="card"><h1>Could not open your data</h1><p>${esc(err.message)}</p>
      <p>Your data has not been changed. Please update the app or contact the person who shared it.</p></div>`;
    return;
  }
  if (ctx.state.profile) askPersistentStorage();
  render();
  setUpServiceWorker();
}

start();
