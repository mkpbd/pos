# UI/UX improvement 8: Accounting

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `407706d0`)
- **Status:** rows 1–6 approved with the recommended options and implemented; results in section 8. Frontend only.
- **Scope of this pass.** The pages where an accountant types or ticks something that can be lost or posted:
  - **new manual journal** (`/accounting/journals/new`) and the journals list;
  - **opening balances** (`/accounting/opening-balances`);
  - **bank reconciliation** (`/accounting/reconciliations/:id`);
  - **account mapping** (`/accounting/mapping`);
  - the **account** and **transfer money** windows on the chart of accounts.

  The work these pages are used for: **post a correction → find it again → reconcile the bank → set opening balances once**.
- **Method:**
  - I read each page and its dialogs, following those tasks, and the shared `UnsavedGuard`, `FormField` and `ConfirmDialog` they could use.
  - I checked which fields the client and the server require (`transferErrors`, the journal *Post* button condition).
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Chart of accounts | `/accounting` | `accounting.view` (edit: `accounting.manage`) | balances, new / edit account, transfer money |
| Journals | `/accounting/journals`, `/:journalId` | `accounting.view` (reverse: `manage`) | find a journal, reverse a manual one |
| New journal | `/accounting/journals/new` | `accounting.manage` | corrections, accruals, owner's money |
| Ledger | `/accounting/ledger` | `accounting.view` | one account's lines |
| Opening balances | `/accounting/opening-balances` | `accounting.manage` | balances carried in, per branch |
| Statements | `/accounting/statements` | `accounting.view` | P&L, balance sheet, cash book |
| Account mapping | `/accounting/mapping` | `accounting.view` (edit: `manage`) | which account each automatic posting uses |
| Reconciliations | `/accounting/reconciliations`, `/:id` | `accounting.view` (edit: `manage`) | match a bank statement |
| Settings | `/accounting/settings` | `accounting.manage` | fiscal year, posting, lock date, re-post |

## 2. What already works well (keep it)

- The new journal and the opening balances show debits, credits and what is off **while typing**, and *Post* stays off until the journal balances.
- Every posting (journal, reversal, opening balances, transfer) sends an Idempotency-Key and reuses it on a retry.
- Opening balances say which journal is in force and that posting again reverses and replaces it; the balancing line to opening equity is shown before posting.
- Reversing, deleting a reconciliation draft and undoing a finished one each ask first.
- List filters (journals, chart as-of date and branch) live in the URL, so Back returns to the same list (AC-02).
- Account mapping already has *Undo changes* and says that changes apply from now on.

## 3. Usability problems found

### UX-AC-01: Medium. Typed accounting work is lost without a warning when the page is left

**Where:** new journal, opening balances, reconciliation, account mapping.

**Problem.**
- **New journal:** a journal of several lines (accounts, amounts, notes) is thrown away by *Cancel*, a sidebar link or Back. Nothing asks.
- **Reconciliation:** ticks are saved only by *Save* or *Finish*. The page even says "Unsaved changes", but leaving drops the ticks. Ticking a month's statement can be 50–100 lines.
- **Account mapping:** the page knows it is changed (*Undo changes* turns on), but leaving does not ask.
- **Opening balances:** a grid of typed amounts is lost the same way.
- Modules 1–6 use the shared `UnsavedGuard` for this; the accounting pages do not use it at all.

**Proposal.**
- `UnsavedGuard` on the four pages, while there is unsaved work:
  - new journal: a memo, or any line with an account, amount or note;
  - reconciliation: ticks that differ from the saved ones (the existing `dirty`);
  - account mapping: the existing `dirty`;
  - opening balances: amounts or the date that differ from what is in force.
- After a successful post or save the guard is off, so the page moves on without a question.

| | Before | After |
|---|---|---|
| Leaving a typed journal, unsaved ticks, mapping or opening grid | lost, no warning | asked first |

### UX-AC-02: Medium. Changing the branch on opening balances silently wipes the typed amounts

**Where:** opening balances, the *Branch* list.

**Problem.**
- The grid is rebuilt for the chosen branch (it starts from that branch's opening journal). Amounts typed for the previous branch are discarded at once, with no word.
- It is easy to type a whole grid and then notice the branch was wrong.

**Proposal.**
- When the amounts or the date were changed, picking another branch first asks: "Switch to {branch}? The amounts typed here are not posted and will be cleared." *Switch* / *Stay*.
- With nothing changed it switches at once, as now.

| | Before | After |
|---|---|---|
| Switching branch after typing amounts | amounts gone, no warning | asked first |

### UX-AC-03: Medium. The new journal's *Post* stays off without saying why when the memo is empty

**Where:** new journal.

**Problem.**
- *Post* needs a balanced journal **and** a memo. Balance and line problems are explained on the page ("Off by …", the line rule).
- A missing memo is not: the journal shows *Balanced* and *Post* is simply grey. The memo field is not marked as required.

**Proposal.**
- *Memo* gets the shared required mark, and the page gets the "Fields marked * are required." note.
- When the journal is otherwise ready but the memo is empty, a line next to *Post* says "Write a memo to post."

| | Before | After |
|---|---|---|
| Balanced journal, no memo | *Post* grey, no reason | reason shown next to *Post* |
| Required fields marked | 0 of 1 | 1 of 1 |

### UX-AC-04: Low. Reconciliation *Finish* is off with the reason only in a tooltip, or none

**Where:** reconciliation draft.

**Problem.**
- When the difference is not zero, the reason "The difference must be zero" is only the button's `title`. A disabled button often shows no tooltip, and a screen reader does not read it.
- When the statement date or balance was edited but not applied with *Update statement*, *Finish* is off with no reason at all.

**Proposal.**
- A short line next to the buttons while *Finish* is off: "The difference must be zero to finish." or "Update the statement first." (the existing texts where they exist).

### UX-AC-05: Low. The account and transfer windows do not mark required fields, and a stray click outside throws them away

**Where:** *New account* / *Edit account*, *Transfer money*.

**Problem.**
- Account: *Code* and *Name* are required (*Save* is off without them), but not marked.
- Transfer: *From*, *To*, *Amount*, *Date* and *Memo* are required (the form checks them on *Transfer*), but not marked.
- A click outside closes either window and loses what was typed (accounts, amount, fee, memo).

**Proposal.**
- The shared required marks on those fields and the "Fields marked * are required." note.
- A click outside does nothing (as in modules 5–7). *Cancel*, × and Esc still close them.

| | Before | After |
|---|---|---|
| Required fields marked (account / transfer) | 0 of 2 / 0 of 5 | 2 of 2 / 5 of 5 |
| Stray click outside a typed transfer | entry lost | window stays |

### UX-AC-06: Low. An empty filtered journal list looks like an empty period, with no way back

**Where:** journals list.

**Problem.**
- With a search, source, account or branch filter that matches nothing, the list says "No journals in this period". Clearing means resetting each filter by hand.

**Proposal.**
- When one of those filters is set and nothing matches: "Nothing matches these filters" with *Clear filters*. That resets them and the page, and keeps the date range (as in modules 3, 4, 6 and 7).

| | Before | After |
|---|---|---|
| Back from a search with no match | reset up to 4 filters by hand | 1 click |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed in depth:** the statements page (read only for its date and empty states), the ledger beyond its empty state, and the settings page beyond its forms. I make no claim about their layout.
- **Considered, not proposed: format the dates.** Accounting pages show dates as `2026-12-22` throughout (journals, ledger, reconciliation, cash book), the same as their date inputs and the books export. Module 7 changed this for expenses, but here it is consistent within the module and a cosmetic change across six pages and about 80 date strings in the tests. I can do it as a separate pass if you want it.
- **Considered, not proposed: a "balance with this line" button** that fills the remaining difference into a journal line. It would put a figure into a financial entry for the user. The page already shows the exact amount that is off, which the user can type.
- **Considered, not proposed: a confirmation before posting a journal.** *Post* is already off until it balances, and a wrong manual journal is reversed from its page.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-AC-01 | `UnsavedGuard` on new journal, opening balances, reconciliation, account mapping | `journal-pages.tsx`, `opening-balances-page.tsx`, `reconcile-pages.tsx`, `account-mapping-page.tsx` | low; same component as modules 1–6 |
| 2 | UX-AC-02 | ask before a branch switch discards typed opening amounts | `opening-balances-page.tsx`, i18n `accounting` | low |
| 3 | UX-AC-03 | required mark on *Memo* + "Write a memo to post." | `journal-pages.tsx`, i18n | low |
| 4 | UX-AC-04 | visible reason while *Finish* is off | `reconcile-pages.tsx`, i18n | low |
| 5 | UX-AC-05 | required marks + no close on outside click, account and transfer windows | `accounts-page.tsx`, `transfer-dialog.tsx` | low |
| 6 | UX-AC-06 | filtered empty state with *Clear filters* on the journals list | `journal-pages.tsx` | low |

All rows are frontend only: no API, database, permission or posting-logic change. Nothing is posted, filled in or recalculated for the user. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/accounting`: **7 test files, 52 tests passed** (`.claude/reports/uxac-baseline-vitest.log`, HEAD `407706d0`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the accounting tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions

1. Rows: all six approved with the recommended options.
2. Row 5: an outside click never closes the account or transfer window; *Cancel*, × and Esc still close them (as in modules 5–7).
3. Row 6: the "Nothing matches these filters" / *Clear filters* texts are reused from module 3 (`purchasing.filter.*`), as modules 4, 6 and 7 did.
4. Not done, as proposed: date formatting and a "balance with this line" button (section 4).

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-AC-01 | The shared `UnsavedGuard` (asks "Leave without saving?" on a link, Back or *Cancel*, and on a browser reload or close) on: the new journal while it has a memo or any line with an account, amount or note; opening balances while the date or an amount differs from what the grid started with; a reconciliation draft while the ticks differ from the saved ones; account mapping while it is changed. It is off after a successful post (journal, opening balances), after a save (mapping, ticks) and when a reconciliation draft is deleted. | `journal-pages.tsx`, `opening-balances-page.tsx`, `reconcile-pages.tsx`, `account-mapping-page.tsx` |
| 2 | UX-AC-02 | On opening balances, picking another branch while the date or amounts are changed asks "Switch to {branch}? The amounts typed here are not posted and will be cleared." with *Cancel* / *Switch branch*. With nothing changed, it switches at once as before. | `opening-balances-page.tsx`, i18n `accounting` (en, bn) |
| 3 | UX-AC-03 | New journal: *Memo* has the shared required mark and the page has the "Fields marked * are required." note. When the journal is otherwise ready but the memo is empty, "Write a memo to post." stands next to *Post journal*. The *Post* condition is unchanged. | `journal-pages.tsx`, i18n |
| 4 | UX-AC-04 | On a reconciliation draft, while *Finish* is off: "Update the statement first." when the statement date or balance was edited but not applied, otherwise "The difference must be zero to finish." Shown in the status line under the header; the button's tooltip stays. | `reconcile-pages.tsx`, i18n |
| 5 | UX-AC-05 | Account window: *Code* and *Name* marked required. Transfer window: *From*, *To* (on the select trigger), *Amount*, *Date* and *Memo* marked required. Both get the required note, and `onInteractOutside` prevents the close on a click outside. | `accounts-page.tsx`, `transfer-dialog.tsx` |
| 6 | UX-AC-06 | Journals list: an empty list with a search, source, account or branch filter shows "Nothing matches these filters" and *Clear filters*, which resets those filters and the page in the URL and keeps the date range. The unfiltered empty state is unchanged. | `journal-pages.tsx` |

No API, database, permission or posting-logic change. Nothing is posted, filled in or recalculated for the user; the conditions for *Post*, *Finish* and *Transfer* are the same as before.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| Leaving a typed journal, opening grid, unsaved ticks or mapping (UX-AC-01) | lost, no warning | asked first |
| Switching branch after typing opening amounts (UX-AC-02) | amounts gone, no warning | asked first |
| Balanced journal, no memo (UX-AC-03) | *Post* grey, no reason | reason next to *Post* |
| Required fields marked: journal / account / transfer (UX-AC-03, 05) | 0 of 1 / 0 of 2 / 0 of 5 | 1 of 1 / 2 of 2 / 5 of 5 |
| Why *Finish* is off (UX-AC-04) | tooltip only, or nothing | on the page |
| Stray click outside the account or transfer window (UX-AC-05) | typed fields lost | window stays |
| Back from a journal search with no match (UX-AC-06) | reset up to 4 filters by hand | 1 click |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/accounting/ux-ac-accounting.test.tsx` (8 tests):
- new journal: the required note and *Memo* `aria-required`; a balanced journal without a memo has *Post* off and "Write a memo to post."; *Cancel* asks and *Cancel* in the question keeps the lines; with a memo the text goes, *Post* posts the memo and moves to the journal without a question;
- opening balances: after typing an amount, choosing *North* asks "Switch to North?"; *Cancel* keeps the amount and the branch; a navigation asks "Leave without saving?"; *Switch branch* switches and the grid starts empty;
- opening balances with nothing typed: the branch switches at once, no question (unchanged behaviour, so this test also passes without the fixes);
- reconciliation: "The difference must be zero to finish." until the line that balances is ticked; a typed, unapplied statement balance shows "Update the statement first."; *All reconciliations* asks and staying keeps the tick;
- account mapping: a changed choice asks on navigation; *Leave anyway* leaves;
- account window: required note, *Code* and *Name* `aria-required`, a click on the backdrop keeps the typed code;
- transfer window: required note, *Amount*, *Date*, *Memo* and both account selects `aria-required`, a click on the backdrop keeps the amount;
- journals list opened with a search, a source and a date range: *Clear filters* removes the search and source and keeps `from` / `to`, then "No journals in this period".

Run without the fixes (the six page files stashed, tests and i18n kept): 7 of 8 failed; the eighth is the unchanged-behaviour test above (`.claude/reports/uxac-vitest-without-fix.log`). The two outside-click tests were also run with only `onInteractOutside` removed: both failed (`uxac-vitest-without-outside.log`).

No existing test needed a change.

The two full runs each had one different storefront failure, a 5-second wait timing out under load; both pass when run alone, and this change touches no storefront file or shared component (`UnsavedGuard` is used, not changed). Module 5 saw the same kind of load-only failure. A clean full run was not obtained in this pass.

| Check | Result | Log |
|---|---|---|
| Typecheck | exit 0 | `.claude/reports/uxac-typecheck.log` |
| Lint (oxlint) | exit 0; the same unrelated warning as before (`store-builder/inspector/content-forms.tsx`) | `.claude/reports/uxac-lint.log` |
| Vitest, new tests | 8 passed | `.claude/reports/uxac-vitest-new.log` |
| Vitest, `accounting` | 60 passed (8 files); baseline 52 (7 files) | `.claude/reports/uxac-vitest-module.log` |
| Vitest, full suite, `--maxWorkers=4`, run 1 | 4484 passed, 1 failed, 3 skipped (575 files passed). The failure: `storefront/storefront-checkout.test.tsx` › "has the shopper choose an area…", a text not found within 5 s. Run alone: 28 of 28 passed (`uxac-vitest-rerun-flaky.log`) | `.claude/reports/uxac-vitest-full.log` |
| Vitest, full suite, `--maxWorkers=4`, run 2 | 4484 passed, 1 failed, 3 skipped. A different failure: `storefront/pages/theme-draft.test.tsx` › "asks before leaving with unsaved changes", the question not found within 5 s. Run alone: 11 of 11 passed (`uxac-vitest-rerun-flaky-2.log`) | `.claude/reports/uxac-vitest-full-2.log` |
| Build | exit 0 | `.claude/reports/uxac-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Known limits

- Opening amounts are compared as typed (trimmed), so changing `100` to `100.00` counts as a change and asks.
- Unapplied edits to the reconciliation's statement date or balance alone do not trigger the leave question; only the ticks do (as proposed). *Finish* still says "Update the statement first." for them.
- Esc still closes the account and transfer windows (a deliberate key, unlike a stray click).
- A reload or closing the tab is covered by the browser's own leave prompt (from `UnsavedGuard`), not by the page's question.

### Please check in the browser

- New journal: type two lines, then use the sidebar: the question appears; after *Post journal* it does not.
- Opening balances: type an amount and pick another branch.
- A reconciliation draft: tick a line and leave; and the line under the header while *Finish* is off.
- A click on the dimmed area around the account and transfer windows: they stay open.
