// welcome.js - "How do you want to start?" Shown once, right after setup.

import { setWelcomeDone } from './db.js';
import { startCollegeImport } from './import-flow.js';

export function renderWelcome(container, ctx) {
  container.innerHTML = `
    <header class="page-head"><h1>How do you want to start?</h1></header>
    <div class="welcome-options">
      <button type="button" class="welcome-option pick-pdf">
        <span class="welcome-title">I have my college attendance PDF</span>
        <span class="muted small">Fill in your attendance from the report you downloaded from the college portal.</span>
      </button>
      <button type="button" class="welcome-option pick-manual">
        <span class="welcome-title">I'll mark my attendance myself</span>
        <span class="muted small">Start with every lecture not marked.</span>
      </button>
    </div>
    <p class="muted welcome-note">You can do both. Mark lectures yourself every day, and upload the college PDF
      anytime from Settings or the home screen to update everything at once.</p>`;

  // Either choice means the welcome screen is never shown again.
  async function done() {
    await setWelcomeDone(true);
    ctx.state.meta.welcomeDone = true;
  }

  container.querySelector('.pick-manual').addEventListener('click', async () => {
    await done();
    ctx.pendingPdf = null;
    ctx.go('#/home');
  });

  container.querySelector('.pick-pdf').addEventListener('click', async () => {
    await done();
    const parsed = ctx.pendingPdf; // a PDF already read on the setup screen, if any
    ctx.pendingPdf = null;
    ctx.go('#/home');
    await startCollegeImport(ctx, parsed);
  });
}
