# Module audit 2: Suppliers

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `7be3ca29`)
- **Status:** fix plan rows 1–5 **implemented** on 2026-12-21 with the recommended options (SU-01 simple refusal, SU-03 option B). See section 8.
- **Method:** I read the code and traced each consumer. I confirmed every finding below with a throwaway probe test on `pos_test`; the probe lives outside the repository and its output is in `.claude/reports/audit-supplier-probe.log`. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Backend module `Suppliers` | `SupplierController`, `SaveSupplierRequest`, `SaveSupplier`, `ArchiveSupplier`, `SuppliersImport`, `SuppliersExport`, `SupplierResource`, `Supplier` model, `EloquentSupplierDirectory` (contract `SupplierDirectory`), migration `2026_10_31_110300` |
| Routes | `GET/POST /suppliers`, `GET/PATCH/DELETE /suppliers/{supplier}`, `POST /suppliers/{id}/restore` (`suppliers.view` / `suppliers.manage`) |
| Frontend | `features/suppliers/api.ts`, `features/suppliers/pages/suppliers-page.tsx` (list + dialog), `features/supply-chain/pages/supplier-page.tsx` (detail: catalog, bills, performance, details) |
| Traced consumers | Purchasing: `PurchasingContext::requireActiveSupplier` (9 actions), `SupplierBills`, `SupplierAllocator`, `SupplierAccount`. Frontend links to `/suppliers/:id` from bills, payments, supplier performance and the variant supply section. |

## 2. What is already in good shape

- **Tenant isolation:** the `BelongsToOrganization` scope applies, the directory passes the organization explicitly, and `SupplierManagementTest::test_permissions_and_isolation` covers it.
- **Code uniqueness:** a partial unique index `(organization_id, lower(code)) WHERE deleted_at IS NULL` backs the `TenantUnique` rule, and a race returns 409, not 500.
- **Audit trail:** create, update (changed fields only), archive and restore are all recorded. Import goes through `SaveSupplier`, so it is audited too.
- **Money:** `numeric(18,2)`, `decimal:0,2` validation, and strings in the API.
- **Permissions:** all routes are gated. Balances and statements also need `purchases.view`.
- **Purchasing:** new documents refuse archived or inactive suppliers (by design).
- **List UI:** debounced search, loading, error and empty states, export, import, and a confirm dialog before archive.

## 3. Findings

### SU-01: High. Editing the opening balance after money is allocated to it corrupts the supplier's bills

- **Problem.** You can change `opening_balance` at any time (`SaveSupplierRequest`, `SaveSupplier`, and the import "update existing" path). Purchasing treats the opening balance as a bill when it is above 0, or as an advance when it is below 0 (`SupplierBills.php:62-98`). Payments allocated to that bill stay as they are.
- **Probe (executed).** The supplier starts with an opening balance of 1000 and a payment of 1000 is auto-allocated to it.
  - Edit to 400: the bill shows amount 400, paid 1000, **open −600**, status "paid".
  - Edit to −300: the bill disappears. The 1000 payment stays fully allocated to a bill that no longer exists. Credits show an advance of 300 instead of 1300, so the payment's 1000 can never be used again.
- **Root cause.** The Suppliers module cannot see allocations (they belong to Purchasing), and nothing checks them before the save.
- **Proposed solution.**
  - Add a contract in Suppliers, for example `Application/Contracts/OpeningBalanceUsage` with `allocated(organizationId, supplierId): string`. Purchasing implements and binds it, the same pattern as Products `LabelSources`.
  - `SaveSupplier` refuses an opening-balance change with 422 when any allocation uses the opening balance: "Money is already applied to this opening balance. Un-apply it on the supplier's bills first." The existing `DELETE /purchasing/supplier-allocations/{id}` already allows un-applying.
  - Option B (looser): allow the change as long as the new amount keeps the same sign and is not below the allocated sum. This is more code and harder to explain. I recommend the simple refusal.
- **Files.** `Suppliers/Application/Actions/SaveSupplier.php`, a new Suppliers contract, a Purchasing implementation plus its provider binding, `lang/bn.json`, and tests. The import path is covered because it uses `SaveSupplier`.
- **API/DB.** The API becomes stricter (a new 422). No DB change.
- **Risk.** Low. It only refuses an edit that currently corrupts data.

### SU-02: Medium. An archived supplier's page is "not found"

- **Problem.** `GET /suppliers/{supplier}` uses implicit route binding, which leaves out soft-deleted rows. Probe P1 returns **404**. The detail page already has an "Archived" badge, so this was intended to work. Links to archived suppliers from the archived list, supplier bills, the payments pages, supplier performance and the variant supply section all lead to an error page.
- **Proposed solution.** Add `->withTrashed()` on the `show` route only. The tenant scope still applies. Edit and delete keep excluding archived rows.
- **Files.** `Suppliers/Presentation/Routes/api.php`, plus a test.
- **API/DB.** Additive (archived records become readable to `suppliers.view`). No DB change.

### SU-03: Medium. Archiving a supplier you still owe gives no warning and then blocks paying them

- **Problem.** Archive has no checks, and the dialog only says "hidden from pick lists". Afterwards, payments, goods receipts, returns, refunds and landed costs for that supplier are refused with **"The selected supplier does not exist."** (probe P4: 422). The message is wrong: the supplier exists and is archived. Deactivating has the same effect, with a correct "inactive" message.
- **Proposed solution (recommended B).**
  - A, stricter, needs your decision: refuse to archive while the balance is not 0.
  - B:
    - The archive dialog shows the balance owed (the list already loads it for `purchases.view` users) and warns that payments and receipts will be blocked until the supplier is restored.
    - `requireActiveSupplier` returns "The selected supplier is archived. Restore it first." for an archived supplier.
- **Files.** `suppliers-page.tsx`, i18n en/bn, `Purchasing/Application/Services/PurchasingContext.php` (message only), `lang/bn.json`, and tests.
- **API/DB.** Message text only. No DB change.

### SU-04: Low. `PATCH` with `"code": null` is a server error

- **Problem.** The `code` rule on update is `sometimes|nullable`, but the column is `NOT NULL`. Probe P2 returns **500** (SQL `23502`). With debug off the client sees "An unexpected error occurred." The UI never sends null on edit, so only API clients are affected.
- **Proposed solution.** On non-POST requests, use `code` → `sometimes|required` (422). Creation keeps the generated code when it is blank.
- **Files.** `SaveSupplierRequest.php`, plus a test.

### SU-05: Low. Restoring a supplier whose code is now in use gives a generic conflict

- **Problem.** Probe P3: restoring "OLD" after another supplier took code OLD returns **409**, "The record conflicts with one that was just saved. Reload and try again." Reloading does not help.
- **Proposed solution.** `ArchiveSupplier::restore` checks for an active supplier with the same code and returns 422, "Code OLD is now used by New Co. Change one of the codes, then restore." Add the Bangla text.
- **Files.** `ArchiveSupplier.php`, `lang/bn.json`, plus a test.

### SU-06: Low. Restore has no pending state

- **Problem.** The Restore button stays enabled while the request runs, so a double click sends a second request. That request gets a 404, which shows as an error toast. This is the same pattern as PC-09.
- **Proposed solution.** Per-row pending state, as in PC-09.
- **Files.** `suppliers-page.tsx`, plus a test.

### SU-07: Low. Payment-terms limit differs between the form and the server

- **Problem.** The form accepts 0–999 (`/^\d{1,3}$/`) and the server accepts 0–365. The error only appears after saving.
- **Proposed solution.** Make the zod rule match the server (max 365).

### SU-08: Low (UX). The supplier page cannot edit or archive

- **Problem.** The detail page shows the supplier but has no Edit action, so users must go back to the list and find the row again. The Details tab also omits the opening balance.
- **Proposed solution.** Export the existing `SupplierDialog` and add an Edit button on the detail page for `suppliers.manage`. Show the opening balance in Details. No new component.

### SU-09: Low. List search, archived toggle and page are lost when you come back

- **Problem.** These are local state, so returning from a supplier page resets the list. This is the same approach as PC-07.
- **Proposed solution.** Keep `q`, `archived` and `page` in the URL query.

## 4. Not issues (checked and ruled out)

- **Search performance:** `ILIKE` on code, name, phone and email. Supplier counts are small (tens to hundreds), so I did not measure it and do not flag it.
- **Code race on create:** the unique index plus the 409 mapping covers it.
- **Import updating the opening balance:** goes through `SaveSupplier`. It is audited, and it will be covered by the SU-01 fix.
- **Archived supplier names on past documents:** the directory uses `withTrashed()`, so names still show.

## 5. Proposed fix plan (for approval)

| Order | Finding | Size | API change | DB change |
|---|---|---|---|---|
| 1 | SU-01 refuse opening-balance edit while allocated | M | stricter (422) | no |
| 2 | SU-02 archived supplier readable | S | additive | no |
| 3 | SU-03 option B (warning + clear message) | S | message text | no |
| 4 | SU-04, SU-05 validation and restore messages | S | 500/409 → 422 | no |
| 5 | SU-06 – SU-09 UI polish | S | no | no |

For each step: targeted PHPUnit and Vitest, then the Suppliers and Purchasing supplier-bill suites, typecheck, lint and build. CHANGELOG and API docs are updated as well.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Suite | Result | Log |
|---|---|---|
| Backend Suppliers (`pos_test`, PHP 8.4.16): `php artisan test app/Modules/Suppliers/Tests` | **4 passed**, 36 assertions | `.claude/reports/audit-supplier-phpunit.log` |
| Frontend: `npx vitest run src/features/suppliers src/features/supply-chain/pages/supplier-page.test.tsx` | **6 passed** (2 files) | `.claude/reports/audit-supplier-vitest.log` |
| Probe P1–P5 (throwaway, outside the repo) | all five behaviours reproduced | `.claude/reports/audit-supplier-probe.log` |

Not run: Playwright and real-browser checks, and the full repository suites.

## 7. Open items needing a decision

1. Approve fix plan rows 1–5 (no DB change)?
2. SU-01: simple refusal (recommended) or option B (allow the change within the allocated amount)?
3. SU-03: warning only (B, recommended), or also block archiving while money is owed (A)?

## 8. Implementation results (rows 1–5, 2026-12-21)

You approved rows 1–5 with the recommended options. No database change.

| Finding | As built | Main files |
|---|---|---|
| SU-01 | New contract `Suppliers\Application\Contracts\OpeningBalanceUsage`. It defaults to `NoOpeningBalanceUsage` and Purchasing binds `AppliedOpeningBalances`, which takes the `supplier-allocations:{id}` advisory lock and checks `supplier_allocations` for `opening_balance` on either side. `SaveSupplier` refuses a changed opening balance with 422 while that check is true. Import updates are covered because they go through `SaveSupplier`. | `SaveSupplier`, `OpeningBalanceUsage`, `NoOpeningBalanceUsage`, `AppliedOpeningBalances`, both service providers |
| SU-02 | `GET /suppliers/{supplier}` uses `->withTrashed()`. PATCH and DELETE still exclude archived suppliers, and the tenant scope is unchanged. | `Suppliers/Presentation/Routes/api.php` |
| SU-03 | `requireActiveSupplier` says "The selected supplier is archived. Restore it first." The archive dialog explains the block and shows the open balance (for `purchases.view`). | `PurchasingContext`, `suppliers-page.tsx`, i18n |
| SU-04 | On PATCH, `code` is `required` (null or blank → 422). Create still generates a blank code. | `SaveSupplierRequest` |
| SU-05 | `restore` checks the code against active suppliers (case-insensitive) and returns 422 on `code`, naming the other supplier. | `ArchiveSupplier` |
| SU-06 | Restore pending state is tracked per row (`mutateAsync` + local ids). | `suppliers-page.tsx` |
| SU-07 | The zod rule matches the server limit of 365 days. | `supplier-dialog.tsx` |
| SU-08 | `SupplierDialog` moved to `features/suppliers/components/supplier-dialog.tsx`. The supplier page has an Edit button (`suppliers.manage`, not archived) and an opening-balance row. | `supplier-dialog.tsx`, `supplier-page.tsx` |
| SU-09 | `q`, `archived` and `page` are kept in the URL query (`replace`). | `suppliers-page.tsx` |

Other places that refuse archived suppliers (RFQ, requisition, reorder pick lists) keep their existing message. They are pick-list flows, not the money flows that SU-03 is about.

Checks executed after the change:

| Check | Result | Log |
|---|---|---|
| Backend Suppliers (`pos_test`), including the new `SupplierAuditFixesTest` (3 tests) | 7 passed | `.claude/reports/fix-su-phpunit.log` |
| Backend regression: Purchasing, Imports, Suppliers (`pos_test`) | 215 passed, 3771 assertions | `.claude/reports/fix-su-regression.log` |
| Pint | pass | `.claude/reports/fix-su-pint.log` |
| Frontend typecheck, lint | 0 errors | `fix-su-tsc.log`, `fix-su-lint.log` |
| Vitest suppliers, supply-chain and purchasing, including the new `suppliers-audit.test.tsx` (6 tests) | 137 passed (25 files) | `fix-su-vitest.log` |
| Full Vitest | 4370 passed, 3 skipped (556 files) | `fix-su-vitest-full.log` |
| Production build | pass | `fix-su-build.log` |

Not run: real-browser and Playwright checks.
