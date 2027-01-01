// Keep the savings goal balance, its contribution history, and the ledger in sync
// when a savings-generated transaction is removed.
function reverseSavingsTransaction(data, tx) {
  if (!tx || tx.source !== 'savings' || !tx.goalId || !Array.isArray(data.savings)) return;
  const goal = data.savings.find((item) => item.id === tx.goalId);
  if (!goal) return;

  if (tx.type === 'expense') {
    // Deposits are recorded as expenses from the spendable wallet.
    goal.currentAmount = Math.max(0, Math.round(((goal.currentAmount || 0) - tx.amount) * 100) / 100);
    if (Array.isArray(goal.contributions)) {
      let index = goal.contributions.findIndex((item) => item.transactionId === tx.id);
      if (index < 0) {
        // Backward compatibility for contributions created before transactionId existed.
        for (let i = goal.contributions.length - 1; i >= 0; i--) {
          const item = goal.contributions[i];
          if (Math.abs(Number(item.amount) - Number(tx.amount)) < 0.005 &&
              (!item.date || item.date === tx.date) && (!item.note || item.note === tx.note)) {
            index = i;
            break;
          }
        }
      }
      if (index >= 0) goal.contributions.splice(index, 1);
    }
  } else if (tx.type === 'income') {
    // Withdrawals are income to the wallet; deleting one returns the money to the goal.
    goal.currentAmount = Math.round(((goal.currentAmount || 0) + tx.amount) * 100) / 100;
  }
}

// Removing a deposit refunds it, so it must not already have been paid back out.
function whyNotDeletable(data, tx) {
  const spent = "Can't delete this deposit: its money was already withdrawn.";
  if (tx.type !== 'expense') return null;
  if (tx.dpsId) return (data.dpsAccounts || []).some((a) => a.id === tx.dpsId) ? null : spent;
  if (tx.source !== 'savings') return null;
  const goal = (data.savings || []).find((g) => g.id === tx.goalId);
  if (goal) return (goal.currentAmount || 0) + 0.004 < tx.amount ? spent : null;
  return (data.transactions || []).some((t) => t.goalId === tx.goalId && t.type === 'income') ? spent : null;
}

module.exports = { reverseSavingsTransaction, whyNotDeletable };
