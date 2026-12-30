// server/routes/savings.js
const express = require('express');
const localDay = require('../localday');
const { load, save, withLock, genId } = require('../db');
const { computeWallets, commit } = require('../wallets');

// Which wallet the money comes from (deposit) or goes back into (withdraw).
function cleanMethod(m) {
  return m === 'cash' ? 'cash' : 'bank';
}

const router = express.Router();

function isValidAmount(n) {
  return typeof n === 'number' && isFinite(n) && n > 0;
}

// Deposits and withdrawals move money between a goal and the person's
// spendable balance, so each one is mirrored as a real transaction.
// Lazily creates a "Savings" category (once per type) instead of
// requiring every install to already have one. Uses a color outside
// the app's usual green-income/red-expense scheme so these transfers
// are visually distinguishable from ordinary spending and earning at a
// glance, everywhere categories are shown.
function ensureSavingsCategory(data, type) {
  if (!Array.isArray(data.categories)) data.categories = [];
  let cat = data.categories.find((c) => c.name === 'Savings' && c.type === type);
  if (!cat) {
    cat = {
      id: genId('cat'),
      name: 'Savings',
      type,
      color: '#5b7fa8',
      icon: type === 'expense' ? '🏦' : '💰'
    };
    data.categories.push(cat);
  }
  return cat;
}

// A saving jar always needs a name and a target amount — that target is the
// "set amount" the person commits to before they can start dropping money in.
function sanitizeGoal(body) {
  const { name, purpose, targetAmount, icon, color } = body || {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    return { error: 'name is required' };
  }
  const dps = (body || {}).type === 'dps';
  const monthly = dps ? Math.round(Number(body.monthly) * 100) / 100 : 0;
  const months = dps ? Number(body.months) : 0;
  if (dps && (!isValidAmount(monthly) || !Number.isInteger(months) || months < 1 || months > 360)) {
    return { error: 'DPS needs a monthly amount and 1 to 360 months' };
  }
  if (!dps && !isValidAmount(targetAmount)) {
    return { error: 'targetAmount must be a positive number' };
  }
  return {
    value: {
      name: name.trim().slice(0, 50),
      purpose: (purpose || '').toString().trim().slice(0, 300),
      targetAmount: Math.round((dps ? monthly * months : targetAmount) * 100) / 100,
      ...(dps ? { type: 'dps', monthly, months } : {}),
      icon: (icon || '🏺').toString().slice(0, 8),
      color: typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#d98e4a'
    }
  };
}

// GET /api/savings
router.get('/', (req, res) => {
  const db = load();
  res.json({ goals: db.savings || [] });
});

// POST /api/savings  - create a new jar (starts empty, at $0 saved)
router.post('/', async (req, res) => {
  const { error, value } = sanitizeGoal(req.body);
  if (error) return res.status(400).json({ error: 'invalid_goal', message: error });

  const goal = {
    id: genId('jar'),
    ...value,
    currentAmount: 0,
    contributions: [],
    createdAt: Date.now()
  };

  await withLock((data) => {
    if (!Array.isArray(data.savings)) data.savings = [];
    data.savings.push(goal);
    save(data);
  });

  res.status(201).json({ goal });
});

// PUT /api/savings/:id - edit a jar's name/purpose/target/icon/color.
// Never touches currentAmount or contribution history.
router.put('/:id', async (req, res) => {
  const { error, value } = sanitizeGoal(req.body);
  if (error) return res.status(400).json({ error: 'invalid_goal', message: error });

  let updated = null;
  await withLock((data) => {
    const list = data.savings || [];
    const idx = list.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return;
    updated = { ...list[idx], ...value };
    // Once a DPS has payments its terms are fixed, and a goal never changes kind.
    const old = list[idx];
    if (old.type !== 'dps') { delete updated.type; delete updated.monthly; delete updated.months; updated.targetAmount = Number(req.body.targetAmount) || old.targetAmount; }
    else if ((old.contributions || []).length || value.type !== 'dps') Object.assign(updated, { type: 'dps', monthly: old.monthly, months: old.months, targetAmount: old.targetAmount });
    list[idx] = updated;
    data.savings = list;
    save(data);
  });

  if (!updated) return res.status(404).json({ error: 'not_found' });
  res.json({ goal: updated });
});

// POST /api/savings/:id/deposit  { amount, note? } - drop money into the jar.
// This is mirrored as an expense against the all-time balance, since the
// money is leaving spendable funds and going into this goal.
router.post('/:id/deposit', async (req, res) => {
  const { amount, note } = req.body || {};
  if (!isValidAmount(amount)) {
    return res.status(400).json({ error: 'invalid_amount', message: 'amount must be a positive number' });
  }
  const rounded = Math.round(amount * 100) / 100;
  const method = cleanMethod((req.body || {}).method);

  let updated = null;
  let blocked = null;
  await withLock((data) => {
    const list = data.savings || [];
    const idx = list.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return;
    const before = computeWallets(data);
    const goal = list[idx];
    if (goal.type === 'dps' && (rounded !== goal.monthly || (goal.contributions || []).length >= goal.months)) {
      blocked = (goal.contributions || []).length >= goal.months ? 'All installments are already paid.' : `The installment is ${goal.monthly.toFixed(2)}.`;
      return;
    }
    goal.currentAmount = Math.round(((goal.currentAmount || 0) + rounded) * 100) / 100;
    goal.contributions = Array.isArray(goal.contributions) ? goal.contributions : [];
    if (!Array.isArray(data.transactions)) data.transactions = [];
    const cat = ensureSavingsCategory(data, 'expense');
    const transactionId = genId('tx');
    goal.contributions.push({
      id: genId('dep'), transactionId,
      amount: rounded,
      note: (note || '').toString().slice(0, 200),
      date: localDay(req),
      createdAt: Date.now()
    });
    updated = goal;

    data.transactions.push({
      id: transactionId,
      type: 'expense',
      amount: rounded,
      description: `Added to "${goal.name}"`,
      category: cat.name,
      date: localDay(req),
      note: (note || '').toString().slice(0, 200),
      method,
      bankId: String(req.body.bankId || ''),
      source: 'savings',
      goalId: goal.id,
      createdAt: Date.now()
    });

    data.savings = list;
    blocked = commit(data, before);
    if (blocked) updated = null;
  });

  if (blocked) return res.status(400).json({ error: 'insufficient_funds', message: blocked });
  if (!updated) return res.status(404).json({ error: 'not_found' });
  res.json({ goal: updated });
});

// POST /api/savings/:id/withdraw  { amount, note? } - take money back out of
// the jar. Mirrored as income against the all-time balance, since the money
// is coming back into spendable funds. Can't withdraw more than is saved.
router.post('/:id/withdraw', async (req, res) => {
  const { amount, note } = req.body || {};
  if (!isValidAmount(amount)) {
    return res.status(400).json({ error: 'invalid_amount', message: 'amount must be a positive number' });
  }
  const rounded = Math.round(amount * 100) / 100;
  const method = cleanMethod((req.body || {}).method);

  let updated = null;
  let insufficientFunds = false;
  await withLock((data) => {
    const list = data.savings || [];
    const idx = list.findIndex((g) => g.id === req.params.id);
    if (idx === -1) return;
    const before = computeWallets(data);
    const goal = list[idx];
    if (rounded > (goal.currentAmount || 0) + 1e-9) {
      insufficientFunds = true;
      return;
    }
    goal.currentAmount = Math.round(((goal.currentAmount || 0) - rounded) * 100) / 100;
    updated = goal;

    if (!Array.isArray(data.transactions)) data.transactions = [];
    const cat = ensureSavingsCategory(data, 'income');
    data.transactions.push({
      id: genId('tx'),
      type: 'income',
      amount: rounded,
      description: `Withdrawn from "${goal.name}"`,
      category: cat.name,
      date: localDay(req),
      note: (note || '').toString().slice(0, 200),
      method,
      bankId: String(req.body.bankId || ''),
      source: 'savings',
      goalId: goal.id,
      createdAt: Date.now()
    });

    data.savings = list;
    commit(data, before);
  });

  if (insufficientFunds) {
    return res.status(400).json({ error: 'insufficient_funds', message: "Can't withdraw more than what's saved in this goal." });
  }
  if (!updated) return res.status(404).json({ error: 'not_found' });
  res.json({ goal: updated });
});

// DELETE /api/savings/:id
// Two different flows share this route, controlled by `refund` in the
// request body:
//   - "Complete" (refund not set): the goal is finished, so its deposits
//     already did their job — just remove the goal, leave the ledger alone.
//   - "Delete" / abandon (refund: true): the goal is being given up on
//     before it's done, so every deposit/withdrawal transaction tied to it
//     is removed too. Since the balance is just the sum of all
//     transactions, removing them automatically gives that money back.
router.delete('/:id', async (req, res) => {
  const refund = !!(req.body && req.body.refund);
  let found = false;
  let blocked = null;
  await withLock((data) => {
    const walletsBefore = computeWallets(data);
    const before = (data.savings || []).length;
    data.savings = (data.savings || []).filter((g) => g.id !== req.params.id);
    found = data.savings.length < before;
    if (!found) return;

    if (refund && Array.isArray(data.transactions)) {
      data.transactions = data.transactions.filter(
        (t) => !(t.source === 'savings' && t.goalId === req.params.id)
      );
    }

    blocked = commit(data, walletsBefore);
  });
  if (blocked) {
    return res.status(400).json({
      error: 'insufficient_funds',
      message: "Can't delete this goal: you already withdrew and spent some of its money, so a balance would go below zero."
    });
  }
  if (!found) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

module.exports = router;
