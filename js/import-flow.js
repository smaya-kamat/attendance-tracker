// import-flow.js - the "Import college attendance PDF" screens:
//   1. Match courses (only for course names the app does not know yet)
//   2. Not updated (NU) lectures: Present / Absent / Didn't happen
//   3. Preview of every change, then "Apply import"
// Nothing is saved until "Apply import". A snapshot is saved first so it can be undone.

import { esc, shortDate, toast, alertDialog, confirmDialog, pickPdfFile } from './ui.js';
import { displayName } from './data.js';
import { formatPercent, colourFor } from './calc.js';
import { courseKey, matchCourse, identityDifferences } from './college-parse.js';
import { planImport, resolveStatus, nuKey } from './college-merge.js';
import { readCollegePdf } from './pdf-read.js';
import { applyImport } from './db.js';

// "13:30" -> "1:30 PM"
function time12(t) {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const STATUS_WORD = { present: 'Present', absent: 'Absent', not_marked: 'Not marked' };

// Read a PDF (asking for the file if none is given) and check it. Returns the parsed report or null.
export async function readAndCheckPdf(buffer = null) {
  if (!buffer) buffer = await pickPdfFile();
  if (!buffer) return null;
  toast('Reading PDF...');
  let parsed;
  try {
    parsed = await readCollegePdf(buffer);
    document.getElementById('toast').classList.remove('show'); // reading finished
  } catch (err) {
    await alertDialog('Could not read this PDF', `<p>${esc(err.message)}</p><p>Nothing was changed.</p>`);
    return null;
  }
  if (!parsed.looksLikeReport) {
    await alertDialog("This doesn't look like the NMIMS attendance report",
      '<p>Please choose the attendance report PDF downloaded from the college portal. Nothing was changed.</p>');
    return null;
  }
  if (parsed.problems.length) {
    await alertDialog('Some rows could not be read', `
      <ul>${parsed.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      <p>To keep your data correct, nothing was imported. Try downloading the report again.</p>`);
    return null;
  }
  return parsed;
}

// Start the import. parsed: an already-read report (from Setup), or null to ask for the file.
export async function startCollegeImport(ctx, parsed = null) {
  parsed = parsed || await readAndCheckPdf();
  if (!parsed) return;
  if (parsed.rows.length === 0) {
    await alertDialog('No lectures found in this report', '<p>Nothing was changed.</p>');
    return;
  }

  // Is this report for the same student as the profile?
  const profile = ctx.state.profile;
  const h = parsed.header;
  if (identityDifferences(h, profile).length) {
    const ok = await confirmDialog({
      title: 'Different student?',
      body: `<p>This report belongs to <strong>${esc(h.name)}, ${esc(h.number)}</strong>
        ${h.rollNo ? `(Roll No. ${esc(h.rollNo)})` : ''}.</p>
        <p>Your profile is <strong>${esc(profile.name)}, ${esc(profile.sapId || 'no SAP ID')}</strong>
        ${profile.rollNo ? `(Roll No. ${esc(profile.rollNo)})` : ''}.</p>`,
      confirmText: 'Continue anyway',
    });
    if (!ok) return;
  }

  const flow = { parsed, courseChoices: {}, nuNew: {}, decisions: {}, raiseOk: false, step: 'courses' };
  flow.unknown = unknownCourses(ctx, flow);
  if (!flow.unknown.length) flow.step = pendingNu(ctx, flow).length ? 'nu' : 'preview';
  ctx.importFlow = { render: () => renderStep(ctx, flow) };
  ctx.go('#/import');
}

// ---------- Working out matches and answers ----------

function subjectIdFor(ctx, flow, course) {
  const key = courseKey(course);
  if (flow.courseChoices[key]) return flow.courseChoices[key];
  return matchCourse(course, ctx.state.subjects, ctx.state.meta.courseMatches);
}

function unknownCourses(ctx, flow) {
  const names = [...new Set(flow.parsed.rows.map((r) => r.course))];
  return names.filter((c) => subjectIdFor(ctx, flow, c) === null);
}

function savedNu(ctx, flow, row) {
  const key = nuKey(row);
  return flow.nuNew[key] || ctx.state.meta.nuAnswers[key] || '';
}

// NU rows that still need an answer (skipped courses are not asked about).
function pendingNu(ctx, flow) {
  return flow.parsed.rows.filter((r) => r.code === 'NU' && subjectIdFor(ctx, flow, r.course) !== 'skip'
    && !ctx.state.meta.nuAnswers[nuKey(r)]);
}

// Every row with its subject and final status. Skipped courses are left out.
function resolvedRows(ctx, flow) {
  return flow.parsed.rows
    .map((r) => ({ ...r, subjectId: subjectIdFor(ctx, flow, r.course) }))
    .filter((r) => r.subjectId && r.subjectId !== 'skip')
    .map((r) => ({ ...r, resolved: resolveStatus(r.code, savedNu(ctx, flow, r)) }));
}

function cancel(ctx) {
  ctx.importFlow = null;
  ctx.go('#/home');
}

// ---------- Screens ----------

function renderStep(ctx, flow) {
  const main = document.getElementById('app');
  if (flow.step === 'courses') renderCourses(main, ctx, flow);
  else if (flow.step === 'nu') renderNu(main, ctx, flow);
  else renderPreview(main, ctx, flow);
}

function topBar(title, intro) {
  return `
    <header class="top-row"><button type="button" class="btn btn-secondary btn-sm cancel-import">Cancel</button></header>
    <h1 class="subject-title">${title}</h1>
    <p class="muted">${intro}</p>`;
}

function renderCourses(main, ctx, flow) {
  const subjectOptions = ctx.state.subjects.map((s) => `<option value="${esc(s.id)}">${esc(displayName(s))}</option>`).join('');
  main.innerHTML = `
    ${topBar('Match courses', 'These course names in the report are new to the app. Pick the subject each one belongs to. Your choice is remembered for next time and can be changed in Settings.')}
    <div class="error-box" hidden></div>
    ${flow.unknown.map((c, i) => `
      <div class="card">
        <div class="subject-name">${esc(c)}</div>
        <div class="muted small">${flow.parsed.rows.filter((r) => r.course === c).length} lectures in this report</div>
        <select class="input course-pick" data-i="${i}" aria-label="Subject for ${esc(c)}">
          <option value="">Choose a subject...</option>${subjectOptions}
          <option value="skip">Skip this course</option>
        </select>
      </div>`).join('')}
    <button type="button" class="btn btn-primary btn-block btn-lg next">Continue</button>`;
  main.querySelector('.cancel-import').addEventListener('click', () => cancel(ctx));
  main.querySelector('.next').addEventListener('click', () => {
    const picks = [...main.querySelectorAll('.course-pick')];
    if (picks.some((p) => !p.value)) {
      const box = main.querySelector('.error-box');
      box.hidden = false;
      box.textContent = 'Please choose a subject (or Skip) for every course.';
      return;
    }
    picks.forEach((p) => { flow.courseChoices[courseKey(flow.unknown[Number(p.dataset.i)])] = p.value; });
    flow.step = pendingNu(ctx, flow).length ? 'nu' : 'preview';
    renderStep(ctx, flow);
    window.scrollTo(0, 0);
  });
}

function renderNu(main, ctx, flow) {
  const rows = pendingNu(ctx, flow);
  const subjectName = (r) => {
    const sub = ctx.state.subjects.find((s) => s.id === subjectIdFor(ctx, flow, r.course));
    return sub ? displayName(sub) : r.course;
  };
  const choices = [['present', 'Present'], ['absent', 'Absent'], ['none', "Didn't happen"]];
  main.innerHTML = `
    ${topBar('Not updated yet', 'The college has not updated these lectures yet (NU). What happened? Your answer is remembered. When the college updates a lecture, its record replaces your answer.')}
    ${rows.map((r) => `
      <div class="card nu-row" data-key="${esc(nuKey(r))}">
        <div class="subject-name">${esc(subjectName(r))}</div>
        <div class="muted small">${esc(shortDate(r.date, true))} · ${esc(time12(r.start))}</div>
        <div class="segmented">
          ${choices.map(([v, label]) => `<button type="button" class="seg seg-${v}${flow.nuNew[nuKey(r)] === v ? ' selected' : ''}"
            data-v="${v}" aria-pressed="${flow.nuNew[nuKey(r)] === v}">${label}</button>`).join('')}
        </div>
      </div>`).join('')}
    <button type="button" class="btn btn-primary btn-block btn-lg next">Continue</button>`;
  const next = main.querySelector('.next');
  const update = () => { next.disabled = rows.some((r) => !flow.nuNew[nuKey(r)]); };
  update();
  main.querySelectorAll('.nu-row').forEach((card) => {
    card.querySelectorAll('.seg').forEach((btn) => btn.addEventListener('click', () => {
      flow.nuNew[card.dataset.key] = btn.dataset.v;
      card.querySelectorAll('.seg').forEach((b) => {
        b.classList.toggle('selected', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      });
      update();
    }));
  });
  main.querySelector('.cancel-import').addEventListener('click', () => cancel(ctx));
  next.addEventListener('click', () => { flow.step = 'preview'; renderStep(ctx, flow); window.scrollTo(0, 0); });
}

function renderPreview(main, ctx, flow) {
  const rows = resolvedRows(ctx, flow);
  const plan = planImport(ctx.state.subjects, rows, flow.parsed.header, flow.decisions);
  const h = flow.parsed.header;
  const allDates = flow.parsed.rows.map((r) => r.date).sort();
  const skipped = [...new Set(flow.parsed.rows.filter((r) => subjectIdFor(ctx, flow, r.course) === 'skip').map((r) => r.course))];
  const unmatched = plan.plans.flatMap((p) => p.unmatched.map((u) => ({ ...u, name: displayName(p.subject) })));
  const pct = (st) => `<span class="pct-${colourFor(st.present, st.marked)}">${formatPercent(st.percent)}</span>`;

  main.innerHTML = `
    ${topBar('Check before importing', 'Nothing has been saved yet. The college record wins where it differs from your marks.')}
    <section class="card">
      <div class="subject-name">${esc(h.name || 'Unknown student')}</div>
      <div class="muted small">Student number ${esc(h.number || '-')} · Roll No. ${esc(h.rollNo || '-')}</div>
      ${h.session ? `<div class="muted small">${esc(h.session)}</div>` : ''}
      <div class="small preview-dates">Lectures from <strong>${esc(shortDate(allDates[0], true))}</strong>
        to <strong>${esc(shortDate(allDates[allDates.length - 1], true))}</strong> (${flow.parsed.rows.length} rows)</div>
    </section>

    ${plan.plans.map((p) => {
      const nu = p.rows.filter((r) => r.code === 'NU').length;
      const ex = p.rows.filter((r) => r.code === 'E').length;
      const late = p.rows.filter((r) => r.code === 'L').length;
      const nothing = !p.added.length && !p.changes.length && !p.removed.length;
      return `
        <section class="card preview-subject">
          <div class="subject-card-top">
            <span class="subject-name">${esc(displayName(p.subject))}</span>
            <span class="small">${pct(p.before)} &rarr; ${pct(p.after)}</span>
          </div>
          <ul class="change-list">
            ${p.added.length ? `<li>${p.added.length} new session${p.added.length === 1 ? '' : 's'} added</li>` : ''}
            ${p.changes.map((c) => `<li class="changed">${esc(shortDate(c.date, true))}, ${esc(time12(c.start))}:
              ${STATUS_WORD[c.from]} &rarr; <strong>${STATUS_WORD[c.to]}</strong></li>`).join('')}
            ${p.removed.map((c) => `<li class="changed">${esc(shortDate(c.date, true))}: ${STATUS_WORD[c.from]} &rarr; <strong>removed (didn't happen)</strong></li>`).join('')}
            ${nu ? `<li>${nu} not-updated (NU) lecture${nu === 1 ? '' : 's'} answered by you</li>` : ''}
            ${ex ? `<li>${ex} exemption${ex === 1 ? '' : 's'} (kept as not marked)</li>` : ''}
            ${late ? `<li>${late} late admission${late === 1 ? '' : 's'} (kept as not marked)</li>` : ''}
            ${nothing ? '<li class="muted">Already up to date</li>' : ''}
            ${p.overflow ? `<li class="status-bad">Needs ${p.overflow} more session${p.overflow === 1 ? '' : 's'} than its total of ${p.before.total}</li>` : ''}
          </ul>
        </section>`;
    }).join('')}

    ${skipped.length ? `<section class="card"><div class="subject-name">Skipped courses</div>
      <ul class="change-list">${skipped.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></section>` : ''}

    ${plan.overflow ? `
      <section class="card warn-card">
        <label class="check-line"><input type="checkbox" class="raise-ok" ${flow.raiseOk ? 'checked' : ''}>
          <span>Raise the lecture totals to fit these sessions</span></label>
      </section>` : ''}

    ${unmatched.length ? `
      <section class="card">
        <div class="subject-name">Your marks with no college record</div>
        <p class="muted small">You marked these yourself on dates this report covers, but the college has no lecture for them.</p>
        ${unmatched.map((u) => `
          <div class="unmatched-row" data-id="${esc(u.id)}">
            <span>${esc(u.name)} · ${esc(shortDate(u.date, true))} · ${STATUS_WORD[u.status]}</span>
            <div class="segmented">
              <button type="button" class="seg${u.decision === 'keep' ? ' selected' : ''}" data-v="keep">Keep</button>
              <button type="button" class="seg${u.decision === 'clear' ? ' selected' : ''}" data-v="clear">Clear</button>
            </div>
          </div>`).join('')}
      </section>` : ''}

    <div class="modal-actions">
      <button type="button" class="btn btn-secondary cancel-bottom">Cancel</button>
      <button type="button" class="btn btn-primary apply" ${plan.overflow && !flow.raiseOk ? 'disabled' : ''}>Apply import</button>
    </div>`;

  main.querySelector('.cancel-import').addEventListener('click', () => cancel(ctx));
  main.querySelector('.cancel-bottom').addEventListener('click', () => cancel(ctx));
  const raise = main.querySelector('.raise-ok');
  if (raise) raise.addEventListener('change', () => { flow.raiseOk = raise.checked; renderPreview(main, ctx, flow); });
  main.querySelectorAll('.unmatched-row .seg').forEach((btn) => btn.addEventListener('click', () => {
    flow.decisions[btn.closest('.unmatched-row').dataset.id] = btn.dataset.v;
    const y = window.scrollY;
    renderPreview(main, ctx, flow);
    window.scrollTo(0, y);
  }));
  main.querySelector('.apply').addEventListener('click', (e) => apply(ctx, flow, plan, rows, e.currentTarget));
}

async function apply(ctx, flow, plan, rows, button) {
  button.disabled = true;
  const { meta } = ctx.state;
  try {
    await applyImport({
      // Everything as it is now, so "Undo last import" can bring it back.
      snapshot: {
        takenAt: new Date().toISOString(),
        profile: ctx.state.profile,
        subjects: ctx.state.subjects,
        courseMatches: meta.courseMatches,
        nuAnswers: meta.nuAnswers,
      },
      subjectList: plan.subjects,
      courseMatches: { ...meta.courseMatches, ...flow.courseChoices },
      nuAnswers: { ...meta.nuAnswers, ...flow.nuNew },
    });
  } catch (err) {
    button.disabled = false;
    await alertDialog('Import failed', `<p>${esc(err.message)}</p><p>Nothing was changed.</p>`);
    return;
  }
  await ctx.reload();
  ctx.importFlow = null;
  const present = rows.filter((r) => r.code === 'P').length;
  const absent = rows.filter((r) => r.code === 'A').length;
  const asked = Object.keys(flow.nuNew).length;
  ctx.go('#/home');
  alertDialog('Import done', `<p>Updated ${plan.plans.length} subject${plan.plans.length === 1 ? '' : 's'}:
    ${present} present, ${absent} absent, ${asked} asked.</p>
    <p class="muted small">Changed your mind? Settings &rarr; Undo last import.</p>`);
}
