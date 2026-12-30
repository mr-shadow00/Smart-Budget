// SQLite-backed application state. Sensitive state is encrypted with AES-256-GCM
// before it is written to SQLite. The adapter keeps the existing load/save API
// so route handlers do not need a risky all-at-once rewrite.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'smart-budget.sqlite');
const LEGACY_FILE = path.join(DATA_DIR, 'db.json');
const KEY_FILE = path.join(DATA_DIR, 'encryption.key');

const DEFAULT_CATEGORIES = [
  { id: 'cat_salary', name: 'Salary', type: 'income', color: '#4f7a5c', icon: '💼' },
  { id: 'cat_gift', name: 'Gift', type: 'income', color: '#4f7a5c', icon: '🎁' },
  { id: 'cat_other_income', name: 'Other income', type: 'income', color: '#4f7a5c', icon: '➕' },
  { id: 'cat_groceries', name: 'Groceries', type: 'expense', color: '#a24b3f', icon: '🛒' },
  { id: 'cat_rent', name: 'Rent / Mortgage', type: 'expense', color: '#a24b3f', icon: '🏠' },
  { id: 'cat_utilities', name: 'Utilities', type: 'expense', color: '#a24b3f', icon: '💡' },
  { id: 'cat_transport', name: 'Transport', type: 'expense', color: '#a24b3f', icon: '🚗' },
  { id: 'cat_dining', name: 'Dining out', type: 'expense', color: '#a24b3f', icon: '🍔' },
  { id: 'cat_health', name: 'Health', type: 'expense', color: '#a24b3f', icon: '💊' },
  { id: 'cat_fun', name: 'Fun & entertainment', type: 'expense', color: '#a24b3f', icon: '🎮' },
  { id: 'cat_other_expense', name: 'Other expense', type: 'expense', color: '#a24b3f', icon: '🧾' }
];

function defaultData() {
  return {
    initialized: false,
    pinHash: null,
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    settings: { currency: 'USD', theme: 'dark', displayName: 'My Budget' },
    categories: DEFAULT_CATEGORIES,
    transactions: [], savings: [], loans: [], transfers: [], banks: [], dpsAccounts: [], passkeys: []
  };
}

process.umask(0o077);
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
let key;
if (process.env.DATA_ENCRYPTION_KEY) {
  if (!/^[0-9a-fA-F]{64}$/.test(process.env.DATA_ENCRYPTION_KEY)) throw new Error('DATA_ENCRYPTION_KEY must be exactly 64 hexadecimal characters (32 bytes).');
  key = Buffer.from(process.env.DATA_ENCRYPTION_KEY, 'hex');
} else if (fs.existsSync(KEY_FILE)) {
  key = fs.readFileSync(KEY_FILE);
  if (key.length !== 32) throw new Error('The encryption.key file is invalid. Restore the original key or restore an unencrypted legacy backup.');
} else {
  key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key, { mode: 0o600, flag: 'wx' });
}
try { fs.chmodSync(KEY_FILE, 0o600); } catch (_) {}

const sqlite = new DatabaseSync(DB_FILE);
sqlite.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK (id = 1), payload BLOB NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, expires INTEGER, payload BLOB NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions(expires);`);
try { fs.chmodSync(DB_FILE, 0o600); } catch (_) {}

function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value))), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}
function decrypt(blob) {
  const input = Buffer.from(blob);
  if (input.length < 29) throw new Error('Encrypted database record is incomplete.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, input.subarray(0, 12));
  decipher.setAuthTag(input.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(input.subarray(28)), decipher.final()]).toString('utf8'));
}

const getState = sqlite.prepare('SELECT payload FROM app_state WHERE id = 1');
const putState = sqlite.prepare(`INSERT INTO app_state(id, payload, updated_at) VALUES(1, ?, ?)
  ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, updated_at=excluded.updated_at`);
if (!getState.get()) {
  let initial = defaultData();
  let legacyArchive = null;
  if (fs.existsSync(LEGACY_FILE)) {
    try {
      const legacy = JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8'));
      if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) {
        throw new Error('db.json must contain a JSON object.');
      }
      initial = { ...initial, ...legacy };
      // Prepare a recoverable encrypted copy first. Do not remove the source
      // JSON until SQLite has committed the migrated state successfully.
      legacyArchive = `${LEGACY_FILE}.migrated-${new Date().toISOString().replace(/[:.]/g, '-')}.enc`;
      fs.writeFileSync(legacyArchive, encrypt(initial).toString('base64'), { mode: 0o600, flag: 'wx' });
    } catch (error) {
      throw new Error(`Could not prepare legacy db.json migration safely: ${error.message}`);
    }
  }
  try {
    putState.run(encrypt(initial), new Date().toISOString());
  } catch (error) {
    throw new Error(`Could not commit migrated data to SQLite; the original db.json has been preserved: ${error.message}`);
  }
  if (legacyArchive) {
    try {
      fs.unlinkSync(LEGACY_FILE);
      console.log(`[db] Migrated legacy JSON data into encrypted SQLite. Encrypted migration archive: ${legacyArchive}`);
    } catch (error) {
      // SQLite is already committed and is now authoritative. Keeping the
      // original JSON is safer than failing startup or risking data loss.
      console.warn(`[db] Migration succeeded, but the original db.json could not be removed: ${error.message}`);
    }
  }
}

function load() {
  const row = getState.get();
  if (!row) throw new Error('SQLite application state is missing.');
  return decrypt(row.payload);
}
function save(data) {
  putState.run(encrypt(data), new Date().toISOString());
}
let queue = Promise.resolve();
function withLock(fn) {
  const run = queue.then(() => {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(load());
      sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      try { sqlite.exec('ROLLBACK'); } catch (_) {}
      throw error;
    }
  });
  queue = run.then(() => {}, () => {});
  return run;
}
function genId(prefix) { return `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`; }

module.exports = { load, save, withLock, genId, DATA_DIR, DB_FILE, sqlite, encrypt, decrypt };
