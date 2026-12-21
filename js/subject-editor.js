// subject-editor.js - the editable subject list used by Setup and Settings.
// It only edits a list in memory. The screen that uses it decides when to save.

import { esc, confirmDialog } from './ui.js';
import { newId } from './data.js';

const TRASH_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>`;

// container: element to draw into.
// subjects: [{ id, name, shortName, total, highest (highest marked session), marked (count) }]
export function createSubjectEditor(container, subjects) {
  // Working copy. Each row remembers its original name so we know if it was renamed.
  let rows = subjects.map((s) => ({
    id: s.id, name: s.name, shortName: s.shortName || '', originalName: s.name,
    total: String(s.total), highest: s.highest || 0, marked: s.marked || 0,
  }));

  function draw() {
    container.innerHTML = `
      <div class="subject-rows">
        <div class="subject-row subject-row-head" aria-hidden="true">
          <span>Subject</span><span>Lectures</span><span></span>
        </div>
        ${rows.map((r, i) => `
          <div class="subject-row" data-i="${i}">
            <input type="text" class="input" data-field="name" value="${esc(r.name)}"
              aria-label="Subject ${i + 1} name" placeholder="Subject name">
            <input type="text" class="input input-count" data-field="total" value="${esc(r.total)}"
              inputmode="numeric" pattern="[0-9]*" aria-label="Lectures for subject ${i + 1}">
            <button type="button" class="icon-btn icon-btn-danger" data-del="${i}"
              aria-label="Delete ${esc(r.name || 'subject')}">${TRASH_ICON}</button>
          </div>`).join('')}
      </div>
      <button type="button" class="btn btn-secondary btn-block add-subject">+ Add subject</button>`;

    container.querySelectorAll('input').forEach((input) => {
      input.addEventListener('input', () => {
        const i = Number(input.closest('.subject-row').dataset.i);
        rows[i][input.dataset.field] = input.value;
      });
    });
    container.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const i = Number(btn.dataset.del);
        const r = rows[i];
        if (r.marked > 0) {
          const ok = await confirmDialog({
            title: 'Delete subject?',
            body: `<p><strong>${esc(r.name)}</strong> has ${r.marked} marked session${r.marked === 1 ? '' : 's'}.
              They will be deleted when you save.</p>`,
            confirmText: 'Delete', danger: true,
          });
          if (!ok) return;
        }
        rows.splice(i, 1);
        draw();
      });
    });
    container.querySelector('.add-subject').addEventListener('click', () => {
      rows.push({ id: newId(), name: '', shortName: '', originalName: '', total: '', highest: 0, marked: 0 });
      draw();
      const inputs = container.querySelectorAll('input[data-field="name"]');
      inputs[inputs.length - 1].focus();
    });
  }

  draw();

  return {
    // Rows ready for validateSubjects() and saving.
    getRows() {
      return rows.map((r) => ({
        id: r.id,
        name: r.name.trim(),
        // A renamed subject drops its old short name.
        shortName: r.name.trim() === r.originalName ? r.shortName : '',
        total: r.total,
        highest: r.highest,
      }));
    },
  };
}
