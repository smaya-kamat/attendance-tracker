// settings.js - profile, subjects, backup, restore, import and reset.

import { esc, toast, confirmDialog, alertDialog, pickTextFile, dateTime } from './ui.js';
import {
  displayName, makeSessions, resizeSessions, highestMarked, validateSubjects,
  parseBackup, parseOldTracker,
} from './data.js';
import { countSessions, MIN_PERCENT } from './calc.js';
import { saveProfile, replaceAll, resetAll } from './db.js';
import { profileFieldsHtml, readProfile, showErrors } from './setup.js';
import { createSubjectEditor } from './subject-editor.js';

// A small table showing what a backup or old file contains, used before confirming.
function previewHtml(profile, subjects, firstLine) {
  return `
    <p>${firstLine}</p>
    <p><strong>${esc(profile.name || '(no name)')}</strong>${profile.rollNo ? ` · Roll No ${esc(profile.rollNo)}` : ''}</p>
    <div class="table-wrap"><table class="preview-table">
      <thead><tr><th>Subject</th><th>Lectures</th><th>Present</th><th>Absent</th></tr></thead>
      <tbody>${subjects.map((s) => {
        const c = countSessions(s.sessions);
        return `<tr><td>${esc(displayName(s))}</td><td>${c.total}</td><td>${c.present}</td><td>${c.absent}</td></tr>`;
      }).join('')}</tbody>
    </table></div>
    <p class="warn-text">This will <strong>replace</strong> all subjects and attendance currently in this app.
      Tip: back up first if you are not sure.</p>`;
}

export function renderSettings(container, ctx) {
  const { profile, subjects, meta } = ctx.state;

  container.innerHTML = `
    <header class="top-row">
      <a class="btn btn-secondary btn-sm" href="#/home">&larr; Back</a>
    </header>
    <h1 class="subject-title">Settings</h1>

    <section class="card">
      <h2 class="section-title">Your details</h2>
      <div class="error-box profile-errors" hidden></div>
      <div class="profile-form">${profileFieldsHtml(profile)}</div>
      <button type="button" class="btn btn-primary btn-block save-profile">Save details</button>
    </section>

    <section class="card">
      <h2 class="section-title">Subjects</h2>
      <div class="error-box subject-errors" hidden></div>
      <div class="subject-editor"></div>
      <p class="rule-line">Minimum attendance: ${MIN_PERCENT}% (college rule)</p>
      <button type="button" class="btn btn-primary btn-block save-subjects">Save subjects</button>
    </section>

    <section class="card">
      <h2 class="section-title">Your data</h2>
      <p class="muted small">Last backup: ${meta.lastBackup ? esc(dateTime(meta.lastBackup)) : 'never'}</p>
      <div class="stack">
        <button type="button" class="btn btn-secondary btn-block backup">Back up data</button>
        <button type="button" class="btn btn-secondary btn-block restore">Restore from backup</button>
        <button type="button" class="btn btn-secondary btn-block import-old">Import from old laptop tracker</button>
      </div>
    </section>

    <section class="card danger-zone">
      <h2 class="section-title">Reset</h2>
      <p class="muted small">Deletes all your details and attendance from this device.</p>
      <button type="button" class="btn btn-danger btn-block reset">Reset all data</button>
    </section>`;

  // ---- Profile ----
  container.querySelector('.save-profile').addEventListener('click', async () => {
    const next = readProfile(container.querySelector('.profile-form'));
    const errorBox = container.querySelector('.profile-errors');
    showErrors(errorBox, next.name ? [] : ['Please enter your name.']);
    if (!next.name) return;
    await saveProfile(next);
    ctx.state.profile = next;
    toast('Details saved');
  });

  // ---- Subjects ----
  const editor = createSubjectEditor(container.querySelector('.subject-editor'), subjects.map((s) => ({
    ...s, highest: highestMarked(s.sessions), marked: countSessions(s.sessions).marked,
  })));

  container.querySelector('.save-subjects').addEventListener('click', async () => {
    const rows = editor.getRows();
    const errors = validateSubjects(rows); // also blocks a count below the highest marked session
    showErrors(container.querySelector('.subject-errors'), errors);
    if (errors.length) return;

    const next = rows.map((r, i) => {
      const total = Number(r.total);
      const old = subjects.find((s) => s.id === r.id);
      return {
        id: r.id, name: r.name, shortName: r.shortName, total, order: i,
        // Existing subjects keep their sessions. New subjects start all "not marked".
        sessions: old ? resizeSessions(old.sessions, total) : makeSessions(total),
      };
    });
    await replaceAll(ctx.state.profile, next);
    await ctx.reload();
    toast('Subjects saved');
    ctx.rerender();
  });

  // ---- Backup, restore, import ----
  container.querySelector('.backup').addEventListener('click', async () => {
    await ctx.backupNow();
    ctx.rerender();
  });

  container.querySelector('.restore').addEventListener('click', async () => {
    const text = await pickTextFile();
    if (text === null) return;
    let data;
    try {
      data = parseBackup(text);
    } catch (err) {
      await alertDialog('Cannot restore', `<p>${esc(err.message)}</p>`);
      return;
    }
    const made = data.exportedAt ? `Backup made on ${esc(dateTime(data.exportedAt))}.` : 'Backup file.';
    const ok = await confirmDialog({
      title: 'Restore this backup?', body: previewHtml(data.profile, data.subjects, made), confirmText: 'Restore',
    });
    if (!ok) return;
    await replaceAll(data.profile, data.subjects);
    await ctx.reload();
    toast('Backup restored');
    ctx.go('#/home');
  });

  container.querySelector('.import-old').addEventListener('click', async () => {
    const text = await pickTextFile();
    if (text === null) return;
    let data;
    try {
      data = parseOldTracker(text);
    } catch (err) {
      await alertDialog('Cannot import', `<p>${esc(err.message)}</p>`);
      return;
    }
    const ok = await confirmDialog({
      title: 'Import from old tracker?',
      body: previewHtml(data.profile, data.subjects,
        'Present and absent are copied across. Cancelled lectures become not marked.'),
      confirmText: 'Import',
    });
    if (!ok) return;
    await replaceAll(data.profile, data.subjects);
    await ctx.reload();
    toast('Imported');
    ctx.go('#/home');
  });

  // ---- Reset ----
  container.querySelector('.reset').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Reset all data?',
      body: '<p>This deletes your details and <strong>all attendance</strong> from this device. It cannot be undone.</p>',
      confirmText: 'Delete everything', danger: true, requireText: 'RESET',
    });
    if (!ok) return;
    await resetAll();
    await ctx.reload();
    ctx.go('#/setup');
  });
}
