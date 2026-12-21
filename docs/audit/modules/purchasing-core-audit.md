# Module audit 3a: Purchasing, core money and stock path

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `8fd0711b`)
- **Status:** fix plan rows 1–4 **implemented** on 2026-12-21 with the recommended option (key optional). See section 8.
- **Method:** I read the code. I confirmed each finding below with a throwaway probe test on `pos_test`; the probe lives outside the repository and its output is in `.claude/reports/audit-purchasing-probe.log`. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope and split

Purchasing is the largest module so far: 97 routes, 29 actions and 31 backend test files. I split it into three audits so that each report stays reviewable:

| Part | Covers | Status |
|---|---|---|
| **3a (this report)** | Purchase orders (save, place, approve, cancel, close), goods receipts (incl. inspection), purchase returns (against a receipt and direct), supplier payments, refunds, voids, bills and allocations | audited |
| 3b | Requisitions, RFQs and quotes, approval settings, supplier catalog | pending |
| 3c | Landed costs, reorder suggestions, demand events, expected deliveries, supplier performance, price history | pending |

| Layer | Files read for 3a |
|---|---|
| Backend | `Presentation/Routes/api.php`, `SavePurchaseOrder`, `ChangePurchaseOrderStatus`, `PostGoodsReceipt`, `PostPurchaseReturn`, `RecordSupplierPayment`, `VoidSupplierMoney`, `SupplierAllocator`, `SupplierBills`, `PurchasingContext`, `PostGoodsReceiptRequest`, `PurchaseOrderController` (approve/reject), the purchasing migrations (unique indexes) |
| Shared | `EnsureIdempotency` middleware |
| Frontend | `features/purchasing/api.ts` (mutations), `pages/receipt-pages.tsx` (receipt and return forms) |

## 2. What is already in good shape

- **Server-side totals:** purchase order, receipt and return totals are computed on the server, and client totals are ignored (covered by `test_purchase_order_lifecycle_with_server_side_totals`).
- **Receipts against a PO:** the order is locked (`lockForUpdate`) and each line is checked against the quantity still open, so the same PO cannot be over-received.
- **Returns against a receipt:** the receipt lines are locked, and the return is capped at what can still be returned. Stock cannot go negative (`INSUFFICIENT_STOCK`).
- **Supplier invoice numbers:** a partial unique index on `(organization_id, supplier_id, lower(supplier_invoice_number))` backs the validation rule.
- **Payments and refunds:** both have the `idempotent` middleware and are posted through the payments ledger in one transaction. A void locks the document, refuses a second void, releases its allocations and reverses the ledger entry.
- **Approvals:** checked inside the action under a row lock. The approver's level must cover the total, and the PO's creator and submitter cannot approve it.
- **Permissions:** each write has its own permission: `purchases.manage`, `receive`, `return`, `pay` and `inspect`.

## 3. Findings

### PU-01: High. A goods receipt sent twice is posted twice: double stock and double payable

- **Problem.** `POST /purchasing/receipts` has no idempotency protection, and the receipt form sends no `Idempotency-Key`. A direct receipt (no PO) without a supplier invoice number has nothing else that catches a repeat.
- **Probe P1 (executed).** The same receipt posted twice returns `201 GRN-000001` and then `201 GRN-000002`. Stock goes from 0 to **20** instead of 10, and the supplier balance is **240.00** instead of 120.00.
- **How it happens in practice:** a slow network or timeout followed by pressing *Post* again, or a client retry. The button is disabled only while the first request is still pending in the same page.
- **Recovery today:** there is no void for a posted receipt. The only correction is a return of the duplicate.
- **Root cause.** The route was never given the `idempotent` middleware that payments, refunds and allocations use.
- **Proposed solution.**
  - Add idempotency to `POST /purchasing/receipts`.
  - The form sends `useIdempotencyKey().keyFor(input)`, the helper the direct-return form already uses. A changed input, such as re-sending with `approve_variance`, gets a new key.
  - **Decision needed (see section 7):**
    - **A, required:** a request without a key gets 428, as payments do. This breaks API clients and tests that post without a key.
    - **B, optional (recommended):** the key is honoured when sent and the request is accepted without one. This needs a small additive `optional` parameter on the shared `EnsureIdempotency` middleware. Nothing breaks, and the UI is always protected.
- **Files.** `Purchasing/Presentation/Routes/api.php`, `Shared/.../EnsureIdempotency.php` (B only), `features/purchasing/api.ts`, `pages/receipt-pages.tsx`, plus tests.
- **API/DB.** Additive with B. No DB change.

### PU-02: High. Returns ignore the Idempotency-Key the client sends

- **Problem.** The direct-return form already sends an `Idempotency-Key`, and `api.ts` describes it as "Idempotent: pass the same key when retrying". However, `POST /purchasing/returns` has no `idempotent` middleware, so the server ignores the key. `POST /purchasing/receipts/{id}/returns` has neither the middleware nor a key from the client.
- **Probe (executed).**
  - P2: a direct return sent twice with the **same key** creates `PRN-000001` and `PRN-000002` (no `Idempotent-Replayed`).
  - P3: a receipt return of 3 sent twice creates two returns, and stock drops by 6. The returnable cap only limits this when the whole line is returned.
- **Proposed solution.** Add idempotency to both return routes (same A/B choice as PU-01). The receipt-return form sends `keyFor(input)`.
- **Files.** Routes, `api.ts` (`useReturnReceiptMutation` or equivalent), `receipt-pages.tsx`, plus tests.

### PU-03: Medium. Editing a draft PO can overwrite an order that was placed or approved in the meantime

- **Problem.** `SavePurchaseOrder` checks `status === Draft` on the model it was given, before the transaction. It does not lock the row or check again before saving. An edit that started while the PO was a draft is saved even if someone placed, submitted or approved the PO in between.
- **Probe P4 (executed).** I loaded the draft PO, placed it through the API, and then saved the stale copy with quantity 500. The result was **saved**: the PO is `ordered` with total **5000.00** (it was 10.00), without new approval. That bypasses the approval limit.
- **Real-world trigger:** two people, or two tabs, editing and placing the same PO at about the same time. The window is short, but the result is an unapproved order above the limit.
- **Proposed solution.** Inside the transaction, lock the PO (`lockForUpdate`) and re-check `Draft` before writing. Otherwise return the existing 422 `PURCHASE_ORDER_LOCKED`.
- **Files.** `SavePurchaseOrder.php`, plus a test that calls the action with a stale model, as the probe does.
- **API/DB.** No change; existing error code. The same pattern probably exists in `SaveRequisition`, `SaveRfq` and `SaveLandedCostVoucher`; I will check it in 3b/3c.

### PU-04: Low. Place, cancel, close and inspect: the client's key is ignored, so a retry shows an error after success

- **Problem.** The UI sends `Idempotency-Key` for place, cancel and close (`api.ts:292`) and for inspect. The routes have no `idempotent` middleware. The state checks prevent any double effect, which is safe, but a retried request after a timeout returns `INVALID_STATUS_CHANGE`. The user then sees an error toast for an action that actually worked.
- **Proposed solution.** Add the `idempotent` middleware to these routes, so a retry gets the first response replayed. With B it is optional, and nothing breaks for API clients.
- **Files.** Routes, plus a test.

## 4. Not issues (checked and ruled out)

- **Approve and reject routes without a `can:` middleware:** the permission and level are checked in the action (`assertCanApprove`), so this is not an issue.
- **Client-side money math:** the purchasing pages do no float arithmetic on money (`parseFloat`, `toFixed` and `Number()` on totals: none).
- **Supplier payment twice:** already protected (`idempotent`, required key).

## 5. Proposed fix plan (for approval)

| Order | Finding | Size | API change | DB change |
|---|---|---|---|---|
| 1 | PU-01 receipt idempotency (+ shared middleware `optional` mode if B) | S–M | additive (B) / key required (A) | no |
| 2 | PU-02 return idempotency (direct and receipt returns) | S | same as row 1 | no |
| 3 | PU-03 lock and re-check the PO before saving an edit | S | no | no |
| 4 | PU-04 idempotent place, cancel, close and inspect | S | same as row 1 | no |

For each step: targeted PHPUnit and Vitest, then the Purchasing suite, the Shared middleware tests (if B), typecheck, lint and build. CHANGELOG and API docs are updated as well.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Suite | Result | Log |
|---|---|---|
| Backend Purchasing (`pos_test`, PHP 8.4.16): `php artisan test app/Modules/Purchasing/Tests` | **196 passed**, 3548 assertions | `.claude/reports/audit-purchasing-phpunit.log` |
| Frontend: `npx vitest run src/features/purchasing` | **96 passed** (14 files) | `.claude/reports/audit-purchasing-vitest.log` |
| Probe P1–P4 (throwaway, outside the repo) | all four behaviours reproduced | `.claude/reports/audit-purchasing-probe.log` |

Not run: Playwright and real-browser checks, and the full repository suites.

## 7. Open items needing a decision

1. Approve fix plan rows 1–4 (no DB change)?
2. Idempotency key on receipts, returns and PO actions: **B, optional** (recommended: backward compatible, UI always protected) or **A, required** (as payments do; API clients must send a key)?
3. Continue with 3b (procurement) after this, or move to Inventory first and come back to 3b/3c later?

## 8. Implementation results (rows 1–4, 2026-12-21)

You approved rows 1–4 with option B (key optional). No database change.

| Finding | As built | Main files |
|---|---|---|
| PU-01 – PU-04 (server) | New mode `idempotent:optional` in the shared `EnsureIdempotency` middleware. Without the header the request passes unprotected, as before. With a key it behaves exactly like `staff`, and a malformed key returns 428. The mode is applied to `POST receipts`, `receipts/{id}/returns`, `receipts/{id}/inspect`, `returns`, and `orders/{id}/place`, `cancel` and `close`. Other modes are unchanged. | `EnsureIdempotency.php`, `Purchasing/Presentation/Routes/api.php` |
| PU-01 (UI) | The receipt form sends `useIdempotencyKey().keyFor(input)`. It keeps the key after a retryable error (network, 5xx) and drops it after success or a refusal. A changed input, such as re-sending with `approve_variance`, gets a new key. | `api.ts`, `receipt-pages.tsx` |
| PU-02 (UI) | The receipt-return dialog sends a key. The direct-return form already did. | `api.ts`, `receipt-pages.tsx` |
| PU-03 | `SavePurchaseOrder` locks the order inside the transaction and checks `Draft` again before rewriting it (`PURCHASE_ORDER_LOCKED`). | `SavePurchaseOrder.php` |
| PU-04 (UI) | Place and cancel (order page and order form) send a key. Close, approve, reject, submit and inspect already did. | `order-pages.tsx` |

Checks executed after the change:

| Check | Result | Log |
|---|---|---|
| New `PurchasingAuditFixesTest` (`pos_test`): retried receipt, receipt return and direct return replayed (stock and balance counted once); no key still accepted; malformed key 428; retried place replayed; stale PO edit refused | 3 passed | `.claude/reports/fix-pu-phpunit.log` |
| Backend regression: Purchasing, Shared, Pos, Payments, Suppliers (`pos_test`) | 402 tests: 400 passed, 1 skipped, 1 failed. The failure is `RouteGuardsTest`, on Geography and courier-webhook routes from other work; it fails the same way before this change. | `.claude/reports/fix-pu-regression.log` |
| Pint | pass | `.claude/reports/fix-pu-pint.log` |
| Frontend typecheck, lint | 0 errors | `fix-pu-tsc.log`, `fix-pu-lint.log` |
| Vitest purchasing, including the new `purchasing-audit.test.tsx` (3 tests) | 99 passed (15 files) | `fix-pu-vitest.log` |
| Full Vitest | 4373 passed, 3 skipped (557 files) | `fix-pu-vitest-full.log` |
| Production build | pass | `fix-pu-build.log` |

Not run: real-browser and Playwright checks. The inspect retry is covered by route configuration and the shared middleware, without its own replay test.
