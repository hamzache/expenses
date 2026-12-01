const DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function toBackupJSON(expenses, categories) {
  return JSON.stringify(
    { app: 'expenses', version: 1, exportedAt: new Date().toISOString(), categories, expenses },
    null,
    1,
  );
}

function csvField(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(expenses) {
  const rows = ['date,amount_dh,category,note'];
  const sorted = [...expenses].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const e of sorted) {
    rows.push([e.date, (e.amount / 100).toFixed(2), e.category, e.note].map(csvField).join(','));
  }
  return rows.join('\r\n') + '\r\n';
}

function validExpense(e) {
  return (
    e && typeof e === 'object' &&
    typeof e.id === 'string' && e.id !== '' &&
    Number.isSafeInteger(e.amount) && e.amount > 0 &&
    typeof e.category === 'string' && e.category !== '' &&
    typeof (e.note ?? '') === 'string' &&
    typeof e.date === 'string' && DATE_RE.test(e.date)
  );
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This file is not an Expenses backup.' };
  }
  if (!data || data.app !== 'expenses' || !Array.isArray(data.expenses)) {
    return { ok: false, error: 'This file is not an Expenses backup.' };
  }
  if (data.version !== 1) return { ok: false, error: 'This backup was made by a newer version of the app.' };
  const categories = Array.isArray(data.categories) ? data.categories.filter((c) => typeof c === 'string' && c.trim()) : [];
  for (const e of data.expenses) {
    if (!validExpense(e)) return { ok: false, error: 'The backup file is damaged. Nothing was changed.' };
  }
  const expenses = data.expenses.map((e) => ({
    id: e.id, amount: e.amount, category: e.category, note: e.note ?? '', date: e.date,
  }));
  return { ok: true, categories, expenses };
}

// Restore only adds what's missing: anything already on the phone (including later edits) is kept.
export function mergeExpenses(existing, incoming) {
  const map = new Map(existing.map((e) => [e.id, e]));
  for (const e of incoming) if (!map.has(e.id)) map.set(e.id, e);
  return [...map.values()];
}

// Current categories first, then any from the backup that are missing (trimmed, no blanks, no duplicates).
export function mergeCategories(current, incoming) {
  const out = [];
  for (const c of [...current, ...incoming]) {
    const v = String(c ?? '').trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}
