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
| 17 | Public storefront (customer site) | Shop pages, product pages, cart, checkout, customer account, order tracking | `frontend/src/storefront` | Storefront (public), Cart 12, CustomerAccounts 19, Reviews (public) | 4 + 2 | Online store admin, Orders, Payments | Pending |

\* Audit has no routes of its own: the audit-log endpoints live in another module's route file.

`Shared` (103 PHP files: Money/Decimal value objects, ApiResponse, tenancy, TenantUnique, exports) is cross-cutting. It is reviewed together with each module that uses it, not as a module of its own.

## Proposed audit order

This order follows the data dependency chain Product → Purchase → Inventory → Sales → Accounts:

1 Product & Catalog → 2 Suppliers → 3 Purchasing → 4 Inventory → 5 POS & Sales → 6 Customers/Loyalty/Gift cards → 7 Payments & Expenses → 8 Accounting → 9 Reports/Dashboard/AI → 10 HR → 11 Web orders & Shipping → 12 Online store admin → 13 Marketing/Promotions/Reviews → 14 Content & Media → 15 Imports & Exports → 16 Administration → 17 Public storefront.

## Shared UI building blocks (design-system baseline)

These already exist and are reused across modules. New work should reuse them, not replace them:

- `components/ui/*`: shadcn/Radix primitives (button, input, select, dialog, alert-dialog, sheet, table, tabs, badge, card, checkbox, switch, tooltip, popover, command, skeleton, sonner)
- `components/common/*`: `PageHeader`, `state-views` (`LoadingState` / `ErrorState` / `EmptyState`), `ConfirmDialog`, `PaginationBar`, `FormField`, `ExportMenu`, `UnsavedGuard`, `JumpNav`, `FoldCard`, `StoreSelect`, `VariantPicker`, `LinesEditor`, `PdfButton`
- `i18n` (English + Bangla) and `lib/money.ts` (string decimals, no floats)

A cross-module design-system review (`design-system-audit.md`) is better done after 3–4 module audits, once repeated patterns are visible.
