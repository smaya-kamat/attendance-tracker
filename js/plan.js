// plan.js - "Plan to miss": what-if numbers only. This screen never saves anything.

import { esc } from './ui.js';
import { displayName } from './data.js';
import { subjectStats, projectFinal, formatPercent, MIN_PERCENT } from './calc.js';

export function renderPlan(container, ctx) {
  const subjects = ctx.state.subjects;

  container.innerHTML = `
    <header class="top-row">
      <a class="btn btn-secondary btn-sm" href="#/home">&larr; Back</a>
    </header>
    <h1 class="subject-title">Plan to miss</h1>
    <p class="muted">Enter how many more classes you plan to miss. This assumes you attend
      every other remaining class. Nothing here changes your saved attendance.</p>
    <div class="plan-list">
      ${subjects.map((sub, i) => {
        const st = subjectStats(sub.sessions);
        return `
          <div class="card plan-row" data-i="${i}">
            <div class="plan-info">
              <div class="subject-name">${esc(displayName(sub))}</div>
              <div class="muted small">${st.present} present · ${st.notMarked} left of ${st.total}</div>
            </div>
            <label class="plan-input">
              <span class="small">Classes I plan to miss</span>
              <input type="number" class="input input-count" min="0" max="${st.notMarked}" step="1"
                inputmode="numeric" value="0" aria-label="Classes I plan to miss in ${esc(displayName(sub))}">
            </label>
            <div class="plan-result"></div>
          </div>`;
      }).join('')}
    </div>`;

  container.querySelectorAll('.plan-row').forEach((row) => {
    const sub = subjects[Number(row.dataset.i)];
    const st = subjectStats(sub.sessions);
    const input = row.querySelector('input');
    const result = row.querySelector('.plan-result');
    function update() {
      const p = projectFinal(st.total, st.present, st.notMarked, input.value);
      const capped = Number(input.value) > st.notMarked
        ? `<div class="small muted">Only ${st.notMarked} classes are left, so ${st.notMarked} is used.</div>` : '';
      result.className = `plan-result ${p.ok ? 'good' : 'bad'}`;
      result.innerHTML = `Projected final: <strong>${formatPercent(p.percent)}</strong>
        <span>${p.ok ? `${MIN_PERCENT}% or above` : `below ${MIN_PERCENT}%`}</span>${capped}`;
    }
    input.addEventListener('input', update);
    update();
  });
}
