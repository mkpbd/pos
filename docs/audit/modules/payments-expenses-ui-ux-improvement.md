# UI/UX improvement 7: Payments & Expenses

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `5a0f6e5b`)
- **Status:** rows 1–4 approved with the recommended options (row 1: option A) and implemented; results in section 8. Frontend only.
- **Scope of this pass.** The whole module; it has two pages:
  - **Expenses** (expense and income tabs, and categories);
  - **Payments** (the ledger, and customer payments).

  The work these pages are used for: **record an expense or other income → find it again → void a wrong one**, and **look up money in and out**.
- **Method:**
  - I read both pages and their dialogs, following those tasks.
  - I checked on the server whether a new shop starts with expense categories. It does not. The only category created automatically is the one a system expense needs (`RecordSystemExpense`).
  - I checked who may create categories: the same `expenses.manage` permission as recording an expense.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Used by | Daily task |
|---|---|---|---|
| Expenses (expense / income / categories tabs) | `/expenses` | manager, accountant, cashier with `expenses.manage` | record rent, bills, petty cash; other income; void a wrong entry |
| Payments ledger | `/payments` | accountant, owner | every taka in and out, by method, wallet, type and date |
| Customer payments | `/payments/customers` | accountant | dues collected from customers |

## 2. What already works well (keep it)

- **Recording is safe:**
  - an entry is sent with an idempotency key, reused on a retry;
  - a cash entry without an open register says so, with a link to the registers;
  - the date cannot be in the future.
- **Voiding** needs a reason and tells whether cash goes back into the drawer.
- **Totals:** the period total and the totals per category are shown above the list. The ledger shows money in, money out and net.
- **Filters stay put:** all three lists keep their filters and page in the URL (audit fix PE-02). Expense and income filters are kept apart.
- Ledger rows link to their sale, return, web order and register session.

## 3. Usability problems found

### UX-PE-01: Medium. A new shop cannot record its first expense: the category list is empty and the form does not say why

**Where:** *New expense* / *New income*.

**Problem.**
- A new organization has **no expense or income categories**, and the category is required.
- The form opens with an empty "Choose a category" list. Pressing *Record* says "Choose a category", but there is nothing to choose. Nothing tells the user that categories are made on the *Categories* tab.
- So they cancel, find the tab, create a category, go back, and type the entry again.
- The same happens later whenever the right category does not exist yet ("Generator fuel").

**Proposal (recommended, option A).**
- Below the category list in the form: **+ New category** (for users who may manage expenses, the same permission as recording).
- It opens one name field with *Add*. The new category gets this tab's type, is saved, and is chosen at once. What was already typed in the form stays.
- When the list is empty, the form says so: "No categories yet. Add the first one here."

**Option B (smaller).** When the list is empty, only a message with a *Go to Categories* button that closes the form and opens the tab. The typed entry is lost, and a missing category later is not helped.

| | Before | After (A) |
|---|---|---|
| First expense in a new shop | dead end; cancel, find *Categories*, add, come back, type again | 3 clicks + the name, inside the form |
| Category missing later | same detour | same 3 clicks |

### UX-PE-02: Medium. The expense form does not mark what is required, and a stray click outside throws the entry away

**Where:** *New expense* / *New income* (category, amount, method, date, paid to / received from, reference, notes).

**Problem.**
- Category and amount are required, but nothing marks them.
- A click outside the window or Esc closes it, and the typed amount, party, reference and notes are lost.

**Proposal.**
- *Category* and *Amount* get the shared required mark, and the window gets the "Fields marked * are required." note.
- A click outside does nothing (as in modules 5 and 6). *Cancel*, × and Esc still close it.

| | Before | After |
|---|---|---|
| Required fields marked | 0 of 2 | 2 of 2 |
| Stray click outside a typed entry | entry lost | window stays |

### UX-PE-03: Low. An empty filtered list looks like an empty period, with no way back

**Where:** expenses, income, payments ledger, customer payments.

**Problem.**
- With a search, category, method, wallet, direction, type or *voided* filter that matches nothing, the lists say "No expenses in this period", "No payments in this period" or "No customer payments".
- It reads as if nothing happened, and clearing means resetting each filter by hand. Modules 3, 4 and 6 show "Nothing matches these filters" with *Clear filters*.

**Proposal.**
- When a filter other than the date range is set and nothing matches, show "Nothing matches these filters" with *Clear filters*. That resets those filters and the page, and keeps the date range.
- The unfiltered texts stay as they are.

| | Before | After |
|---|---|---|
| Back from a ledger search with no match | reset up to 6 filters by hand | 1 click |

### UX-PE-04: Low. Expense dates are shown as raw `2026-12-22`, unlike the rest of the app

**Where:** the expense and income lists.

**Problem.**
- The *Date* column prints the stored value as it is (`x.occurred_on`).
- Every other list formats dates with the app's date helper (`date()`, in the reader's language and the browser's date order).

**Proposal.**
- Format the date with the app's date format. Because it is a date without a time, it is read as UTC (`timeZone: 'UTC'`), the same way the stock page does for expiry dates, so it never moves to the previous day.

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed:** the supplier payments page under purchasing (`/purchasing/payments`, module 3) and the register session report (module 5). I make no claim about them.
- **Considered, not proposed: a confirmation before recording an expense.** Entries can be voided with a reason, and the total moves at once on the page. An extra click on every entry would slow the common case.
- **Considered, not proposed: open an expense from the ledger.** Expenses have no page of their own; the ledger row shows the number and description.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-PE-01 | *+ New category* inside the expense / income form, using the existing category endpoint; empty-list message (option A) | `expenses/pages/expenses-page.tsx`, i18n `expenses` | low; same endpoint and permission as the *Categories* tab |
| 2 | UX-PE-02 | required marks + note; no close on an outside click | `expenses-page.tsx` | low |
| 3 | UX-PE-03 | filtered empty state with *Clear filters* on the four lists | `expenses-page.tsx`, `payments/pages/payment-pages.tsx` | low |
| 4 | UX-PE-04 | formatted expense dates | `expenses-page.tsx` | low |

All rows are frontend only: no API, database, permission or business-logic change. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/payments`, `expenses`: **4 test files, 9 tests passed** (`.claude/reports/uxpe-baseline-vitest.log`, HEAD `5a0f6e5b`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests;
  - the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions

1. Rows: all four approved with the recommended options.
2. Row 1: option A, the inline *+ New category* inside the expense / income form. Approved.
3. Row 2: an outside click never closes the entry form; *Cancel*, × and Esc still close it (as in modules 5 and 6). Approved.
4. Row 3: the "Nothing matches these filters" / *Clear filters* texts are reused from module 3 (`purchasing.filter.*`), as modules 4 and 6 did.

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-PE-01 | Under the category list in *New expense* / *New income*: a *+ New category* link that opens a name field with *Add*. Enter or *Add* saves the category through the existing `POST /expense-categories` (type = the tab's type, active), then chooses it in the list; the rest of the typed entry stays. A server error (e.g. a duplicate name) shows under the name field. When the tab has no active categories, the form says "No expense categories yet. Add the first one here." (or the income text) and shows the name field at once. The category list only offers active categories, as before. | `expenses/pages/expenses-page.tsx`, i18n `expenses` (en, bn) |
| 2 | UX-PE-02 | *Category* and *Amount* have the shared required mark (`aria-required`; on the category select it sits on the trigger) and the window has the "Fields marked * are required." note. `onInteractOutside` prevents the close on a click outside. | `expenses-page.tsx` |
| 3 | UX-PE-03 | Expenses and income (search, category, voided), the payments ledger (method, wallet, direction, source, search) and customer payments (search): an empty list with one of those filters set shows "Nothing matches these filters" and *Clear filters*, which resets those filters and the page in the URL and keeps the date range. The unfiltered empty states are unchanged. | `expenses-page.tsx`, `payments/pages/payment-pages.tsx` |
| 4 | UX-PE-04 | The *Date* column uses the app's `date()` helper with `timeZone: 'UTC'`, so a date-only value never shows as the previous day. | `expenses-page.tsx` |

No API, database, permission or business-logic change. Who may add a category is unchanged: the entry form is only offered with `expenses.manage`, the same permission the category endpoint checks. Nothing is recorded automatically: the entry is still recorded only by *Record*.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| First expense in a new shop (UX-PE-01) | dead end in the form; cancel, open *Categories*, add, come back, type the entry again | type the name + Enter (or *Add*) inside the form; the entry stays |
| A missing category later (UX-PE-01) | the same detour | 1 click (*+ New category*) + the name + Enter |
| Required fields marked on the entry form (UX-PE-02) | 0 of 2 | 2 of 2 |
| Stray click outside a typed entry (UX-PE-02) | entry lost | window stays |
| Back from a filtered list with no match (UX-PE-03) | reset up to 5 filters by hand (ledger) | 1 click |
| Expense / income dates (UX-PE-04) | raw `2026-11-02` | app date format |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/expenses/pages/ux-pe-payments-expenses.test.tsx` (7 tests):
- a shop with no categories: the "No expense categories yet" text; typing "Rent" + Enter posts `{ type: 'expense', name: 'Rent', is_active: true }` and does not post the entry; "Rent" is then chosen; *Record expense* posts `expense_category_id` of the new category;
- with categories: no name field until *New category*, which focuses it;
- the required note, `aria-required` on *Amount* and *Category*, and a click on the backdrop keeps the typed amount;
- expenses opened with a search and a date range: *Clear filters* removes the search and keeps `from` / `to`, then "No expenses in this period";
- payments ledger opened with a search, a method and a date range: the same, then "No payments in this period";
- customer payments opened with a search: *Clear filters* empties the search box, then "No customer payments";
- an expense dated `2026-11-02` is not shown as the raw value but in the app date format.

Run without the fixes (the two source files stashed, tests and i18n kept): all 7 failed (`.claude/reports/uxpe-vitest-without-fix.log`). The outside-click part was also run with only `onInteractOutside` removed: it failed (`uxpe-vitest-without-outside.log`).

No existing test needed a change.

| Check | Result | Log |
|---|---|---|
| Typecheck | exit 0 | `.claude/reports/uxpe-typecheck.log` |
| Lint (oxlint) | exit 0; the same unrelated warning as before (`store-builder/inspector/content-forms.tsx`) | `.claude/reports/uxpe-lint.log` |
| Vitest, new tests | 7 passed | `.claude/reports/uxpe-vitest-new.log` |
| Vitest, `payments`, `expenses` | 16 passed (5 files); baseline 9 (4 files) | `.claude/reports/uxpe-vitest-module.log` |
| Vitest, full suite, `--maxWorkers=4` | 4477 passed, 3 skipped (575 files passed, 1 skipped); exit 0 | `.claude/reports/uxpe-vitest-full.log` |
| Build | exit 0 | `.claude/reports/uxpe-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Known limits

- The new-category field takes a name only. Renaming, deactivating or deleting categories stays on the *Categories* tab.
- The name field's example text lists both expense and income examples (it reuses the *Categories* tab hint).
- Esc still closes the entry form (a deliberate key, unlike a stray click).
- The date follows the browser's date order in English, and the Bangla date words in Bangla (Latin digits), as on the other lists.

### Please check in the browser

- In a new organization: *New expense* → the "No expense categories yet" text, add one, record the entry.
- The *+ New category* link and name field on a phone width.
- A click on the dimmed area around the entry form: it stays open.
