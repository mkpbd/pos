# UI/UX improvement 4: Inventory

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `58a371a6`)
- **Status:** rows 1–5 approved with the recommended options and implemented; results in section 8. Frontend only.
- **Scope of this pass.** Inventory has 13 sections. This pass covers what a store keeper repeats most: **look up stock → see why it changed (movements) → adjust it → move it between stores (transfers)**, plus how a stocktake count is saved. The other sections are listed in section 4 as *not reviewed in this pass*; I am not claiming anything about them.
- **Method:**
  - I read the pages and the components they use, following the tasks: check a product's stock, find why it changed, record damaged or found stock, send stock to another store, request stock.
  - I checked which filters the server already offers for each list (controller `index` / `movements` methods), so every proposal below works with the existing API.
  - For row 1 I traced the adjustment reason into the accounting posting rule, because the risk is a financial one.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Used by | Daily task |
|---|---|---|---|
| Stock | `/inventory` | store keeper, manager | how much is on hand, where, what is low |
| Movements | `/inventory/movements` | store keeper, accountant | why a product's stock changed |
| Adjustments list / new / view | `/inventory/adjustments…` | store keeper; approver for write-offs | damage, expiry, theft, found stock, counts, opening stock |
| Transfers list / new / request / view | `/inventory/transfers…` | store keepers of both stores | send stock, ask for stock, receive it |
| Stocktakes (count saving only) | `/inventory/stocktakes/:id` | counters | count shelves |

## 2. What already works well (keep it)

- **Stocktake counts are never lost.** Each count is saved when the counter presses Enter or leaves the box (`CountInput`), and scans save one by one. Leaving the page loses nothing, so no leave warning is needed there.
- The stock list has a debounced search, store, shelf location and "low stock only" filters, bulk "set location", and the export follows the filters.
- Transfer *Receive* and *Cancel* on the list ask first; the transfer page shows discrepancies and the challan.
- Write-offs over the approval limit wait for an approver, with a pending count button on the adjustments list.
- A near-expiry row opens the new adjustment already filled (store, batch, quantity, reason *Expired*).
- Lists have loading, error and empty states, and paging.

## 3. Usability problems found

### UX-IN-01: High. A new adjustment starts with reason "Opening stock", which books found stock to opening equity

**Page:** new stock adjustment.

**Problem.**
- The form opens with reason **Opening stock** preselected (`defaultsFrom`: `reason: 'opening'`), and the reason is the second field, easy to pass over.
- A store keeper who records found stock or a correction (a positive line) and does not change the reason posts it as opening stock. The server accepts it: opening stock only has to be positive.
- The accounting rule then books the increase **Dr Inventory / Cr Opening equity** instead of **Cr Inventory adjustments** (`Accounting/…/Rules/StockAdjustmentRule.php`, lines 16 and 68–69), and the movement type is *Opening* instead of *Adjustment in*. The profit and loss misses the gain, and the opening balances move, with nothing on screen to show it.
- Negative lines (damage, theft) are safe: the server rejects a negative opening line. So the risk is the positive case.

**Root cause.** A default chosen for the first-day setup (opening stock) stays in the daily form.

**Proposal.**
- No reason preselected. The reason select shows "Choose a reason" and is required, like the store. Posting without one shows "Choose a reason" at the field.
- The near-expiry write-off keeps its prefilled reason *Expired*.
- No server change; the server rules stay as they are.

**Before / after:**

| | Before | After |
|---|---|---|
| Found stock posted without touching the reason | booked to opening equity, no warning | cannot post until a reason is chosen |
| Recording opening stock | 0 clicks for the reason | 2 clicks (open, choose) |

### UX-IN-02: High. Leaving an adjustment or transfer form loses everything typed, without a warning

**Pages:** new adjustment, new transfer, request stock.

**Problem.**
- None of these forms asks before the page is left. An adjustment or a transfer is often many lines with batches and serial numbers. One click on the side menu, on one of the 13 section tabs, the back arrow or the browser's Back drops all of it.
- *Cancel* also leaves at once.

**Root cause.** Same as module 3 (UX-PU-01): the forms predate the shared `UnsavedGuard`.

**Proposal.** `UnsavedGuard` on the three forms while they have unsaved changes; *Cancel* asks too; leaving after a successful post or request stays silent (`leavingRef`), as in module 3. No change to what is saved.

| | Before | After |
|---|---|---|
| Stray click on the menu with a 20-line transfer typed | all lines lost, no warning | asked first; *Cancel* keeps everything |
| Leaving after posting | silent | silent |

### UX-IN-03: Medium. The movements list cannot be filtered, and a stock row does not lead to its history

**Pages:** Movements, Stock.

**Problem.**
- Movements shows every movement of every product in the user's stores, 25 per page, newest first, with no filter at all.
- "Why does Main store show 4 of this shampoo when the shelf has 10?" means paging through all movements of all products, reading each row.
- The stock row has no link to that product's movements.
- The server already filters movements by `store_id`, `variant_id`, `type`, `from` and `to` (`StockController::movements`); the UI never asks. The export of movements also ignores every filter (it is called without `query`).

**Proposal.**
- Movements: filters for product (the shared variant picker), store, movement type, and a date range (from / to); kept in the URL with the page; the export follows.
- Stock: a *History* link on each row that opens the movements of that product in that store.
- Stock: its search, store, location, low-only and page also go into the URL (it already reads them on load), so Back from *History* returns to the same list.
- Filtered empty state: "Nothing matches these filters" with *Clear filters*.
- No API change.

| | Before | After |
|---|---|---|
| See all movements of one product in one store | page through every movement of every product | 1 click (*History* on the stock row) |
| Movements of one type in one week (e.g. all write-offs last week) | page through everything | type filter + 2 dates |
| Back from the history to the filtered stock list | filters and page gone | same list |

### UX-IN-04: Medium. Adjustments and transfers lists forget their filters, and transfers cannot be split into incoming and outgoing

**Pages:** Adjustments list, Transfers list.

**Problem.**
- Both lists keep their status filter and page only in memory: Back from an adjustment or a transfer resets them.
- Adjustments can be filtered by status but not by reason, though the server has `reason`. Finding last month's damage write-offs means reading every row.
- Transfers: a store keeper wants "what is coming to me" vs "what I sent". The server has `direction` (`incoming` / `outgoing`); the UI never asks.
- Transfers filtered by a status that has none say "No transfers", as if there were none at all.

**Proposal.**
- Adjustments: status (as now) and a reason filter; both and the page in the URL; the export follows (it already uses the status).
- Transfers: status (as now) and a direction filter (*All*, *Incoming*, *Outgoing*); in the URL; export follows; filtered empty state with *Clear filters*.
- No API change.

### UX-IN-05: Low. Required fields are not marked on the adjustment and transfer forms

**Pages:** new adjustment (store, reason), new transfer and request stock (from store, to store).

**Problem.** These fields are required, but nothing says so until *Post*.

**Proposal.** The `FormField` `required` marker from module 1 and the note "Fields marked * are required." The line editor is unchanged (shared, with its own per-line errors).

## 4. Not reviewed in this pass, and considered but not proposed

**Not reviewed in this pass:** serials, valuation, batches and batch trace, near expiry, recalls, assemblies, locations, inventory settings, the stocktake list and the stocktake page beyond how counts are saved.

**Considered, not proposed:**
- A confirmation before posting an adjustment. Rows 1 and 2 cover the two real risks (wrong reason, lost work); write-offs over the limit already wait for approval. A second click on every adjustment would slow the common case.
- A leave warning on the new assembly form: it is one kit and a quantity, little to lose.
- A store filter on the adjustments list: the server filters adjustments by branch, not by store, so it would need an API change.

## 5. Proposed fix plan (for approval)

| Row | Item | Change | Files (planned) | API / DB |
|---|---|---|---|---|
| 1 | UX-IN-01 | No default adjustment reason; reason required; near-expiry prefill unchanged | `inventory/pages/adjustment-pages.tsx`, i18n `inventory` | None |
| 2 | UX-IN-02 | `UnsavedGuard` on the adjustment, transfer and request forms; *Cancel* asks; silent after post | `adjustment-pages.tsx`, `transfer-pages.tsx` | None |
| 3 | UX-IN-03 | Movements: product, store, type, date filters in the URL, export follows; stock *History* link; stock filters in the URL | `inventory/pages/stock-page.tsx`, i18n | None |
| 4 | UX-IN-04 | Adjustments: reason filter; transfers: direction filter; filters and page in the URL; filtered empty states | `adjustment-pages.tsx`, `transfer-pages.tsx`, i18n | None |
| 5 | UX-IN-05 | Required markers on the adjustment and transfer forms | `adjustment-pages.tsx`, `transfer-pages.tsx` | None |

**Every row:**
- Frontend only. No backend, API or database change; permissions and server checks unchanged. Nothing is posted or recalculated by the browser.
- The URL filter helper from module 3 (`features/purchasing/list-filters.ts`, `components/list-filters.tsx`) is reused; if you prefer, I move it to `components/common` / `lib` first, since it then serves two modules.
- Existing test that will change on purpose (row 1): `st2d-serials.test.tsx` "adjusts phones in with one serial per unit" relies on the *Opening stock* default and will choose the reason.
- New or updated vitest tests per row; typecheck, lint, the full vitest suite and the build.

## 6. Baseline and verification

| Check | Result | Log |
|---|---|---|
| Vitest `features/inventory` (before any change) | 102 passed (12 files) | `.claude/reports/uxin-baseline-vitest.log` |
| Server filters available | movements: `store_id`, `variant_id`, `type`, `from`, `to`; adjustments: `branch_id`, `reason`, `status`; transfers: `status`, `direction`; stock: `search`, `store_id`, `variant_id`, `location_id`, `low_stock` | code read |
| Adjustment reason in accounting | increase with reason *opening* → Cr opening equity; other reasons → Cr inventory adjustments | `StockAdjustmentRule.php` read |
| Forms with `UnsavedGuard` today | product editor, labels page, the four purchasing forms (module 3) | code search |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

## 7. Decisions

1. Rows: all five approved with the recommended options.
2. Row 1: no reason preselected. Approved.
3. Row 3: all four movement filters (product, store, type, date range). Approved.
4. The URL filter helper is reused from `features/purchasing` as it is; not moved. Approved.

## 8. Implementation results

### What changed, per row

| Row | Item | As built | Files |
|---|---|---|---|
| 1 | UX-IN-01 | The new adjustment opens with no reason; the select shows "Choose a reason" and is required ("Choose a reason." at the field on *Post*). The near-expiry write-off still arrives with *Expired*. Server rules unchanged. | `inventory/pages/adjustment-pages.tsx`, i18n `inventory` |
| 2 | UX-IN-02 | `UnsavedGuard` on the new adjustment, new transfer and request stock forms while they have unsaved changes; the back arrow, menu, tabs, browser Back and *Cancel* ask. After a successful post, dispatch or request the page's own move is silent (`leavingRef`). | `adjustment-pages.tsx`, `inventory/pages/transfer-pages.tsx` |
| 3 | UX-IN-03 | Movements: product (the shared variant picker, with an *All products* button), store, movement type, and from / to dates; all in the URL with the page; the export uses the same filters; filtered empty state with *Clear filters*. A product filter opened from a link names the product from the rows ("Chosen product" when there are none). Stock: a *History* icon link on each row opens that product's movements in that store; search, store, location, low-only and page are in the URL (the existing `store_id`, `location_id` and `low_stock` names, so the locations page's links still work). | `inventory/pages/stock-page.tsx`, i18n |
| 4 | UX-IN-04 | Adjustments: a reason filter next to the status filter; transfers: a direction filter (*Incoming and outgoing*, *Incoming*, *Outgoing*) next to the status filter. Both lists keep filters and page in the URL; the exports follow; a filtered empty list says "Nothing matches these filters" with *Clear filters* (the adjustments' "No adjustments with this status" text is replaced by it and its key removed). | `adjustment-pages.tsx`, `transfer-pages.tsx`, i18n |
| 5 | UX-IN-05 | `required` marker and the "Fields marked * are required." note: adjustment (store, reason), transfer and request (from store, to store). | `adjustment-pages.tsx`, `transfer-pages.tsx` |

Reused from module 3: `useListFilters` (`features/purchasing/list-filters.ts`) and its "Nothing matches these filters" / *Clear filters* texts. No API, database, permission or business-logic change. Nothing is posted or recalculated by the browser.

### Before / after (counted from the UI code)

| Task | Before | After |
|---|---|---|
| Found stock posted without touching the reason (UX-IN-01) | booked to opening equity, no warning | cannot post until a reason is chosen |
| Recording opening stock (UX-IN-01) | 0 clicks for the reason | 2 clicks |
| Stray click on the menu with a typed adjustment or transfer (UX-IN-02) | all lines lost, no warning | asked first; *Cancel* keeps everything |
| See all movements of one product in one store (UX-IN-03) | page through every movement of every product | 1 click (*History* on the stock row) |
| Movements of one type in one week (UX-IN-03) | page through everything | type filter + 2 dates |
| Back from a document or a history to a filtered list (UX-IN-03, 04) | filters and page gone | same list, same page |
| See only incoming transfers (UX-IN-04) | read the to-store of every row | 2 clicks |
| Required fields marked on the three forms (UX-IN-05) | 0 of 6 | 6 of 6 |

No timing measurements were made; no improvement percentages are claimed.

### Tests

New file `features/inventory/pages/ux-in-inventory.test.tsx` (8 tests):
- adjustment: no reason preselected; *Post* shows "Choose a reason." and sends nothing; with *Correction* chosen it posts that reason and leaves without asking;
- adjustment: the back link asks; *Cancel* in the question keeps the note; *Cancel* then *Leave anyway* leaves;
- new transfer and request stock: the required note, and leaving asks;
- stock → *History*: movements asked with the product and store, the product filter names it, the type filter reaches the server, *Clear filters*, and Back returns to the stock list with its search;
- movements open with dates from the URL;
- adjustments open with a reason from the URL, and *Clear filters*; transfers split by direction, in the URL.

Existing tests changed because the behaviour changed on purpose:
- `inventory/pages/st2d-serials.test.tsx` "adjusts phones in with one serial per unit": chooses *Opening stock* (it relied on the default).
- `inventory/pages/inventory-bangla.test.tsx` "shows a new adjustment and its validation in Bangla": checks "কারণ বেছে নিন" and the reason error instead of the opening-stock hint.

Test fixed for a timing race found in the full run (no product change): `products/pages/ux-pc-product-catalog.test.tsx` (module 1) navigated right after `print()` was called, before the page marked the list printed in the same animation frame, and failed once under full-suite load. It now waits for the print portal to close. It passed 3 of 3 alone before the fix and passes after it.

| Check | Result | Log |
|---|---|---|
| Typecheck | exit 0 | `.claude/reports/uxin-typecheck.log` |
| Lint (oxlint) | exit 0; the same unrelated warning as before (`store-builder/inspector/content-forms.tsx`) | `.claude/reports/uxin-lint.log` |
| Vitest, new tests | 8 passed | `.claude/reports/uxin-vitest-new.log` |
| Vitest, `features/inventory` (after the two test updates) | 110 passed (13 files) | `.claude/reports/uxin-vitest-2.log` |
| Vitest, full suite (after the labels test fix) | 4457 passed, 3 skipped (572 files passed, 1 skipped); exit 0 | `.claude/reports/uxin-vitest-full.log` |
| Build | exit 0 | `.claude/reports/uxin-build.log` |
| Responsive and visual check in a real browser | **not done** (no Playwright) | — |

### Known limits

- The "*" on the store and reason selects is visual only; those selects do not carry `aria-required`.
- A "to" date before the "from" date: the date inputs limit each other (`min` / `max`), and if one is typed anyway the server answers 422 and the list shows its error state.
- The adjustments list still cannot be filtered by store (the server filters by branch); listed in section 4.

### Please check in the browser

- The movements filter bar on a phone: picker, store, type and the two dates wrap cleanly.
- The *History* icon on the stock list, also on a phone.
- The browser's Back with a typed adjustment: the question appears once, and *Leave anyway* leaves.
