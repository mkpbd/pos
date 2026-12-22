# Module audit 15: Imports & Exports

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `38db4854`)
- **Status:** audited; rows 1–4 approved and implemented (section 8), not committed.
- **Method:** I read the code, then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-imports-probe.log`). I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `imports/types`, `imports/templates/{type}`, `imports` (list, upload), `imports/{id}` (status), `imports/{id}/errors.csv`, `imports/{id}/run`, `imports/{id}/cancel`; `?export=xlsx\|csv\|pdf` on every exportable admin list |
| Backend read | `Imports`: `ImportController`, `StartImportRequest`, `StartImport`, `ControlImport`, `ProcessImport`, `ImportProcessor`, `ImportFileInspector`, `ValidateImportJob`, `RunImportJob`, `PruneImportFiles`, `Import` model. The handlers: `Products` (`ProductsImport`, `PriceUpdateImport`), `Customers\CustomersImport`, `Suppliers\SuppliersImport`, `Inventory\OpeningStockImport`, and `Branches\EloquentBranchDirectory::activeStores`. Exports: `Shared\Infrastructure\Http\Exports\ListExporter` and the CSV, Excel and PDF writers |
| Frontend read | `features/imports/pages/import-pages.tsx`, `features/imports/api.ts`, `components/import-button.tsx`; `features/exports/lists.ts`, `errors.ts` |

Each list's export uses that list's own query. Its filters and branch scoping were checked in that list's module audit (1–14), so this audit covers only the shared export pipeline.

## 2. What is already in good shape

- **Permissions.** Each import type needs its owner module's permission: `products.manage` for products and prices, `customers.manage`, `suppliers.manage`, and `inventory.adjust` for opening stock. Types, history, status, errors, run and cancel all check it.
- **Upload checks.** Only `.xlsx` or `.csv` files are accepted, at most 10 MB and 20 000 rows. The header is checked at upload (`IMPORT_BAD_HEADERS` names the missing and unknown columns). The file is stored on the private disk under the organization's folder.
- **Dry run, then run.** The run checks every row again, so data that changed since the dry run is caught. It writes in chunks of 200 rows: one transaction per chunk and a savepoint per row or group. A failing row is recorded and the rest continue.
- **No double run.** *Run* and *Cancel* are conditional status updates, so a second click or a second person cannot run an import twice (409 `IMPORT_NOT_READY` / `IMPORT_NOT_CANCELLABLE`).
- **Jobs.** Both jobs run once (no retry that could write rows twice). If one dies, it marks the import failed with a message. The queue's retry time (4000 s) is documented above the jobs' 3600 s limit.
- **Runs as the uploader.** The queued steps run in the import's organization and branch, as the user who uploaded the file. That user must still be active and allowed, else the import fails with `IMPORT_FORBIDDEN`.
- **Errors file.** It is guarded against formula injection; numbers such as `-5` or `+8801…` are kept as they are so the file can be re-imported. Up to 1000 errors are stored per phase (dry run, run).
- **Tenancy.** Imports are scoped by organization (tested).
- **Retention.** Files of finished imports are deleted after `POS_RETAIN_IMPORT_FILES_DAYS` (default 30). The history row stays.
- **Exports.** Every export is the list's own scoped query with per-format row limits (422 `EXPORT_TOO_LARGE`). Exports are limited to 10 a minute per user, audited (`export.created` with filters and row count), and sent `no-store, private`. Temporary files are deleted after sending.

## 3. Findings

### IE-01: High (stock integrity). Opening stock can go into the wrong branch's store

The opening stock file names the store by **code or name**. Store codes are unique only *within a branch*, and every branch gets a default store with code `MAIN` (name "Main Store"). The import looks through all the organization's active stores, ordered by branch name, and takes the **first** match. Only then does it check that the user may work in that store's branch.

In an organization with several branches this has two effects:

1. `MAIN` (or any code or name used in two branches) goes **silently** to the store of whichever branch's name sorts first. Neither the dry run nor the result shows which branch was used.
2. A user limited to one branch is refused their own `MAIN` store ("Store MAIN does not exist, is inactive or is not in your branches.") whenever another branch's name sorts first.

**Evidence** (probe; branches "Main Branch" and "Branch B2", each with its default `MAIN` store):

```
admin uploads  JUICE, MAIN, 10, 12.50   → validated, run → created=1
stock movement: type=opening, quantity=10, store=MAIN of "Branch B2"   (not "Main Branch")
user limited to "Main Branch" uploads JUICE, MAIN, 7
               → row 2 store: "Store MAIN does not exist, is inactive or is not in your branches."
```

**Root cause:** `OpeningStockImport::store()` uses `array_find` over every store of the organization, then checks branch access on that one result.

**Recommended fix (A):**
- Match only stores in branches the uploader may work in.
- When a code or name matches more than one of those stores, the row is an error: "Store MAIN is in more than one branch (Main Branch, Branch B2): fill the Branch column."
- Add a new optional **Branch** column (branch code or name) that narrows the search. The template and its help sheet describe it.
- Files without the column keep working wherever the store is unambiguous, which covers every single-branch shop.

No DB change.

**Alternative (B):** make the Branch column required. This would break every existing opening stock file, so I don't recommend it.

**Data already imported.** Earlier opening stock imports in multi-branch organizations may have put stock in the wrong branch. The fix cannot tell which branch was meant. The read-only query below lists opening adjustments by branch and store for review. A wrong one is corrected by staff with a stock transfer or adjustment, not by the fix.

```sql
-- Read-only review: opening-stock adjustments per branch / store (organizations with more than one branch).
SELECT o.name AS organization, b.name AS branch, s.code AS store, a.number, a.created_at, a.created_by
FROM stock_adjustments a
JOIN organizations o ON o.id = a.organization_id
JOIN branches b ON b.id = a.branch_id
JOIN stores s ON s.id = a.store_id
WHERE a.reason = 'opening'
  AND (SELECT count(*) FROM branches x WHERE x.organization_id = a.organization_id) > 1
ORDER BY o.name, a.created_at
LIMIT 500;
```

### IE-02: Medium (access control). A user limited to some branches can see and run other branches' opening stock imports

The import history, status, errors file, *Run* and *Cancel* check only the type's permission (`inventory.adjust` for opening stock). The branch is not checked. A user limited to one branch therefore:

- sees every opening stock import in the history, including other branches' ones;
- can download their errors file, which carries the original rows: store, quantity and unit cost;
- can **run** someone else's checked import. It runs as the uploader, so it posts stock into branches the user cannot access. The audit log records the limited user as the one who started it.
- can **cancel** someone else's import. This goes through the same check; I read the code but did not probe it.

**Evidence** (probe; admin uploads an opening stock file; an Inventory Manager limited to "Branch B2" then calls the API):

```
limited list:        200, the admin's import listed
limited show:        200, errors shown
limited errors.csv:  200  3,sku_or_barcode,No product has the SKU or barcode NOPE-404.,NOPE-404,MAIN,3,99.99,,,
limited run:         200  status=completed, created=1   (audit import.started by the limited user)
```

Products, prices, customers and suppliers are organization-wide, so their imports are not affected.

**Recommended fix:** a user who cannot access every branch (`accessibleBranchIds() !== null`, the same rule as MK-01 and OS-02) sees **only the opening stock imports they uploaded themselves**:

- the history leaves the others out;
- status, errors file, *Run* and *Cancel* on another user's opening stock import answer 404.

Users with every branch, and all other import types, are unchanged. To do this, an import handler declares that it is branch-bound (a new method on the handler contract, false by default; only `OpeningStockImport` says true). No DB change.

### IE-03: Low (UX). The import history loses its filters

The history keeps its *type* and *status* filters and its page in local state. Opening an import and coming back with the back arrow shows the unfiltered first page. This is the same pattern fixed in modules 9–14.

**Fix:** keep `type`, `status` and `page` in the URL (`useUrlFilters`). Links pass `useListState()`, and the import page's back arrow uses `useBackTo('/imports')`. No backend change.

### IE-04: Low (data retention). A checked import that is never run keeps its file for ever

Retention deletes the uploaded file only once an import has **finished** (completed, failed or cancelled). An import that was checked (`validated`) but never run nor cancelled has no finish time. This is a common case: someone sees errors, fixes the file and uploads it again. Such an import:

- keeps its uploaded file for ever, which can hold customers' names, phones and e-mails;
- stays *Ready to import* in the history, with a *Run* button, indefinitely.

The deployment guide promises files are deleted after the retention period. I established this from the code (`PruneImportFiles` filters on `finished_at IS NOT NULL`; only *Cancel*, *Run* and failures set it) and did not probe it.

**Fix:** the same retention task first closes imports left `validated` for longer than the retention period:
- set their status to `cancelled`, with the message "Not run within N days; upload the file again.";
- then delete their file as for other finished imports.

This uses no new status and no DB change. It runs inside the existing `pos:prune-records`, so its dry run counts them too.

## 4. Not issues (checked and ruled out)

- **Running an import twice, or two people at once:** refused by the conditional update (tested).
- **A job killed after its time limit:** `failed()` marks the import failed. One gap remains: if a deployment's queue retry time were *below* the jobs' 3600 s (the documented setting is 4000 s), a still-running import could be marked failed and then completed. That is a configuration error, so I'm not proposing a fix.
- **Formula injection in the errors file:** guarded; tested in `ImportFlowTest`.
- **Organization isolation of imports:** tested.
- **Export scoping:** every export reuses its list's query, so there is no separate path around the list's filters or branch rules.
- **Export size and abuse:** row limits per format, 10 a minute per user, audited.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | IE-01 | Opening stock matches only the uploader's stores; an ambiguous store is a row error; new optional **Branch** column (template, help sheet, docs). Tests. | None |
| 2 | IE-02 | Users limited to some branches see, download, run and cancel only their own opening stock imports (404 otherwise). Tests. | None |
| 3 | IE-03 | Import history filters in the URL; back link returns to them. Tests. | None |
| 4 | IE-04 | Retention closes checked imports not run within the retention period and deletes their file. Tests. | None |

## 6. Baseline test results (executed 2026-12-22, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Imports plus the import tests of Customers, Inventory (opening stock), Products and Suppliers (`pos_test`) | 22 passed (260 assertions) | `.claude/reports/audit-imports-phpunit.log` |
| Vitest imports, exports | 62 passed (5 files) | `.claude/reports/audit-imports-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-imports-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. IE-01: fix A (optional Branch column, ambiguous rows refused) or B (Branch column required)?
2. IE-02: should a user limited to some branches see only their **own** opening stock imports (recommended, simple), or every import uploaded in a branch they can access? The second option is weaker, because the import's branch is the uploader's branch at the time, not the branch of the stores in the file.
3. IE-04: should expiry use the same period as file retention (`POS_RETAIN_IMPORT_FILES_DAYS`, default 30), as recommended?

## 8. Implementation results (rows 1–4, 2026-12-22)

Open items decided: IE-01 fix A (optional Branch column); IE-02 own imports only; IE-04 the file retention period.

| Finding | As built | Main files |
|---|---|---|
| IE-01 | `OpeningStockImport` has a new optional column `branch` (code or name, ≤ 100), listed in the template, its help sheet and the columns table. A store is looked up only among active stores of active branches the uploader may work in, by code, else by name, within the row's branch when given. Several matches give a row error on `branch`: "Store MAIN is in more than one of your branches (Branch B2, Main Branch): fill in the Branch column with the branch code or name." An unknown or inaccessible branch is an error on `branch`. The dry run's duplicate check and the one-adjustment-per-store grouping use the resolved store, so `MAIN` + branch name and `main` + branch code are the same store. Rows without the column work as before when the store is unambiguous; the "Store … does not exist, is inactive or is not in your branches." text is unchanged. | `backend/app/Modules/Inventory/Application/Imports/OpeningStockImport.php` |
| IE-02 | The import handler contract has `branchBound()` (false by default in `BaseImportHandler`; true for opening stock). For a user who cannot access every branch (`accessibleBranchIds() !== null`), the history leaves out other users' imports of branch-bound types. Their status, errors file, *Run* and *Cancel* answer 404, the same as an import of another organization. Users with every branch and the organization-wide types are unchanged. | `Imports/Application/Contracts/ImportHandler.php`, `Imports/Application/Support/BaseImportHandler.php`, `Imports/Presentation/Http/Controllers/ImportController.php`, `OpeningStockImport.php` |
| IE-03 | The history keeps `type`, `status` and `page` in the URL (`useUrlFilters`; an unknown value falls back to all). Its rows pass `useListState()`, and the import page's back arrow uses `useBackTo('/imports')`. | `frontend/src/features/imports/pages/import-pages.tsx` |
| IE-04 | `PruneImportFiles` first closes imports `validated` longer ago than `POS_RETAIN_IMPORT_FILES_DAYS`. The conditional update sets `cancelled`, the message "Not run within N days of the check; upload the file again to import it.", `finished_at` and `file_deleted_at`, then deletes the file. An import started meanwhile is left alone. The dry run counts them. The import page shows a translated note for such an import instead of the plain "cancelled" text. | `Imports/Infrastructure/Retention/PruneImportFiles.php`; `import-pages.tsx`, `i18n/{en,bn}/imports.ts` |

No DB change and no migration. Data already imported is not changed. The review query for opening stock in multi-branch organizations is in IE-01 above. *Update (2026-12-22):* run at the user's request on the dev database `pos`, in a read-only transaction (`.claude/reports/ie01-review-pos.log`). It returned 0 rows, because no organization there has more than one branch. Its 9 opening adjustments are all in single-branch organizations, so none can be in the wrong branch. Other databases with multi-branch organizations should still run it.

| Check | Result | Log |
|---|---|---|
| New `Inventory/Tests/Feature/OpeningStockBranchesTest` (3 tests). (1) In an organization with two branches, both having `MAIN`, `MAIN` without a branch is refused on `branch` with both branch names, and a store in one branch only (`WH`) is found. A branch given by name or code (any case) picks the right `MAIN`, an unknown branch is refused, and `MAIN` + name vs `main` + code is a duplicate. After the run, stock is in the right stores and none is in the other branch's `MAIN`. (2) A user limited to the first branch finds their own `MAIN` and is refused another branch. (3) A user limited to B2 no longer lists the admin's opening stock import, and gets 404 on its status, errors file, *Run* and *Cancel*. Nothing changes: the import stays `validated`, no stock, no `import.started`. The same user still sees the admin's supplier import and runs their own import; the admin sees and runs all of them. | 3 passed | `.claude/reports/fix-ie-phpunit-new.log` |
| New `ImportFlowTest::test_retention_closes_checked_imports_never_run_and_deletes_their_file`. One import checked 31 days ago is counted by the dry run, then closed as `cancelled` with its message, finish time and deleted file; *Run* then answers 409 `IMPORT_NOT_READY`. A recent checked import keeps its status and file. A second prune finds nothing. | passed (run with the other 8 `ImportFlowTest` tests and the new file: 12 passed, 177 assertions) | `fix-ie-phpunit-new.log` |
| Pint (Imports, opening stock handler, new test) | passed (line endings fixed in the new test) | `fix-ie-pint.log` |
| Backend Imports + Inventory + Products + Customers + Suppliers + Branches (`pos_test`, after Pint) | 234 passed (3328 assertions) | `fix-ie-phpunit.log` |
| New `features/imports/imports-audit.test.tsx` (4 tests): history filters from the URL, sent to the API, and the import page's back link returns to them; an unknown `type` / `status` in the URL (including `toString`) is ignored; an import closed by retention says why, and a cancelled one keeps the old text; plain back link when the page is opened by URL | 4 passed (imports + i18n: 31 passed, 6 files) | `fix-ie-vitest-new.log` |
| Frontend typecheck, lint | 0 errors (lint: 1 warning, already there before, in `store-builder/inspector/content-forms.tsx`) | `fix-ie-tsc.log`, `fix-ie-lint.log` |
| Full vitest | 4431 passed, 3 skipped (568 files). A first run started before the last edit failed the new IE-04 test only; the rerun on the final code passed. | `fix-ie-vitest-full.log` |
| Build | ok | `fix-ie-build.log` |

Docs: CHANGELOG, `docs/API_DOCUMENTATION.md` (Bulk import), `docs/DEPLOYMENT_GUIDE.md` (ST1 retention sentence, new upgrade note). Not updated: the Bangla manuals (`docs/USER_MANUAL.bn.md`, `docs/manual/PRODUCT_ENTRY.bn.md`); they are deferred until requested. Not run: Playwright (off by default). Not tried in a real browser.
