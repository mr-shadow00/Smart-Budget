// server/routes/loans.js
// "Loan": money you lent to someone (they owe you) or borrowed from someone
// (you owe them). Older records have no direction and count as "lent".
//
// Wallet effects (see server/wallets.js):
//   lent      -> money leaves the chosen wallet; when paid back it returns
//                to the wallet you pick.
//   borrowed  -> money enters the chosen wallet; when you repay it leaves
//                the wallet you pick.
// A wallet can never go below zero, so anything that would do that is refused.
const express = require('express');
const localDay = require('../localday');
const { load, withLock, genId } = require('../db');
const { computeWallets, commit } = require('../wallets');

const router = express.Router();

function isValidAmount(n) {
  return typeof n === 'number' && isFinite(n) && n > 0;
}

function isValidDate(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(new Date(d).getTime());
}

function cleanMethod(m) {
  return m === 'bank' || m === 'cash' ? m : '';
}

function dirOf(l) {
  return l.direction === 'borrowed' ? 'borrowed' : 'lent';
}

function sanitizeLoan(body) {
  const { name, amount, description, date, method, direction, bankId } = body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return { error: 'Enter the name of the person.' };
  }
  if (!isValidAmount(amount)) return { error: 'amount must be a positive number' };
  if (!isValidDate(date)) return { error: 'date must be in YYYY-MM-DD format' };
  return {
    value: {
      direction: direction === 'borrowed' ? 'borrowed' : 'lent',
      name: name.trim().slice(0, 60),
      amount: Math.round(amount * 100) / 100,
      description: (description || '').toString().trim().slice(0, 300),
      date,
      method: cleanMethod(method) || 'bank',
      bankId: String(bankId || '')
    }
  };
}

function blockedResponse(res, msg) {
  return res.status(400).json({ error: 'insufficient_funds', message: msg });
}

// GET /api/loans
router.get('/', (req, res) => {
  const db = load();
  const loans = (db.loans || []).map((l) => ({ ...l, direction: dirOf(l) }));
  // Outstanding first, then newest first
  loans.sort((a, b) => {
    if (!!a.paidBack !== !!b.paidBack) return a.paidBack ? 1 : -1;
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  const sum = (dir) => Math.round(
    loans.filter((l) => !l.paidBack && l.direction === dir).reduce((s, l) => s + l.amount, 0) * 100
  ) / 100;
  res.json({ loans, outstanding: sum('lent'), owedByMe: sum('borrowed') });
});

// POST /api/loans
router.post('/', async (req, res) => {
  const { error, value } = sanitizeLoan(req.body);
  if (error) return res.status(400).json({ error: 'invalid_loan', message: error });

  const loan = {
    id: genId('loan'),
    ...value,
    paidBack: false,
    paidBackDate: null,
    settleMethod: null,
    createdAt: Date.now()
  };

  let blocked = null;
  await withLock((data) => {
    if (!Array.isArray(data.loans)) data.loans = [];
    const before = computeWallets(data);
    data.loans.push(loan);
    blocked = commit(data, before);
  });
  if (blocked) return blockedResponse(res, blocked);

  res.status(201).json({ loan });
});

// POST /api/loans/:id/paid  { method? } - settle it. For a loan you gave, the
// money comes back into `method`; for one you took, it is paid out of `method`.
router.post('/:id/paid', async (req, res) => {
  let updated = null;
  let blocked = null;
  await withLock((data) => {
    const loan = (data.loans || []).find((l) => l.id === req.params.id);
    if (!loan) return;
    const before = computeWallets(data);
    loan.paidBack = true;
    loan.paidBackDate = localDay(req);
    loan.settleMethod = cleanMethod((req.body || {}).method) || loan.method || 'bank';
    loan.settleBankId = String((req.body || {}).bankId || loan.bankId || '');
    updated = loan;
    blocked = commit(data, before);
  });
  if (blocked) return blockedResponse(res, blocked);
  if (!updated) return res.status(404).json({ error: 'not_found' });
  res.json({ loan: updated });
});

// POST /api/loans/:id/unpaid  - undo a "paid" click
router.post('/:id/unpaid', async (req, res) => {
  let updated = null;
  let blocked = null;
  await withLock((data) => {
    const loan = (data.loans || []).find((l) => l.id === req.params.id);
    if (!loan) return;
    const before = computeWallets(data);
    loan.paidBack = false;
    loan.paidBackDate = null;
    loan.settleMethod = null;
    updated = loan;
    blocked = commit(data, before);
  });
  if (blocked) return blockedResponse(res, blocked);
  if (!updated) return res.status(404).json({ error: 'not_found' });
  res.json({ loan: updated });
});

// DELETE /api/loans/:id  - remove the record and undo its effect on the balance.
router.delete('/:id', async (req, res) => {
  let found = false;
  let blocked = null;
  await withLock((data) => {
    const before = computeWallets(data);
    const count = (data.loans || []).length;
    data.loans = (data.loans || []).filter((l) => l.id !== req.params.id);
    found = data.loans.length < count;
    if (!found) return;
    blocked = commit(data, before);
  });
  if (blocked) {
    return blockedResponse(res, "Can't delete this loan: the money from it has already been spent, so a balance would go below zero.");
  }
  if (!found) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

module.exports = router;
