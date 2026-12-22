# Module inventory

Discovered from source on 2026-12-21 (branch `phase-8-ai`). Sources:

- Sidebar: `frontend/src/app/navigation.ts` (`NAV_ITEMS`, ~45 entries)
- Admin routes: `frontend/src/app/routes.tsx` (~180 guarded routes, lazy pages)
- Public store routes: `frontend/src/storefront/routes.tsx`
- Backend: 42 modules under `backend/app/Modules/*`, each with `Presentation/Routes/api.php`, controllers, models, migrations and tests

"Route decl." counts `Route::get/post/put/patch/delete` lines in the module's route files. It is a size indicator, not an exact endpoint count: Catalog, for example, declares 4 routes in a loop over 4 resources. "Tables" counts the `Schema::create` calls in the module's migrations.

## Modules (grouped by business area)

| # | Module | Submodules / pages | Frontend (features/) | Backend module(s) — route decl. | Tables | Depends on | Audit status |
|---|---|---|---|---|---|---|---|
| 1 | **Product & Catalog** | Product list, product editor (details, variant grid, packs & price lists, kit components, option photos, images, opening stock, specifications), barcode labels, catalog masters (categories, brands, units, tax rates, Attribute Master) | `products`, `catalog`, `labels` | Products 17, Catalog 8 | 9 + 6 | Branches, Inventory (stock/opening stock, via contracts), OnlineCatalog (listing, back-in-stock) | **Fixes 1–5 done; PC-04 and PC-01 Option A open** ([report](modules/product-catalog-audit.md)) |
| 2 | Suppliers | Supplier list, supplier page (products, prices, performance) | `suppliers`, `supply-chain/pages/supplier-page` | Suppliers 6 | 1 | Products, Purchasing (consumer) | **Fixes 1–5 done** ([report](modules/suppliers-audit.md)) |
| 3 | Purchasing & Procurement | Purchase orders, requisitions, RFQs, goods receipts, purchase returns, supplier bills, expected deliveries, supplier payments, supplier refunds, landed costs, supplier performance, reorder suggestions, demand events, purchasing settings | `purchasing`, `procurement`, `landed-cost`, `supplier-performance`, `supply-chain` | Purchasing 96 | 34 | Products, Suppliers, Inventory, Accounting | **3a fixes 1–4 done** ([report](modules/purchasing-core-audit.md)); 3b procurement and 3c landed cost/reorder pending |
| 4 | Inventory | Stock, batches & batch trace, near expiry, recalls, movements, serials, locations, valuation, adjustments, transfers (incl. requests), assemblies, stocktakes, inventory settings | `inventory`, `supply-chain` (settings) | Inventory 56 | 18 | Products, Branches, Purchasing | **Fixes 1–4 done** ([report](modules/inventory-audit.md)) |
| 5 | POS & Sales | POS terminal, till PIN sign-in, sales list/detail, sale returns, layaways, cash registers & sessions, till devices | `pos`, `sales`, `returns`, `layaways`, `registers`, `tills` | Pos 19, Sales 22, Layaways 8, Payments 10 | 4 + 14 + 4 + 3 | Products, Inventory, Customers, Promotions, StoredValue, Loyalty, Accounting | **Fixes 1–3 done** ([report](modules/pos-sales-audit.md)) |
| 6 | Customers, Loyalty & Gift cards | Customers, customer groups/addresses, loyalty programme, gift cards / vouchers / store credit | `customers`, `loyalty`, `gift-cards` | Customers 12, Loyalty 5, StoredValue 11 | 3 + 4 + 3 | Sales | **Fixes 1–4 done** ([report](modules/customers-loyalty-audit.md)) |
| 7 | Payments & Expenses | Payments ledger, customer payments, expenses | `payments`, `expenses` | Payments 10, Expenses 8 | 3 + 2 | Sales, Accounting | **Fixes 1–3 done** ([report](modules/payments-expenses-audit.md)) |
| 8 | Accounting | Chart of accounts, journals, ledger, opening balances, posting settings, account mapping, financial statements, bank reconciliations | `accounting` | Accounting 28 | 8 | Sales, Purchasing, Payments, Expenses, HR (posting) | **Fixes 1–2 done** ([report](modules/accounting-audit.md)) |
| 9 | Reports, Dashboard & AI | Dashboard, report catalogue and report pages, AI insights / ask | `dashboard`, `reports`, `ai` | Reports 3, AI 12 | 0 + 5 | All transactional modules | **Fixes 1–2 done** ([report](modules/reports-dashboard-ai-audit.md)) |
| 10 | HR & Payroll | Employees, attendance (summary, late report), leave, holidays, HR settings, payroll runs, advances, commission, roster, my payslips / my roster | `hr` | Hr 65 | 15 | Branches, Users, Accounting | **Fixes 1–2 done** ([report](modules/hr-payroll-audit.md)) |
| 11 | Web orders & Shipping | Web orders (list, detail, new, edit, print), web returns, blocked numbers, COD remittances, couriers (Steadfast, Pathao), pickup points | `web-orders`, `web-returns`, `cod-remittances`, `shipping` | Orders 55, Shipping 22 | 17 + 6 | Products, Inventory, Customers, Payments, Sms | **Fixes 1–2 done** ([report](modules/web-orders-shipping-audit.md)) |
| 12 | Online store (admin) | Store settings, theme, menus, homepage, banners, page builder, festivals, shipping zones, payment gateways, web categories/brands, size guides, redirects, AI help, assistant, product web listing | `storefront`, `store-builder`, `online-catalog`, `online-payments` | Storefront 130, OnlineCatalog 38, OnlinePayments 2 | 20 + 13 + 1 | Products, Catalog, Media, Shipping | **Fixes 1–2 done** ([report](modules/online-store-audit.md)) |
| 13 | Marketing, Promotions & Reviews | Promotions & coupons, campaigns, short links, social posts, product feeds, tracking pixels, newsletter campaigns, reviews, product questions | `promotions`, `marketing`, `reviews` | Promotions 11, Marketing 19, Social 19, Reviews 15 | 4 + 12 + 5 + 2 | Products, Customers, Sms | **Fixes 1–2 done** ([report](modules/marketing-audit.md)) |
| 14 | Content & Media | CMS pages, blog, FAQ, contact messages, newsletter subscribers, form submissions, media library | `content`, `media` | Cms 43, Media 6 | 7 + 1 | Storefront | **Fixes 1–2 done** ([report](modules/content-media-audit.md)) |
| 15 | Imports & Exports | Import jobs (products, prices, customers, …), import detail/errors, list exports | `imports`, `exports` | Imports 8 | 2 | Products, Customers, Suppliers | **Fixes 1–4 done** ([report](modules/imports-exports-audit.md)) |
| 16 | Administration & Platform | Branches/stores, users, roles & permissions, organization settings, SMS, webhooks, audit log, sign-ins, platform organizations, system status/errors, profile, 2FA, login/register/password reset, notifications, translations | `branches`, `users`, `roles`, `organization`, `sms`, `webhooks`, `audit`, `platform`, `system`, `profile`, `auth`, `notifications`, `translations` | Branches 7, Users 13, Organizations 7, Sms 4, Webhooks 9, Audit 0*, Authentication 22, System 13, Notifications 4, Geography 6 | 2 + 8 + 1 + 3 + 2 + 1 + 2 + 2 + 1 + 3 | — (foundation for all) | **Fixes 1–2 done** ([report](modules/administration-platform-audit.md)) |
| 17 | Public storefront (customer site) | Shop pages, product pages, cart, checkout, customer account, order tracking | `frontend/src/storefront` | Storefront (public), Cart 12, CustomerAccounts 19, Reviews (public) | 4 + 2 | Online store admin, Orders, Payments | **Fix 1 done** ([report](modules/storefront-audit.md)) |

\* Audit has no routes of its own: the audit-log endpoints live in another module's route file.

`Shared` (103 PHP files: Money/Decimal value objects, ApiResponse, tenancy, TenantUnique, exports) is cross-cutting. It is reviewed together with each module that uses it, not as a module of its own.

## Audit wrap-up (2026-12-22)

All 17 modules are audited, and every finding was approved and fixed, one commit per module on `phase-8-ai`. Each report has the evidence, the fix as built and the tests that were run.

| # | Module | Findings (High / Medium / Low) | Codes | Commit |
|---|---|---|---|---|
| 1 | Product & Catalog | 1 / 4 / 4 | PC-01 – PC-09 | `7be3ca29` |
| 2 | Suppliers | 1 / 2 / 6 | SU-01 – SU-09 | `8fd0711b` |
| 3 | Purchasing & Procurement | 2 / 1 / 1 | PU-01 – PU-04 | `7b21efa5` |
| 4 | Inventory | 2 / 1 / 1 | IN-01 – IN-04 | `abb10ed9` |
| 5 | POS & Sales | 0 / 1 / 2 | PS-01 – PS-03 | `40156e9b` |
| 6 | Customers, Loyalty & Gift cards | 0 / 1 / 3 | CL-01 – CL-04 | `f9a9618b` |
| 7 | Payments & Expenses | 0 / 0 / 3 | PE-01 – PE-03 | `08d4671f` |
| 8 | Accounting | 0 / 1 / 1 | AC-01 – AC-02 | `f0206066` |
| 9 | Reports, Dashboard & AI | 0 / 0 / 2 | RD-01 – RD-02 | `0fcffe1c` |
| 10 | HR & Payroll | 0 / 1 / 1 | HR-01 – HR-02 | `44749a2f` |
| 11 | Web orders & Shipping | 0 / 1 / 1 | WS-01 – WS-02 | `d855658a` |
| 12 | Online store (admin) | 1 / 1 / 0 | OS-01 – OS-02 | `99b4678b` |
| 13 | Marketing, Promotions & Reviews | 0 / 1 / 1 | MK-01 – MK-02 | `db57dec7` |
| 14 | Content & Media | 0 / 0 / 2 | CM-01 – CM-02 | `38db4854` |
| 15 | Imports & Exports | 1 / 1 / 2 | IE-01 – IE-04 | `9c288e87` |
| 16 | Administration & Platform | 0 / 0 / 2 | AP-01 – AP-02 | `dfac85ba` |
| 17 | Public storefront | 0 / 1 / 0 | SF-01 | this commit |
| | **Total** | **8 / 17 / 32 (57)** | | |

**Recurring themes.**
- Branch scope gaps for branch-limited users: imports, till promotions, store settings, stock.
- Lost updates and concurrency: product prices, purchasing, stock.
- Day filters in UTC instead of the shop's timezone.
- List filters lost on navigation; they are now kept in the URL.
- Refusals and field messages not in the user's language (Bangla).

**Left open on purpose (needs a decision or an operator).**
1. ~~**Stock movements date filter**~~ (module 4, `Inventory\StockController`): **done** after the wrap-up. It now uses the organization's days, like AP-01. Test: `Inventory/Tests/Feature/MovementDayFilterTest`.
2. ~~**Migration `2027_01_25_100000_add_resume_to_newsletter_campaigns`** (CM-01)~~: **done**. It ran on the dev database `pos` on 2026-12-22, at the user's request. Only this migration ran, by its path; nothing else was pending. `newsletter_campaigns` was empty there, so no rows were touched. Other environments still need `php artisan migrate`.
3. **Reviewed manual SQL:**
   - Making newsletter campaigns that were already stuck resumable (Content & Media report, section 8): never run. It is not needed on the dev database `pos`, where `newsletter_campaigns` is empty.
   - A read-only review of earlier opening stock imports in multi-branch organizations (Imports & Exports report, IE-01): **run on `pos` on 2026-12-22** in a read-only transaction. It returned 0 rows, because no organization there has more than one branch; its 9 opening adjustments are all in single-branch organizations. Other databases with multi-branch organizations should still run it.
4. **Not checked:**
   - in a real browser or with Playwright (off unless requested);
   - the full repository suites. Each fix ran the affected modules' backend suites, and the frontend checks when the frontend changed.
5. ~~**`Shared/Tests/Feature/RouteGuardsTest` failed**~~: **done** after the wrap-up. The three routes are correctly guarded and are now listed with their reasons; no route changed. It failed before the audit's last change. Three routes added on 2026-12-20 are not in its lists: `store/geo/thanas` and `geography/thanas` (TH1), and `courier-webhooks/{courierId}` (SHIP1). Each needs adding to the right list with its reason. Details: storefront report, section 8.
6. **Bangla manuals** (`docs/USER_MANUAL.bn.md`, `docs/manual/*.bn.md`) are not updated for the audit fixes; they are deferred until requested.

## Proposed audit order

This order follows the data dependency chain Product → Purchase → Inventory → Sales → Accounts:

1 Product & Catalog → 2 Suppliers → 3 Purchasing → 4 Inventory → 5 POS & Sales → 6 Customers/Loyalty/Gift cards → 7 Payments & Expenses → 8 Accounting → 9 Reports/Dashboard/AI → 10 HR → 11 Web orders & Shipping → 12 Online store admin → 13 Marketing/Promotions/Reviews → 14 Content & Media → 15 Imports & Exports → 16 Administration → 17 Public storefront.

## Shared UI building blocks (design-system baseline)

These already exist and are reused across modules. New work should reuse them, not replace them:

- `components/ui/*`: shadcn/Radix primitives (button, input, select, dialog, alert-dialog, sheet, table, tabs, badge, card, checkbox, switch, tooltip, popover, command, skeleton, sonner)
- `components/common/*`: `PageHeader`, `state-views` (`LoadingState` / `ErrorState` / `EmptyState`), `ConfirmDialog`, `PaginationBar`, `FormField`, `ExportMenu`, `UnsavedGuard`, `JumpNav`, `FoldCard`, `StoreSelect`, `VariantPicker`, `LinesEditor`, `PdfButton`
- `i18n` (English + Bangla) and `lib/money.ts` (string decimals, no floats)

A cross-module design-system review (`design-system-audit.md`) is better done after 3–4 module audits, once repeated patterns are visible.
