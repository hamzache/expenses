# Expense Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An installable phone web app that logs cash expenses in about 3 seconds and shows a monthly summary in Moroccan dirham.

**Architecture:** A static PWA (plain HTML/CSS/ES modules, no framework, no build step). Pure logic (money parsing, summaries, backup) lives in small modules tested with `node --test`. Storage is a thin IndexedDB wrapper. A service worker caches the app so it works offline.

**Tech Stack:** HTML, CSS, vanilla JS (ES modules), IndexedDB, Service Worker, Web App Manifest, Node 20+ `node:test` for unit tests. No runtime dependencies.

**Spec:** `docs/2026-12-01-expense-tracker-design.md`

## Global Constraints

- Target: Samsung Galaxy S26 Ultra, Chrome on Android; must be installable ("Install app").
- Currency: Moroccan dirham, displayed as `"<amount> DH"` (e.g. `1 250,50 DH`). Use `fr-MA` number formatting: space thousands separator, comma decimals, 2 decimals only when non-zero cents.
- Amounts are stored as integer **centimes** (1 DH = 100) to avoid float errors.
- App always opens on the Add screen.
- Default categories, in this order: Groceries, Eating out & café, Transport, Bills, Shopping, Health, Family, Other. User can edit them.
- English interface.
- Data stays on device (IndexedDB); request `navigator.storage.persist()`.
- Backup = JSON export/import; CSV export as well. Monthly backup reminder.
- Works offline after first load.

## Review Focus

1. **Comma decimals**: users type `12,50` as often as `12.50`; both mean 12.50 DH. (Task 1 test)
2. **Bad amounts**: empty, `0`, negative, letters, or `1.2.3` must be rejected with a message, never saved. (Task 1 test)
3. **Month boundaries in local time**: an expense at 23:30 on 31 Dec belongs to December, not January (no UTC drift). (Task 2 test)
4. **Restore of a corrupt or foreign file**: shows an error and changes nothing; restoring the same backup twice does not duplicate entries (merge by `id`). (Task 3 test)
5. **Renamed/removed category**: old expenses still show and count in the summary under their saved category name. (Task 2 test)

---

## File Structure

```
app/
  index.html            # two screens (Add, Summary) + Settings panel
  style.css
  manifest.webmanifest
  sw.js                 # offline cache
  icons/icon-192.png, icons/icon-512.png
  js/money.js           # parseAmount, formatDH
  js/summary.js         # monthKey, summarizeMonth
  js/backup.js          # toBackupJSON, toCSV, parseBackup, mergeExpenses
  js/db.js              # IndexedDB wrapper
  js/main.js            # UI wiring
tests/
  money.test.mjs, summary.test.mjs, backup.test.mjs
package.json            # { "type": "module", "scripts": { "test": "node --test tests/" } }
```

**Expense record** (used everywhere):
`{ id: string /* crypto.randomUUID() */, amount: number /* integer centimes > 0 */, category: string, note: string, date: string /* local ISO "YYYY-MM-DDTHH:mm" */ }`

---

### Task 1: Project setup + money module

**Files:**
- Create: `package.json`, `app/js/money.js`, `tests/money.test.mjs`

**Interfaces:**
- Produces: `parseAmount(text: string) -> { ok: true, centimes: number } | { ok: false, error: string }`; `formatDH(centimes: number) -> string`

- [ ] **Step 1:** `git init`, create `package.json` as in File Structure, `.gitignore` with `node_modules/`.
- [ ] **Step 2: Write failing tests**

```js
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { parseAmount, formatDH } from '../app/js/money.js';
test('parses dot and comma decimals', () => {
  assert.deepEqual(parseAmount('12.50'), { ok: true, centimes: 1250 });
  assert.deepEqual(parseAmount('12,5'),  { ok: true, centimes: 1250 });
  assert.deepEqual(parseAmount(' 30 '),  { ok: true, centimes: 3000 });
});
test('rejects bad amounts', () => {
  for (const t of ['', '0', '-5', 'abc', '1.2.3', '12,345'])
    assert.equal(parseAmount(t).ok, false, t);
});
test('formats DH', () => {
  assert.equal(formatDH(3000), '30 DH');
  assert.equal(formatDH(1250), '12,50 DH');
  assert.equal(formatDH(125050), '1 250,50 DH');
});
```
(`12,345` is rejected: more than 2 decimals. Normalise any narrow/no-break space from `Intl` to a plain space in `formatDH`.)

- [ ] **Step 3:** `npm test` → FAIL (module not found).
- [ ] **Step 4:** Implement both functions in `app/js/money.js`. Use `Intl.NumberFormat('fr-MA')` for the number part.
- [ ] **Step 5:** `npm test` → PASS.
- [ ] **Step 6:** Commit `feat: money parsing and DH formatting`.

### Task 2: Summary module

**Files:** Create `app/js/summary.js`, `tests/summary.test.mjs`

**Interfaces:**
- Consumes: Expense record.
- Produces: `monthKey(dateStr: string) -> "YYYY-MM"`; `summarizeMonth(expenses: Expense[], month: "YYYY-MM") -> { total: number, previousTotal: number, byCategory: Array<{ category: string, total: number, percent: number }>, items: Expense[] }`, where `byCategory` is sorted by total descending, `percent` is rounded to an integer, `items` are newest first, and `previousTotal` is the total of the month before.

- [ ] **Step 1: Failing tests:**
  - `monthKey('2026-12-31T23:30') === '2026-12'` (string slice, no `Date`/UTC conversion).
  - Given expenses in Nov and Dec 2026, `summarizeMonth(..., '2026-12')` returns only the Dec items, the correct `total`, `previousTotal` = the Nov total, and `byCategory` sorted with the right percents.
  - January rolls back to December of the previous year for `previousTotal` (`'2027-01'` → `'2026-12'`).
  - An expense whose category is not in any current category list (e.g. `'Old Cat'`) still appears in `byCategory`.
  - An empty month returns `{ total: 0, previousTotal: 0, byCategory: [], items: [] }`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: monthly summary`.

### Task 3: Backup module

**Files:** Create `app/js/backup.js`, `tests/backup.test.mjs`

**Interfaces:**
- Produces:
  - `toBackupJSON(expenses, categories) -> string` (shape: `{ app: "expenses", version: 1, exportedAt, categories, expenses }`)
  - `toCSV(expenses) -> string` (header `date,amount_dh,category,note`; amount as `12.50`; fields quoted and inner `"` doubled)
  - `parseBackup(text) -> { ok: true, categories, expenses } | { ok: false, error }`
  - `mergeExpenses(existing, incoming) -> Expense[]` (union by `id`; incoming wins on conflict)

- [ ] **Step 1: Failing tests:** round-trip `toBackupJSON` → `parseBackup` gives the same data; `parseBackup('not json')`, `parseBackup('{"app":"other"}')`, and an expense with a non-integer amount all return `ok:false`; `mergeExpenses(a, a)` has length `a.length`; a CSV note containing `,` and `"` is quoted correctly.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: backup export/import`.

### Task 4: IndexedDB storage

**Files:** Create `app/js/db.js`

**Interfaces:**
- Produces (all async): `addExpense(e)`, `updateExpense(e)`, `deleteExpense(id)`, `listExpenses() -> Expense[]`, `replaceAllExpenses(list)`, `getSetting(key, fallback)`, `setSetting(key, value)`. DB name `expenses`, version 1, stores `expenses` (keyPath `id`) and `settings` (keyPath `key`). Setting keys: `categories` (string[]), `lastBackupAt` (ISO string or null).

- [ ] **Step 1:** Implement with raw `indexedDB` wrapped in promises (no library).
- [ ] **Step 2: Verify in browser:** serve `app/` (`npx serve app` or `python -m http.server -d app`), and in the console run add → list → update → delete; reload and confirm the data persists.
- [ ] **Step 3:** Commit `feat: IndexedDB storage`.

### Task 5: Add screen

**Files:** Create `app/index.html`, `app/style.css`, `app/js/main.js`

**Interfaces:** Consumes `parseAmount`, `addExpense`, `getSetting('categories', DEFAULTS)`.

- [ ] **Step 1:** Build the Add screen (the default screen on load): amount `<input inputmode="decimal" autofocus>`, a large tappable category button grid (one tap selects, highlighted), an optional note, and a date-time `<input type="datetime-local">` prefilled with now (local time), collapsed under "Change date". Save button. Bottom tab bar: **Add | Summary**. Mobile-first, large touch targets, dark/light following the system.
- [ ] **Step 2:** On Save: validate with `parseAmount` (show its error inline); require a category (default to none selected → message "Pick a category"); save; show "Saved ✓" for 1.5 s; clear the amount and note; refocus the amount field.
- [ ] **Step 3: Verify in browser at a 412×915 viewport:** focus lands on the amount at load; `12,5` + Transport saves; empty and `0` show errors; the entry persists after reload (check in console via `listExpenses()`).
- [ ] **Step 4:** Commit `feat: add-expense screen`.

### Task 6: Summary screen + edit/delete

**Files:** Modify `app/index.html`, `app/style.css`, `app/js/main.js`

**Interfaces:** Consumes `summarizeMonth`, `formatDH`, `listExpenses`, `updateExpense`, `deleteExpense`.

- [ ] **Step 1:** Summary screen: month selector (‹ Month YYYY ›, defaults to the current month); big total; "vs last month: +/− X DH" (hidden when the previous month is 0); category rows with name, amount, percent and a CSS bar; then the expense list (date, category, note, amount).
- [ ] **Step 2:** Tapping an expense opens an edit sheet (same fields as Add), with Save and Delete (Delete asks "Delete this expense?").
- [ ] **Step 3: Verify in browser:** add 5 expenses across 2 categories and 2 months; check the totals, percents and month switching; edit the date of one into the other month and confirm it moves; delete one.
- [ ] **Step 4:** Commit `feat: summary screen with edit/delete`.

### Task 7: Settings, backup UI, PWA install + offline

**Files:** Create `app/manifest.webmanifest`, `app/sw.js`, `app/icons/*`; modify `index.html`, `main.js`

- [ ] **Step 1:** Settings panel (⚙ on Summary): edit categories (rename/add/remove/reorder with up/down; removing never touches existing expenses); "Back up" downloads `expenses-backup-YYYY-MM-DD.json` and sets `lastBackupAt`; "Export CSV"; "Restore" file picker → `parseBackup` → on error show it and change nothing → otherwise `mergeExpenses` + `replaceAllExpenses` and categories replaced, with a count message.
- [ ] **Step 2:** Backup reminder: on the Summary screen, show a dismissible banner "Back up your expenses" when `lastBackupAt` is null or more than 30 days old and at least one expense exists.
- [ ] **Step 3:** Manifest: `name` "Expenses", `short_name` "Expenses", `start_url` "./", `display` "standalone", theme/background colours, 192/512 icons (simple generated "DH" icon, also maskable). Service worker: cache-first for app files, with a versioned cache name. On load, register the SW and call `navigator.storage.persist()`.
- [ ] **Step 4: Verify:** Chrome DevTools → Application: manifest has no errors and is installable; SW is active; with offline checked, a reload still works; backup → clear data → restore brings everything back; restoring twice doesn't duplicate; restoring a random `.txt` shows an error.
- [ ] **Step 5:** `npm test` all PASS. Commit `feat: settings, backup, installable offline PWA`.

### Task 8: Host and install on the phone

- [ ] **Step 1:** With the user: create a free GitHub account (the user creates it themselves), create a repo, push, and enable GitHub Pages serving `app/` (or deploy `app/` to Netlify). Hosting must be HTTPS.
- [ ] **Step 2:** The user opens the URL in Chrome on the S26 Ultra → ⋮ → Install app.
- [ ] **Step 3:** The user sets Settings → Advanced features → Side button → Double press → Open app → Expenses. If the installed web app is not listed, fall back to Good Lock → RegiStar → Back-Tap / side-key action, or a home-screen icon; report which worked.
- [ ] **Step 4:** Confirm on the phone: the side button opens the Add screen with the keyboard up; one expense saves; airplane mode still works.
