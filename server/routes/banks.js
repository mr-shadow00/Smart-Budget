// Bank accounts: add, rename, remove.
const express = require('express');
const { withLock, save, genId } = require('../db');
const { banksOf, hasBankEntries } = require('../wallets');
const router = express.Router();
const clean = (s) => (s || '').toString().trim().slice(0, 30);
const fail = (res, message) => res.status(400).json({ error: 'invalid_bank', message });
const taken = (list, name, id) => list.some((b) => b.id !== id && b.name.toLowerCase() === name.toLowerCase());

// A new account may start with money already in it (not counted as income).
router.post('/', async (req, res) => {
  const name = clean((req.body || {}).name);
  const opening = Math.round((Number((req.body || {}).opening) || 0) * 100) / 100;
  if (!name) return fail(res, 'Enter a bank name.');
  if (opening < 0 || !isFinite(opening)) return fail(res, 'Balance cannot be negative.');
  const bank = { id: genId('bank'), name, opening };
  const ok = await withLock((data) => {
    const list = banksOf(data);
    if (taken(list, name)) return false;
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
    if (taken(list, name, bank.id)) return 'You already have a bank with that name.';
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
    const used = [...(data.transactions || []), ...(data.transfers || []), ...(data.loans || [])]
      .some((x) => [x.bankId, x.fromBank, x.toBank, x.settleBankId].includes(id));
    if (used || (list[0] && list[0].id === id && hasBankEntries(data))) return 'This bank has history, so it cannot be removed.';
    data.banks = list.filter((b) => b.id !== id);
    save(data);
  });
  if (error) return fail(res, error);
  res.json({ ok: true });
});

module.exports = router;
