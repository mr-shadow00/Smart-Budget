// Scheduled backups in DATA_DIR/backups (every N days, newest 3 kept), in the same format as
// "Download backup", so "Restore from backup" can read it.
const fs = require('fs');
const path = require('path');
const { load, DATA_DIR, encrypt } = require('./db');

const DIR = path.join(DATA_DIR, 'backups');
const KEEP = 3;
const DEFAULT_DAYS = 4;
const DAY = 24 * 60 * 60 * 1000;

// Back up every application-data field. Authentication secrets and passkeys are
// intentionally excluded; the PIN/session credentials stay local to this install.
const PRIVATE_KEYS = new Set(['pinHash', 'sessionSecret', 'passkeys', 'initialized']);
const snapshot = (db) => ({
  backupVersion: 2,
  exportedAt: new Date().toISOString(),
  ...Object.fromEntries(Object.entries(db).filter(([key]) => !PRIVATE_KEYS.has(key)))
});

const files = () =>
  fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /^auto-\d{4}-\d\d-\d\d[T\d-]*\.json$/.test(f)).sort() : [];

const daysSetting = (db) => (Number.isInteger(db.settings.backupDays) ? db.settings.backupDays : DEFAULT_DAYS);

// Newest first.
const list = () =>
  files().reverse().map((name) => {
    const st = fs.statSync(path.join(DIR, name));
    return { name, savedAt: st.mtime, size: st.size };
  });

function create() {
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
  const file = path.join(DIR, `auto-${stamp}.json`);
  fs.mkdirSync(DIR, { recursive: true });
  const sealed = { encrypted: true, algorithm: 'AES-256-GCM', payload: encrypt(snapshot(load())).toString('base64') };
  fs.writeFileSync(file + '.tmp', JSON.stringify(sealed));
  fs.renameSync(file + '.tmp', file);
  files().slice(0, -KEEP).forEach((f) => fs.unlinkSync(path.join(DIR, f)));
}

// Makes a backup only when one is due. 0 days means off.
function run() {
  try {
    const db = load();
    const days = daysSetting(db);
    if (!db.initialized || days <= 0) return;
    const last = list()[0];
    if (!last || Date.now() - last.savedAt.getTime() >= days * DAY) create();
  } catch (e) {
    console.error('[backup] automatic backup failed:', e.message);
  }
}

function start() {
  run(); // right after an update, before anything new is entered
  setInterval(run, 60 * 60 * 1000).unref();
}

module.exports = { snapshot, list, create, run, start, daysSetting, DIR, KEEP };
