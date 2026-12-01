// Pocket balance is always computed from events, never stored, so edits/deletes/restores stay correct.
// Cash event: { id, type: 'add' | 'set', amount (centimes), note, date "YYYY-MM-DDTHH:mm" }.
// Anything at the same minute as the latest correction counts after it.

export function computeBalance(expenses, cashEvents) {
  if (!cashEvents.length) return { hasPocket: false, balance: 0, since: null };

  let lastSet = null;
  for (const c of cashEvents) {
    if (c.type === 'set' && (!lastSet || c.date >= lastSet.date)) lastSet = c;
  }
  const since = lastSet
    ? lastSet.date
    : cashEvents.reduce((min, c) => (c.date < min ? c.date : min), cashEvents[0].date);

  let balance = lastSet ? lastSet.amount : 0;
  for (const c of cashEvents) {
    if (c.type === 'add' && c.date >= since) balance += c.amount;
  }
  for (const e of expenses) {
    if (e.date >= since) balance -= e.amount;
  }
  return { hasPocket: true, balance, since };
}

export function pocketAlert(balance, lowLimit) {
  if (balance <= 0) return { level: 'empty' };
  if (balance < lowLimit) return { level: 'low' };
  return null;
}

export function sortCashEvents(events) {
  return [...events].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
