// server/routes/transfers.js
// "Change": moving money between bank and cash (e.g. withdrawing from an
// ATM). It is NOT income or expense, so it never touches period totals or
// the all-time balance - it only shifts money between the two wallets.
const express = require('express');
const { load, withLock, genId } = require('../db');
const { computeWallets, commit } = require('../wallets');

const router = express.Router();

function isValidDate(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d).getTime());
}

// GET /api/transfers?month=YYYY-MM
router.get('/', (req, res) => {
  const db = load();
  let items = (db.transfers || []).slice();
  if (req.query.month) items = items.filter((t) => t.date.startsWith(req.query.month));
  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0)));
  res.json({ transfers: items });
});

// POST /api/transfers  { from: 'bank'|'cash', to: 'cash'|'bank', amount, date, note? }
router.post('/', async (req, res) => {
  const { from, to, amount, date, note, fromBank, toBank } = req.body || {};
  const ok = (v) => v === 'bank' || v === 'cash';
  if (!ok(from) || !ok(to) || (from === to && (from !== 'bank' || !fromBank || !toBank || fromBank === toBank))) {
    return res.status(400).json({ error: 'invalid_transfer', message: 'Choose two different places to move money between.' });
  }
  if (typeof amount !== 'number' || !isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'invalid_transfer', message: 'amount must be a positive number' });
  }
  if (!isValidDate(date)) {
    return res.status(400).json({ error: 'invalid_transfer', message: 'date must be in YYYY-MM-DD format' });
  }

  const transfer = {
    id: genId('trf'),
    from,
    to,
    fromBank: from === 'bank' ? String(fromBank || '') : '',
    toBank: to === 'bank' ? String(toBank || '') : '',
    amount: Math.round(amount * 100) / 100,
    date,
    note: (note || '').toString().slice(0, 300),
    createdAt: Date.now()
  };

  let blocked = null;
  let deposit = false;
  await withLock((data) => {
    // Money moved into a DPS is an expense, so it shows in the ledger.
    const dps = to === 'bank' && (data.dpsAccounts || []).find((a) => a.id === transfer.toBank);
    if (dps) {
      deposit = true;
      const before = computeWallets(data);
      data.transactions.push({
        id: genId('txn'), type: 'expense', amount: transfer.amount, date, description: `Added to "${dps.name}"`,
        category: 'Savings', note: transfer.note, method: from, bankId: transfer.fromBank, dpsId: dps.id, createdAt: transfer.createdAt
      });
      blocked = commit(data, before);
      return;
    }
    if (!Array.isArray(data.transfers)) data.transfers = [];
    const before = computeWallets(data);
    data.transfers.push(transfer);
    blocked = commit(data, before);
  });
  if (blocked) return res.status(400).json({ error: 'insufficient_funds', message: blocked });

  res.status(201).json({ transfer: deposit ? null : transfer });
});

// DELETE /api/transfers/:id
router.delete('/:id', async (req, res) => {
  let found = false;
  let blocked = null;
  await withLock((data) => {
    const list = data.transfers || [];
    const idx = list.findIndex((t) => t.id === req.params.id);
    if (idx === -1) return;
    found = true;
    const before = computeWallets(data);
    list.splice(idx, 1);
    data.transfers = list;
    blocked = commit(data, before);
  });
  if (blocked) {
    return res.status(400).json({
      error: 'insufficient_funds',
      message: "Can't delete this change: the money has already been spent, so a balance would go below zero."
    });
  }
  if (!found) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

module.exports = router;
