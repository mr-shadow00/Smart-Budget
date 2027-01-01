// server/routes/backup.js
const { safeRouter } = require('../validate');
const { load, save, withLock, decrypt } = require('../db');
const { banksOf } = require('../wallets');

const path = require('path');
const auto = require('../autobackup');
const { snapshot } = auto;
const router = safeRouter();

// GET /api/backup/export - downloads everything except the PIN hash
const status = () => ({ intervalDays: auto.daysSetting(load()), keep: auto.KEEP, backups: auto.list() });

router.get('/auto', (req, res) => {
  auto.run();
  res.json(status());
});

router.put('/auto', async (req, res) => {
  const days = Number((req.body || {}).intervalDays);
  if (!Number.isInteger(days) || days < 0 || days > 90) {
    return res.status(400).json({ error: 'invalid_days', message: 'Choose a whole number from 0 to 90.' });
  }
  await withLock((data) => {
    data.settings.backupDays = days;
    save(data);
  });
  auto.run();
  res.json(status());
});

router.post('/auto/run', (req, res) => {
  try {
    auto.create();
    res.json(status());
  } catch (e) {
    console.error('[backup]', e.message);
    res.status(500).json({ error: 'backup_failed', message: 'Could not save the backup.' });
  }
});

router.get('/auto/file/:name', (req, res) => {
  // Only names that are really in the backup list can be downloaded.
  if (!auto.list().some((b) => b.name === req.params.name)) return res.status(404).json({ error: 'not_found' });
  res.download(path.join(auto.DIR, req.params.name), req.params.name);
});

router.get('/export', (req, res) => {
  const db = load();
  const exportData = snapshot(db);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="smart-budget-backup-${new Date().toISOString().slice(0, 10)}.json"`
  );
  res.send(JSON.stringify(exportData, null, 2));
});

// Wraps a CSV field in quotes and escapes any quotes inside it, but only
// when it actually needs it — keeps plain numbers and short words readable
// in the raw file instead of every cell being quoted.
function csvField(value) {
  let str = value === undefined || value === null ? '' : String(value);
  // Stop spreadsheet apps from interpreting user text as a formula.
  if (/^[\s]*[=+@-]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// GET /api/backup/export.csv - a spreadsheet-friendly export of every
// transaction, for opening in Excel/Sheets rather than restoring into
// this app. The JSON export above remains the one to use for restoring.
router.get('/export.csv', (req, res) => {
  const db = load();
  const transactions = (db.transactions || []).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const header = ['Date', 'Type', 'Category', 'Description', 'Amount', 'Note', 'Source', 'Method'];
  const rows = transactions.map((t) => [
    t.date || '',
    t.type || '',
    t.category || '',
    t.description || '',
    (t.amount || 0).toFixed(2),
    t.note || '',
    t.source === 'savings' ? 'Savings transfer' : '',
    t.method === 'bank' ? (banksOf(db).find((b) => b.id === t.bankId) || banksOf(db)[0] || { name: 'Bank' }).name : t.method === 'cash' ? 'Cash' : ''
  ]);

  const csv = [header, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="smart-budget-transactions-${new Date().toISOString().slice(0, 10)}.csv"`
  );
  // A BOM so Excel opens it as UTF-8 instead of guessing wrong on accented
  // or non-Latin characters in descriptions/notes.
  res.send('\uFEFF' + csv);
});

// POST /api/backup/import - replaces categories/transactions/settings.
// The PIN is never touched by import, so you can't lock yourself out.
router.post('/import', async (req, res) => {
  let body = req.body || {};
  if (body.encrypted === true && body.algorithm === 'AES-256-GCM' && typeof body.payload === 'string') {
    try { body = decrypt(Buffer.from(body.payload, 'base64')); }
    catch (_) { return res.status(400).json({ error: 'invalid_backup', message: 'This encrypted backup cannot be opened with this installation key.' }); }
  }
  if (!Array.isArray(body.transactions) || !Array.isArray(body.categories)) {
    return res.status(400).json({
      error: 'invalid_backup',
      message: 'File must contain "transactions" and "categories" arrays.'
    });
  }

  const reserved = new Set(['pinHash', 'sessionSecret', 'passkeys', 'initialized', 'backupVersion', 'exportedAt']);
  const arrayKeys = ['transactions', 'categories', 'savings', 'loans', 'transfers', 'dpsAccounts', 'banks'];
  for (const key of arrayKeys) {
    if (body[key] !== undefined && !Array.isArray(body[key])) {
      return res.status(400).json({ error: 'invalid_backup', message: `Backup field "${key}" must be an array.` });
    }
  }
  if (body.settings !== undefined && (!body.settings || typeof body.settings !== 'object' || Array.isArray(body.settings))) {
    return res.status(400).json({ error: 'invalid_backup', message: 'Backup settings must be an object.' });
  }

  // One broken record would stop every page from loading, so check before replacing anything.
  const isRecord = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const dated = (x) => typeof x.amount === 'number' && Number.isFinite(x.amount) && typeof x.date === 'string';
  const broken = arrayKeys.some((key) => (body[key] || []).some((x) => !isRecord(x)))
    || [...body.transactions, ...(body.loans || []), ...(body.transfers || [])].some((x) => !dated(x))
    || body.transactions.some((t) => t.type !== 'income' && t.type !== 'expense');
  if (broken) return res.status(400).json({ error: 'invalid_backup', message: 'This backup contains damaged entries, so nothing was changed.' });
  // Colours go straight into the page, so only plain hex colours are accepted.
  for (const x of [...body.categories, ...(body.savings || [])]) {
    if (!/^#[0-9a-fA-F]{6}$/.test(x.color)) x.color = '#d98e4a';
  }

  await withLock((data) => {
    // Version 2 snapshots are complete: restore every application-data field,
    // including empty collections, while preserving local authentication.
    if (body.backupVersion >= 2) {
      for (const key of Object.keys(data)) {
        if (!reserved.has(key) && !Object.prototype.hasOwnProperty.call(body, key)) delete data[key];
      }
    }
    for (const [key, value] of Object.entries(body)) {
      if (reserved.has(key)) continue;
      if (key === 'settings') data.settings = { ...(data.settings || {}), ...value };
      else data[key] = value;
    }
    save(data);
  });

  res.json({ ok: true });
});

module.exports = router;
