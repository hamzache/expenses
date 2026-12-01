import { parseAmount, formatDH } from './money.js';
import { monthKey, summarizeMonth, previousMonth, nextMonth } from './summary.js';
import { toBackupJSON, toCSV, parseBackup, mergeExpenses, mergeCategories } from './backup.js';
import * as db from './db.js';

const DEFAULT_CATEGORIES = ['Groceries', 'Eating out & café', 'Transport', 'Bills', 'Shopping', 'Health', 'Family', 'Other'];
const BACKUP_EVERY_DAYS = 30;
const RETURN_TO_ADD_AFTER_MS = 30_000;

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) n.append(c);
  return n;
};

const state = { categories: [...DEFAULT_CATEGORIES], month: '', addCat: null, editCat: null, editing: null };

// ---------- helpers ----------
function nowLocal() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function localDate(str) {
  const [y, mo, d, h, mi] = str.split(/[-T:]/).map(Number);
  return new Date(y, mo - 1, d, h, mi);
}
const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1500);
}

function renderCatButtons(container, selected, onPick) {
  container.replaceChildren();
  const names = [...state.categories];
  if (selected && !names.includes(selected)) names.push(selected); // keep an old category selectable when editing
  for (const name of names) {
    const b = el('button', { type: 'button', textContent: name });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(name === selected));
    b.addEventListener('click', () => {
      onPick(name);
      renderCatButtons(container, name, onPick);
    });
    container.append(b);
  }
}

// ---------- tabs ----------
function showTab(name) {
  $('screen-add').hidden = name !== 'add';
  $('screen-summary').hidden = name !== 'summary';
  for (const b of document.querySelectorAll('.tabs button')) {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (name === 'add') {
    resetAddDate();
    $('add-amount').focus();
  } else {
    renderSummary();
  }
}
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => showTab(b.dataset.tab));

// ---------- add ----------
function pickAddCat(name) { state.addCat = name; $('add-error').textContent = ''; }
function resetAddDate() {
  if (!$('add-date').dataset.touched) $('add-date').value = nowLocal();
}
$('add-date').addEventListener('change', () => {
  $('add-date').dataset.touched = '1';
  $('add-when-label').textContent = $('add-date').value ? dayFmt.format(localDate($('add-date').value)) : 'now';
});

$('add-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const parsed = parseAmount($('add-amount').value);
  if (!parsed.ok) { $('add-error').textContent = parsed.error; $('add-amount').focus(); return; }
  if (!state.addCat) { $('add-error').textContent = 'Pick a category'; return; }
  const date = $('add-date').dataset.touched && $('add-date').value ? $('add-date').value : nowLocal();
  try {
    await db.addExpense({ id: crypto.randomUUID(), amount: parsed.centimes, category: state.addCat, note: $('add-note').value.trim(), date });
  } catch (err) {
    $('add-error').textContent = 'Could not save. Please try again.';
    console.error(err);
    return;
  }
  toast(`Saved ✓  ${formatDH(parsed.centimes)} · ${state.addCat}`);
  $('add-amount').value = '';
  $('add-note').value = '';
  $('add-error').textContent = '';
  delete $('add-date').dataset.touched;
  $('add-when-label').textContent = 'now';
  $('add-form').querySelector('details').open = false;
  state.addCat = null;
  renderCatButtons($('add-cats'), null, pickAddCat);
  resetAddDate();
  $('add-amount').focus();
});
$('add-amount').addEventListener('input', () => { $('add-error').textContent = ''; });

// ---------- summary ----------
async function renderSummary() {
  const all = await db.listExpenses();
  const s = summarizeMonth(all, state.month);
  $('month-label').textContent = monthFmt.format(localDate(`${state.month}-01T00:00`));
  $('month-next').disabled = state.month >= monthKey(nowLocal());
  $('sum-total').textContent = formatDH(s.total);

  const cmp = $('sum-compare');
  cmp.className = 'compare';
  if (s.previousTotal > 0) {
    const diff = s.total - s.previousTotal;
    if (diff > 0) { cmp.textContent = `▲ ${formatDH(diff)} more than last month`; cmp.classList.add('up'); }
    else if (diff < 0) { cmp.textContent = `▼ ${formatDH(-diff)} less than last month`; cmp.classList.add('down'); }
    else cmp.textContent = 'Same as last month';
  } else cmp.textContent = '';

  $('sum-cats').replaceChildren(...s.byCategory.map((c) => {
    const bar = el('i');
    bar.style.width = `${Math.max(c.percent, 1)}%`;
    return el('li', {},
      el('span', { className: 'name', textContent: c.category }),
      el('span', {}, el('span', { className: 'amt', textContent: formatDH(c.total) }), el('span', { className: 'pct', textContent: `${c.percent}%` })),
      el('span', { className: 'bar' }, bar));
  }));

  $('sum-items').replaceChildren(...s.items.map((e) => {
    const b = el('button', { type: 'button' },
      el('span', { className: 'what', textContent: e.category }),
      el('span', { className: 'amt', textContent: formatDH(e.amount) }),
      el('span', { className: 'sub', textContent: dayFmt.format(localDate(e.date)) + (e.note ? ` · ${e.note}` : '') }));
    b.addEventListener('click', () => openEdit(e));
    return el('li', {}, b);
  }));
  $('sum-list-title').hidden = s.items.length === 0;
  $('sum-empty').hidden = s.items.length !== 0;
  await updateBackupBanner(all.length);
}
$('month-prev').addEventListener('click', () => { state.month = previousMonth(state.month); renderSummary(); });
$('month-next').addEventListener('click', () => { state.month = nextMonth(state.month); renderSummary(); });

// ---------- edit ----------
function openEdit(e) {
  state.editing = e;
  state.editCat = e.category;
  $('edit-amount').value = (e.amount / 100).toFixed(e.amount % 100 ? 2 : 0).replace('.', ',');
  $('edit-note').value = e.note;
  $('edit-date').value = e.date;
  $('edit-error').textContent = '';
  renderCatButtons($('edit-cats'), e.category, (n) => { state.editCat = n; });
  $('edit-dialog').showModal();
}
$('edit-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const parsed = parseAmount($('edit-amount').value);
  if (!parsed.ok) { $('edit-error').textContent = parsed.error; return; }
  if (!$('edit-date').value) { $('edit-error').textContent = 'Pick a date'; return; }
  try {
    await db.updateExpense({ ...state.editing, amount: parsed.centimes, category: state.editCat, note: $('edit-note').value.trim(), date: $('edit-date').value });
  } catch (err) {
    console.error(err);
    $('edit-error').textContent = 'Could not save. Please try again.';
    return;
  }
  $('edit-dialog').close();
  renderSummary();
});
$('edit-cancel').addEventListener('click', () => $('edit-dialog').close());
$('edit-delete').addEventListener('click', async () => {
  if (!confirm('Delete this expense?')) return;
  try {
    await db.deleteExpense(state.editing.id);
  } catch (err) {
    console.error(err);
    $('edit-error').textContent = 'Could not delete. Please try again.';
    return;
  }
  $('edit-dialog').close();
  renderSummary();
});

// ---------- settings ----------
async function saveCategories() {
  await db.setSetting('categories', state.categories);
  renderCatButtons($('add-cats'), state.addCat, pickAddCat);
  renderCatEditor();
}
function renderCatEditor() {
  const list = state.categories;
  $('cat-edit').replaceChildren(...list.map((name, i) => {
    const input = el('input', { value: name, maxLength: 30 });
    input.setAttribute('aria-label', `Category ${i + 1}`);
    input.addEventListener('change', () => {
      const v = input.value.trim();
      if (!v || (list.includes(v) && list[i] !== v)) { input.value = name; return; }
      if (state.addCat === name) state.addCat = v;
      list[i] = v;
      saveCategories();
    });
    const up = el('button', { type: 'button', textContent: '↑', disabled: i === 0 });
    up.setAttribute('aria-label', `Move ${name} up`);
    up.addEventListener('click', () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; saveCategories(); });
    const down = el('button', { type: 'button', textContent: '↓', disabled: i === list.length - 1 });
    down.setAttribute('aria-label', `Move ${name} down`);
    down.addEventListener('click', () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; saveCategories(); });
    const del = el('button', { type: 'button', textContent: '✕', className: 'danger', disabled: list.length <= 1 });
    del.setAttribute('aria-label', `Remove ${name}`);
    del.addEventListener('click', () => {
      if (!confirm(`Remove "${name}" from the list? Past expenses keep this category.`)) return;
      list.splice(i, 1);
      if (state.addCat === name) state.addCat = null;
      saveCategories();
    });
    return el('li', {}, input, up, down, del);
  }));
}
$('cat-add').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const v = $('cat-new').value.trim();
  if (!v || state.categories.includes(v)) return;
  state.categories.push(v);
  $('cat-new').value = '';
  saveCategories();
});

async function renderLastBackup() {
  const last = await db.getSetting('lastBackupAt', null);
  $('last-backup').textContent = last
    ? `Last backup: ${new Date(last).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`
    : 'Your expenses are stored only on this phone. Back up once a month and keep the file in Google Drive.';
}
$('open-settings').addEventListener('click', async () => {
  $('restore-msg').textContent = '';
  renderCatEditor();
  await renderLastBackup();
  $('settings-dialog').showModal();
});
$('settings-close').addEventListener('click', () => { $('settings-dialog').close(); renderSummary(); });

async function shareOrDownload(filename, text, type) {
  const file = new File([text], filename, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(file);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}
const today = () => nowLocal().slice(0, 10);

async function doBackup() {
  const all = await db.listExpenses();
  const done = await shareOrDownload(`expenses-backup-${today()}.json`, toBackupJSON(all, state.categories), 'application/json');
  if (done) {
    await db.setSetting('lastBackupAt', new Date().toISOString());
    toast('Backup saved ✓');
  }
  await renderLastBackup();
  await updateBackupBanner(all.length);
}
$('do-backup').addEventListener('click', doBackup);
$('banner-backup').addEventListener('click', doBackup);
$('do-csv').addEventListener('click', async () => {
  await shareOrDownload(`expenses-${today()}.csv`, toCSV(await db.listExpenses()), 'text/csv');
});
$('do-restore').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  const r = parseBackup(await f.text());
  if (!r.ok) { $('restore-msg').textContent = r.error; return; }
  if (!confirm(`Restore ${r.expenses.length} expenses from this backup? Only missing expenses are added; nothing on this phone is changed or removed.`)) return;
  try {
    const existing = await db.listExpenses();
    const merged = mergeExpenses(existing, r.expenses);
    await db.replaceAllExpenses(merged);
    state.categories = mergeCategories(state.categories, r.categories);
    await saveCategories();
    $('restore-msg').textContent = `Restored ✓ — ${merged.length - existing.length} new, ${merged.length} expenses in total.`;
  } catch (err) {
    console.error(err);
    $('restore-msg').textContent = 'Restore failed. Nothing was changed. Please try again.';
  }
});

async function updateBackupBanner(count) {
  const last = await db.getSetting('lastBackupAt', null);
  const dismissed = await db.getSetting('bannerDismissedAt', null);
  const days = (iso) => (Date.now() - new Date(iso).getTime()) / 86_400_000;
  const due = count > 0 && (!last || days(last) > BACKUP_EVERY_DAYS);
  const snoozed = dismissed && days(dismissed) < 7;
  $('backup-banner').hidden = !due || snoozed;
}
$('banner-dismiss').addEventListener('click', async () => {
  await db.setSetting('bannerDismissedAt', new Date().toISOString());
  $('backup-banner').hidden = true;
});

// ---------- app lifecycle ----------
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  // Reopened from the side button / Back-Tap: go straight to Add.
  if (Date.now() - hiddenAt > RETURN_TO_ADD_AFTER_MS && !document.querySelector('dialog[open]')) {
    state.month = monthKey(nowLocal());
    showTab('add');
  }
});

async function init() {
  state.categories = await db.getSetting('categories', [...DEFAULT_CATEGORIES]);
  state.month = monthKey(nowLocal());
  renderCatButtons($('add-cats'), null, pickAddCat);
  showTab(new URLSearchParams(location.search).get('tab') === 'summary' ? 'summary' : 'add');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}
init();
