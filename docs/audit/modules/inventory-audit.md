# Module audit 4: Inventory

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `7b21efa5`)
- **Status:** fix plan rows 1–4 **implemented** on 2026-12-21 (key optional; write-off approve and reject included). See section 8.
- **Method:** I read the code. I confirmed IN-01 and IN-02 with a throwaway probe test on `pos_test`; the probe lives outside the repository and its output is in `.claude/reports/audit-inventory-probe.log`. IN-03 and IN-04 come from reading the code and were not reproduced. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | 57 under `/inventory`: stock, batches and recalls, movements, valuation, serials, adjustments and write-off approval, near expiry, assemblies, transfers (direct, requests, dispatch, receive, cancel, reject), reorder rules, replenishment settings, locations and put-away, stocktakes |
| Backend read | `Presentation/Routes/api.php`, `EloquentStockLedger` (locking), `PostStockAdjustment`, `DecideWriteOff`, `TransferStock` (dispatch, request, receive, cancel, reject), `PostStockAssembly`, `PostStocktake`, `StocktakeAccess`, `StocktakeController::index` |
| Frontend read | `features/inventory/api.ts`, `batch-api.ts`, `assembly-api.ts`, `stocktake-api.ts` (which writes send an `Idempotency-Key`); I scanned all pages for float money math |

## 2. What is already in good shape

- **Stock ledger:** every change locks the affected `stock_levels` rows `FOR UPDATE` in a fixed order (no deadlock), refuses negative stock (`INSUFFICIENT_STOCK`) and refuses recalled batches. Serials are locked in `lower(serial)` order. `StockLockingTest`, `SerialConcurrencyTest` and `StocktakeConcurrencyTest` cover this.
- **Every state transition is locked and status-checked:**
  - Write-off approve and reject: the creator cannot approve their own write-off, and a repeat returns the result unchanged.
  - Transfer dispatch, receive, cancel and reject: `TRANSFER_NOT_IN_TRANSIT` etc.
  - Stocktake start, post and cancel.
- **Batch recall and lift:** already idempotent (key required).
- **Permissions:** gated per action (`inventory.adjust`, `transfer`, `assemble`, `stocktake`, `approve_write_off`, `recall`, `manage`). Valuation also needs `products.view_cost`. Stocktake reads are authorized in the controller and listed with a reason in `RouteGuardsTest`.
- **No float money math** in the inventory pages.

## 3. Findings

### IN-01: High. A stock adjustment sent twice is posted twice

- **Problem.** `POST /inventory/adjustments` has no idempotency protection, and the form sends no key. A retry after a timeout, or a second click on a new page, posts a second adjustment.
- **Probe I1 (executed).** A correction of +5 sent twice, even with the same `Idempotency-Key`, creates `ADJ-000002` and `ADJ-000003`. Stock goes from 100 to **110** instead of 105. A write-off (−) would remove stock twice in the same way.
- **Proposed solution.** Add `idempotent:optional` (built in audit 3a) to the route. The adjustment form sends `useIdempotencyKey().keyFor(input)`, keeps the key after a retryable error and drops it after success.
- **Files.** `Inventory/Presentation/Routes/api.php`, `features/inventory/api.ts`, `pages/adjustment-pages.tsx`, plus tests.
- **API/DB.** Additive (key optional). No DB change.

### IN-02: High. A stock transfer sent twice moves the stock twice

- **Problem.** The same applies to `POST /inventory/transfers`, which dispatches at once: stock leaves the source store and goes in transit.
- **Probe I2 (executed).** A transfer of 7 sent twice with the same key creates `TRF-000001` and `TRF-000002`. The source store drops by **14**.
- **Proposed solution.** Same as IN-01, also applied to `POST /inventory/transfers/requests`, which creates a document but moves no stock. The transfer form and the request form send keys.
- **Files.** Routes, `api.ts`, `pages/transfer-pages.tsx`, plus tests.

### IN-03: Medium. Assemblies have the same gap (code reading)

- **Problem.** `POST /inventory/assemblies` has no idempotency protection and `assembly-api.ts` sends no key. A repeat would consume the components twice and add the kit twice. This was not reproduced, because building a kit needs more fixtures, but the code path is the same as IN-01.
- **Proposed solution.** Same as IN-01. The fix adds a replay test, which confirms the gap and the fix together.
- **Files.** Routes, `assembly-api.ts`, `pages/assembly-pages.tsx`, plus a test.

### IN-04: Low. A retried transfer or stocktake step shows an error after success

- **Problem.** These routes have no key, and the client sends none:
  - transfer `dispatch` (of a request), `receive`, `cancel` and `reject`;
  - stocktake `start`, `post` and `cancel`.

  The locks and status checks prevent any double effect, which is safe. However, a retry after a timeout returns `TRANSFER_NOT_IN_TRANSIT` (or similar) for a step that worked, and the user sees an error. This is the same as PU-04.
- **Proposed solution.** Add `idempotent:optional` to these routes, and have the transfer and stocktake action mutations send a key.
- **Files.** Routes, `api.ts`, `stocktake-api.ts`, the pages that call them, plus a test.

## 4. Not issues (checked and ruled out)

- **Stocktake GET routes without `can:`:** authorized in the controller (`reader()`) and listed with a reason in `RouteGuardsTest`.
- **Write-off approve and reject:** the client already sends a key the server ignores, but the action replays a repeat (it returns the posted or rejected adjustment unchanged), so the user sees no problem. It is included in the IN-04 route change only for consistency, if you agree.
- **Stocktake scan (`POST …/scan`):** each call adds one scanned unit by design, so a replay key would hide a real second scan. The client does not retry POSTs automatically. I left this unchanged.

## 5. Proposed fix plan (for approval)

| Order | Finding | Size | API change | DB change |
|---|---|---|---|---|
| 1 | IN-01 adjustment idempotency | S | additive (key optional) | no |
| 2 | IN-02 transfer and transfer-request idempotency | S | additive | no |
| 3 | IN-03 assembly idempotency (+ replay test) | S | additive | no |
| 4 | IN-04 idempotent transfer and stocktake steps (+ write-off approve/reject routes) | S | additive | no |

The middleware mode already exists (audit 3a), so this is route and UI work only. For each step: targeted PHPUnit and Vitest, then the Inventory suite, typecheck, lint and build. CHANGELOG and API docs are updated as well.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Suite | Result | Log |
|---|---|---|
| Backend Inventory (`pos_test`, PHP 8.4.16): `php artisan test app/Modules/Inventory/Tests` | **105 passed**, 1846 assertions | `.claude/reports/audit-inventory-phpunit.log` |
| Frontend: `npx vitest run src/features/inventory` | **96 passed** (11 files) | `.claude/reports/audit-inventory-vitest.log` |
| Probe I1–I2 (throwaway, outside the repo) | both behaviours reproduced | `.claude/reports/audit-inventory-probe.log` |

Not run: Playwright and real-browser checks, and the full repository suites.

## 7. Open items needing a decision

1. Approve fix plan rows 1–4 (no DB change; key optional, as in 3a)?
2. Include the write-off approve and reject routes in row 4 for consistency (no user-visible change)?

## 8. Implementation results (rows 1–4, 2026-12-21)

You approved rows 1–4 with the recommended options: the key is optional, and the write-off approve and reject routes are included for consistency. No database change.

| Finding | As built | Main files |
|---|---|---|
| IN-01 – IN-04 (server) | `idempotent:optional` on 13 routes: adjustments (create, approve, reject), assemblies, transfers (create, request, dispatch, receive, cancel, reject) and stocktakes (start, post, cancel). The middleware is unchanged from 3a. | `Inventory/Presentation/Routes/api.php` |
| IN-01 – IN-04 (UI) | The key lives inside the mutation hooks, so no call site changed: `usePostAdjustmentMutation`, `useDispatchTransferMutation`, `useRequestTransferMutation`, `useCompleteTransferMutation`, `usePostAssemblyMutation` and `useStocktakeActionMutation`. Each hook keys by `keyFor(variables)`, keeps the key after a retryable error and renews it after success or a refusal. | `api.ts`, `assembly-api.ts`, `stocktake-api.ts` |

IN-03 is now confirmed and fixed. The replay test shows a retried assembly builds 3 kits once: kit stock 3, and component stock 97 = 103 − 2 × 3.

Checks executed after the change:

| Check | Result | Log |
|---|---|---|
| New `InventoryAuditFixesTest` (`pos_test`): adjustment, transfer, request, receive, assembly and stocktake cancel replayed; stock moved once; no key still accepted | 2 passed | `.claude/reports/fix-in-phpunit.log` |
| Vitest inventory, including the new `inventory-keys.test.tsx` (6 hooks: same key on retry, new key after success) | 102 passed (12 files) | `fix-in-vitest.log` |
| Regression: Inventory, Products and Purchasing tests (`pos_test`) | 387 passed | `fix-in-regression.log` |
| Pint, frontend `tsc` and lint | all passed / 0 / 0 | `fix-in-pint.log`, `fix-in-tsc.log`, `fix-in-lint.log` |
| Full vitest | 4379 passed, 3 skipped (557 files) | `fix-in-vitest-full.log` |
| `npm run build` | exit 0 | `fix-in-build.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## Follow-up after the audit (2026-12-22)

Found during module 16 (AP-01) and fixed at the user's request. `GET /inventory/movements` read `from` / `to` as UTC days, so in Dhaka, movements between midnight and 06:00 fell under the day before, also in the export. They are now whole days in the organization's timezone, using the module's existing `OrganizationDate`; `to` is included. The ledger is append-only, so the new `Tests/Feature/MovementDayFilterTest` posts movements at Dhaka 21 Dec 23:59, 22 Dec 00:00, 22 Dec 23:59:59 and 23 Dec 00:00 and checks every filter. It fails against the old code and passes with the fix. Inventory suite: 111 passed (`.claude/reports/fix-mv-phpunit.log`). No API shape change and no DB change. The app's movements page sends no dates, so only API and export callers are affected.
