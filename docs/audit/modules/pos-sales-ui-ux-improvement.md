# UI/UX improvement 5: POS & Sales

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `d7cb6687`)
- **Status:** rows 1–4 approved with the recommended options and implemented; results in section 8. Frontend only.
- **Scope of this pass.** POS & Sales has six areas (POS terminal, sales, returns, layaways, cash registers, tills). This pass covers what a cashier repeats all day: **ring up a sale → take payment → (sometimes) take a return → close the drawer at the end of the shift.** The other screens are listed in section 4 as *not reviewed in this pass*; I am not claiming anything about them.
- **Method:**
  - I read the terminal, the cart, the payment window, the new-return page and the close-shift window, following those tasks.
  - The shortcut problem in row 1 was **checked with a test**: with the payment window open, F8 holds the sale. A throw-away test confirmed it (1 sale held, payment window closed, cart empty). The test file was then deleted.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Used by | Daily task |
|---|---|---|---|
| POS terminal (cart, payment, receipt) | `/pos` | cashier | every sale, all day |
| Register session bar / close shift | `/pos`, `/cash-registers/sessions/:id` | cashier, supervisor | open the drawer, count it at the end |
| New return | `/sales/:id/return` | cashier, supervisor | take goods back, refund |
| Sales and returns lists | `/sales`, `/returns` | supervisor, accountant | find an invoice, reprint, start a return |

## 2. What already works well (keep it)

- **The terminal is keyboard-first:** F2 search, F4 customer, F8 hold, F9 pay. The hints are on screen (search placeholder, F4 in the customer button, F8 / F9 on the buttons). A scanner's Enter adds the item, and a pack barcode adds the whole pack.
- **Payment is quick for cash:** the amount starts at the total and is selected, so typing the cash given and pressing Enter completes the sale. The 100 / 500 / 1,000 round-up buttons fill the cash given. Change is shown large.
- **Money is safe:** every total comes from the server; checkout and hold reuse the same idempotency key on a retry, so a timeout cannot sell twice.
- After a sale the receipt opens with *New sale*, and focus goes back to the scanner.
- The sales, returns and layaways lists keep search, status and page in the URL (done in audit fix PS-02).
- The till locks after 5 minutes without input and unlocks with the cashier's PIN.

## 3. Usability problems found

### UX-PS-01: Medium. Shortcut keys still work behind an open window: F8 during payment holds the sale

**Page:** POS terminal.

**Problem.**
- The F2 / F4 / F8 / F9 keys are read on the whole page (`window` keydown in `pos-terminal-page.tsx`), also while the payment window, the receipt, a price or exchange window, or the held-sales list is open.
- **Checked with a test:** cart with one item → F9 (payment opens) → F8. The sale was held, the payment window closed and the cart emptied. A cashier who presses F8 by mistake while the customer is paying loses the sale from the screen. It can be found again under *Held sales*, but at a busy counter this is confusing, and a cashier may scan everything again.
- F9 pressed again while a payment is being sent resets the "sending" state, so *Complete sale* can be clicked again. The server's idempotency key stops a double sale, but the screen should not offer it.

**Root cause.** The shortcut handler does not check whether a window is open.

**Proposal.**
- The shortcuts work only on the bare terminal: when a window (dialog or side sheet) is open they do nothing. Inside the payment window, Enter still completes the sale and Esc still goes back to the cart.
- No change to what the keys do on the terminal.

| | Before | After |
|---|---|---|
| F8 pressed while the payment window is open | sale held, cart emptied | nothing happens |
| F9 pressed while a payment is being sent | *Complete sale* can be clicked again | nothing happens |

### UX-PS-02: Medium. A stray click outside the window throws away the drawer count or a split payment

**Windows:** close shift (count the drawer), POS payment.

**Problem.**
- **Close shift:** counting by notes has **10 boxes for BDT** (1,000 down to 1), plus notes and, over the limit, a manager approval. A click outside the window or Esc closes it and every count is lost; the cashier counts the drawer again.
- **Payment:** a split payment (card plus a bKash amount plus a transaction ID, or a gift card code that was checked) is lost the same way. The window opens again with only cash = total.
- The app already blocks closing on an outside click where a window holds something that must not be lost (gift card code window, two-factor setup).

**Proposal.**
- A click outside these two windows does nothing. *Cancel* / *Back to cart*, the × and Esc still close them, so closing is always a deliberate action.
- No change to the counting, the variance check or the approval.

| | Before | After |
|---|---|---|
| Click outside after counting 10 note boxes | count lost, count the drawer again | window stays, count kept |
| Click outside after a split payment | tenders lost, type them again | window stays |

### UX-PS-03: Medium. Leaving a new return loses the chosen lines and refunds, without a warning

**Page:** new return.

**Problem.**
- The cashier picks quantities or ticks serials per line, sets *back to stock*, presses *Calculate refund* and splits the refund. The back arrow, the menu or the browser Back leave the page at once and all of it is lost.
- Modules 3 and 4 already ask before leaving a half-filled form (`UnsavedGuard`); this page does not.

**Proposal.**
- Ask before leaving once a quantity, serial or note is entered, with the shared `UnsavedGuard`. No question after the return is completed or sent for approval.

| | Before | After |
|---|---|---|
| Back arrow after choosing lines | page left, choices lost | asks "Leave this page?" |

### UX-PS-04: Medium. Returning a whole invoice means typing every line

**Page:** new return.

**Problem.**
- The most common return is "the customer brings everything back". Today each line needs its quantity typed (or each serial ticked). An invoice with 8 lines means 8 boxes to fill before *Calculate refund*.

**Proposal.**
- A *Return all* button above the table fills every line with what can still be returned and ticks every serial not yet returned. The cashier can then lower any line. Lines with nothing left stay empty.
- Only the screen changes; the server checks the quantities as it does now.

| | Before | After |
|---|---|---|
| Return all 8 lines of an invoice | 8 boxes filled | 1 click |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed:** layaways (list, payments, cancel), till devices, register settings, receipt sending, the exchange flow at the till, sale cancellation. I make no claim about them.
- **Considered, not proposed: return reason optional.** *No reason given* is the default, and the reason only sets the *back to stock* default. Unlike the adjustment reason in module 4, it does not change the accounting, and the *back to stock* switch is visible on every line. Making it required would add 2 clicks to every return, so I left it.
- **Considered, not proposed: payment round-up buttons ignore cash rounding.** They round the total up to 100 / 500 / 1,000. With cash rounding on, the payable amount can differ by less than one rounding step, but the buttons are always at or above it, so the change is still right.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-PS-01 | shortcuts ignored while a dialog or sheet is open | `pos/pages/pos-terminal-page.tsx` | low; terminal-only |
| 2 | UX-PS-02 | outside click does not close close-shift and payment windows | `registers/components/session-dialogs.tsx`, `pos/components/payment-dialog.tsx` | low |
| 3 | UX-PS-03 | `UnsavedGuard` on new return | `returns/pages/return-pages.tsx` | low; same shared guard as modules 3–4 |
| 4 | UX-PS-04 | *Return all* button | `returns/pages/return-pages.tsx`, i18n en/bn | low; server re-checks quantities |

All rows are frontend only: no API, database or permission change. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/pos`, `sales`, `returns`, `registers`, `layaways`, `tills`: **41 test files, 199 tests passed** (`.claude/reports/uxps-baseline-vitest.log`, HEAD `d7cb6687`).
- Planned checks after the change: typecheck, lint, build, the new tests, the full Vitest suite. Browser checks: not done unless you ask (no Playwright).

## 7. Decisions

1. Rows: all four approved with the recommended options.
2. Row 2: an outside click never closes the two windows (not only when something is typed); *Cancel* / *Back to cart*, × and Esc still close them. Approved.

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-PS-01 | The terminal's F2 / F4 / F8 / F9 handler returns at once while any dialog or alert dialog is open (payment, receipt, price, exchange, held or recent sales sheet, customer picker, approvals). On the bare terminal the keys work as before. | `pos/pages/pos-terminal-page.tsx` |
| 2 | UX-PS-02 | `onInteractOutside` prevents the close on the payment window (also used by the exchange checkout) and the close-shift window, the same way as the gift card code window. Esc, × and the window's own close buttons are unchanged. | `pos/components/payment-dialog.tsx`, `registers/components/session-dialogs.tsx` |
| 3 | UX-PS-03 | `UnsavedGuard` on the new return while a quantity, a serial or a note is entered; the back arrow, menu and browser Back ask. After the return is completed or sent for approval the page's own move is silent (`leavingRef`), also through the credit note window. | `returns/pages/return-pages.tsx` |
| 4 | UX-PS-04 | *Return all* above the lines: each line gets what can still be returned; a serial line gets all serials not yet returned. A serial line with units waiting on another return is left empty (which serial came back is the cashier's call), and so are lines with nothing left. The button is disabled when nothing can be filled. The server checks the quantities as before. | `return-pages.tsx`, i18n `returns` (en, bn) |

No API, database, permission or business-logic change. Nothing is posted, priced or recalculated by the browser.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| F8 pressed while the payment window is open (UX-PS-01) | sale held, payment window closed, cart emptied (checked with a test) | nothing happens |
| F9 pressed while a payment is being sent (UX-PS-01) | the sending state is reset, *Complete sale* clickable again (read from the code, not run) | nothing happens |
| Stray click outside after counting the drawer by notes (UX-PS-02) | up to 10 counts and the notes lost | window and counts kept |
| Stray click outside during a split payment (UX-PS-02) | tenders, references and checked gift cards lost | window and tenders kept |
| Back arrow with chosen return lines (UX-PS-03) | lines and refund split lost, no warning | asked first; *Cancel* keeps everything |
| Return every line of an 8-line invoice (UX-PS-04) | 8 boxes filled | 1 click |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/pos/pages/ux-ps-pos-sales.test.tsx` (6 tests):
- terminal: with the payment window open, F8 and F4 do nothing (no hold, cart kept); after Esc, F8 holds the sale;
- payment window: a click on the backdrop keeps it and the typed amount; Esc closes it;
- close shift: a click on the backdrop keeps the note count (total still shown); *Cancel* closes it;
- new return: *Return all* fills the plain line and the free serial, leaves the serial line with a pending unit and the fully returned line; a lowered line is posted as lowered; *Send for approval* leaves without a question;
- new return: the back link asks; *Cancel* keeps the quantity; *Leave anyway* leaves;
- new return: an untouched page is left without a question.

Run without the fixes (source files stashed, tests kept), the tests fail where they should: rows 1, 3 and 4 failed (3 tests); the two row-2 tests failed once the outside click was made on the backdrop (a first version pressed on `document.body` and passed without the fix, so it was replaced). Logs: `.claude/reports/uxps-vitest-without-fix.log` (last run: row 2).

No existing test needed a change.

| Check | Result | Log |
|---|---|---|
| Typecheck | exit 0 | `.claude/reports/uxps-typecheck.log` |
| Lint (oxlint) | exit 0; the same unrelated warning as before (`store-builder/inspector/content-forms.tsx`) | `.claude/reports/uxps-lint.log` |
| Vitest, new tests | 6 passed | `.claude/reports/uxps-vitest-new.log` |
| Vitest, `pos`, `sales`, `returns`, `registers`, `layaways`, `tills` | 205 passed (42 files); baseline 199 (41 files) | `.claude/reports/uxps-vitest-1.log` |
| Vitest, full suite, default workers (2 runs) | not clean: run 1 had 4 failures, run 2 had 2 others, all in other modules (store builder, translations, accounting), "unable to find" on a page's first render; each of the 6 passes when its file runs alone with these changes; the 2 files of run 1 that still failed in a 4-file rerun also pass on clean HEAD and pass 2 of 2 with these changes. The machine had 51 node processes running. | `.claude/reports/uxps-vitest-full.log`, `uxps-vitest-full-2.log`, `uxps-vitest-rerun4.log`, `uxps-vitest-head2.log`, `uxps-vitest-mine2-*.log`, `uxps-vitest-rerun-flaky.log` |
| Vitest, full suite, `--maxWorkers=4` | 4463 passed, 3 skipped (573 files passed, 1 skipped); exit 0 | `.claude/reports/uxps-vitest-full-3.log` |
| Build | exit 0 | `.claude/reports/uxps-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Known limits

- Row 1 looks for any open `dialog` / `alertdialog` on the page. A future always-visible element with that role on the terminal would switch the shortcuts off; none exists today.
- Row 2 keeps Esc as a close key, so Esc during a count still closes the window (it is a deliberate key, unlike a stray click).
- Row 4 does not choose serials for a line with units waiting on another return.

### Please check in the browser

- At the till: F8 / F9 inside the payment window do nothing; on the terminal they still work.
- Clicking the dimmed area around the payment and close-shift windows: they stay open.
- *Return all* on a long invoice, also on a phone (the button sits above the table, right).
