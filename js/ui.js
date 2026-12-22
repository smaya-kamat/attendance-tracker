// ui.js - small helpers shared by every screen: safe text, popups, messages,
// file download and file picking.

// Make text safe to put inside HTML (so a note like "<b>" shows as text).
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Today's date as YYYY-MM-DD in the phone's own time zone.
export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-12-10" -> "10 Dec". withYear -> "10 Dec 2026".
export function shortDate(iso, withYear = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return '';
  const text = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
  return withYear ? `${text} ${m[1]}` : text;
}

// A full date and time, e.g. "21 Dec 2026, 4:05 pm", from an ISO timestamp.
export function dateTime(isoStamp) {
  const d = new Date(isoStamp);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  const time = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${time}`;
}

// Short message at the bottom of the screen that fades away.
export function toast(message) {
  const box = document.getElementById('toast');
  box.textContent = message;
  box.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('show'), 2500);
}

// Open a centred popup card with a blurred background.
// Returns { card, close }. onClose runs when it is closed in any way.
export function openModal(html, { onClose, large = false } = {}) {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `<div class="modal${large ? ' modal-large' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  root.appendChild(overlay);
  document.body.classList.add('no-scroll');
  const card = overlay.firstElementChild;

  function onKey(e) { if (e.key === 'Escape') close(); }
  function close() {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (!root.children.length) document.body.classList.remove('no-scroll');
    if (onClose) onClose();
  }
  document.addEventListener('keydown', onKey);
  // Tapping the dimmed area outside the card closes it (same as Cancel).
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  const first = card.querySelector('[autofocus]') || card.querySelector('button');
  if (first) first.focus();
  return { card, close };
}

// Ask the user to confirm. Resolves true (confirmed) or false.
// requireText: the user must type this word (e.g. "RESET") before confirming.
export function confirmDialog({ title, body, confirmText = 'Confirm', danger = false, requireText = '' }) {
  return new Promise((resolve) => {
    let answer = false;
    const { card, close } = openModal(`
      <h2 class="modal-title">${esc(title)}</h2>
      <div class="modal-body">${body}</div>
      ${requireText ? `<label class="field"><span>Type ${esc(requireText)} to confirm</span>
        <input type="text" class="confirm-input" autocomplete="off" autocapitalize="characters"></label>` : ''}
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-act="no">Cancel</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="yes"
          ${requireText ? 'disabled' : ''}>${esc(confirmText)}</button>
      </div>`, { onClose: () => resolve(answer) });
    const yes = card.querySelector('[data-act="yes"]');
    const input = card.querySelector('.confirm-input');
    if (input) {
      input.focus();
      input.addEventListener('input', () => { yes.disabled = input.value.trim() !== requireText; });
    }
    card.querySelector('[data-act="no"]').addEventListener('click', close);
    yes.addEventListener('click', () => { answer = true; close(); });
  });
}

// Show a simple message with an OK button.
export function alertDialog(title, body) {
  return new Promise((resolve) => {
    const { card, close } = openModal(`
      <h2 class="modal-title">${esc(title)}</h2>
      <div class="modal-body">${body}</div>
      <div class="modal-actions"><button type="button" class="btn btn-primary">OK</button></div>`,
    { onClose: resolve });
    card.querySelector('button').addEventListener('click', close);
  });
}

// Start a normal file download (works on Android Chrome, iPhone Safari and laptops).
export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give slow phones time to start the download before freeing the memory.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Open the phone's file picker and return the chosen file's text (or null if cancelled).
export function pickTextFile(accept = '.json,application/json') {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (!file) return resolve(null);
      file.text().then(resolve, reject);
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

// Make text safe for a file name: "Smaya Kamat" -> "Smaya_Kamat".
export function safeFileName(text) {
  return String(text).trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_') || 'Student';
}

// Open the file picker for a PDF and return its bytes (or null if cancelled).
export function pickPdfFile() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,application/pdf';
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (!file) return resolve(null);
      file.arrayBuffer().then(resolve, reject);
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

// ---------- Appearance (dark / light) ----------
// The choice is kept in localStorage so index.html can apply it before the first paint.

const THEME_COLOURS = { dark: '#0b0f14', light: '#ffffff' };

export function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

export function setTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = THEME_COLOURS[t];
  try { localStorage.setItem('theme', t); } catch { /* private mode: the theme still applies for now */ }
}
