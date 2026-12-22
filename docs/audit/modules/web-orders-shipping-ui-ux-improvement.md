# UI/UX improvement 11: Web orders & Shipping

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `6b9f9395`)
- **Status:** rows 1–5 approved ("yes, implement rows 1–5 with the recommended options") and implemented; checks in section 8.
- **Scope of this pass.** The pages where staff type an order, act on it, or record money:
  - web orders: the board, *New order* / *Change order*, the order page and its action windows (confirm, confirm payment, ship, cancel…), bulk *Confirm*;
  - web returns: the return action windows (approve, reject, receive, refund);
  - COD remittances: list and *New remittance*;
  - shipping settings: zones, methods, couriers, areas, pickup points.

  The work these pages are used for: **take a phone/Facebook order → confirm it with the customer → ship it → record the courier's COD money → handle a return**.
- **Method:**
  - I counted, per file, the shared helpers each of the 30 pages and components uses: `UnsavedGuard`, required marks, the outside-click guard, `ConfirmDialog`, empty states. The module uses **none** of the first three yet.
  - I read the order entry form, the order and return action windows, *New remittance* and bulk *Confirm* in full, and the shipping dialogs' fields and checks.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Web orders board | `/web-orders` | `web_orders.view` | find, filter, bulk confirm, print |
| New / change order | `/web-orders/new`, `/:id/edit` | `web_orders.create` / `.edit` | phone and social orders |
| Order page | `/web-orders/:id` | `web_orders.view` (+ action permissions) | confirm, pay, ship, deliver, cancel |
| Web returns | `/web-returns`, `/:id` | `web_orders.view` (+ action permissions) | approve, receive, refund |
| COD remittances | `/cod-remittances`, `/new`, `/:id` | `web_orders.remit` | courier's cash-on-delivery money |
| Blocked numbers | `/web-orders/blocked-numbers` | `web_orders.view` | fraud list |
| Shipping, couriers, pickup points | `/storefront/shipping…` | `shipping.manage` | zones, methods, couriers |

## 2. What already works well (keep it)

- The order form labels its optional fields "(optional)", checks a Bangladeshi mobile number, and shows the delivery fee and total from the server's quote before saving; a changed total is called out.
- Every order, return and remittance action sends an Idempotency-Key and says when a retry is safe.
- Cancelling a paid order shows the refund due and asks how it was paid back; a missing cash session is explained with links.
- *New remittance* keeps a running total across pages and shows gross, fee and net before recording.
- The board, returns and remittance lists already say "No orders match" and offer *Clear filters*.

## 3. Usability problems found

### UX-WO-01: Medium. A typed phone order is lost by the back arrow, *Cancel* or any link

**Where:** *New order* and *Change order* (full pages).

**Problem.**
- A phone order means a customer, products, a recipient, a division, district, area, address, delivery method, payment method and channel: often 2–3 minutes of typing while on the call.
- The back arrow, *Cancel*, a sidebar link or closing the tab leave at once, and everything is gone. Nothing asks.

**Proposal.**
- The shared `UnsavedGuard` ("Leave without saving?") once the form differs from how it opened. Saving still leaves without a question.

| | Before | After |
|---|---|---|
| Back / *Cancel* / a link with a typed order | order lost, no warning | asked first |

### UX-WO-02: Medium. *New remittance* drops ticked orders when the courier is changed, or on leaving

**Where:** COD remittances, *New remittance*.

**Problem.**
- The user picks a courier, then ticks the orders in the courier's statement, often over several pages (the running total spans pages).
- Choosing another courier in the list clears every ticked order without a word. Back, *Cancel* or a link do the same.

**Proposal.**
- With orders ticked, changing the courier asks first: "Switch to Pathao? The 14 ticked orders are cleared." *Switch* / *Cancel*.
- `UnsavedGuard` while orders are ticked or the payment fields were changed.

| | Before | After |
|---|---|---|
| Courier changed with 14 orders ticked | ticks gone, no warning | asked first |
| Back / a link with orders ticked | ticks gone | asked first |

### UX-WO-03: Medium. Order and return action windows grey out their button without saying why, and lose what was typed on a stray click

**Where:** the order page's action windows; the return page's action windows.

**Problem.**
- The main button stays disabled until a required field is filled. Nothing marks which:
  - *Confirm payment*: the reference (TrxID);
  - *Ship*: the courier;
  - *Cancel*: the reason, and on a paid order *Paid back by*;
  - return *Reject*: the reason; return *Refund*: *Paid back by*.
- The user sees a grey button and has to guess. (The COD reference is already labelled "(optional)", so the wording is consistent once the required ones are marked.)
- A click outside the window closes it and loses a typed cancel reason or refund details.

**Proposal.**
- The shared required marks on those fields and "Fields marked * are required." in those windows.
- A click outside does nothing (as in modules 5–10). *Back*, ×, and Esc still close it.

| | Before | After |
|---|---|---|
| Required fields marked in action windows | 0 of 6 | 6 of 6 |
| Stray click outside with a typed reason | reason lost | window stays |

### UX-WO-04: Low. Bulk *Confirm (12)* acts at once, without the reminder the single confirm gives

**Where:** web orders board, selected orders that wait for a call.

**Problem.**
- One order's *Confirm* opens a window: "Confirm once you have spoken with the customer and they still want the order."
- Ticking 12 orders and pressing *Confirm (12)* confirms all 12 at once. One mis-tick confirms an order nobody called, and it moves on to processing and shipping.

**Proposal.**
- Recommended: one confirm first, "Confirm 12 orders? Only orders whose customers you have spoken with." *Confirm 12* / *Cancel*. One extra click per batch, not per order.
- Alternative: leave as is (the result window already lists what changed, and an order can still be cancelled).

| | Before | After (recommended) |
|---|---|---|
| Bulk confirm | 1 click, no reminder | 2 clicks, with the reminder |

### UX-WO-05: Low. Zone and courier settings lose their work on a stray click

**Where:** shipping settings: *Zone* (name plus up to 64 districts ticked) and *Courier* (name, tracking link, API keys).

**Problem.**
- Ticking the districts of a zone, or pasting a courier's API key and secret, is lost by a click outside the window.
- Neither marks its required field (*Name*).

**Proposal.**
- No close on an outside click and a required mark on *Name*, in these two windows. The short method, area and pickup-point windows stay as they are.

| | Before | After |
|---|---|---|
| Stray click outside with districts ticked / keys pasted | lost | window stays |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed in depth:** print and pick list, blocked numbers, payment claims and the delivery history card, the method / area / pickup-point windows. Short or read-only; I make no claim about them.
- **Considered, not proposed: required marks on the order form.** It already labels every optional field "(optional)"; marking the rest too would repeat it.
- **Considered, not proposed: a confirm before *Record remittance*.** The page already shows gross, fee and net and the ticked count beside the button.
- **Considered, not proposed: list empty states.** The board, returns and remittances already handle filtered empties.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-WO-01 | `UnsavedGuard` on new / change order | `web-orders/components/order-entry-form.tsx` | low |
| 2 | UX-WO-02 | ask before a courier change clears ticked orders; `UnsavedGuard` | `cod-remittances/pages/remittance-pages.tsx`, i18n `cod` | low |
| 3 | UX-WO-03 | required marks + note, no close on outside click, order and return action windows | `web-orders/components/order-action-dialog.tsx`, `web-returns/components/return-action-dialog.tsx` | low |
| 4 | UX-WO-04 | confirm before bulk *Confirm* (recommended) | `web-orders/components/bulk-confirm.tsx`, i18n `webOrders` | low; one more click per batch |
| 5 | UX-WO-05 | no close on outside click + *Name* required mark, zone and courier windows | `shipping/components/zone-dialog.tsx`, `courier-dialog.tsx` | low |

All rows are frontend only: no API, database, permission, stock or payment logic change. Nothing is confirmed, shipped, refunded or recorded for the user. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/web-orders`, `web-returns`, `cod-remittances`, `shipping`: **25 test files, 198 tests passed** (`.claude/reports/uxwo-baseline-vitest.log`, HEAD `6b9f9395`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the module tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions taken while implementing

- **Order form (UX-WO-01).**
  - "Typed" means the draft differs from how the form opened (a JSON comparison of the draft). An untouched *New order* or *Change order* leaves at once.
  - The guard covers the back arrow, *Cancel*, links, Back and closing the tab. A saved order leaves without a question (`leavingRef`).
- **New remittance (UX-WO-02).**
  - Choosing another courier with orders ticked opens the shared `ConfirmDialog` "Switch to {courier}?" (*Switch courier* / *Cancel*). Picking the same courier, or switching with nothing ticked, does nothing extra.
  - `UnsavedGuard` while orders are ticked or a payment field differs from its start value.
  - A recorded remittance leaves without a question.
- **Action windows (UX-WO-03).**
  - Required marks:
    - order windows: *Reference* (confirm payment), *Courier* (ship), *Reason* and *Paid back by* (cancel);
    - return windows: *Reason* (reject), *Paid back by* (refund).
  - The "Fields marked * are required." note shows only in those actions; confirm, process, ready, deliver, COD and the return approve / receive windows have no required field and no note.
  - Selects with a hand-laid label use a new shared `RequiredStar` (`components/common/form-field.tsx`, the same "*" `FormField` draws, which now uses it too) and `aria-required` on the trigger.
  - The rule that enables the button is unchanged.
- **Bulk confirm (UX-WO-04).**
  - *Confirm (N)* opens `ConfirmDialog` "Confirm N orders?" with the single-order reminder. The request goes only after *Confirm N*, with the same Idempotency-Key handling.
  - The existing board test now presses *Confirm 2* in that dialog.
- **Zone and courier windows (UX-WO-05).**
  - No close on an outside click, a required mark on *Zone name* / *Name*, and the note.
  - The method, area and pickup-point windows are unchanged, as proposed.
- **Outside click.** `onInteractOutside` prevents closing on the order and return action windows and the zone and courier windows. *Back* / *Cancel*, × and Esc still close them.
- **Not changed:** any API, payload, permission, stock, payment or remittance logic.

## 8. Results and checks

Files changed:
- `frontend/src/features/web-orders/components/order-entry-form.tsx`, `order-action-dialog.tsx`, `bulk-confirm.tsx`;
- `frontend/src/features/web-returns/components/return-action-dialog.tsx`;
- `frontend/src/features/cod-remittances/pages/remittance-pages.tsx`;
- `frontend/src/features/shipping/components/zone-dialog.tsx`, `courier-dialog.tsx`;
- `frontend/src/components/common/form-field.tsx` (`RequiredStar`);
- `frontend/src/i18n/{en,bn}/web-orders.ts` and `{en,bn}/cod.ts` (3 keys each);
- the existing test `web-orders/pages/cod-controls.test.tsx` (one step added for the new confirm);
- new test `frontend/src/features/web-orders/ux-wo-web-orders-shipping.test.tsx` (11 tests).

| Finding | Before | After (as built) |
|---|---|---|
| UX-WO-01 | typed order lost by Back / *Cancel* / a link | asked first; untouched form leaves at once |
| UX-WO-02 | courier change or leaving clears ticked orders silently | asked first |
| UX-WO-03 | 0 of 6 required fields marked; stray click loses a typed reason | 6 of 6 marked + note; window stays |
| UX-WO-04 | bulk *Confirm* acts in 1 click, no reminder | 2 clicks, with the reminder |
| UX-WO-05 | stray click loses ticked districts / pasted keys | window stays; *Name* marked |

Checks run (logs in `.claude/reports/`):

| Check | Result | Log |
|---|---|---|
| `npm run typecheck` | exit 0 | `uxwo-typecheck.log` |
| `npm run lint` | exit 0 (one older warning in `store-builder`, not this change) | `uxwo-lint.log` |
| `npm run build` | exit 0 | `uxwo-build.log` |
| new tests | 11 passed | `uxwo-vitest-new.log` |
| new tests, fixes stashed | 9 failed, 2 passed (the two checks that nothing changes where it should not: an untouched form, and no note without required fields) | `uxwo-vitest-without-fix.log` |
| new tests, only `onInteractOutside` removed | 5 failed (the five outside-click tests) | `uxwo-vitest-without-outside.log` |
| module tests | 26 files, 209 passed (baseline 25 files, 198) | `uxwo-vitest-module-only.log` |
| module + `src/components` | 30 files, 238 passed | `uxwo-vitest-module.log` |
| full Vitest `--maxWorkers=4` | 580 files: 4507 passed, 3 skipped, 0 failed | `uxwo-vitest-full.log` |

Not done: real-browser and responsive checks (no Playwright without your go-ahead).
