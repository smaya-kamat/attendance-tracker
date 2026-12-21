// subject.js - one subject: summary line, legend, grid of sessions, and the session popup.

import { esc, shortDate, todayIso, openModal, toast, alertDialog } from './ui.js';
import { displayName } from './data.js';
import { subjectStats, statusLine, formatPercent } from './calc.js';
import { saveSubject } from './db.js';

export function renderSubject(container, ctx, subjectId) {
  const sub = ctx.state.subjects.find((s) => s.id === subjectId);
  if (!sub) { ctx.go('#/home'); return; }

  const st = subjectStats(sub.sessions);
  const status = statusLine(st);
  // "Can miss 9 more" -> "can miss 9 more" so it reads well inside the sentence.
  const statusText = status.text.charAt(0).toLowerCase() + status.text.slice(1);

  container.innerHTML = `
    <header class="top-row">
      <a class="btn btn-secondary btn-sm" href="#/home">&larr; Back</a>
      <button type="button" class="btn btn-secondary btn-sm export-one">Export</button>
    </header>
    <h1 class="subject-title">${esc(displayName(sub))}</h1>
    <p class="summary-line">
      ${formatPercent(st.percent)} · ${st.present} of ${st.marked} marked ·
      <span class="${status.kind === 'bad' ? 'status-bad' : ''}">${esc(statusText)}</span>
    </p>
    <div class="legend">
      <span><i class="dot dot-present"></i>Present</span>
      <span><i class="dot dot-absent"></i>Absent</span>
      <span><i class="dot dot-none"></i>Not marked</span>
    </div>
    <div class="grid">
      ${sub.sessions.map((s) => `
        <button type="button" class="cell" data-n="${s.number}"
          aria-label="Session ${s.number}, ${s.status.replace('_', ' ')}${s.date ? ', ' + shortDate(s.date, true) : ''}">
          <span class="square sq-${s.status}">${s.number}</span>
          <span class="cell-date">${s.date ? esc(shortDate(s.date)) : '&nbsp;'}</span>
        </button>`).join('')}
    </div>`;

  container.querySelector('.export-one').addEventListener('click', () => ctx.exportSubject(sub));
  container.querySelectorAll('.cell').forEach((cell) => {
    cell.addEventListener('click', () => openSessionPopup(ctx, sub, Number(cell.dataset.n)));
  });
}

// The popup for marking one session. Nothing is saved until the user taps Save.
function openSessionPopup(ctx, sub, number) {
  const session = sub.sessions[number - 1];
  let choice = session.status; // what the user has picked so far (not saved yet)

  const { card, close } = openModal(`
    <div class="popup-head">
      <div>
        <h2 class="modal-title">Session ${number}</h2>
        <div class="muted">${esc(displayName(sub))}</div>
      </div>
      <button type="button" class="icon-btn close-x" aria-label="Close">&times;</button>
    </div>
    <div class="choice-row">
      <button type="button" class="choice choice-present" data-choice="present">Present</button>
      <button type="button" class="choice choice-absent" data-choice="absent">Absent</button>
    </div>
    <button type="button" class="btn btn-secondary btn-block choice-clear" data-choice="not_marked">Clear (not marked)</button>
    <label class="field">
      <span>Date</span>
      <input type="date" class="input session-date" value="${esc(session.date || todayIso())}">
    </label>
    <label class="field">
      <span>Notes (optional)</span>
      <textarea class="input session-note" rows="3" placeholder="e.g. Guest lecture">${esc(session.note)}</textarea>
    </label>
    <div class="modal-actions">
      <button type="button" class="btn btn-secondary cancel">Cancel</button>
      <button type="button" class="btn btn-primary save">Save</button>
    </div>`, { large: true });

  // Highlight the current choice.
  function showChoice() {
    card.querySelectorAll('[data-choice]').forEach((btn) => {
      const on = btn.dataset.choice === choice;
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  showChoice();
  card.querySelectorAll('[data-choice]').forEach((btn) => {
    btn.addEventListener('click', () => { choice = btn.dataset.choice; showChoice(); });
  });
  card.querySelector('.close-x').addEventListener('click', close);
  card.querySelector('.cancel').addEventListener('click', close);

  card.querySelector('.save').addEventListener('click', async () => {
    const note = card.querySelector('.session-note').value.trim();
    // A session that is not marked keeps no date, so the grid only shows dates of real lectures.
    const date = choice === 'not_marked' ? '' : card.querySelector('.session-date').value;
    const changed = choice !== session.status || date !== session.date || note !== session.note;
    if (!changed) { close(); return; }

    const updated = {
      ...sub,
      sessions: sub.sessions.map((s) => (s.number === number
        ? { number, status: choice, date, note, updatedAt: new Date().toISOString() }
        : s)),
    };
    try {
      await saveSubject(updated); // written to IndexedDB before anything on screen changes
    } catch (err) {
      await alertDialog('Could not save', `<p>${esc(err.message)}</p><p>Nothing was changed.</p>`);
      return;
    }
    ctx.replaceSubject(updated);
    close();
    toast('Saved');
    ctx.rerender();
  });
}
