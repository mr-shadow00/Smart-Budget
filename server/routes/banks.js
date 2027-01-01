// Bank accounts: add, rename, remove.
const { safeRouter, isDate } = require('../validate');
const { load, withLock, save, genId } = require('../db');
const { banksOf, hasBankEntries, computeWallets, commit } = require('../wallets');
const router = safeRouter();
const clean = (s) => (s || '').toString().trim().slice(0, 30);
const fail = (res, message) => res.status(400).json({ error: 'invalid_bank', message });
const taken = (list, name, id) => list.some((b) => b.id !== id && b.name.toLowerCase() === name.toLowerCase());

// DPS accounts are kept apart from spendable banks. What is saved in one is
// its starting amount plus the ledger entries that carry its id.
const r2 = (n) => Math.round(n * 100) / 100;
const dpsView = (data, a) => {
  const paid = (data.transactions || []).filter((t) => t.dpsId === a.id && t.type === 'expense');
  // Due = start date plus the chosen number of months (end of month if shorter).
  const start = new Date(a.createdAt || (paid[0] || {}).createdAt || Date.now());
  const end = new Date(start.getFullYear(), start.getMonth() + a.months, 1);
  end.setDate(Math.min(start.getDate(), new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()));
  const due = end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return { ...a, due, matured: Date.now() >= end.getTime(), paid: paid.length, saved: r2(paid.reduce((s, t) => s + t.amount, a.opening || 0)) };
};

router.get('/dps', (req, res) => {
  const data = load();
  res.json({ accounts: (data.dpsAccounts || []).map((a) => dpsView(data, a)) });
});

router.post('/dps', async (req, res) => {
  const body = req.body || {};
  const name = clean(body.name);
  const months = Number(body.months);
  if (!name) return fail(res, 'Enter a name.');
  if (!Number.isInteger(months) || months < 1 || months > 360) return fail(res, 'Enter 1 to 360 months.');
  const ok = await withLock((data) => {
    const list = data.dpsAccounts || [];
    if (taken([...list, ...banksOf(data)], name)) return false;
    data.dpsAccounts = [...list, { id: genId('dps'), name, months, createdAt: Date.now() }];
    save(data);
    return true;
  });
  if (!ok) return fail(res, 'You already have an account with that name.');
  res.status(201).json({ ok: true });
});

// Closes a DPS: the saved money returns to cash or a bank as income.
router.post('/dps/:id/collect', async (req, res) => {
  const { method, bankId, date } = req.body || {};
  if (!isDate(date)) return fail(res, 'Pick a date.');
  const error = await withLock((data) => {
    const a = (data.dpsAccounts || []).find((x) => x.id === req.params.id);
    if (!a) return 'DPS not found.';
    const amount = dpsView(data, a).saved;
    const before = computeWallets(data);
    data.dpsAccounts = data.dpsAccounts.filter((x) => x.id !== a.id);
    if (amount > 0) data.transactions.push({
      id: genId('txn'), type: 'income', amount, date, description: `Withdrawn from "${a.name}"`, category: 'Savings', note: '',
      method: method === 'cash' ? 'cash' : 'bank', bankId: method === 'cash' ? '' : String(bankId || ''), createdAt: Date.now()
    });
    return commit(data, before);
  });
  if (error) return fail(res, error);
  res.json({ ok: true });
});

// A new account may start with money already in it (not counted as income).
router.post('/', async (req, res) => {
  const name = clean((req.body || {}).name);
  const opening = Math.round((Number((req.body || {}).opening) || 0) * 100) / 100;
  if (!name) return fail(res, 'Enter a bank name.');
  if (opening < 0 || !isFinite(opening)) return fail(res, 'Balance cannot be negative.');
  const bank = { id: genId('bank'), name, opening };
  const ok = await withLock((data) => {
    const list = banksOf(data);
    if (taken([...list, ...(data.dpsAccounts || [])], name)) return false;
    // The first bank takes over the existing bank money, so don't add it twice.
    if (!list.length && hasBankEntries(data)) bank.opening = 0;
    data.banks = [...list, bank];
    save(data);
    return true;
  });
  if (!ok) return fail(res, 'You already have a bank with that name.');
  res.status(201).json({ bank });
});

router.put('/:id', async (req, res) => {
  const name = clean((req.body || {}).name);
  if (!name) return fail(res, 'Enter a bank name.');
  const error = await withLock((data) => {
    const list = banksOf(data);
    const bank = list.find((b) => b.id === req.params.id);
    if (!bank) return 'Bank not found.';
    if (taken([...list, ...(data.dpsAccounts || [])], name, bank.id)) return 'You already have a bank with that name.';
    bank.name = name;
    data.banks = list;
    save(data);
  });
  if (error) return fail(res, error);
  res.json({ ok: true });
});

// Only an account with no history can be removed. The first one stays,
// because older entries belong to it.
router.delete('/:id', async (req, res) => {
  const id = req.params.id;
  const error = await withLock((data) => {
    const list = banksOf(data);
    // A bank id saved on a cash entry (older versions did that) does not count.
    const used = (data.transactions || []).some((t) => t.method === 'bank' && t.bankId === id)
      || (data.transfers || []).some((t) => (t.from === 'bank' && t.fromBank === id) || (t.to === 'bank' && t.toBank === id))
      || (data.loans || []).some((l) => (l.method !== 'cash' && l.bankId === id) || (l.paidBack && l.settleMethod !== 'cash' && l.settleBankId === id));
    if (used || (list[0] && list[0].id === id && hasBankEntries(data))) return 'This bank has history, so it cannot be removed.';
    data.banks = list.filter((b) => b.id !== id);
    save(data);
  });
  if (error) return fail(res, error);
  res.json({ ok: true });
});

module.exports = router;
