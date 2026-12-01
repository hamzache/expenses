# Expense Tracker — Short Design

## Why
I don't know where my money goes each month. I pay mostly in cash and forget what I spent, so I need to log each expense the moment I pay and see a summary whenever I want.

## Goals
- Logging an expense takes about 3 seconds and is reachable from anywhere on the phone.
- A summary shows where the month's money went.

## Non-goals (for now)
- Bank or card import (spending is mostly cash).
- Accounts, multiple users, sharing, budgets/limits.
- Automatic cloud sync (possible later: Google Sheet).

## Anti-goals
- Anything that makes adding an expense slow or fiddly. If logging takes too long, the app will stop being used.
- Losing data without warning.

## Constraints
- Phone: Samsung Galaxy S26 Ultra (Android, Chrome).
- Currency: Moroccan dirham (MAD, shown as "DH").

## Approaches considered
1. **Installable web app (PWA), data stored on the phone.** CHOSEN. It installs like a real app on Android, works offline, needs no store or server, and can be launched from the side button or Back-Tap.
2. Native Android app: slower to build and install, with no benefit for this use.
3. Google Form + spreadsheet: slow to enter and weak summaries.
(Earlier, for iPhone, I considered a Shortcut sending to a Google Sheet. It no longer applies after the switch to Android.)

## Design
**Opening it fast**
- Install from Chrome → "Add to home screen / Install app".
- Side button double-press → Open app → Expenses (Settings → Advanced features → Side button).
- Optional: Good Lock → RegiStar → Back-Tap (double/triple tap) → open app.
- The app always opens on the Add screen.

**Add screen**
- Amount field, focused, with the number keyboard open.
- Category buttons in one tap: Groceries, Eating out & café, Transport, Bills, Shopping, Health, Family, Other. You can edit this list.
- Optional short note.
- Date and time filled in automatically (editable for entries logged late).
- Save → short "Saved ✓" confirmation, then the form clears for the next entry.

**Summary screen**
- Month selector (defaults to the current month).
- Total spent this month, in DH.
- Breakdown by category: amount, % of total, simple bar chart.
- Comparison with last month's total.
- List of expenses (newest first); tap one to edit or delete it.

**Data safety**
- Stored on the phone (IndexedDB); the app asks the browser for persistent storage.
- "Back up" exports a file (JSON/CSV) you can save to Google Drive; "Restore" imports it.
- Gentle reminder to back up once a month.

## Builder's calls (Claude)
- English interface; plain HTML/CSS/JS, no framework; hosted as a static page (e.g. a free host) so Chrome can install it.
- The default category list above.
- Check on the real phone that the side button and Back-Tap can launch the installed web app.
