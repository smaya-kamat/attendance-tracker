// home.js - the home screen: greeting, overall card, one card per subject, Plan to miss.

import { esc } from './ui.js';
import { displayName } from './data.js';
import { subjectStats, overallStats, colourFor, statusLine, formatPercent } from './calc.js';
import { startCollegeImport } from './import-flow.js';

const GEAR_ICON = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></g></svg>`;

const DAY_MS = 24 * 60 * 60 * 1000;

// Text for the backup reminder, or '' when no reminder is needed.
function backupReminder(meta) {
  const since = meta.lastBackup || meta.createdAt;
  if (!since) return '';
  const days = Math.floor((Date.now() - new Date(since).getTime()) / DAY_MS);
  if (days < 7) return '';
  return meta.lastBackup
    ? `Your last backup was ${days} days ago.`
    : 'You have not backed up your attendance yet.';
}

export function renderHome(container, ctx) {
  const { profile, subjects, meta } = ctx.state;
  const firstName = (profile.name || '').trim().split(/\s+/)[0];
  const overall = overallStats(subjects);
  const reminder = backupReminder(meta);

  container.innerHTML = `
    <header class="top-row">
      <h1 class="greeting">Hi ${esc(firstName)}</h1>
      <div class="top-actions">
        <button type="button" class="btn btn-secondary btn-sm export-all">Export all</button>
        <a class="icon-btn" href="#/settings" aria-label="Settings">${GEAR_ICON}</a>
      </div>
    </header>

    ${reminder ? `
      <div class="reminder">
        <span>${esc(reminder)} Back up so you never lose it.</span>
        <button type="button" class="btn btn-sm btn-primary backup-now">Back up now</button>
      </div>` : ''}

    <section class="card overall colour-${colourFor(overall.present, overall.marked)}">
      <div class="overall-label">Overall attendance</div>
      <div class="big-percent">${formatPercent(overall.percent)}</div>
      <div class="muted">Across ${subjects.length} subject${subjects.length === 1 ? '' : 's'}</div>
    </section>
    <button type="button" class="link-btn pdf-update">Update from college PDF</button>

    <div class="subject-list">
      ${subjects.map((sub) => {
        const st = subjectStats(sub.sessions);
        const colour = colourFor(st.present, st.marked);
        const status = statusLine(st);
        return `
          <a class="card subject-card colour-${colour}" href="#/subject/${encodeURIComponent(sub.id)}">
            <div class="subject-card-top">
              <span class="subject-name">${esc(displayName(sub))}</span>
              <span class="card-percent">${formatPercent(st.percent)}</span>
            </div>
            <div class="bar" role="img" aria-label="${formatPercent(st.percent)} attendance">
              <div class="bar-fill" style="width:${st.percent ?? 0}%"></div>
            </div>
            <div class="status-line ${status.kind === 'bad' ? 'status-bad' : ''}">${esc(status.text)}</div>
          </a>`;
      }).join('')}
    </div>

    <a class="btn btn-secondary btn-block btn-lg" href="#/plan">Plan to miss</a>`;

  container.querySelector('.export-all').addEventListener('click', () => ctx.exportAll());
  container.querySelector('.pdf-update').addEventListener('click', () => startCollegeImport(ctx));
  const backupBtn = container.querySelector('.backup-now');
  if (backupBtn) backupBtn.addEventListener('click', () => ctx.backupNow());
}
