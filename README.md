# Attendance Tracker

A small offline app for tracking lecture attendance against the college's 80% rule.
It works on Android phones, iPhones and laptops. Once installed it needs no internet.
Each person's data stays only on their own device. There is no account, no server and no tracking.

## What's in this folder

| File / folder | What it does |
|---|---|
| `index.html` | The single page. Every screen is drawn inside it. |
| `css/styles.css` | The look of the app. |
| `js/calc.js` | All attendance formulas (80% rule, can miss, recover, plan to miss). |
| `js/data.js` | Shape of the saved data, `SCHEMA_VERSION`, migrations, backup and old-tracker import. |
| `js/db.js` | Saving and loading with IndexedDB (the browser's built-in database). |
| `js/app.js` | Starts the app, switches screens, shows "Update available". |
| `js/setup.js`, `home.js`, `subject.js`, `plan.js`, `settings.js` | One file per screen. |
| `js/subject-editor.js` | The editable subject list used in Setup and Settings. |
| `js/ui.js` | Shared helpers: popups, messages, downloads. |
| `js/export.js` | Excel export. |
| `lib/exceljs.min.js` | The Excel library (ExcelJS 4.4.0, MIT licence), stored in the project so nothing loads from the internet. |
| `sw.js` | Service worker: keeps a copy of the app on the device for offline use. |
| `manifest.webmanifest`, `icons/` | Name and icons used when the app is installed. |
| `tests/calc.test.js` | Tests for every formula. |

## Run it on your laptop

You need Python (you already have it from the old tracker).

1. Open PowerShell in this folder.
2. Run: `python -m http.server 8123`
3. Open Chrome and go to **http://localhost:8123**
4. To stop the server, press `Ctrl + C` in PowerShell.

Opening `index.html` by double-clicking will not work properly. The app needs to be served by a web server.

### Run the formula tests

You need Node.js. Run `node --test tests/calc.test.js` in this folder.

## Make a change and update installed phones

The app keeps a copy of its files on each phone, so phones only pick up changes when the version number goes up.

1. Edit the files you want to change.
2. Open `sw.js` and raise `CACHE_VERSION` by one, for example `'v1'` to `'v2'`.
3. If you added a new file, add it to the `APP_FILES` list in `sw.js`.
4. Publish the folder again (GitHub Pages).
5. The next time someone opens the app with internet, it downloads the new version and shows
   **"Update available - tap to refresh"**. Tapping it switches to the new version.

Attendance data is never affected by updates. It is stored separately (IndexedDB) from the app files.

**If you ever change the shape of the saved data:** raise `SCHEMA_VERSION` in `js/data.js` and add a
step to `MIGRATIONS` that upgrades old data. Never remove attendance in a migration.

**Tip while editing on your laptop:** in Chrome, open DevTools (F12) → Application → Service workers →
tick **Update on reload**. Otherwise you may keep seeing the old cached version.

## How friends install it

Send them the app's link (after it is on GitHub Pages).

- **Android (Chrome):** open the link → tap the ⋮ menu → **Install app** (or **Add to Home screen**).
- **iPhone (Safari):** open the link in **Safari** → tap the **Share** button → **Add to Home Screen** → **Add**.
- **Laptop (Chrome or Edge):** open the link → click the install icon at the right of the address bar.

Open the app once while online. After that it works offline.

Each friend sets up their own name and subjects on first open. Nobody can see anyone else's data.

## Keeping your data safe

- Your attendance lives only on your device. If you clear the browser's site data or uninstall the app, it is gone.
- Use **Settings → Back up data** every week or so and keep the `.json` file somewhere safe (Google Drive, email to yourself).
  The home screen reminds you if your last backup is more than 7 days old.
- **Settings → Restore from backup** brings it back, for example on a new phone.
