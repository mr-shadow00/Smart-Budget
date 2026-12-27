// One backup file per day in DATA_DIR/backups, in the same format as
// "Download backup", so "Restore from backup" can read it.
const fs = require('fs');
const path = require('path');
const { load, DATA_DIR, DB_FILE } = require('./db');

const DIR = path.join(DATA_DIR, 'backups');
const KEEP = 14;

const snapshot = (db) => ({
  exportedAt: new Date().toISOString(),
  settings: db.settings,
  categories: db.categories,
  transactions: db.transactions,
  savings: db.savings || [],
  loans: db.loans || [],
  transfers: db.transfers || [],
  banks: db.banks || []
});

const files = () =>
  fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /^auto-\d{4}-\d\d-\d\d\.json$/.test(f)).sort() : [];

function latest() {
  const name = files().pop();
  if (!name) return null;
  const file = path.join(DIR, name);
  return { name, file, savedAt: fs.statSync(file).mtime };
}

// Writes today's file, or refreshes it if the data changed since.
function run() {
  try {
    const db = load();
    if (!db.initialized) return;
    const file = path.join(DIR, `auto-${new Date().toISOString().slice(0, 10)}.json`);
    if (fs.existsSync(file) && fs.statSync(file).mtimeMs >= fs.statSync(DB_FILE).mtimeMs) return;
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(snapshot(db), null, 2));
    fs.renameSync(file + '.tmp', file);
    files().slice(0, -KEEP).forEach((f) => fs.unlinkSync(path.join(DIR, f)));
  } catch (e) {
    console.error('[backup] automatic backup failed:', e.message);
  }
}

function start() {
  run(); // right after an update, before anything new is entered
  setInterval(run, 60 * 60 * 1000).unref();
}

module.exports = { snapshot, latest, run, start };
