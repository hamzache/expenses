# Pocket Balance — Short Design (approved 2026-12-01)

## Why
I take cash with me (e.g. 1000 DH) and want to see how much should be left as I log expenses, get warned when it runs out, and keep a history of when and how much cash I added.

## Goals
- Record cash added (amount + date); keep a history.
- Show the live balance (what should be in my pocket).
- Warn when the balance is low and when it reaches zero.
- Let me correct the balance to what I actually counted.

## Non-goals
- Multiple wallets/accounts, bank/card balances, phone notifications when the app is closed.

## Anti-goals
- Slowing down the Add flow; losing pocket history (must be in backups).

## Approaches
One sensible way: store pocket events (add / correct) next to expenses and compute the balance from them. Rejected alternative: storing a single running balance number. It breaks when expenses are edited, deleted, re-dated or restored.

## Design (as approved)
- **Add money (+X):** added to what's left (50 + 1000 = 1050).
- **Correct balance (=X):** the balance becomes X at that moment.
- **Balance** = last correction (or 0) + adds after it − expenses dated after it. Expenses before the first add/correction don't count.
- **UI:** "In pocket: N DH ›" at the top of Add; new **Pocket** tab (tabs: Add | Pocket | Summary) with big balance, [+ Add money] [Correct balance], History list (tap to edit/delete).
- **Alerts after saving an expense:** below the low limit (default 100 DH, editable in Settings) → "Only N DH left in your pocket"; at or below zero → blocking warning "Your pocket is empty" (tap OK). Balance shown in red when negative.
- **Backups** include pocket history; old backups still restore.

## Builder's calls (Claude)
- Events at the same minute as a correction count after it (you usually correct, then log).
- The low warning shows every time an expense leaves the balance under the limit (not only the first time), as a short message; the empty warning shows every time it is ≤ 0.
- No pocket events yet → the Add screen shows "Set your pocket money ›" instead of a balance; no alerts.
