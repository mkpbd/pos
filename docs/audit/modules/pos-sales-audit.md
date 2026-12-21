# Module audit 5: POS & Sales

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `abb10ed9`)
- **Status:** fix plan rows 1–3 **implemented** on 2026-12-21 (key optional; layaways page included). See section 8.
- **Method:** I read the code. I confirmed PS-01 with a throwaway probe test on `pos_test`; the probe lives outside the repository and its output is in `.claude/reports/audit-pos-probe.log`. PS-02 and PS-03 come from reading the frontend code. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `/pos` (catalog, lookup, price, checkout, exchanges, held carts, drawer openings, approvals, terminals), `/sales` (list, detail, summary, cancel, receipt print and send), `/returns` (preview, create, approve, reject, reasons), `/customer-payments`, `/layaways` (create, deposits, complete, cancel, settings), `/cash-registers` and `/register-sessions` (open, cash movements, close) |
| Backend read | `Pos/Application/Actions/Checkout`, `Sales/Application/Services/TillCheckout`, `CancelSale`, `RequestSaleReturn`, `CompleteSaleReturn`, `RejectSaleReturn`, `HeldSaleController`, `EloquentTillApprovals::consume`, `Layaways/*` actions and `LayawayStock`, `OpenRegisterSession`, `CloseRegisterSession`, `RecordCashMovement`, `EloquentPaymentLedger::sessionOf`, `SaleController::index` (date filter), the register-session migrations (unique indexes) |
| Frontend read | `pos/api.ts`, `pos/pages/pos-terminal-page.tsx`, `pos/components/till-lock-screen.tsx`, `sales/pages/sales-pages.tsx`, `returns/pages/return-pages.tsx`, `layaways/pages/layaways-page.tsx`, `registers/pages/register-pages.tsx`, and every place in these features that sends an `Idempotency-Key` |

## 2. What is already in good shape

This module is the most hardened one audited so far. With evidence:

- **Checkout** requires an `Idempotency-Key`. The till keeps the key per cart fingerprint (`cart.pendingCheckout`), so a retry replays. The server prices the cart again, locks the usage-limited promotions and coupons, and prices once more under the locks (`TillCheckout::price`).
- **Every other money route** requires a key: exchanges, drawer openings, return create and approve, customer payments, layaway create, deposit, complete and cancel, and cash movements. The UI sends a key on each one.
- **Sale cancel** has no key, but it is safe. It locks the sale and refuses a second cancel with `SALE_ALREADY_CANCELLED`. `SalesManagementTest` already proves a second cancel is refused and the audit log has one entry. The button is disabled while the request runs.
- **Returns** lock the sale row before planning quantities (`RequestSaleReturn`, `CompleteSaleReturn`), so two returns cannot both take the same quantity. Approve and reject re-check the status under a lock.
- **Register sessions:** PostgreSQL partial unique indexes allow one open session per register and per user (`cash_register_sessions_open_register`, `cash_register_sessions_open_user`). Close locks the session and re-checks it. Cash entries re-read the actor's open session `FOR UPDATE … WHERE status = 'open'`, so a sale or cash movement that races a close is refused with `CASH_SESSION_REQUIRED` and never lands on a closed session.
- **Manager approvals** are consumed under a row lock. A used or expired approval fails the whole sale (`APPROVAL_INVALID`).
- **Resuming a held cart** at checkout locks and deletes the held row. A second till that resumed the same cart gets `HELD_SALE_GONE`.
- **Layaways:** stock goes through the locked stock ledger. Deposits are capped at the balance. Completion needs the full balance paid. Refunds on cancel must equal the deposits less the forfeit.
- **Dates:** the sales list and daily summary turn calendar days into the organization's timezone on the server.
- **Money in the UI** is handled in cents or `bigint`. I found no float sums of amounts.

## 3. Findings

### PS-01: Medium. A held cart sent twice is held twice, and both copies can be sold

`POST /pos/held` has no idempotency middleware, and `useHoldMutation` sends no key. If the response is lost, or the Hold button is retried, the cart is saved twice. Each copy is a separate held row, so a cashier can resume and sell one copy and a second till can resume and sell the other. `till-lock-screen.tsx` also holds the cart automatically when cashiers switch, through the same request.

**Probe (`pos_test`):** the same cart posted twice with the same `Idempotency-Key`:

```
H1 first=201 second=201 replayed=no held_rows=2
H2 sales_from_one_basket=2
```

The key was ignored, two held carts existed, and checkout of each copy succeeded: one basket became two sales and the stock went out twice.

- **Root cause:** the hold route was left out when keys were added to the money routes. It moves no money by itself, but the copy it leaves behind can be sold.
- **Fix:** `idempotent:optional` on `POST /pos/held`, the same mode used for Purchasing and Inventory: a missing key still works. `useHoldMutation` then keeps a key per cart fingerprint with the shared `useIdempotencyKey()` helper, as the inventory hooks now do. Both callers (the Hold button and the lock screen) then get it with no change of their own.
- **Files:** `Pos/Presentation/Routes/api.php`, `frontend/src/features/pos/api.ts`, plus a feature test and a hook test.

### PS-02: Low (UX). Sales, returns and register-session lists forget their filters

These lists keep their filters in component state only:

| Page | State lost |
|---|---|
| Sales (`sales-pages.tsx`) | date, status, search, page |
| Returns (`return-pages.tsx`) | status, search, page |
| Register sessions (`register-pages.tsx`) | status, page |
| Layaways (`layaways-page.tsx`) | status, search, page |

Opening a sale from yesterday's list and pressing Back returns to *today*, page 1. The detail page's back arrow links to plain `/sales`. A reload also loses the filters, and a filtered view cannot be shared as a link. The layaways page opens details in a side panel, so only a reload or a shared link loses its filters.

- **Fix:** keep the filters in the URL with `useSearchParams`, as was done for the suppliers list (SU-09). The detail pages' back arrows use the browser's history when there is one, so Back returns to the filtered list.
- **Files:** the four pages above, plus tests.

### PS-03: Low (UX). Cancel is offered on sales the server will always refuse

The sale detail page hides **Cancel sale** for exchange sales, but not for a sale paid with layaway deposits. The server always refuses that cancel with `LAYAWAY_SALE_NOT_CANCELLABLE` ("Return its items instead"). The user only learns this after typing a reason and submitting.

- **Fix:** also hide the button when a payment has method `layaway`, and add `'layaway'` to the payment `method` type in `sales/api.ts`. The server sends this method already, but the type leaves it out.
- **Files:** `sales/pages/sales-pages.tsx`, `sales/api.ts`, plus a test.

## 4. Not issues (checked and ruled out)

- **A sale cancel, return reject or session close sent twice:** each is row-locked and the second one is refused (409 or 422). Nothing moves twice. The only effect of a lost response is an error toast on the retry, which I judged too small to add keys for.
- **A cash movement racing a session close:** the ledger re-reads the session under a lock with `status = 'open'`, so the movement is refused, not attached to the closed session.
- **Two open sessions for one register or user:** blocked by database unique indexes, not only by the application check.
- **Browser "today" vs organization timezone:** the sales list's default date uses the browser's date. It differs from the organization's day only if the device runs in another timezone. Not worth a change now.
- **Duplicate terminal set-up (`POST /pos/terminals`):** a retry registers a second terminal for the same browser. The extra one is visible on the terminals list and can be revoked. Low impact, so no fix proposed.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | PS-01 | `idempotent:optional` on `POST /pos/held`. `useHoldMutation` sends a key per cart, kept across retryable errors. Feature test: the same key yields one held cart. Hook test. | None |
| 2 | PS-02 | Sales, returns, register-session and layaway list filters in the URL. Back arrows on detail pages return to the filtered list. Tests per page. | None |
| 3 | PS-03 | Hide **Cancel sale** for layaway-paid sales. Add `'layaway'` to the payment method type. Test. | None |

Recommended: all three rows. Row 1 is the only one that protects stock. Rows 2 and 3 are UI only.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Pos, Sales, Layaways and Payments tests (`pos_test`) | 159 passed (2336 assertions) | `.claude/reports/audit-pos-phpunit.log` |
| Vitest pos, sales, returns, layaways, registers and tills | 191 passed (40 files) | `.claude/reports/audit-pos-vitest.log` |
| Probe PS-01 (outside the repository) | reproduced: 2 held rows, 2 sales | `.claude/reports/audit-pos-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. Row 1: key optional (recommended; matches Purchasing and Inventory) or required? Required would break any client that does not send one.
2. Row 2: include the layaways page? It only loses its filters on a reload, so it could be left out.

## 8. Implementation results (rows 1–3, 2026-12-21)

You approved rows 1–3 with the recommended options: the key is optional, and the layaways page is included. No database change.

| Finding | As built | Main files |
|---|---|---|
| PS-01 (server) | `idempotent:optional` on `POST /pos/held`. The middleware is unchanged. | `Pos/Presentation/Routes/api.php` |
| PS-01 (UI) | `useHoldMutation` keys by `keyFor(input)` with the shared `useIdempotencyKey()`. It keeps the key after a retryable error and renews it after success or a refusal. Both callers (Hold button, cashier-switch hold) are covered with no change of their own. | `frontend/src/features/pos/api.ts` |
| PS-02 | New hook `useUrlFilters(defaults)`: filters read from and written to the URL, defaults left out, history entry replaced. A filter change and its page reset are one update, so neither overwrites the other. `useListState()` / `useBackTo(fallback)`: the list passes its own URL in router state, and the detail page's back arrow returns to it. Only a path under the list is accepted; otherwise the plain list. Used on sales, returns, register sessions and layaways. | `frontend/src/lib/use-url-filters.ts`, `sales-pages.tsx`, `return-pages.tsx`, `register-pages.tsx`, `layaways-page.tsx` |
| PS-03 | **Cancel sale** is hidden when a payment has method `layaway`. `'layaway'` added to the payment `method` type. | `sales-pages.tsx`, `sales/api.ts` |

Checks executed after the change:

| Check | Result | Log |
|---|---|---|
| New `PosAuditFixesTest` (`pos_test`): same key → one held cart, replayed; same key with another cart → 409 `IDEMPOTENCY_KEY_REUSED`; no key and a new key still hold | 1 passed (14 assertions) | `.claude/reports/fix-ps-phpunit.log` |
| New `pos-sales-audit.test.tsx`: hold key reuse; sales URL filters, search resets page, back arrow returns to the filtered list; direct open goes to the plain list; returns, sessions and layaways read the URL; layaways default status stays out of the URL; Cancel hidden for a layaway pickup only | 8 passed | `fix-ps-vitest-new.log` |
| Frontend `tsc` | 0 errors | `fix-ps-tsc.log` |
| Pint, frontend lint | passed / 0 | `fix-ps-pint.log`, `fix-ps-lint.log` |
| Regression: Pos, Sales, Layaways, Payments and Shared tests (`pos_test`) | 315 tests: 312 passed, 1 skipped, 2 failed, none caused by this change (below) | `fix-ps-regression.log` |
| Full vitest | 4386 passed, 3 skipped, 1 failed (below) | `fix-ps-vitest-full.log` |
| `npm run build` | exit 0 | `fix-ps-build.log` |

The three failures, none in a file this change touches:

- `RouteGuardsTest`: the same 3 unrelated routes as in audits 3a and 4 (`store/geo/thanas`, `geography/thanas`, `courier-webhooks/{courierId}`), from other work in progress.
- `CashRegisterTest::test_a_session_is_opened_moved_and_closed_with_its_variance`: it read `Cash in` where it expected `Cash out` at `by_source.1`. Run alone it passed 3 times out of 3. It passed in this audit's baseline too. The test reads the source rows by position, and their order is not fixed, so it is flaky. This was already true before this change.
- `storefront-checkout.test.tsx` (BD2a delivery areas): it timed out under full-suite load. Run alone, all 28 tests passed (`fix-ps-storefront-rerun.log`).

Not run: Playwright (off by default). Not tried in a real browser.
