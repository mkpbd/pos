# UI/UX improvement 6: Customers, Loyalty & Gift cards

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `d590949f`)
- **Status:** rows 1–5 approved with the recommended options and implemented; results in section 8. Frontend only.
- **Scope of this pass.** What the counter and the back office repeat:
  - **find a customer → add or edit one → collect a due → adjust points or store credit**;
  - the gift card list;
  - the loyalty settings page.

  Sections not reviewed are listed in section 4.
- **Method:**
  - I read the pages, dialogs and the account sheet, following those tasks.
  - I checked the server rules that decide whether a proposal is needed: phone numbers are unique per organization (index `customers_org_phone_unique` and the form request), so duplicate customers are already prevented. The opening balance is a plain customer field, audited on change, and added to what the customer owes.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Used by | Daily task |
|---|---|---|---|
| Customers (list, groups tab) | `/customers` | cashier, manager | find, add, edit, archive a customer |
| Customer account (side sheet) | from the list | cashier, accountant | statement, receive a due, store credit, loyalty points |
| Gift cards | `/gift-cards` | manager | look up, issue a voucher, void |
| Loyalty settings | `/loyalty` | owner, manager | earning and redeeming rules, tiers |

## 2. What already works well (keep it)

- **Collecting a due is safe:**
  - the dialog shows the balance and a *pay in full* link;
  - it refuses more than is owed;
  - it explains a missing register session with links to open one;
  - it reuses one idempotency key per payment.
- **Store credit dialogs** name the store, the method and where the cash goes. A deduction cannot go below zero.
- **Voiding a gift card** needs a reason and a second press (*Void now*).
- **Archiving** shows what the customer still owes or holds (audit fix CL-03).
- **Lists keep their state:** customers and gift cards keep search, filters and page in the URL (CL-04). The export follows the filters.
- **Phone numbers stay unique:** they are stored without spaces or dashes and are unique, so the cashier's lookup finds the one customer.

## 3. Usability problems found

### UX-CL-01: Medium. A points or store credit adjustment does not show what the balance will become, so a missing minus sign gives instead of takes

**Where:** customer account sheet → *Loyalty* tab (*Points (±)*), and store credit → *Adjust*.

**Problem.**
- Both take a signed number: a minus deducts, no sign adds. Loyalty points have value at the till (`point_value`), and store credit is money.
- **Loyalty:** the label only says "Points (±)", with no hint. The adjustment posts at once, and the new balance shows only in the toast afterwards. A manager who means to take 50 points and types `50` gives 50 instead. Fixing it takes a second adjustment, and both stay in the history.
- **Store credit adjustment:** it has the hint "Negative to deduct.", but it still does not show the result before posting.

**Proposal.**
- Under the amount, a live line: **"Balance after: 120 → 70"** (points) or **"Balance after: ৳500.00 → ৳450.00"** (store credit). It appears as soon as the number is valid; a deduction is shown in the warning colour.
- The loyalty field gets the same hint as store credit: "Negative to deduct."
- No extra click, no server change. The server still checks the balance (CL-02: no deduction below zero).

| | Before | After |
|---|---|---|
| See the resulting balance before posting | no (toast after posting) | yes, while typing |
| Hint that a minus deducts (loyalty) | none | "Negative to deduct." |

### UX-CL-02: Medium. A stray click outside the customer form throws away everything typed

**Where:** new / edit customer window (up to 11 fields: name, phone, email, BIN, birthday, address, group, credit limit, opening balance, active, notes).

**Problem.**
- A click outside the window or Esc closes it, and everything typed is lost.
- Only *Name* is required, but nothing marks it, so a cashier cannot tell what is required.

**Proposal.**
- A click outside does nothing (as for the payment and close-shift windows in module 5). *Cancel*, × and Esc still close it.
- *Name* gets the shared required mark and the "Fields marked * are required." note.

| | Before | After |
|---|---|---|
| Stray click outside with a half-typed customer | all fields lost | window stays |
| Required fields marked | 0 of 1 | 1 of 1 |

### UX-CL-03: Low. Changing the opening balance of an existing customer changes what they owe, without saying so

**Where:** edit customer (for users with `customers.manage`).

**Problem.**
- The opening balance is added to what the customer owes (statement opening line, dues list, reminders).
- On an existing customer the field looks like any other, but changing it changes the balance at once. The change is recorded in the audit log, but the form does not say so.

**Proposal.**
- When editing (not when creating), a hint under the field: "Changes what {name} owes now; the change is recorded." No behaviour change.

### UX-CL-04: Low. An empty filtered list says "No customers found" / "No gift cards found" with no way back

**Where:** customers list, gift cards list.

**Problem.**
- With a search, group, status or kind filter that matches nothing, the page shows the same text as an empty shop.
- To clear it, the user resets each filter by hand. Modules 3 and 4 already show "Nothing matches these filters" with *Clear filters*.

**Proposal.**
- When a filter is set and nothing matches, show "Nothing matches these filters" with *Clear filters*. The same texts are used in modules 3 and 4.
- The unfiltered empty state stays as it is.

| | Before | After |
|---|---|---|
| Get back from a search with no match | clear the search and each filter | 1 click |

### UX-CL-05: Low. Leaving the loyalty settings page loses unsaved changes without a warning

**Where:** loyalty settings (rules and tiers).

**Problem.**
- Changes to the rules and the tier rows are kept only on the page until *Save*. The menu or the browser Back leaves at once and they are lost.

**Proposal.**
- The shared `UnsavedGuard` while there are unsaved changes. Nothing is asked after a save.

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed:**
  - customer addresses;
  - the online account and web activity cards;
  - due reminder sending;
  - the issue-voucher and gift-code windows;
  - the gift card sheet details.

  I make no claim about them.
- **Considered, not proposed: open the account by clicking the customer's name.** Today it is the first icon in the row ("Account of {name}" for screen readers). Collecting a due takes 2 clicks after the search (icon → *Receive payment*). That is already short, so I left it.
- **Considered, not proposed: warn about a duplicate phone while typing.** The server already refuses a duplicate phone and the form shows the error at the field.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-CL-01 | "Balance after" line on the loyalty points and store credit adjustments; hint on loyalty | `customers/components/customer-account-sheet.tsx`, `customers/components/store-credit-dialog.tsx`, i18n | low; display only |
| 2 | UX-CL-02 | outside click does not close the customer form; *Name* marked required | `customers/components/customer-dialog.tsx` | low |
| 3 | UX-CL-03 | opening balance hint when editing | `customer-dialog.tsx`, i18n | low |
| 4 | UX-CL-04 | filtered empty state with *Clear filters* | `customers/pages/customers-page.tsx`, `gift-cards/pages/gift-cards-page.tsx` | low |
| 5 | UX-CL-05 | `UnsavedGuard` on loyalty settings | `loyalty/pages/loyalty-page.tsx` | low |

All rows are frontend only: no API, database, permission or business-logic change. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/customers`, `loyalty`, `gift-cards`: **12 test files, 50 tests passed** (`.claude/reports/uxcl-baseline-vitest.log`, HEAD `d590949f`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests;
  - the full Vitest suite (with `--maxWorkers=4` if the machine is loaded, as in module 5).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions

1. Rows: all five approved with the recommended options.
2. Row 2: an outside click never closes the customer form; *Cancel*, × and Esc still close it (as in module 5). Approved.
3. Row 4: the "Nothing matches these filters" / *Clear filters* texts are reused from module 3 (`purchasing.filter.*`), as module 4 did. Approved.

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-CL-01 | Loyalty tab: under the points field, "Negative to deduct." until a valid whole number is typed, then "Balance after: 120 → 70" (amber for a deduction, red below zero). Store credit *Adjust*: the field's hint becomes "Balance after: BDT 500.00 → BDT 450.00" once the amount is valid (same colours). Display only; the posting, its checks and the server rules are unchanged. | `customers/components/customer-account-sheet.tsx`, `customers/components/store-credit-dialog.tsx`, i18n `customers` |
| 2 | UX-CL-02 | `onInteractOutside` prevents the close of the new / edit customer window; *Name* has the shared required mark (`aria-required`) and the "Fields marked * are required." note. | `customers/components/customer-dialog.tsx` |
| 3 | UX-CL-03 | When editing, the opening balance field says "Changes what {name} owes now; the change is recorded." Not shown on a new customer. | `customer-dialog.tsx`, i18n |
| 4 | UX-CL-04 | Customers (search, group, archived) and gift cards (search, status, kind): an empty list with a filter set shows "Nothing matches these filters" and *Clear filters*, which resets those filters and the page in the URL. The unfiltered empty states are unchanged. | `customers/pages/customers-page.tsx`, `gift-cards/pages/gift-cards-page.tsx` |
| 5 | UX-CL-05 | `UnsavedGuard` on the loyalty settings page while there are unsaved edits; after *Save* the edits are cleared, so leaving is not asked about. | `loyalty/pages/loyalty-page.tsx` |

No API, database, permission or business-logic change. Nothing is posted or recalculated by the browser; the "balance after" line is arithmetic on the balance the page already shows, and the server still decides.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| See the balance a points or store credit adjustment leads to (UX-CL-01) | only in the toast, after posting | while typing, before posting |
| Hint that a minus deducts, loyalty points (UX-CL-01) | none | "Negative to deduct." |
| Stray click outside a half-typed customer (UX-CL-02) | all fields lost | window stays |
| Required fields marked on the customer form (UX-CL-02) | 0 of 1 | 1 of 1 |
| Editing the opening balance (UX-CL-03) | no word that the due changes | says so at the field |
| Back from a search with no match (UX-CL-04) | clear the search and each filter by hand | 1 click |
| Leaving unsaved loyalty settings (UX-CL-05) | lost, no warning | asked first |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/customers/pages/ux-cl-customers.test.tsx` (7 tests):
- loyalty tab: the hint, then "Balance after: 120 → 170" for `50` and "120 → 70" for `-50`;
- store credit *Adjust*: the hint, then "BDT 500.00 → BDT 450.00" for `-50` and "→ BDT 600.00" for `100`;
- customer form: required note, *Name* `aria-required`, a click on the backdrop keeps the typed name, no opening-balance hint on a new customer, Esc closes;
- edit customer: the opening balance hint names the customer;
- customers list opened with `?search=zzz`: "Nothing matches these filters", *Clear filters* empties the URL and the search box, then "No customers found";
- gift cards opened with `?status=void`: the same, then "No gift cards found";
- loyalty settings: a changed minimum asks on the *Customers* link, *Cancel* keeps it; after *Save* the link leaves without a question.

Run without the fixes (the six source files stashed, tests kept): all 7 failed (`.claude/reports/uxcl-vitest-without-fix.log`). The outside-click part of the customer form test was also run with only `onInteractOutside` removed: it failed (`uxcl-vitest-without-outside.log`).

No existing test needed a change.

| Check | Result | Log |
|---|---|---|
| Typecheck | exit 0 | `.claude/reports/uxcl-typecheck.log` |
| Lint (oxlint) | exit 0; the same unrelated warning as before (`store-builder/inspector/content-forms.tsx`) | `.claude/reports/uxcl-lint.log` |
| Vitest, new tests | 7 passed | `.claude/reports/uxcl-vitest-new.log` |
| Vitest, `customers`, `loyalty`, `gift-cards` | 57 passed (13 files); baseline 50 (12 files) | `.claude/reports/uxcl-vitest-1.log` |
| Vitest, full suite, `--maxWorkers=4` | 4470 passed, 3 skipped (574 files passed, 1 skipped); exit 0 | `.claude/reports/uxcl-vitest-full.log` |
| Build | exit 0 | `.claude/reports/uxcl-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Known limits

- The "balance after" line uses the balance shown on the page. If another user changed it meanwhile, the server's answer (toast, or the "below zero" error) is the real result.
- The loyalty settings guard asks whenever a field was touched, even if it was set back to the saved value.
- Esc still closes the customer form (a deliberate key, unlike a stray click).

### Please check in the browser

- The "balance after" line on the loyalty tab and in the store credit *Adjust* window, also on a phone.
- A click on the dimmed area around the customer form: it stays open.
