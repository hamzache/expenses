import { parseAmount, formatDH } from './money.js';
import { monthKey, summarizeMonth, previousMonth, nextMonth } from './summary.js';
import { toBackupJSON, toCSV, parseBackup, mergeExpenses, mergeCategories, mergeById } from './backup.js';
import { computeBalance, pocketAlert, sortCashEvents, countsInPocket } from './pocket.js';
import * as db from './db.js';

const DEFAULT_CATEGORIES = ['Groceries', 'Eating out & café', 'Transport', 'Bills', 'Shopping', 'Health', 'Family', 'Other'];
const BACKUP_EVERY_DAYS = 30;
const RETURN_TO_ADD_AFTER_MS = 30_000;
const DEFAULT_LOW_LIMIT = 10000; // 100 DH

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c != null) n.append(c);
  return n;
};

const state = { categories: [...DEFAULT_CATEGORIES], month: '', addCat: null, editCat: null, editing: null, cashEditing: null, cashType: 'add', lowLimit: DEFAULT_LOW_LIMIT };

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
function toast(msg, ms = 1500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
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
  $('screen-pocket').hidden = name !== 'pocket';
  $('screen-summary').hidden = name !== 'summary';
  for (const b of document.querySelectorAll('.tabs button')) {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (name === 'add') {
    resetAddDate();
    renderPocketLine().catch(console.error);
    $('add-amount').focus();
  } else if (name === 'pocket') {
    renderPocket();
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
  if (state.saving) return; // ignore double taps while a save is in progress
  const date = $('add-date').dataset.touched && $('add-date').value ? $('add-date').value : nowLocal();
  const expense = { id: crypto.randomUUID(), amount: parsed.centimes, category: state.addCat, note: $('add-note').value.trim(), date, createdAt: Date.now() };
  const saveBtn = $('add-form').querySelector('button[type="submit"]');
  state.saving = true;
  saveBtn.disabled = true;
  try {
    await db.addExpense(expense);
  } catch (err) {
    $('add-error').textContent = 'Could not save. Please try again.';
    console.error(err);
    return;
  } finally {
    state.saving = false;
    saveBtn.disabled = false;
  }
  toast(`Saved ✓  ${formatDH(parsed.centimes)} · ${state.addCat}`);
  // The expense is saved; a pocket problem must never make it look unsaved.
  try {
    const pocket = await getPocket();
    if (countsInPocket(pocket, expense)) {
      const alert = pocketAlert(pocket.balance, state.lowLimit);
      if (alert?.level === 'empty') showEmptyAlert(pocket.balance);
      else if (alert?.level === 'low') toast(`Saved ✓  Only ${formatDH(pocket.balance)} left in your pocket`, 3000);
    }
    renderPocketLine(pocket).catch(console.error);
  } catch (err) {
    console.error(err);
  }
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

// ---------- pocket ----------
async function getPocket() {
  const [expenses, cash] = await Promise.all([db.listExpenses(), db.listCash()]);
  return { ...computeBalance(expenses, cash), cash };
}
async function renderPocketLine(pocket) {
  pocket ??= await getPocket();
  const line = $('pocket-line');
  line.className = 'pocket-line';
  if (!pocket.hasPocket) {
    line.replaceChildren(el('span', { textContent: 'Set your pocket money' }), el('span', { textContent: '›' }));
    return;
  }
  if (pocket.balance < 0) line.classList.add('neg');
  else if (pocket.balance < state.lowLimit) line.classList.add('low');
  line.replaceChildren(el('span', {}, 'In pocket: ', el('b', { textContent: formatDH(pocket.balance) })), el('span', { textContent: '›' }));
}
$('pocket-line').addEventListener('click', () => showTab('pocket'));

async function renderPocket() {
  const pocket = await getPocket();
  const bal = $('pocket-balance');
  bal.textContent = formatDH(pocket.balance);
  bal.classList.toggle('neg', pocket.balance < 0);
  $('pocket-since').textContent = pocket.hasPocket
    ? (pocket.balance <= 0 ? 'Your pocket is empty · ' : '') + `counting since ${dayFmt.format(localDate(pocket.since))}`
    : '';
  const items = sortCashEvents(pocket.cash);
  $('pocket-items').replaceChildren(...items.map((c) => {
    const isAdd = c.type === 'add';
    const b = el('button', { type: 'button' },
      el('span', { className: 'what', textContent: isAdd ? 'Added' : 'Corrected balance' }),
      el('span', { className: `amt${isAdd ? ' plus' : ''}`, textContent: `${isAdd ? '+ ' : '= '}${formatDH(c.amount)}` }),
      el('span', { className: 'sub', textContent: dayFmt.format(localDate(c.date)) + (c.note ? ` · ${c.note}` : '') }));
    b.addEventListener('click', () => openCash(c.type, c));
    return el('li', {}, b);
  }));
  $('pocket-hist-title').hidden = items.length === 0;
  $('pocket-empty').hidden = items.length !== 0;
}

function parseCashAmount(text, type) {
  // A correction may be 0 ("my pocket is empty"); money added must be > 0.
  if (type === 'set' && /^\s*0+([.,]0{1,2})?\s*$/.test(String(text))) return { ok: true, centimes: 0 };
  return parseAmount(text);
}
function openCash(type, existing = null) {
  state.cashType = type;
  state.cashEditing = existing;
  $('cash-title').textContent = type === 'add'
    ? (existing ? 'Edit money added' : 'Add money')
    : (existing ? 'Edit correction' : 'Correct balance');
  $('cash-hint').textContent = type === 'add'
    ? 'Cash you put in your pocket. It is added to what is left.'
    : 'Count your cash and enter the real amount. The app starts counting from this number.';
  $('cash-amount').value = existing ? (existing.amount / 100).toFixed(existing.amount % 100 ? 2 : 0).replace('.', ',') : '';
  $('cash-note').value = existing?.note ?? '';
  $('cash-date').value = existing?.date ?? nowLocal();
  $('cash-error').textContent = '';
  $('cash-delete').hidden = !existing;
  $('cash-dialog').showModal();
  $('cash-amount').focus();
}
$('pocket-add').addEventListener('click', () => openCash('add'));
$('pocket-set').addEventListener('click', () => openCash('set'));
$('cash-cancel').addEventListener('click', () => $('cash-dialog').close());
$('cash-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const parsed = parseCashAmount($('cash-amount').value, state.cashType);
  if (!parsed.ok) { $('cash-error').textContent = parsed.error; return; }
  if (!$('cash-date').value) { $('cash-error').textContent = 'Pick a date'; return; }
  if ($('cash-date').value > nowLocal()) { $('cash-error').textContent = 'The date can’t be in the future.'; return; }
  const rec = {
    id: state.cashEditing?.id ?? crypto.randomUUID(),
    createdAt: state.cashEditing ? state.cashEditing.createdAt : Date.now(),
    type: state.cashType,
    amount: parsed.centimes,
    note: $('cash-note').value.trim(),
    date: $('cash-date').value,
  };
  try {
    await (state.cashEditing ? db.updateCash(rec) : db.addCash(rec));
  } catch (err) {
    console.error(err);
    $('cash-error').textContent = 'Could not save. Please try again.';
    return;
  }
  $('cash-dialog').close();
  toast(state.cashType === 'add' ? `Added ✓  ${formatDH(rec.amount)}` : 'Balance corrected ✓');
  renderPocket();
});
$('cash-delete').addEventListener('click', async () => {
  if (!confirm('Delete this entry from your pocket history?')) return;
  try {
    await db.deleteCash(state.cashEditing.id);
  } catch (err) {
    console.error(err);
    $('cash-error').textContent = 'Could not delete. Please try again.';
    return;
  }
  $('cash-dialog').close();
  renderPocket();
});

function showEmptyAlert(balance) {
  $('alert-text').textContent = balance < 0
    ? `You have spent ${formatDH(-balance)} more than the cash you added. Add money or correct the balance in Pocket.`
    : 'You have spent all the cash you added. Add money in Pocket when you take more.';
  $('alert-dialog').showModal();
  if ('vibrate' in navigator) navigator.vibrate([120, 80, 120]);
}
$('alert-ok').addEventListener('click', () => $('alert-dialog').close());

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

$('low-limit').addEventListener('change', async () => {
  const parsed = parseAmount($('low-limit').value);
  if (!parsed.ok) { $('low-limit').value = (state.lowLimit / 100).toString().replace('.', ','); return; }
  state.lowLimit = parsed.centimes;
  await db.setSetting('lowLimit', state.lowLimit);
  toast(`Warning below ${formatDH(state.lowLimit)}`);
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
  $('low-limit').value = (state.lowLimit / 100).toString().replace('.', ',');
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
  const done = await shareOrDownload(`expenses-backup-${today()}.json`, toBackupJSON(all, state.categories, await db.listCash()), 'application/json');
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
  if (!confirm(`Restore ${r.expenses.length} expenses from this backup? Only missing expenses and pocket entries are added; nothing on this phone is changed or removed.`)) return;
  try {
    const existing = await db.listExpenses();
    const merged = mergeExpenses(existing, r.expenses);
    await db.replaceAllData(merged, mergeById(await db.listCash(), r.cashEvents));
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

self.addEventListener('db-blocked', () => {
  const msg = 'Expenses is still open somewhere else (a Chrome tab or an older window). Close it, swipe this app away, then open it again.';
  $('add-error').textContent = msg;
  toast(msg, 8000);
});

// ---------- app lifecycle ----------
let hiddenAt = 0;
let updateReady = false;
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) updateReady = true; });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  // A new version was installed while this one was running: load it now, between uses.
  if (updateReady && !document.querySelector('dialog[open]') && !$('add-amount').value) { location.reload(); return; }
  // Reopened from the side button / Back-Tap: go straight to Add.
  if (Date.now() - hiddenAt > RETURN_TO_ADD_AFTER_MS && !document.querySelector('dialog[open]')) {
    state.month = monthKey(nowLocal());
    showTab('add');
  }
});

async function init() {
  // If storage can't open (another copy of the app is holding it), say so instead of a blank screen.
  const slow = setTimeout(() => self.dispatchEvent(new CustomEvent('db-blocked')), 4000);
  state.categories = await db.getSetting('categories', [...DEFAULT_CATEGORIES]);
  clearTimeout(slow);
  $('add-error').textContent = '';
  state.lowLimit = await db.getSetting('lowLimit', DEFAULT_LOW_LIMIT);
  state.month = monthKey(nowLocal());
  renderCatButtons($('add-cats'), null, pickAddCat);
  const tab = new URLSearchParams(location.search).get('tab');
  showTab(['summary', 'pocket'].includes(tab) ? tab : 'add');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
}
init();
