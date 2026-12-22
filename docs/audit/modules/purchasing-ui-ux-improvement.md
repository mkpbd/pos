# UI/UX improvement 3: Purchasing & Procurement

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `083f8f4c`)
- **Status:** rows 1–5 approved with the recommended options and implemented; results in section 8. Frontend only.
- **Scope of this pass.** Purchasing has 15 sections. This pass covers the daily cycle a buyer and an accountant repeat most: **purchase orders → goods receipts → returns → bills → payments**, with their lists and forms, plus the landed-cost form for row 1. The other sections are listed in section 4 as *not reviewed in this pass*; I am not claiming anything about them.
- **Method:**
  - I read the pages and the components they use, following the tasks: find an order, place one, receive goods, return goods, find a payment.
  - I checked which filters the server already offers for each list (controller `index` methods), so every proposal below works with the existing API.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Who (permission) | Main tasks |
|---|---|---|---|
| Purchase orders list | `/purchasing/orders` | `purchases.view` | Find an order, see its status and total |
| Purchase order (new / draft / view) | `/purchasing/orders/new`, `/purchasing/orders/:id` | `purchases.manage` to write; approvers; `purchases.view` to read | Write an order (supplier, store, dates, lines), save draft or submit; approve, place, receive, close short, cancel, e-mail |
| Goods receipts list | `/purchasing/receipts` | `purchases.view` | Find a receipt, see what awaits inspection |
| New goods receipt | `/purchasing/receipts/new` (`?order=`) | `purchases.receive` | Receive goods with supplier invoice, batches, expiry, serials, quality, charges |
| Returns list / new return | `/purchasing/returns`, `/purchasing/returns/new` | `purchases.view` / `purchases.return` | Find a return; return goods to a supplier with a reason |
| Bills | `/purchasing/bills` | `purchases.view` | Open bills by supplier and branch, pay several |
| Payments | `/purchasing/payments` | `purchases.view`; `purchases.pay` to record | Find a payment, record one, void one |
| Landed-cost voucher (form) | `/purchasing/landed-costs/new` | landed-cost manage | Spread freight and duty over receipts |

## 2. What already works well (keep it)

- **Order flow.** *Receive goods* on a placed order opens the receipt with the order's lines. Submit places the order at once within the auto-approve limit, or sends it for approval, and says which. Place, cancel, approve and close-short ask first and are idempotent (audit PU-04).
- **Receipt form.** Over-receipt and price variance are explained before posting, and the user can post anyway with one confirm. Warnings after posting are shown on the receipt.
- **Bills.** Filters (view, supplier, branch) live in the URL, and several bills can be paid at once.
- **Totals.** The form previews totals; the server recomputes them.
- **Language and access.** Bangla and English everywhere; actions are hidden without the permission and checked on the server.

## 3. Usability problems found

### UX-PU-01: High. Leaving a purchase form loses everything typed, without a warning

**Pages:** new / draft purchase order, new goods receipt, new return, landed-cost voucher.

**Problem.**
- None of these forms asks before the page is left. Only the product editor and the labels page use the shared `UnsavedGuard`.
- A goods receipt is often 20–40 lines with batch numbers, expiry dates and costs typed from a paper invoice. One click on the side menu, on a section tab (15 of them sit right above the form's page) or the browser's Back drops all of it, silently.
- The receipt's own *Cancel* button goes back with `navigate(-1)`, also without asking.

**Root cause.** The forms were built before `UnsavedGuard` existed and were never given it.

**Proposal.**
- Add `UnsavedGuard` to the four forms while they have unsaved changes. It asks "Leave without saving?" for every way out: menu, tabs, Back, *Cancel*, closing the browser tab.
- After a successful save or post the form's own navigation passes silently (the guard's `leavingRef`, as in the product editor).
- No change to what is saved or how.

**Before / after:**

| | Before | After |
|---|---|---|
| Stray click on the menu with a 30-line receipt typed | all 30 lines lost, no warning | asked first; *Cancel* keeps everything |
| Leaving after posting | silent | silent |

### UX-PU-02: Medium. The purchase orders list cannot be searched or filtered

**Page:** Purchase orders list.

**Problem.**
- The list shows number, supplier, store, status, date and total, 25 per page, newest first. There is no search, no status filter and no supplier filter.
- To find "the orders still waiting for Pran Foods" a buyer pages through every order. To find PO-000123 they page until it appears.
- The page number is not in the URL, so Back from an order returns to page 1.

**Root cause.** The page was built with paging only. The server already filters by `status`, `supplier_id` and searches `number` (`PurchaseOrderController::index`); the UI never asks.

**Proposal.**
- A search box (order number), a status filter (all statuses the badges already name) and the supplier picker from module 2.
- Search, filters and page live in the URL, as on the suppliers and products lists, so Back keeps them. The export follows the filters.
- No API change.

**Before / after** (find one supplier's open orders among 200):

| | Before | After |
|---|---|---|
| Actions | page through up to 8 pages, reading each row | choose supplier (2 clicks), choose status (2 clicks) |
| Back from an order | page 1, filters gone | same list |

### UX-PU-03: Medium. The returns and payments lists cannot be searched or filtered either

**Pages:** Returns list, Payments list.

**Problem.** Both lists are paging only. An accountant matching a bank line to a payment, or checking whether a supplier's return was booked, pages through everything.

**Root cause.** Same as UX-PU-02. The server already offers: returns `search` (number) and `supplier_id`; payments `search` (number, reference), `supplier_id`, `from` and `to`.

**Proposal.**
- Returns: search box (number) and supplier filter.
- Payments: search box (number or reference) and supplier filter. (Date range is offered by the server too; I leave it out unless you want it, to keep the bar short.)
- In the URL, with the export following the filters. No API change.

### UX-PU-04: Low. The receipts list searches on every keystroke and forgets its filters

**Page:** Goods receipts list.

**Problem.**
- The search box sends a request per letter typed (no debounce), unlike the other lists.
- Search, the "awaiting inspection" filter and the page are not in the URL, so Back from a receipt resets them.
- No supplier filter, though the server has `supplier_id`.

**Proposal.** Debounce the search like the other lists, keep search / status / page in the URL, add the supplier filter.

### UX-PU-05: Low. Required fields are not marked on the purchase forms

**Pages:** purchase order, goods receipt, new return.

**Problem.** Supplier, store and order date (order); supplier, store and invoice date (receipt); supplier, store and reason (return) are required, but nothing says so until *Save*.

**Proposal.** The `FormField` `required` marker from module 1 on those fields, with the note "Fields marked * are required." The line editor's own required columns are left as they are (it is shared by other modules and shows its errors per line).

## 4. Not reviewed in this pass, and considered but not proposed

**Not reviewed in this pass** (no claims made about them): requisitions, approvals, RFQs, reorder suggestions, demand events, expected deliveries page, purchase order view page details beyond its actions, receipt view page, landed-cost list and voucher view, supplier refunds, supplier performance, purchasing settings. I can review them as a second Purchasing pass if you want.

**Considered, not proposed:**
- **15 section tabs in one strip.** The strip scrolls sideways on narrower screens. Grouping them changes the navigation shared with Inventory (`SectionTabs`) and belongs in a cross-module navigation review.
- **Auto-filling the receipt from the supplier's catalog or last prices.** Rejected: costs and quantities must be entered or confirmed by the person posting the receipt; nothing should change stock or money values silently.
- **Saving drafts of receipts automatically.** Same reason; the guard in UX-PU-01 protects the typing instead.

## 5. Proposed fix plan (for approval)

| Row | Item | Change | Files (planned) | API / DB |
|---|---|---|---|---|
| 1 | UX-PU-01 | `UnsavedGuard` on the order, receipt, return and landed-cost forms; silent after save | `order-pages.tsx`, `receipt-pages.tsx`, `landed-cost/components/voucher-form.tsx` | None |
| 2 | UX-PU-02 | Orders list: search, status, supplier; in the URL; export follows | `order-pages.tsx`, `purchasing/api.ts` (query params), i18n | None |
| 3 | UX-PU-03 | Returns and payments lists: search and supplier; in the URL; export follows | `receipt-pages.tsx`, `payment-pages.tsx`, `purchasing/api.ts`, i18n | None |
| 4 | UX-PU-04 | Receipts list: debounced search, supplier filter, all in the URL | `receipt-pages.tsx`, i18n | None |
| 5 | UX-PU-05 | Required markers on the three forms | `order-pages.tsx`, `receipt-pages.tsx` | None |

**Every row:**
- Frontend only. No backend, API or database change; permissions and server checks unchanged. Nothing is saved, posted or recalculated by the browser.
- New or updated vitest tests per row; typecheck, lint, the full vitest suite and the build.

## 6. Baseline and verification

| Check | Result | Log |
|---|---|---|
| Vitest `features/purchasing`, `features/landed-cost`, `features/procurement` (before any change) | 192 passed (29 files) | `.claude/reports/uxpu-baseline-vitest.log` |
| Server filters available | orders: `status`, `supplier_id`, search `number`; receipts: `status`, `supplier_id`, `branch_id`, `purchase_order_id`; returns: `supplier_id`, `goods_receipt_id`, search `number`; payments: `supplier_id`, `from`, `to`, search `number`, `reference` | code read |
| Forms with `UnsavedGuard` today | product editor, labels page only | code search |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

## 7. Decisions

1. Rows: all five approved with the recommended options.
2. Row 1: the receipt's *Cancel* button also asks when something was typed. Approved.
3. Payments list: search and supplier only; no date range. Approved.
4. A second Purchasing pass for the sections in section 4: not approved, not done.

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-PU-01 | `UnsavedGuard` on the new / draft purchase order, new goods receipt, new return and landed-cost voucher forms while they have unsaved changes. Every way out asks: menu, section tabs, the back link, the browser's Back, the receipt's *Cancel* (history back) and the order's *Cancel draft*. After a successful save, submit, post or delete, the form's own navigation passes silently (`leavingRef`). | `purchasing/pages/order-pages.tsx`, `purchasing/pages/receipt-pages.tsx`, `landed-cost/components/voucher-form.tsx`, `components/common/unsaved-guard.tsx` (fix below) |
| 2 | UX-PU-02 | Orders list: search box (order number), status filter (all statuses, with the badge names), supplier filter (the module 2 picker, with an *All suppliers* button). Search, filters and page are in the URL; search is debounced; changing a filter goes back to page 1; the export uses the same filters. A filtered list with no rows says "Nothing matches these filters" with *Clear filters*. | `order-pages.tsx`, new `purchasing/list-filters.ts`, new `purchasing/components/list-filters.tsx`, i18n `purchasing` |
| 3 | UX-PU-03 | Returns list: search (number) and supplier. Payments list: search (number or reference) and supplier. Same URL, export and empty-state behaviour as row 2. | `receipt-pages.tsx`, `purchasing/pages/payment-pages.tsx`, i18n |
| 4 | UX-PU-04 | Receipts list: the search is debounced; search, the *All* / *Awaiting inspection* tab, the new supplier filter and the page are in the URL; the export follows. | `receipt-pages.tsx` |
| 5 | UX-PU-05 | `required` marker and the "Fields marked * are required." note: order (supplier, store, order date), receipt (supplier, receiving store, invoice date), return (supplier, from store, reason). The line editor is unchanged. | `order-pages.tsx`, `receipt-pages.tsx`, i18n |

`purchasing/api.ts` (planned in section 5) did not need a change: the list hooks already pass any query to the server. No API, database, permission or business-logic change. Nothing is saved, posted or recalculated by the browser.

**Shared fix found while testing row 1.** In `UnsavedGuard`, *Leave anyway* also closes the dialog, and that close reset the blocker. For an ordinary link the move had already started, so nothing showed. For a back step (the receipt's *Cancel*, the browser's Back) the router replays the step after the dialog, so the reset made the guard block it again and the dialog came back. The close now leaves the blocker alone once *Leave anyway* was chosen. This applies to every page with the guard (product editor and labels page from module 1, and the four forms here); their tests passed.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| Stray click on the menu with a typed receipt, order, return or voucher (UX-PU-01) | everything lost, no warning | asked first; *Cancel* keeps everything |
| Leaving after a successful save or post | silent | silent |
| Find one supplier's open orders among 200 (UX-PU-02) | page through up to 8 pages | choose supplier (2 clicks) and status (2 clicks) |
| Find order PO-000123 (UX-PU-02) | page through until it appears | type the number |
| Find a payment by its bank reference (UX-PU-03) | page through all payments | type the reference |
| Back from a document to a filtered list (UX-PU-02 – 04) | page 1, filters and search gone | same list, same page |
| Requests while typing an 8-character receipt search (UX-PU-04) | 8 | 1 after the pause |
| Required fields marked on the three forms (UX-PU-05) | 0 of 9 | 9 of 9 |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/purchasing/pages/ux-pu-purchasing.test.tsx` (5 tests):
- order form: required markers and note; the back link asks; *Cancel* in the dialog keeps the lines; *Save draft* goes to the saved order without asking;
- receipt form, opened from the receipts list: *Cancel* asks; *Cancel* in the dialog keeps the typed invoice number; *Cancel* again, then *Leave anyway*, returns to the list (this is the case that found the shared fix: it failed before it);
- return form: *Reason* is marked required, and leaving asks;
- orders list: status, supplier and debounced search reach the server and the URL; *Clear filters* and *All suppliers*;
- receipts, returns and payments lists open with their filters from the URL and ask the server with them.

No existing test needed a change.

| Check | Result | Log |
|---|---|---|
| Typecheck | exit 0 | `.claude/reports/uxpu-typecheck.log` |
| Lint (oxlint) | exit 0; the same unrelated warning as before (`store-builder/inspector/content-forms.tsx`) | `.claude/reports/uxpu-lint.log` |
| Vitest, new tests | 5 passed | `.claude/reports/uxpu-vitest-new.log` |
| Vitest, purchasing + landed cost + procurement + supply chain + suppliers + inventory (after the row edits) | 341 passed (53 files) | `.claude/reports/uxpu-vitest-1.log` |
| Vitest, full suite (after the guard fix) | 4449 passed, 3 skipped (571 files passed, 1 skipped); exit 0 | `.claude/reports/uxpu-vitest-full.log` |
| Build | exit 0 | `.claude/reports/uxpu-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Known limits

- If an order is saved as a draft but the submit after it fails, the form stays on the new-order page and leaving still asks, though the draft exists. This is the existing save-then-submit flow, not changed here.
- The "*" on the supplier and store pickers is visual only; those pickers do not carry `aria-required`. The text and date inputs do.

### Please check in the browser

- The filter bars on the orders, receipts, returns and payments lists on a phone: search, status and supplier wrap cleanly.
- The browser's Back with a typed receipt: the dialog appears once, and *Leave anyway* leaves.
- Closing the browser tab with a typed form: the browser's own "Leave site?" prompt.
