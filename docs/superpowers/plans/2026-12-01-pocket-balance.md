# Pocket Balance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (user chose Native). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Track cash put in the pocket, show the live balance, and warn when it is low or empty.

**Architecture:** A new pure module `pocket.js` computes the balance from cash events plus expenses. A new IndexedDB store `cash` holds the events (DB v2). Backup format v2 adds `cashEvents`. The UI gets a Pocket tab, a cash dialog, an alert dialog and a low-limit setting.

**Tech Stack:** Same as the expense tracker (vanilla JS, IndexedDB, node:test).

**Spec:** `docs/2026-12-01-pocket-balance-design.md`

## Global Constraints
- Cash event: `{ id: string, type: 'add' | 'set', amount: integer centimes (add > 0, set >= 0), note: string, date: "YYYY-MM-DDTHH:mm" }`.
- Default low limit 100 DH (10000 centimes), setting key `lowLimit`.
- Backups v1 must still restore.
- Bump the SW cache to `v3` and add `js/pocket.js` to FILES.

## Review Focus
1. An expense edited/re-dated to before the latest correction stops counting (computed, not stored). (Task 1 test)
2. A correction to 0 is allowed; an add of 0 is not. (Task 1 + Task 2 tests)
3. An old v1 backup restores with empty pocket history. (Task 2 test)
4. Restoring the same v2 backup twice does not duplicate cash events. (Task 2 test)
5. Negative balance displays as "-50 DH" and red. (Task 1 formatDH test)

---

### Task 1: pocket.js
**Files:** Create `app/js/pocket.js`, `tests/pocket.test.mjs`
**Produces:**
- `computeBalance(expenses, cashEvents) -> { hasPocket: boolean, balance: number, since: string | null }`
- `pocketAlert(balance: number, lowLimit: number) -> null | { level: 'empty' | 'low' }` (`empty` if ≤ 0, `low` if < lowLimit)
- `sortCashEvents(events) -> events newest first`

Tests:
- No events → `{ hasPocket:false, balance:0, since:null }`.
- add 1000 DH on 12-01 08:00, expenses of 45 + 20 after it, plus one 300 DH expense on 11-30 → balance 93500.
- A set to 1000 DH after earlier adds ignores everything before it; an add of 500 after the set gives 1500 − later expenses.
- An expense at the same minute as the set counts (is subtracted).
- `pocketAlert(0, 10000).level === 'empty'`, `(-5, …) 'empty'`, `(9999, 10000) 'low'`, `(10000, 10000) === null`.
- `formatDH(-5000) === '-50 DH'` (add to money tests).

### Task 2: backup v2
**Files:** Modify `app/js/backup.js`, `tests/backup.test.mjs`
- `toBackupJSON(expenses, categories, cashEvents = [])` writes `version: 2, cashEvents`.
- `parseBackup` accepts v1 (→ `cashEvents: []`) and v2; validates events (type, amount rule, date); rejects other versions.
- Generic `mergeById(existing, incoming)` (existing wins); `mergeExpenses` = mergeById.
Tests: v2 round-trip incl. cash; v1 JSON restores with `cashEvents: []`; bad cash event (add amount 0, type 'x') → ok:false; set amount 0 OK; mergeById no duplicates.

### Task 3: db.js v2
Add store `cash` (keyPath id) in `onupgradeneeded` (keep v1 stores); add `addCash, updateCash, deleteCash, listCash, replaceAllCash`; `db.onversionchange = () => db.close()`; reset `dbPromise` on open error. Verify in browser: an existing v1 DB upgrades and keeps its expenses.

### Task 4: UI
Modify `index.html`, `style.css`, `main.js`, `sw.js`.
- Tabs Add | Pocket | Summary. Pocket line at the top of Add (tap → Pocket tab).
- Pocket screen: balance (red if < 0), "since <date>" line, [+ Add money] [Correct balance], History (newest first: date, `+ 1 000 DH Added` / `= 200 DH Corrected`, note), tap → edit/delete.
- Cash dialog: amount (parseAmount; for set also allow "0"), note, date-time (default now), Save/Delete/Cancel.
- After saving an expense: compute the balance; `empty` → alert dialog "Your pocket is empty" + balance, OK button; `low` → toast "Only N left in your pocket".
- Settings: "Low balance warning (DH)" input saved as `lowLimit`.
- Backup/restore include cash events.
Verify in browser at 412×915: add 1000 → log 950 → low toast; log 100 → empty dialog, red −50; correct to 200 → 200; edit/delete history; backup/restore round-trip; offline still loads.
