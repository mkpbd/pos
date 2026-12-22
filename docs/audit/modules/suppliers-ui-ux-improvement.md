# UI/UX improvement 2: Suppliers

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `70cefa36`)
- **Status:** rows 1–7 approved ("yes, implement rows 1–7 with the recommended options") and implemented, frontend only; not committed. Results in section 8.
- **Method:**
  - I read every page and the components they use, following the tasks a buyer or accountant does: find a supplier, call them, check what is owed, see what they sell, start an order, add or edit a supplier.
  - Click counts come from the UI code (each button, tab or picker a user must use), not from timing a real user.
  - I did not open the pages in a real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Who (permission) | Main tasks |
|---|---|---|---|
| Suppliers list | `/suppliers` | `suppliers.view`; `suppliers.manage` to add / edit / archive; `purchases.view` for balances and statements | Find a supplier, see the balance owed, open the statement, add, edit, archive, restore, import, export |
| Supplier page | `/suppliers/:id` (tabs: catalog, bills, performance, details) | `suppliers.view`; the tabs need purchasing access | What the supplier sells and at what cost; open bills and advances; on-time and price performance; contact details |
| Supplier dialog | on both pages | `suppliers.manage` | Create or edit a supplier |
| Supplier picker (`SupplierSelect`) | inside 8 other files | as those pages | Choose the supplier of an order, receipt, bill, payment, landed cost or catalog entry; filter the near-expiry list by supplier |

The picker lives in `features/purchasing/components/supplier-select.tsx` but it is the one supplier chooser of the app, so it is reviewed here.

## 2. What already works well (keep it)

- **List.** Search, the archived switch and the page live in the URL (audit SU-09), so Back from a supplier keeps them. Search covers code, name, phone and e-mail. Restore waits per row. Archive asks first and shows the open balance (SU-03).
- **Supplier page.** Edit is on the page (SU-08). Tabs keep their place in the URL (`?tab=`). The catalog shows cost, pack, minimum, lead time, last cost, 90-day change and the preferred flag, with price history per product.
- **Bills tab.** Open bills oldest first, advance credit with Apply / Unapply, and *Record payment*.
- **Dialog.** Validation matches the server (terms 0–365, money to two decimals). The code may be left empty and is generated.
- **Language and access.** Bangla and English everywhere. Actions are hidden without the permission, and the server checks every one.

## 3. Usability problems found

### UX-SU-01: High. The supplier picker lists only the first 25 suppliers

**Pages:** every page with `SupplierSelect`: purchase orders, goods receipts, supplier bills, supplier payments, expected deliveries, landed-cost vouchers, the near-expiry filter, supplier catalog entry (8 files).

**Problem.**
- The picker loads `GET /suppliers?page=1` and shows the active ones from that page. The server returns 25 per page by default (`ListQuery::perPage`), sorted by name.
- A shop with 26 or more suppliers **cannot choose** the suppliers after the 25th by name (for example everything after "M…") on any of these pages. The supplier exists, but no page offers it.
- The picker has no search either, so even 25 names must be scrolled.

**Root cause.** `supplier-select.tsx` uses the paged list query, made for the list page, as if it returned every supplier.

**Proposal.**
- Make `SupplierSelect` a searchable picker, like the existing `VariantPicker` (popover with a search box, `Command` list), asking the server as the user types (`GET /suppliers?search=…&is_active=1`, debounced). With an empty box it shows the first 25 active suppliers, as now.
- The chosen supplier keeps its name on the button even when it is not in the current results (loaded once by id).
- Same props (`value`, `onChange`, `invalid`, `disabled`), so the 8 pages need no change. No API change: `search` and `is_active` already exist.

**Before / after** (choosing the 40th supplier on a new purchase order):

| | Before | After |
|---|---|---|
| Possible? | **No**: it is not listed | Yes |
| Actions | — | open picker → type 2–3 letters → choose: 2 clicks |

### UX-SU-02: Medium. The supplier page hides how to reach the supplier

**Page:** Supplier page, for users with purchasing access.

**Problem.** The page opens on the *Catalog* tab. Phone, contact person, e-mail and payment terms are on the fourth tab, *Details*. A buyer who opens a supplier to call them must find and open that tab. The phone number is plain text, so on a phone it cannot be tapped to call.

**Proposal.**
- Under the name, a short line in the page header: contact person, phone (a `tel:` link), e-mail (a `mailto:` link) and payment terms. Only what is filled in is shown.
- The *Details* tab stays as it is, with the full list.

**Before / after:**

| | Before | After |
|---|---|---|
| See the phone number | 1 click (*Details* tab) | 0 clicks, visible on every tab |
| Call from a phone | copy the number by hand | tap the number |

### UX-SU-03: Medium. The supplier page does not show what is owed

**Page:** Supplier page.

**Problem.**
- The balance owed is shown only in the list, and there only from `lg` screens up.
- The supplier statement opens only from the list's row icon.
- On the supplier page, the *Bills* tab shows open bills and advance credit, but not the balance (it leaves out the opening balance) and has no statement.

So someone on the supplier page who wants the balance or the statement must go back to the list, find the supplier again, and click the statement icon.

**Proposal.**
- For users with `purchases.view`, the header shows *Balance owed* (from the existing supplier balances query) and a *Statement* button that opens the existing `SupplierStatementSheet`.
- No new figures are computed in the browser; both come from the server as today.

**Before / after:**

| | Before | After |
|---|---|---|
| See the balance on the supplier page | not possible (go back to the list, `lg` screens only) | visible in the header |
| Open the statement from the supplier page | Back → find the row → statement icon: 2 clicks + search | 1 click |

### UX-SU-04: Medium. No way to start a purchase order from the supplier

**Pages:** Supplier page → Purchase order.

**Problem.** Having looked at a supplier's catalog, a buyer who wants to order must go to Purchasing → Purchase orders → *New*, then pick the same supplier again in the picker (which, today, may not list it: UX-SU-01).

**Proposal.**
- *New purchase order* button on the supplier page, for users with `purchases.manage`, when the supplier is active and not archived.
- It opens `/purchasing/orders/new?supplier_id=…`, and the new-order form starts with that supplier chosen. The user still adds the lines, store and dates and saves as today; nothing is created by the click itself.
- This adds one optional read of `supplier_id` to the new-order form in `features/purchasing/pages/order-pages.tsx`. The button appears only for an active, not archived supplier. An unknown id leaves the picker showing "Choose a supplier"; the server checks the supplier on save, as it does now.

**Before / after:**

| | Before | After |
|---|---|---|
| Actions | Purchase orders (menu) → *New* → open picker → choose: 4 clicks | *New purchase order*: 1 click |

### UX-SU-05: Low. Empty lists don't say why, and offer no next step

**Pages:** Suppliers list; Supplier page → Catalog tab.

**Problem.**
- The list says "No suppliers found" in three different cases: the shop has no suppliers yet, the search matched nothing, or there are no archived suppliers. None offers a button: no *Clear search*, no *New supplier*.
- The catalog tab already tells "no match" from "nothing yet", but its empty state has no *Add product* button; it is only above the table.

**Proposal.**
- List: a search with no match says so ("No supplier matches '…'") with *Clear search*; the archived view says "No archived suppliers"; an empty shop says "No suppliers yet" with *New supplier* (for `suppliers.manage`).
- Catalog tab: *Add product* in the "nothing yet" empty state (for users who may manage it).

### UX-SU-06: Low. Icon-only row buttons have no visible name

**Pages:** Suppliers list (statement, edit, archive, restore); Catalog tab (preferred, edit, remove).

**Problem.** These buttons have screen-reader names but no tooltip, so a mouse user must guess, and *Archive* sits next to *Edit*.

**Proposal.** The same text as a tooltip (`title`), as done for the Catalog in UX-PC-06.

### UX-SU-07: Low. Supplier dialog: the required field is not marked

**Page:** Supplier dialog.

**Problem.** Only *Name* is required, but nothing says so. The user learns it only on *Create*.

**Proposal.** Use the `FormField` `required` marker added in module 1 (UX-PC-02) on *Name*, with the note "Fields marked * are required."

## 4. Considered and not proposed

- **Ask before closing the supplier dialog with typed data.** Esc or a click outside closes it and loses the typing. No dialog in the app asks today; it belongs in a cross-module dialog decision, not one module.
- **Contact and terms columns on the phone list.** The list already drops contact (below `md`) and terms (below `sm`) to stay readable; UX-SU-02 puts them on the supplier page instead.
- **Supplier performance page** (`/purchasing/supplier-performance` and the *Performance* tab): **not reviewed in this pass**. It sits under Purchasing (`purchases.view`), so it goes with the Purchasing UI/UX review (module 3).
- **Changing the server's default page size** to make the picker show more. It would only move the limit (the server caps at 100), so UX-SU-01 searches instead.

## 5. Proposed fix plan (for approval)

| Row | Item | Change | Files (planned) | API / DB |
|---|---|---|---|---|
| 1 | UX-SU-01 | Searchable supplier picker, same props | `purchasing/components/supplier-select.tsx`, i18n | None |
| 2 | UX-SU-02 | Contact line with `tel:` / `mailto:` links in the supplier page header | `supply-chain/pages/supplier-page.tsx`, i18n | None |
| 3 | UX-SU-03 | *Balance owed* and *Statement* in the supplier page header | `supplier-page.tsx`, i18n | None |
| 4 | UX-SU-04 | *New purchase order* on the supplier page; the new-order form reads `?supplier_id=` | `supplier-page.tsx`, `purchasing/pages/order-pages.tsx`, i18n | None |
| 5 | UX-SU-05 | Empty states that say why, with the next step | `suppliers/pages/suppliers-page.tsx`, `supply-chain/components/supplier-catalog.tsx`, i18n | None |
| 6 | UX-SU-06 | Tooltips on icon buttons | `suppliers-page.tsx`, `supplier-catalog.tsx` | None |
| 7 | UX-SU-07 | Required marker on *Name* | `suppliers/components/supplier-dialog.tsx` | None |

**Every row:**
- Frontend only. No backend, API or database change; permissions and server checks unchanged. Nothing is created or saved by a click alone.
- Rows 1 and 4 touch two Purchasing files (the picker and the new-order form) because they are how suppliers are used there; the change to the form is one optional default.
- New or updated vitest tests per row; typecheck, lint, the full vitest suite and the build.

## 6. Baseline and verification

| Check | Result | Log |
|---|---|---|
| Vitest `features/suppliers`, `features/supply-chain`, `features/supplier-performance` (before any change) | 51 passed (13 files) | `.claude/reports/uxsu-baseline-vitest.log` |
| Picker page size | `ListQuery::perPage` default 25, max 100; `SupplierSelect` asks page 1 only | code read |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

## 7. Decisions

1. Rows: all seven approved with the recommended options.
2. Row 1 picker change across the 8 files, with test updates where needed: approved. None were needed: the tests of those pages passed unchanged (section 8).

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-SU-01 | `SupplierSelect` is a searchable picker (popover, search box, `Command` list), like `VariantPicker`. It asks `GET /suppliers?search=…&is_active=1` as the user types (250 ms debounce); with an empty box it shows the first page, as before. A chosen supplier not in the results is loaded by id (`GET /suppliers/:id`) for its name. Same props; still a combobox named "Supplier". | `purchasing/components/supplier-select.tsx`, i18n `purchasing` |
| 2 | UX-SU-02 | A contact line under the supplier's name on every tab: contact person, phone as a `tel:` link (digits and "+" only in the link), e-mail as a `mailto:` link, payment terms. Empty fields are left out. | `supply-chain/pages/supplier-page.tsx`, i18n `supply-chain` |
| 3 | UX-SU-03 | *Balance owed* (from `GET /purchasing/supplier-balances`, as on the list) and a *Statement* button that opens the existing statement sheet, for `purchases.view`. | `supplier-page.tsx`, i18n |
| 4 | UX-SU-04 | *New purchase order* link (for `purchases.manage`; active, not archived supplier) to `/purchasing/orders/new?supplier_id=…`; the new-order form starts with that supplier. Nothing is created until the order is saved. | `supplier-page.tsx`, `purchasing/pages/order-pages.tsx`, i18n |
| 5 | UX-SU-05 | Suppliers list: "No supplier matches '…'" with *Clear search*; "No archived suppliers"; "No suppliers yet" with *New supplier* (for `suppliers.manage`). The old catch-all text is gone. Catalog tab: *Add product* in the "nothing yet" state. | `suppliers/pages/suppliers-page.tsx`, `supply-chain/components/supplier-catalog.tsx`, i18n `suppliers` |
| 6 | UX-SU-06 | `title` tooltips on the list icons (statement, edit, archive, restore) and the catalog icons (price history, preferred, edit, remove). | `suppliers-page.tsx`, `supplier-catalog.tsx`, `supply-chain/components/price-history-dialog.tsx` |
| 7 | UX-SU-07 | `required` marker on *Name* and the "Fields marked * are required." note in the supplier dialog. | `suppliers/components/supplier-dialog.tsx` |

No API, database, permission or business-logic change. No money figure is computed in the browser.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| Choose a supplier after the 25th by name on any purchasing page (UX-SU-01) | not possible | open picker, type, choose: 2 clicks |
| See a supplier's phone on its page (UX-SU-02) | 1 click (*Details* tab) | 0 clicks; tap to call on a phone |
| See the balance owed on the supplier page (UX-SU-03) | not shown there | shown in the header |
| Open the statement from the supplier page (UX-SU-03) | back to the list, find the row, icon: 2 clicks + search | 1 click |
| Start a purchase order for the supplier (UX-SU-04) | 4 clicks (menu, *New*, picker, choose) | 1 click |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/suppliers/pages/ux-su-suppliers.test.tsx` (6 tests): the picker finds the 40th supplier by searching and asks only active ones; a new order opened with `?supplier_id=` shows that supplier (loaded by id); the supplier page's contact links, balance, statement and new-order link; none of those without the permissions or for an inactive supplier; the three empty states with *Clear search* and *New supplier*, and the dialog's required marker; the row tooltips.

Existing test changed because the behaviour changed on purpose: `supply-chain/pages/supplier-page.test.tsx`: the empty catalog now has two *Add product* buttons (header and empty state).

The 9 test files that choose a supplier through the picker (purchase orders, receipts, bills, payments, refunds, landed cost, write-offs, serials, catalog hints) passed without change: 42 files / 271 tests across purchasing, inventory, landed cost, supply chain and suppliers (`.claude/reports/uxsu-vitest-1.log`, run after row 1).

| Check | Result | Log |
|---|---|---|
| Typecheck | exit 0 | `.claude/reports/uxsu-typecheck.log` |
| Lint (oxlint) | exit 0; the same unrelated warning as before (`store-builder/inspector/content-forms.tsx`) | `.claude/reports/uxsu-lint.log` |
| Vitest, new tests | 6 passed | `.claude/reports/uxsu-vitest-new.log` |
| Vitest, supply chain + suppliers + purchasing (after the test update) | 146 passed (27 files) | `.claude/reports/uxsu-vitest-2.log` |
| Vitest, full suite | 4444 passed, 3 skipped (570 files passed, 1 skipped); exit 0 | `.claude/reports/uxsu-vitest-full.log` |
| Build | exit 0 | `.claude/reports/uxsu-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Please check in the browser

- The supplier picker inside the purchase order and receipt forms: the popover width and the search box, also on a phone.
- The supplier page header on a phone: the buttons and the contact line wrap cleanly.
- Tapping the phone number on a phone opens the dialler.
