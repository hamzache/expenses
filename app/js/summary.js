// Dates are local ISO strings "YYYY-MM-DDTHH:mm"; never convert through Date/UTC.

export function monthKey(dateStr) {
  return String(dateStr).slice(0, 7);
}

export function previousMonth(month) {
  let [y, m] = month.split('-').map(Number);
  m -= 1;
  if (m === 0) { m = 12; y -= 1; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function nextMonth(month) {
  let [y, m] = month.split('-').map(Number);
  m += 1;
  if (m === 13) { m = 1; y += 1; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

export function summarizeMonth(expenses, month) {
  const prev = previousMonth(month);
  let total = 0;
  let previousTotal = 0;
  const items = [];
  const cats = new Map();
  for (const e of expenses) {
    const k = monthKey(e.date);
    if (k === prev) previousTotal += e.amount;
    if (k !== month) continue;
    total += e.amount;
    items.push(e);
    cats.set(e.category, (cats.get(e.category) ?? 0) + e.amount);
  }
  const byCategory = [...cats]
    .map(([category, t]) => ({ category, total: t, percent: total ? Math.round((t / total) * 100) : 0 }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { total, previousTotal, byCategory, items };
}
