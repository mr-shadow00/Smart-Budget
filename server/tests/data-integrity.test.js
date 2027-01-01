const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { reverseSavingsTransaction } = require('../savings-ledger');
const unitDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-budget-storage-test-'));
process.env.DATA_DIR = unitDataDir;
const storage = require('../db');
const { snapshot } = require('../autobackup');
const hasServerDependencies = (() => { try { require.resolve('express'); require.resolve('express-session'); return true; } catch (_) { return false; } })();

const projectRoot = path.resolve(__dirname, '../..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-budget-test-'));
const port = 34000 + Math.floor(Math.random() * 10000);
let server;
let cookie = '';
const base = `http://127.0.0.1:${port}`;

async function request(route, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (cookie) headers.Cookie = cookie;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + route, { ...options, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { body = text; }
  return { response, body };
}

test('deleting a savings deposit also removes its contribution-history record', () => {
  const data = { savings: [{ id: 'g1', currentAmount: 50, contributions: [{ id: 'c1', transactionId: 'tx1', amount: 50, date: '2026-12-30' }] }] };
  reverseSavingsTransaction(data, { id: 'tx1', source: 'savings', goalId: 'g1', type: 'expense', amount: 50, date: '2026-12-30' });
  assert.equal(data.savings[0].currentAmount, 0);
  assert.deepEqual(data.savings[0].contributions, []);
});

test('deleting a savings withdrawal restores the goal balance', () => {
  const data = { savings: [{ id: 'g1', currentAmount: 20, contributions: [{ id: 'c1', amount: 50 }] }] };
  reverseSavingsTransaction(data, { id: 'tx2', source: 'savings', goalId: 'g1', type: 'income', amount: 30 });
  assert.equal(data.savings[0].currentAmount, 50);
  assert.equal(data.savings[0].contributions.length, 1);
});

test('encrypted SQLite persistence and complete backups cover every application-data collection', (t) => {
  t.after(() => fs.rmSync(unitDataDir, { recursive: true, force: true }));
  const state = storage.load();
  state.transactions = [{ id: 'secret-tx', description: 'PLAINTEXT_SENTINEL', amount: 9 }];
  state.dpsAccounts = [{ id: 'dps-test' }];
  state.banks = [{ id: 'bank-test' }];
  state.transfers = [{ id: 'transfer-test' }];
  state.customFutureCollection = [{ id: 'future-test' }];
  state.pinHash = 'must-not-export';
  storage.save(state);
  assert.equal(storage.load().transactions[0].description, 'PLAINTEXT_SENTINEL');
  assert.equal(fs.readFileSync(storage.DB_FILE).includes(Buffer.from('PLAINTEXT_SENTINEL')), false);
  const backup = snapshot(storage.load());
  assert.equal(backup.dpsAccounts[0].id, 'dps-test');
  assert.equal(backup.banks[0].id, 'bank-test');
  assert.equal(backup.transfers[0].id, 'transfer-test');
  assert.equal(backup.customFutureCollection[0].id, 'future-test');
  assert.equal(Object.hasOwn(backup, 'pinHash'), false);
  const auto = require('../autobackup');
  auto.create();
  const autoFile = path.join(auto.DIR, auto.list()[0].name);
  const sealed = JSON.parse(fs.readFileSync(autoFile, 'utf8'));
  assert.equal(sealed.encrypted, true);
  const restored = storage.decrypt(Buffer.from(sealed.payload, 'base64'));
  assert.equal(restored.dpsAccounts[0].id, 'dps-test');
});


test('first startup migrates legacy db.json and preserves an encrypted recovery archive', (t) => {
  const migrationDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-budget-migration-test-'));
  t.after(() => fs.rmSync(migrationDir, { recursive: true, force: true }));
  const legacy = {
    initialized: true,
    pinHash: '$2a$10$legacy-hash-placeholder',
    transactions: [{ id: 'legacy-tx', description: 'Legacy record', amount: 12.34 }],
    dpsAccounts: [{ id: 'legacy-dps', name: 'Legacy DPS' }],
    savings: [{ id: 'legacy-goal', currentAmount: 20, contributions: [] }]
  };
  fs.writeFileSync(path.join(migrationDir, 'db.json'), JSON.stringify(legacy));
  const child = spawnSync(process.execPath, ['-e', `
    const db = require('./server/db');
    const state = db.load();
    if (state.transactions[0].id !== 'legacy-tx' || state.dpsAccounts[0].id !== 'legacy-dps') process.exit(7);
  `], { cwd: projectRoot, env: { ...process.env, DATA_DIR: migrationDir }, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr || child.stdout);
  assert.equal(fs.existsSync(path.join(migrationDir, 'smart-budget.sqlite')), true);
  assert.equal(fs.existsSync(path.join(migrationDir, 'db.json')), false);
  const archives = fs.readdirSync(migrationDir).filter((name) => name.startsWith('db.json.migrated-') && name.endsWith('.enc'));
  assert.equal(archives.length, 1);
  const encoded = fs.readFileSync(path.join(migrationDir, archives[0]), 'utf8');
  assert.ok(encoded.length > 40);
});

test('SQLite migration, encrypted persistence, backups and savings deletion remain consistent', { skip: !hasServerDependencies }, async (t) => {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: projectRoot,
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  server.stdout.on('data', (b) => { logs += b.toString(); });
  server.stderr.on('data', (b) => { logs += b.toString(); });
  t.after(async () => {
    if (server && server.exitCode === null) { server.kill('SIGTERM'); await once(server, 'exit'); }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  let healthy = false;
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(base + '/api/health'); if (r.ok) { healthy = true; break; } } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(healthy, true, `server did not start: ${logs}`);

  let result = await request('/api/auth/setup', { method: 'POST', body: { pin: '1234' } });
  assert.equal(result.response.status, 200);

  result = await request('/api/transactions', { method: 'POST', body: {
    type: 'income', amount: 100, description: 'Test income', category: 'Salary', date: '2026-12-30', method: 'cash'
  } });
  assert.equal(result.response.status, 201);

  result = await request('/api/savings', { method: 'POST', body: { name: 'Test goal', targetAmount: 80 } });
  assert.equal(result.response.status, 201);
  const goalId = result.body.goal.id;
  result = await request(`/api/savings/${goalId}/deposit`, { method: 'POST', body: { amount: 25, method: 'cash', note: 'test deposit' } });
  assert.equal(result.response.status, 200);

  result = await request('/api/transactions');
  const savingsTx = result.body.transactions.find((tx) => tx.source === 'savings' && tx.goalId === goalId);
  assert.ok(savingsTx);
  result = await request(`/api/transactions/${savingsTx.id}`, { method: 'DELETE' });
  assert.equal(result.response.status, 200);
  result = await request('/api/savings');
  const goal = result.body.goals.find((g) => g.id === goalId);
  assert.equal(goal.currentAmount, 0);
  assert.equal(goal.contributions.length, 0);

  result = await request('/api/transactions', { method: 'POST', body: {
    type: 'expense', amount: 1, description: 'Bad date', category: 'Other', date: '2026-02-31', method: 'cash'
  } });
  assert.equal(result.response.status, 400);

  result = await request('/api/transactions/anything', { method: 'PUT', body: {
    type: 'expense', amount: 1, description: 'No editing', category: 'Other', date: '2026-12-30'
  } });
  assert.equal(result.response.status, 404);

  result = await request('/api/backup/export');
  assert.equal(result.response.status, 200);
  assert.ok(Array.isArray(result.body.dpsAccounts));
  assert.ok(Array.isArray(result.body.banks));
  assert.ok(Array.isArray(result.body.transfers));
  assert.ok(Array.isArray(result.body.savings));
  assert.equal(Object.hasOwn(result.body, 'pinHash'), false);

  // A withdrawn deposit cannot be deleted (that would create money).
  result = await request(`/api/savings/${goalId}/deposit`, { method: 'POST', body: { amount: 25, method: 'cash' } });
  result = await request(`/api/savings/${goalId}/withdraw`, { method: 'POST', body: { amount: 25, method: 'cash' } });
  result = await request('/api/transactions');
  const spent = result.body.transactions.find((tx) => tx.goalId === goalId && tx.type === 'expense');
  result = await request(`/api/transactions/${spent.id}`, { method: 'DELETE' });
  assert.equal(result.response.status, 400);

  result = await request('/api/transfers', { method: 'POST', body: { from: 'cash', to: 'bank', amount: 1, date: '2026-02-31' } });
  assert.equal(result.response.status, 400);

  result = await request('/api/backup/import', { method: 'POST', body: { categories: [], transactions: [{ type: 'income', amount: 1 }] } });
  assert.equal(result.response.status, 400);

  result = await request('/api/auth/change-pin', { method: 'POST', body: { currentPin: 5, newPin: '9999' } });
  assert.equal(result.response.status, 401);

  const sqlitePath = path.join(dataDir, 'smart-budget.sqlite');
  assert.equal(fs.existsSync(sqlitePath), true);
  const raw = fs.readFileSync(sqlitePath);
  assert.equal(raw.includes(Buffer.from('Test income')), false, 'sensitive transaction text should not be stored as plaintext in SQLite');
  assert.equal(fs.existsSync(path.join(dataDir, 'encryption.key')), true);
});
