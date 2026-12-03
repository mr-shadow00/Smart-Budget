// server/wallets.js
// Where the money actually sits: bank vs cash.
//
// Bank + cash is the all-time balance. Rules:
//  - income / expense count toward the wallet they were tagged with
//    (older entries with no tag count as bank)
//  - "Change" (transfers) move money between the two wallets
//  - a loan you GAVE takes money out of a wallet; when paid back it goes
//    into the wallet you choose
//  - a loan you TOOK puts money into a wallet; when you repay it, it comes
//    out of the wallet you choose
const { save } = require('./db');

const walletOf = (m) => (m === 'cash' ? 'cash' : 'bank');
const r2 = (n) => Math.round(n * 100) / 100;

function computeWallets(data) {
  const w = { bank: 0, cash: 0 };
  for (const t of data.transactions || []) {
    w[walletOf(t.method)] += t.type === 'income' ? t.amount : -t.amount;
  }
  for (const tr of data.transfers || []) {
    w[walletOf(tr.from)] -= tr.amount;
    w[walletOf(tr.to)] += tr.amount;
  }
  for (const l of data.loans || []) {
    const borrowed = l.direction === 'borrowed';
    const sign = borrowed ? 1 : -1;
    w[walletOf(l.method)] += sign * l.amount;
    if (l.paidBack) w[walletOf(l.settleMethod || l.method)] -= sign * l.amount;
  }
  return { bank: r2(w.bank), cash: r2(w.cash) };
}

// Returns a message if the change pushed a wallet below zero (and made it
// worse than before, so old data that was already negative can still be fixed).
function overdraftMessage(before, after) {
  for (const k of ['bank', 'cash']) {
    if (after[k] < -0.004 && after[k] < before[k] - 0.004) {
      const have = Math.max(0, before[k]).toFixed(2);
      return `Not enough ${k}. You only have ${have} in ${k}.`;
    }
  }
  return null;
}

// Call after mutating `data` inside withLock. Saves and returns null if OK,
// otherwise returns the error message and saves nothing.
function commit(data, before) {
  const msg = overdraftMessage(before, computeWallets(data));
  if (msg) return msg;
  save(data);
  return null;
}

module.exports = { computeWallets, overdraftMessage, commit, walletOf };
