# Module audit 1: Product & Catalog

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `caccbd90`)
- **Status:** rows 1–5 of the fix plan **implemented** on 2026-12-21 (see section 8). PC-04 and PC-01 Option A remain open; both need approval because they change the database.
- **Method:** I read the code. I ran the existing tests (section 6). I did not test in a real browser: Playwright is off unless requested. Print output of labels and phone layouts were therefore not checked visually.

## 1. Scope

| Submodule | Frontend route(s) | Frontend files | Backend endpoints | Tables |
|---|---|---|---|---|
| Product list | `/products` | `features/products/pages/products-page.tsx` | `GET /products` (search, filters, sort, `with_stock`, export), `POST /products/bulk`, `POST /products/{id}/restore` | `products`, `product_variants`, `product_barcodes`, `product_images`, `product_extra_categories` |
| Product editor | `/products/new`, `/products/:id` (needs `products.manage` + `products.view_cost`) | `pages/product-editor-page.tsx`, `product-form.ts`, `variant-grid.ts`, `components/*` (variant grid, kit components, option photos, stock adjust, new-product options/specifications, category field, quick add) | `POST/PUT/DELETE /products/{id}`, `PUT /products/{id}/variants`, `PUT /products/{id}/option-images`, `POST/PUT/DELETE /products/{id}/images…`, `GET/PUT /products/variants/{id}/components` | + `product_option_images`, `product_price_tiers`, `product_branch_prices`, `product_components` |
| Barcode labels | `/products/labels` | `features/labels/*` (EAN/Code128 encoders, sheet templates) | `GET /products/labels`, `POST /products/barcodes/generate`, `GET /products/lookup` | `product_barcodes` (+ org sequence) |
| Catalog masters | `/catalog` (tabs) | `features/catalog/pages/catalog-page.tsx`, `components/catalog-record-dialog.tsx`, `components/attributes-section.tsx` | `GET/POST/PATCH/DELETE /categories, /brands, /units, /tax-rates, /attributes` | `categories`, `brands`, `units`, `tax_rates`, `attributes`, `attribute_values` |

Backend code: `backend/app/Modules/Products` and `backend/app/Modules/Catalog`.

Out of scope here: the product web listing (`/products/:id/online-store`, OnlineCatalog) and product imports (Imports module). They are audited with the Online store (#12) and Imports (#15) modules. Their interaction with product prices is covered under PC-01.

Downstream consumers: POS lookup, Sales, Purchasing, Inventory, OnlineCatalog and Reports. They read products only through the contracts `ProductDirectory`, `CatalogDirectory`, `VariantStock` and `VariantWebData`.

## 2. What is already in good shape

This is not a findings list. It records what the fixes must keep working.

- **Backend layering.** Controllers are thin and return `ApiResponse::*`. Writes go through actions (`SaveProduct`, `SaveVariantGrid`, `BulkUpdateProducts`, `SaveCatalogRecord`, `SaveAttribute`), each inside `DB::transaction` and each writing an audit entry with a before/after diff.
- **Tenancy.** Models use `BelongsToOrganization`. Uniqueness uses `TenantUnique` (case-insensitive, per organization). Catalog references on a product are checked with `CatalogDirectory::invalidReferences`. Branch prices are checked with `BranchDirectory::filterOwned`.
- **Integrity at DB level.**
  - SKU: partial unique index `(organization_id, lower(sku)) WHERE deleted_at IS NULL`.
  - Barcode: unique on `(organization_id, barcode)`.
  - Brands, units and tax rates: case-insensitive unique.
  - Catalog foreign keys are `RESTRICT`, so deleting a referenced record returns `IN_USE`.
- **Money.** Prices are decimal strings end to end: `decimal:0,2` validation, `Decimal` helpers and `lib/money.ts`. Pack prices must divide into whole paisa.
- **Cost visibility.** `purchase_price` is removed from responses without `products.view_cost`. The editor routes require both permissions (`routes.tsx:378-383`).
- **List page UX.** Filters, sort and page are kept in the URL, and Back returns to the same list. Search is debounced. Loading, error and empty states each have a matching action. Pagination is there. Rows use a two-line layout on phones. Status changes are confirmed. Bulk edit and selection cap are handled. Bangla is supported.
- **Editor UX.** Sticky header with Save always visible. `UnsavedGuard`. Scrolls to the first error. Server errors are mapped onto fields. Create-another and copy-product flows. Opening stock, barcodes, images and specifications run as separate follow-up steps, and each one reports its own failure.
- **Performance.** `products.list.search` was measured at 75 ms on 50 000 products (`docs/PERFORMANCE.md`, target met). The list eager-loads variants, barcodes, images and extra categories, and reads catalog labels and stock once per page, so there is no N+1.

## 3. Findings

Priority uses the scale from the audit brief: Critical / High / Medium / Low. Each finding below was checked against the code at the cited lines.

### PC-01 — High — Saving product details can silently overwrite newer variant prices (lost update)

- **Problem.** The editor's details card ("Save details") sends **every variant** back with the prices, barcodes and pack/price lists that were loaded when the page opened. Suppose a price was changed elsewhere after that: in another tab, by another user in the variant grid, by bulk edit, on the online listing page, or by a price-update import. Saving only a name change then puts the old prices back. No error is shown. The audit log records the reverted prices as a change made by the second user.
- **Root cause.**
  - `PUT /products/{id}` replaces the whole product and **requires** `variants` (`SaveProductRequest.php:46`, `required|array|min:1`). `SaveProduct::syncVariants` writes every price it receives.
  - The frontend builds those variants from the page-load snapshot (`frontend/src/features/products/product-form.ts:224-244`).
  - There is no version or `updated_at` check, and no row lock.
  - `refetchOnWindowFocus: false` (`frontend/src/lib/query-client.ts:15`), so an editor left open keeps stale data indefinitely.
  - Variant writers do not touch `products.updated_at`, so the product timestamp cannot serve as a version either.
- **Other writers of variant prices:** `SaveVariantGrid`, `BulkUpdateProducts`, `OnlineCatalog/SaveProductListing.php:184` (selling price) and `PriceUpdateImport`.
- **Proposed solution.**
  - **Option B (recommended now; small; no DB change).** Make `variants` optional on update (`sometimes` for PUT, still `required` for POST). When it is absent, `SaveProduct` keeps the stored variants untouched. The details card stops sending `variants` and `options` for an existing product. Variant data is then written only by the grid, which already sends per-row data and keeps cost when it is absent.
    - The API change is additive: existing callers that send `variants` behave as before.
  - **Option A (later; stronger; needs approval).** Optimistic concurrency. Add a `lock_version` that every variant writer bumps, send it with saves, and return 409 `PRODUCT_CHANGED` with a "reload" prompt. This also covers grid-vs-grid races. It needs a migration and changes to 5 writers.
- **Files (Option B).**
  - `backend/app/Modules/Products/Presentation/Http/Requests/SaveProductRequest.php`
  - `backend/app/Modules/Products/Application/DTOs/ProductData.php`
  - `backend/app/Modules/Products/Application/Actions/SaveProduct.php` (skip `syncVariants` and the option rules when variants are absent)
  - `frontend/src/features/products/product-form.ts` (`toProductInput` for an existing product)
- **API change:** additive (`variants` optional on PUT). **DB change:** none.
- **Regression risk.**
  - `ProductDefinitionRules` cross-checks options against variants and must be skipped consistently.
  - The audit snapshot must still record detail changes.
  - The copy-product and create paths must still send variants.
  - Imports call `SaveProduct` with full payloads and must not change.
- **Tests.**
  - Feature: change a price via `PUT /variants`, then `PUT /products/{id}` without `variants` → price kept, name changed, audit entry contains only the name.
  - Feature: PUT with `variants` behaves as before.
  - Vitest: the details save payload for an existing product has no `variants` key.

### PC-02 — Medium — `products.manage` without `products.view_cost` can still write cost prices through the API

- **Problem.** The UI blocks this combination, but the API does not.
  - `PUT /products/{id}` requires `purchase_price` (`SaveProductRequest.php:52`), so a caller who cannot see the cost must send some value, for example 0.
  - `POST /products/bulk` accepts `price.field = purchase_price` (`BulkUpdateProductsRequest.php:33`).
  - The variant grid already handles this case correctly: "without `purchase_price` an existing variant keeps its cost" (`SaveVariantGrid.php:30, 140`). The two paths are therefore inconsistent.
- **Impact.** No built-in role is affected: Branch Manager and Inventory Manager hold `products.*`, which includes `view_cost`. Custom roles built on the Roles page could hit it, and the result is wrong COGS, valuation and margins.
- **Root cause.** The request rules do not depend on `products.view_cost`.
- **Proposed solution.** Follow the grid's rule. Without `view_cost`:
  - `purchase_price` becomes `prohibited` on PUT/bulk for existing variants; the stored value is kept.
  - On create it defaults to `0.00`, as the grid does for new rows.
  - The bulk `price.field = purchase_price` is refused. *As built:* 422 with the field error "You may not change cost prices." rather than 403, so the form can show it next to the field. The same rule was added to the variant grid, which accepted a cost from any caller.
  - This combines naturally with PC-01 Option B.
- **Files.** `SaveProductRequest.php`, `VariantData.php` (nullable purchase price → keep), `SaveProduct.php`, `BulkUpdateProductsRequest.php`.
- **API change:** stricter for a permission combination the UI never sends. **DB:** none.
- **Tests.** Feature tests with a custom role that has `products.manage` but not `products.view_cost`: PUT keeps the cost; bulk purchase price → 422; a user with `view_cost` behaves as before.

### PC-03 — Medium — Catalog pickers offer choices the server will refuse

- **Problem.**
  - In the category dialog, "Parent" lists **every** category, including the category being edited and its descendants. Choosing one is refused only after submit (`CATEGORY_CYCLE`).
  - In the unit dialog, "Base unit" lists the unit being edited (`INVALID_BASE_UNIT`).
  - A base unit that already has derived units can still be given a base unit; the server refuses that too.
- **Root cause.** `catalog-page.tsx:173` (`options: tree.map(...)`, unfiltered) and `catalog-page.tsx:220` (filters derived units only). `toValues` / `fields` receive no information about the row being edited.
- **Proposed solution.** Build the field options per row being edited:
  - Categories: exclude the row and its subtree. The flattened tree already has the parent links.
  - Units: exclude the row itself. Disable "Base unit" when other units derive from this one, with a hint.
  - Server rules stay as they are.
- **Files.** `frontend/src/features/catalog/pages/catalog-page.tsx`, and possibly `catalog-record-dialog.tsx` (fields as a function of the row).
- **API/DB:** none.
- **Tests.** Vitest: editing category X does not list X or its children as a parent; editing unit "pcs" does not list itself.

### PC-04 — Medium — Categories have no database uniqueness (validation only)

- **Problem.** Sibling category names are unique only through `TenantUnique` in `SaveCategoryRequest.php:22`. Two concurrent creates, or a write that bypasses the request (imports, `EnsureCatalogEntries`), can create duplicate "Shoes" under the same parent. Brands, units and tax rates all have a unique index; categories do not (`2026_10_31_110100_create_catalog_tables.php:49-62`).
- **Root cause.** Missing index `(organization_id, parent_id, lower(name))`. A plain unique index would also treat `NULL` parents as distinct.
- **Proposed solution.**
  1. Run a read-only precheck for existing duplicates (`SELECT organization_id, parent_id, lower(name), count(*) … HAVING count(*) > 1`).
  2. Report any duplicates found. They are **not** merged or deleted without a decision.
  3. Then add a migration: `CREATE UNIQUE INDEX CONCURRENTLY … ON categories (organization_id, parent_id, lower(name)) NULLS NOT DISTINCT` (PostgreSQL 15+; the project runs 18). The existing `ConcurrentIndex` helper fits.
  4. Map the unique violation to the same validation message.
- **DB change: yes — needs explicit approval.**
- **Regression risk.** The migration fails if duplicates exist, which is why the precheck comes first.
- **Tests.** Feature: a duplicate sibling is rejected by the DB even when request validation is bypassed; the same name under different parents and at top level behaves as before.

### PC-05 — Medium — Catalog lists have no search and give no sign of use before delete

- **Problem.** Categories, brands, units and attributes are unpaginated tables with no search box. A shop with hundreds of brands or categories has to scroll. Delete always asks first and then fails with `IN_USE` if products use the record. Nothing shows beforehand that the record is in use, or that **deactivating** it is the alternative.
- **Root cause.** `CatalogSection` (`catalog-page.tsx:44-131`) renders `rows` as they are. The API returns no usage count.
- **Proposed solution.**
  - **Now (frontend only):** a search box per tab that filters by name/code on the client (the lists are small reference data and already fully loaded), and an `IN_USE` error message that suggests "Turn it off instead".
  - **Later, optional:** a "products" count column. This needs a count from the Products module through a contract (Catalog must not query `products` directly), so it would be a separate approval.
- **Files.** `catalog-page.tsx`, i18n (en/bn).
- **API/DB:** none for the "now" part.
- **Tests.** Vitest: search filters the rows; the empty-search state shows; the `IN_USE` toast text.

### PC-06 — Low — Tax rates are shown truncated to 2 decimals

- **Problem.** Rates may have 4 decimals (`SaveTaxRateRequest.php`, `decimal:0,4`), but the list shows `money(r.rate, undefined, 2)` (`catalog-page.tsx:238`). `formatMoney` truncates instead of rounding (`lib/money.ts:31`, `slice`), so 7.125 % is shown as "7.12 %". The stored and applied rate is correct; only the display is wrong.
- **Proposed solution.** Show `trimDecimal(r.rate)` (7.125 → "7.125", 15.0000 → "15"), as the units column already does.
- **Files.** `catalog-page.tsx`.
- **Tests.** Vitest for a 3-decimal rate.

### PC-07 — Low — Catalog tab is not kept in the URL

- **Problem.** `/catalog` always opens on Categories (`Tabs defaultValue`, `catalog-page.tsx:150`). Reload, Back, or a link from elsewhere cannot land on Units or Attributes. The products list keeps its state in the URL (UX2), so the behaviour is inconsistent.
- **Proposed solution.** Use a controlled `Tabs` bound to `?tab=`, as other pages do (for example `?tab=drafts` on the AI help page).
- **Files.** `catalog-page.tsx`.
- **Tests.** Vitest: `/catalog?tab=units` opens Units.

### PC-08 — Low — The list's category filter cannot be searched

- **Problem.** The products list filters by category with a plain `Select` of the flattened tree (`products-page.tsx:206-212`). The editor uses a searchable `CategoryField` (`components/category-field.tsx`). Deep or large trees are hard to use in the filter.
- **Proposed solution.** Reuse the searchable picker, or its `Command` list, for the filter. The URL behaviour stays the same.
- **Files.** `products-page.tsx`, possibly a small read-only variant of `category-field.tsx`.
- **Tests.** Existing list tests, plus typing to filter categories.

### PC-09 — Low — One pending restore disables every Restore button

- **Problem.** `disabled={restore.isPending}` (`products-page.tsx:364`) uses one shared mutation, so while one product is restoring, every Restore button in the archived list is disabled.
- **Proposed solution.** Disable only the row whose id equals `restore.variables`.
- **Files.** `products-page.tsx`.

## 4. Not issues (checked and ruled out)

- **Cost zeroing through the editor UI** for users without `view_cost`: not possible, because the routes require both permissions. The API-only gap is PC-02.
- **Product search speed:** measured and within target (see section 2).
- **Category depth and cycle rules, and the unit base/derived rules:** enforced on the server inside the save transaction.
- **Attribute value renames that swap values:** handled with placeholder parking before the update (`SaveAttribute::replaceValues`).
- **Partial failure on create:** a deliberate design. Each follow-up step reports its own failure and the product remains. It is documented in the code (`product-editor-page.tsx:459`).

## 5. Proposed fix plan (for approval)

| Order | Finding | Size | API change | DB change |
|---|---|---|---|---|
| 1 | PC-01 Option B (details save no longer resends variants) | M | additive | no |
| 2 | PC-02 cost writes follow `view_cost` | S | stricter, permission-scoped | no |
| 3 | PC-03 safe pickers | S | no | no |
| 4 | PC-05 catalog search + `IN_USE` hint | S | no | no |
| 5 | PC-06, PC-07, PC-08, PC-09 polish | S | no | no |
| — | PC-04 category unique index | S | no | **yes (precheck first; separate approval)** |
| — | PC-01 Option A (lock_version) | L | yes | **yes (separate approval)** |

Each step: targeted Pest/PHPUnit + Vitest, then the module suites (section 6), typecheck, lint and build. CHANGELOG and API docs are updated per the project rules.

## 6. Baseline test results (executed 2026-12-21, before any change)

| Suite | Command | Result | Log |
|---|---|---|---|
| Backend Products + Catalog (PostgreSQL `pos_test`, PHP 8.4.16) | `php artisan test app/Modules/Products/Tests app/Modules/Catalog/Tests` | **83 passed**, 957 assertions, 29 s | `.claude/reports/audit-product-phpunit.log` |
| Frontend products / catalog / labels | `npx vitest run src/features/products src/features/catalog src/features/labels` | **131 passed** (15 files) | `.claude/reports/audit-product-vitest.log` |

Not run: Playwright and real-browser checks (off by default), the full repository suites, and the label print output.

## 7. Open items needing a decision

1. Approve the fix plan rows 1–5 (no DB change)?
2. PC-01: is Option B enough for now, or do you want Option A (schema change) as well?
3. PC-04: may I run the read-only duplicate precheck on the local `pos` database, and then add the migration?

## 8. Implementation results (rows 1–5, 2026-12-21)

Approved by the user: rows 1–5 and the read-only duplicate precheck. Not approved, so not done: PC-04 (unique index migration) and PC-01 Option A (`lock_version`).

| Finding | As built | Main files |
|---|---|---|
| PC-01 (B) | `PUT /products/{id}` without `variants` keeps the stored variants, options, prices, packs and tiers. The server rebuilds them inside the save transaction with `lockForUpdate`, so unit and pack rules are still checked. `options` without `variants` → 422. `POST` still requires `variants`. The editor's details save sends details only. | `SaveProduct`, `ProductData`, `VariantData`, `SaveProductRequest`, `product-form.ts` |
| PC-02 | Without `products.view_cost`, `purchase_price` in product save and variant grid, and a bulk price change on `purchase_price`, return **422** "You may not change cost prices." Without a sent cost, the stored cost is kept (new variants start at 0.00). | `SaveProductRequest::costRule`, `SaveVariantGridRequest`, `BulkUpdateProductsRequest`, `lang/bn.json` |
| PC-03 | Category parent pickers (catalog page and quick add) hide the category itself, its subtree and parents that would break the 4-level limit. The unit base picker hides the unit itself and is locked while derived units exist. | `catalog/api.ts` (`parentChoices`), `catalog-page.tsx`, `quick-add-dialog.tsx` |
| PC-05 | Search on every catalog tab (attributes search names, slugs and values) with a no-match state. An `IN_USE` delete offers "Turn off" in the error toast. | `catalog-search.tsx`, `catalog-page.tsx`, `attributes-section.tsx` |
| PC-06 | Tax rates show all stored decimals ("7.125 %", "15 %"). | `catalog-page.tsx` |
| PC-07 | Catalog tab kept in `?tab=`. | `catalog-page.tsx` |
| PC-08 | Searchable category filter on the products list. | `category-filter.tsx`, `products-page.tsx` |
| PC-09 | A pending restore disables only its own row. | `products-page.tsx` |

Duplicate precheck (read-only, local `pos`): **0** duplicate category groups among 37 categories. PC-04 can be added later without a data fix on this database; other databases need the same precheck first.

Checks executed after the change:

| Check | Result | Log |
|---|---|---|
| New `ProductDetailsSaveTest` (pos_test) | 5 passed, 41 assertions | `.claude/reports/fix-pc-*.log` |
| Backend Products, Catalog, Imports, Inventory, Shared (pos_test) | 360 tests: 357 passed, 1 skipped, 2 failed. `VariantGridTest` failed because its clerk (no `view_cost`) sent a cost; payload fixed, rerun 4/4. `RouteGuardsTest` fails on Geography and courier-webhook routes from other work, not this module. | `.claude/reports/fix-pc-*.log` |
| Pint | pass | — |
| Frontend typecheck, lint | 0 errors (1 old lint warning in `store-builder`) | `fix-pc-tsc2.log`, `fix-pc-lint.log` |
| Vitest products + catalog | 106 passed (13 files) | `fix-pc-vitest2.log` |
| Full Vitest | 4364 passed, 3 skipped (555 files) | `fix-pc-vitest-full.log` |
| Production build | pass | `fix-pc-build.log` |

Not run: real-browser and Playwright checks.
