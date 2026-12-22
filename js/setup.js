// setup.js - the first-run screen: profile details and subject list.
// Also exports the profile form, which Settings reuses.

import { esc } from './ui.js';
import { DEFAULT_PROFILE, DEFAULT_SUBJECTS, makeSessions, validateSubjects } from './data.js';
import { MIN_PERCENT } from './calc.js';
import { replaceAll, askPersistentStorage } from './db.js';
import { createSubjectEditor } from './subject-editor.js';
import { readAndCheckPdf } from './import-flow.js';

const PROFILE_FIELDS = [
  { key: 'name', label: 'Name', required: true, autocomplete: 'name' },
  { key: 'sapId', label: 'SAP ID', inputmode: 'numeric' },
  { key: 'rollNo', label: 'Roll No' },
  { key: 'division', label: 'Division' },
  { key: 'semester', label: 'Semester' },
  { key: 'school', label: 'School' },
];

// HTML for the profile input boxes.
export function profileFieldsHtml(profile) {
  return PROFILE_FIELDS.map((f) => `
    <label class="field">
      <span>${f.label}${f.required ? ' <em class="req">(required)</em>' : ''}</span>
      <input type="text" class="input" name="${f.key}" value="${esc(profile[f.key])}"
        ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : 'autocomplete="off"'}
        ${f.inputmode ? `inputmode="${f.inputmode}"` : ''}>
    </label>`).join('');
}

// Read the profile boxes back into an object.
export function readProfile(container) {
  const profile = {};
  for (const f of PROFILE_FIELDS) profile[f.key] = container.querySelector(`[name="${f.key}"]`).value.trim();
  return profile;
}

// Show a list of problems at the top of a form.
export function showErrors(box, errors) {
  box.innerHTML = errors.length
    ? `<strong>Please fix:</strong><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : '';
  box.hidden = errors.length === 0;
  if (errors.length) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

export function renderSetup(container, ctx) {
  container.innerHTML = `
    <header class="page-head"><h1>Welcome</h1></header>
    <p class="muted">Set up your attendance tracker. Your data stays only on this device.</p>
    <div class="error-box" hidden></div>
    <section class="card">
      <h2 class="section-title">Your details</h2>
      <button type="button" class="btn btn-secondary btn-block fill-pdf">Fill from college PDF (optional)</button>
      <p class="muted small fill-pdf-note" hidden></p>
      ${profileFieldsHtml(DEFAULT_PROFILE)}
    </section>
    <section class="card">
      <h2 class="section-title">Subjects</h2>
      <p class="muted small">Change a name or lecture count, delete a subject, or add one.</p>
      <div class="subject-editor"></div>
      <p class="rule-line">Minimum attendance: ${MIN_PERCENT}% (college rule)</p>
    </section>
    <button type="button" class="btn btn-primary btn-block btn-lg save-setup">Start tracking</button>`;

  const editor = createSubjectEditor(container.querySelector('.subject-editor'), DEFAULT_SUBJECTS);
  const errorBox = container.querySelector('.error-box');

  // Optional: read the college PDF to fill in name, SAP ID and roll no.
  // The report is kept so the welcome screen can import it without asking for the file again.
  container.querySelector('.fill-pdf').addEventListener('click', async () => {
    const parsed = await readAndCheckPdf();
    if (!parsed) return;
    const h = parsed.header;
    const fill = (key, value) => { if (value) container.querySelector(`[name="${key}"]`).value = value; };
    // The report writes names in capitals: "SMAYA KAMAT" -> "Smaya Kamat".
    fill('name', h.name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()));
    fill('sapId', h.number);
    fill('rollNo', h.rollNo);
    ctx.pendingPdf = parsed;
    const note = container.querySelector('.fill-pdf-note');
    note.hidden = false;
    note.textContent = `Filled from the PDF. Its ${parsed.rows.length} lectures can be imported on the next screen.`;
  });

  container.querySelector('.save-setup').addEventListener('click', async () => {
    const profile = readProfile(container);
    const rows = editor.getRows();
    const errors = [];
    if (!profile.name) errors.push('Please enter your name.');
    errors.push(...validateSubjects(rows));
    showErrors(errorBox, errors);
    if (errors.length) return;

    // Every session starts as "not marked".
    const subjects = rows.map((r, i) => {
      const total = Number(r.total);
      return { id: r.id, name: r.name, shortName: r.shortName, total, order: i, sessions: makeSessions(total) };
    });
    await replaceAll(profile, subjects, { welcomeDone: false });
    await askPersistentStorage();
    await ctx.reload();
    ctx.go('#/welcome');
  });
}
