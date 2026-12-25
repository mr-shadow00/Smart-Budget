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

// No preset bank. Older bank entries go to the first bank the person adds.
const hasBankEntries = (data) =>
  (data.transactions || []).some((t) => walletOf(t.method) === 'bank') ||
  (data.transfers || []).some((t) => t.from === 'bank' || t.to === 'bank') ||
  (data.loans || []).some((l) => walletOf(l.method) === 'bank' || (l.paidBack && walletOf(l.settleMethod || l.method) === 'bank'));

function banksOf(data) {
  return data.banks || [];
}

function computeWallets(data) {
  const list = banksOf(data);
  const first = list.length ? list[0].id : '_';
  const banks = { [first]: 0 };
  for (const b of list) banks[b.id] = b.opening || 0;
  let cash = 0;
  const move = (method, bankId, amount) => {
    if (walletOf(method) === 'cash') cash += amount;
    else banks[bankId in banks ? bankId : first] += amount;
  };
  for (const t of data.transactions || []) {
    move(t.method, t.bankId, t.type === 'income' ? t.amount : -t.amount);
  }
  for (const tr of data.transfers || []) {
    move(tr.from, tr.fromBank, -tr.amount);
    move(tr.to, tr.toBank, tr.amount);
  }
  for (const l of data.loans || []) {
    const sign = l.direction === 'borrowed' ? 1 : -1;
    move(l.method, l.bankId, sign * l.amount);
    if (l.paidBack) move(l.settleMethod || l.method, l.settleMethod ? l.settleBankId : l.bankId, -sign * l.amount);
  }
  for (const id in banks) banks[id] = r2(banks[id]);
  const bank = r2(Object.values(banks).reduce((a, b) => a + b, 0));
  return { bank, cash: r2(cash), banks, names: { _: 'bank', ...Object.fromEntries(list.map((b) => [b.id, b.name])) } };
}

// Returns a message if the change pushed cash or any one bank below zero (and
// made it worse, so old data that was already negative can still be fixed).
function overdraftMessage(before, after) {
  const check = (was = 0, now, name) =>
    now < -0.004 && now < was - 0.004
      ? `Not enough money in ${name}. You only have ${Math.max(0, was).toFixed(2)} there.`
      : null;
  let msg = check(before.cash, after.cash, 'cash');
  for (const id in after.banks) msg = msg || check(before.banks[id], after.banks[id], after.names[id]);
  return msg;
}

// Call after mutating `data` inside withLock. Saves and returns null if OK,
// otherwise returns the error message and saves nothing.
function commit(data, before) {
  const msg = overdraftMessage(before, computeWallets(data));
  if (msg) return msg;
  save(data);
  return null;
}

module.exports = { computeWallets, overdraftMessage, commit, walletOf, banksOf, hasBankEntries };
