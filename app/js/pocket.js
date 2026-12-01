// Pocket balance is always computed from events, never stored, so edits/deletes/restores stay correct.
// Cash event: { id, type: 'add' | 'set', amount (centimes), note, date "YYYY-MM-DDTHH:mm", createdAt? (ms) }.
// Ordering: by date (minute). Within the same minute, by createdAt (when it was saved) if both
// records have one; older records without createdAt count as "after" (previous behaviour).

function isAfter(item, ref) {
  if (item.date !== ref.date) return item.date > ref.date;
  if (item.createdAt == null || ref.createdAt == null) return true;
  return item.createdAt > ref.createdAt;
}

export function computeBalance(expenses, cashEvents) {
  if (!cashEvents.length) return { hasPocket: false, balance: 0, since: null, sinceCreatedAt: null };

  let ref = null; // latest correction
  for (const c of cashEvents) {
    if (c.type !== 'set') continue;
    if (!ref || c.date > ref.date || (c.date === ref.date && (c.createdAt ?? 0) >= (ref.createdAt ?? 0))) ref = c;
  }
  let balance = 0;
  if (ref) {
    balance = ref.amount;
    for (const c of cashEvents) if (c.type === 'add' && isAfter(c, ref)) balance += c.amount;
    for (const e of expenses) if (isAfter(e, ref)) balance -= e.amount;
  } else {
    // No correction yet: start at the first money added; everything from that minute on counts.
    ref = cashEvents.reduce((min, c) => (c.date < min.date ? c : min), cashEvents[0]);
    ref = { date: ref.date, createdAt: null };
    for (const c of cashEvents) balance += c.amount;
    for (const e of expenses) if (e.date >= ref.date) balance -= e.amount;
  }
  return { hasPocket: true, balance, since: ref.date, sinceCreatedAt: ref.createdAt ?? null };
}

// Does this expense/event affect the current balance?
export function countsInPocket(result, item) {
  if (!result.hasPocket) return false;
  return isAfter(item, { date: result.since, createdAt: result.sinceCreatedAt ?? null });
}

export function pocketAlert(balance, lowLimit) {
  if (balance <= 0) return { level: 'empty' };
  if (balance < lowLimit) return { level: 'low' };
  return null;
}

export function sortCashEvents(events) {
  return [...events].sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt ?? 0) - (a.createdAt ?? 0));
}
