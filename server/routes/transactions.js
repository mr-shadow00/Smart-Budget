// server/routes/transactions.js
const express = require('express');
const { load, save, withLock, genId } = require('../db');
const { computeWallets, commit, banksOf, hasBankEntries } = require('../wallets');

const router = express.Router();

function isValidAmount(n) {
  return typeof n === 'number' && isFinite(n) && n > 0;
}

function isValidType(t) {
  return t === 'income' || t === 'expense';
}

// "bank" or "cash" is only a label showing where the money sits. It never
// changes any totals. Older entries have no method, so it is optional.
function cleanMethod(m) {
  return m === 'bank' || m === 'cash' ? m : '';
}

function isValidDate(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d).getTime());
}

function sanitizeTransaction(body) {
  const { type, amount, description, category, date, note, method, bankId } = body || {};
  if (!isValidType(type)) return { error: 'type must be "income" or "expense"' };
  if (!isValidAmount(amount)) return { error: 'amount must be a positive number' };
  if (!isValidDate(date)) return { error: 'date must be in YYYY-MM-DD format' };
  return {
    value: {
      type,
      amount: Math.round(amount * 100) / 100,
      description: (description || '').toString().slice(0, 200),
      category: (category || '').toString().slice(0, 100),
      date,
      note: (note || '').toString().slice(0, 1000),
      method: cleanMethod(method),
      bankId: method === 'bank' ? String(bankId || '') : ''
    }
  };
}

// GET /api/transactions?month=YYYY-MM&type=&category=&q=
router.get('/', (req, res) => {
  const db = load();
  let items = db.transactions.slice();

  const { month, from, to, type, category, q, method } = req.query;

  if (month) {
    items = items.filter((t) => t.date.startsWith(month));
  }
  if (from) {
    items = items.filter((t) => t.date >= from);
  }
  if (to) {
    items = items.filter((t) => t.date <= to);
  }
  if (type) {
    items = items.filter((t) => t.type === type);
  }
  if (category) {
    items = items.filter((t) => t.category === category);
  }
  if (method === 'bank' || method === 'cash') {
    items = items.filter((t) => t.method === method);
  }
  if (q) {
    const needle = q.toLowerCase();
    items = items.filter(
      (t) =>
        (t.description || '').toLowerCase().includes(needle) ||
        (t.note || '').toLowerCase().includes(needle)
    );
  }

  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
  res.json({ transactions: items });
});

// GET /api/transactions/summary?month=YYYY-MM  (omit month for all-time)
router.get('/summary', (req, res) => {
  const db = load();
  const { month } = req.query;
  let items = db.transactions;
  if (month) items = items.filter((t) => t.date.startsWith(month));

  let income = 0;
  let expense = 0;
  const byCategory = {};

  for (const t of items) {
    if (t.type === 'income') income += t.amount;
    else expense += t.amount;

    const key = t.category || 'Uncategorized';
    if (!byCategory[key]) byCategory[key] = { income: 0, expense: 0 };
    byCategory[key][t.type] += t.amount;
  }

  // Bank and cash balances (see server/wallets.js for the rules). The
  // all-time balance is simply bank + cash, so it can never disagree with them.
  const wallets = computeWallets(db);
  const loans = db.loans || [];
  const sumOpen = (dir) => loans
    .filter((l) => !l.paidBack && (l.direction === 'borrowed' ? 'borrowed' : 'lent') === dir)
    .reduce((sum, l) => sum + l.amount, 0);
  const r2 = (n) => Math.round(n * 100) / 100;

  res.json({
    bankBalance: wallets.bank,
    bankUnassigned: !banksOf(db).length && hasBankEntries(db),
    banks: banksOf(db).map((b) => ({ id: b.id, name: b.name, balance: wallets.banks[b.id] })),
    cashBalance: wallets.cash,
    income: r2(income),
    expense: r2(expense),
    balance: r2(income - expense),
    allTimeBalance: r2(wallets.bank + wallets.cash),
    outstandingLoans: r2(sumOpen('lent')),
    owedByMe: r2(sumOpen('borrowed')),
    byCategory
  });
});

// POST /api/transactions
router.post('/', async (req, res) => {
  const { error, value } = sanitizeTransaction(req.body);
  if (error) return res.status(400).json({ error: 'invalid_transaction', message: error });

  const tx = {
    id: genId('tx'),
    ...value,
    createdAt: Date.now()
  };

  let blocked = null;
  await withLock((data) => {
    const before = computeWallets(data);
    data.transactions.push(tx);
    blocked = commit(data, before);
  });
  if (blocked) return res.status(400).json({ error: 'insufficient_funds', message: blocked });

  res.status(201).json({ transaction: tx });
});

// PUT /api/transactions/:id
router.put('/:id', async (req, res) => {
  const { error, value } = sanitizeTransaction(req.body);
  if (error) return res.status(400).json({ error: 'invalid_transaction', message: error });

  let updated = null;
  let blocked = null;
  await withLock((data) => {
    const idx = data.transactions.findIndex((t) => t.id === req.params.id);
    if (idx === -1) return;
    const before = computeWallets(data);
    updated = { ...data.transactions[idx], ...value };
    data.transactions[idx] = updated;
    blocked = commit(data, before);
  });

  if (blocked) return res.status(400).json({ error: 'insufficient_funds', message: blocked });
  if (!updated) return res.status(404).json({ error: 'not_found' });
  res.json({ transaction: updated });
});

// DELETE /api/transactions/:id
// If this entry was an auto-generated savings deposit/withdrawal, deleting
// it also reverses its effect on that goal's saved amount — so the goal
// and the ledger can never drift out of sync with each other.
router.delete('/:id', async (req, res) => {
  let found = false;
  let blocked = null;
  await withLock((data) => {
    const idx = data.transactions.findIndex((t) => t.id === req.params.id);
    if (idx === -1) return;
    const tx = data.transactions[idx];
    found = true;
    const before = computeWallets(data);

    if (tx.source === 'savings' && tx.goalId && Array.isArray(data.savings)) {
      const goal = data.savings.find((g) => g.id === tx.goalId);
      if (goal) {
        if (tx.type === 'expense') {
          // This entry was a deposit into the goal — reverse it.
          goal.currentAmount = Math.max(0, Math.round(((goal.currentAmount || 0) - tx.amount) * 100) / 100);
        } else if (tx.type === 'income') {
          // This entry was a withdrawal from the goal — reverse it.
          goal.currentAmount = Math.round(((goal.currentAmount || 0) + tx.amount) * 100) / 100;
        }
      }
    }

    data.transactions.splice(idx, 1);
    blocked = commit(data, before);
  });
  if (blocked) {
    return res.status(400).json({
      error: 'insufficient_funds',
      message: "Can't delete this: the money from it has already been spent, so a balance would go below zero."
    });
  }
  if (!found) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

module.exports = router;
