# Database Design

PostgreSQL 18 is the system of record. This document defines conventions (binding from Phase 1) and the target schema, which is built incrementally per phase. Tables are marked with the phase that introduces them.

## 1. Conventions

| Topic | Convention |
|-------|------------|
| Primary keys | `uuid`, generated as **UUIDv7** (time-ordered, index-friendly) by the application. Pure lookup/pivot tables may use composite keys. |
| Tenant keys | `organization_id uuid NOT NULL` on every tenant-owned table; `branch_id uuid` on branch-scoped tables. Both FK-constrained and leading columns of the main composite indexes. |
| Audit columns | `created_at`, `updated_at` (`timestamptz`), `created_by`, `updated_by` (`uuid` FK → users, nullable for system actions). |
| Soft deletes | `deleted_at timestamptz` on master data (products, customers, suppliers, users, branches). **Never** on transactional/ledger tables. Unique indexes on soft-deleted tables are partial: `WHERE deleted_at IS NULL`. |
| Money | `NUMERIC(18,2)`. Quantities `NUMERIC(18,3)`. Rates/percentages `NUMERIC(9,4)`. Unit costs `NUMERIC(18,4)`. `float`, `double precision` and `real` are forbidden. |
| Currency | `char(3)` ISO 4217 on documents; one base currency per organization in v1. |
| Enums | `varchar` + `CHECK` constraint (easier to migrate than native PG enums), mirrored by PHP backed enums. |
| Timestamps | Always `timestamptz`, stored in UTC; display in branch timezone. The `pgsql` connection pins the session `timezone` to `UTC` (`config/database.php`): Laravel writes naive UTC strings, which PostgreSQL would otherwise read in the server's default zone. |
| Document numbers | Human-readable, per-branch, gap-free sequences (`INV-DHK1-000123`) allocated inside the posting transaction from a `document_sequences` row locked `FOR UPDATE`. |
| Naming | snake_case, plural table names, `<singular>_id` FKs, indexes `<table>_<cols>_idx`, uniques `<table>_<cols>_unique`. |
| JSON | `jsonb` only for genuinely schemaless data (settings payloads, audit diffs, AI metadata). |
| Immutability | Ledger and posted-document tables get a trigger that raises on `UPDATE`/`DELETE`. |
| Self-referencing FKs | A foreign key to the same table (`users.created_by`, `categories.parent_id`, `units.base_unit_id`, `menu_items.parent_id`) is added in a `Schema::table` **after** the `Schema::create`, never inside it: on PostgreSQL Laravel emits FKs declared inside the create before the primary key, and the migration fails (SQLSTATE 42830). Keep the default constraint name and the intended `ON DELETE` rule. |
| Trigger functions | Always `CREATE OR REPLACE FUNCTION` (and `DROP TRIGGER IF EXISTS` / `DROP FUNCTION IF EXISTS` in `down()`): `migrate:fresh` drops tables but not functions, so a plain `CREATE FUNCTION` fails on the next fresh migrate (42723). PostgreSQL-only DDL (CHECKs, triggers, partial / expression indexes the SQLite grammar cannot express) is guarded by `DB::getDriverName() === 'pgsql'`. |

## 2. Entity overview

### Phase 2 — Identity & tenancy
- `organizations` (id, name, slug unique, base_currency, timezone, tax_mode `inclusive|exclusive`, settings jsonb, status)
- `branches` (organization_id, code unique per org, name, address, phone, timezone, allow_negative_stock bool, settings jsonb)
- `stores` / `warehouses` (branch_id, code, type `store|warehouse`) — stock is held per location
- `users` (uuid, organization_id nullable for Super Admin, name, email unique, password, status, last_login_at)
- `roles`, `permissions`, `role_permission`, `user_role` (organization-scoped roles), `branch_user` (branch assignments)
- AC (migration `2027_01_12_100000`): `branch_role_user` (user_id, branch_id, role_id — each FK cascade on delete; PK (user_id, branch_id, role_id); indexes branch_id, role_id) — roles a user holds in one branch only; `permission_user` (user_id FK cascade, permission_name varchar(100), effect varchar(5) CHECK `grant|deny`, created_by → users null on delete, timestamps; PK (user_id, permission_name)) — per-user overrides, deliberately no FK to `permissions` (joined to the catalog on read, so overrides of a removed permission are ignored). Organization consistency of role / branch / user is checked in the application.
- `login_activities` (user_id, ip, user_agent, succeeded, created_at)
- `audit_logs` (organization_id, branch_id, user_id, action, auditable_type, auditable_id, old_values jsonb, new_values jsonb, ip, request_id, created_at) — append-only
- `personal_access_tokens` (Sanctum; `tokenable_id` as uuid)

### Phase 3 — Catalog & parties (implemented)
- `document_sequences` (organization_id, key, next_number) — gap-free counters locked `FOR UPDATE` in the consuming transaction (`CUS-000001`, `SUP-0001`, `SKU-000001`; invoices from Phase 5).
- `tax_rates` (name, rate `NUMERIC(9,4)` %, is_active) — one rate per product (compound taxes are out of scope for v1).
- `units` (name, code, allow_decimal, base_unit_id → units, conversion_factor `NUMERIC(18,6)`) — one level of derivation (box = 12 pcs).
- `categories` (parent_id → categories, sort_order, is_active) — tree, max 4 levels, names unique among siblings (checked in the application).
- `brands`.
- `products` (category_id, brand_id, unit_id, tax_rate_id nullable = exempt, type `standard|service`, track_stock / track_batches / track_serials, max_discount_percent `NUMERIC(5,2)`, options jsonb `[{name, values[]}]`, is_active, soft delete).
- `product_variants` (product_id, sku, name, option_values jsonb `{"Size":"M"}`, purchase_price / selling_price / wholesale_price `NUMERIC(18,2)`, reorder_level `NUMERIC(18,3)`, is_active, sort_order, soft delete). Every product has at least one variant; the variant is what is sold and stocked.
- `product_barcodes` (variant_id, barcode; unique per organization). Archived products keep their barcodes and SKUs reserved so they can always be restored.
- `product_images` (product_id, path on the `public` disk, original_name, mime_type, size, sort_order).
- `suppliers` (code, contact data, tax_number, payment_terms_days, opening_balance `NUMERIC(18,2)`, soft delete).
- `customer_groups` (name, discount_percent, credit_limit and credit_days since CT1) and `customers` (code, group, phone, credit_limit: null = the group's, opening_balance, soft delete).

Deviations from the original sketch, by design:
- No `product_prices` history table: price changes are captured with before/after values in `audit_logs` (`product.updated`). Branch-specific prices are deferred until a concrete need appears (POS phase).
- No `attributes`/`attribute_values` tables: variant attributes are the product's `options` plus each variant's `option_values` (validated so every variant has exactly one value per option and combinations are unique).
- Product images are not secret, so they live on the public disk under random file names; the API returns same-origin `/storage/...` URLs.

### Phase 4 — Inventory & purchasing (implemented)
Inventory module:
- `batches` (variant_id, batch_number, manufactured_on, expires_on) — unique `(organization_id, variant_id, lower(batch_number))`; index `(organization_id, expires_on)` for expiry reports.
- `stock_levels` (branch_id, store_id, variant_id, batch_id nullable, quantity `NUMERIC(18,3)`, average_cost `NUMERIC(18,4)`) — **projection**, one row per store × variant × batch, enforced by two partial unique indexes (`(store_id, variant_id) WHERE batch_id IS NULL` and `(store_id, variant_id, batch_id) WHERE batch_id IS NOT NULL`, because `NULL` never collides in a plain unique index). Locked `FOR UPDATE` by the ledger; negative quantities only occur in branches with `allow_negative_stock`.
- `stock_movements` (**ledger**: branch, store, variant, batch, type, signed quantity, unit_cost, balance_after, reference_type / reference_id / reference_number, created_by, created_at). Types: `opening`, `adjustment_in`, `adjustment_out`, `transfer_out`, `transfer_in`, `purchase_receipt`, `purchase_return`; `sale` and `sale_return` are reserved for Phases 5–6. Append-only: PostgreSQL trigger `stock_movements_append_only` (function `prevent_ledger_mutation()`) rejects `UPDATE`/`DELETE`, and the model throws on update/delete. Indexes `(store_id, variant_id, created_at)`, `(organization_id, variant_id, created_at)`, `(organization_id, created_at)`, `(reference_type, reference_id)`.
- `stock_adjustments` (branch, store, number `ADJ-000001`, reason `opening|count|damage|expiry|theft|correction|other`, note) + `stock_adjustment_lines` (variant, batch, signed quantity, unit_cost).
- `stock_transfers` (number `TRF-000001`, from/to branch + store, status `in_transit|received|cancelled`, dispatched_by/at, completed_by/at) + `stock_transfer_lines` (variant, batch, quantity, unit_cost = source average cost at dispatch).

Purchasing module (money `NUMERIC(18,2)`, quantities `NUMERIC(18,3)`, unit costs `NUMERIC(18,4)`, tax rates `NUMERIC(9,4)`):
- `purchase_orders` (number `PO-000001`, supplier, branch, store, status `draft|ordered|partially_received|received|cancelled` — `pending_approval` added in SC2, order_date, expected_date, subtotal, tax_total, total; SC2 approval columns below) + `purchase_order_lines` (quantity, unit_cost, tax_rate, line_subtotal, line_tax, line_total, received_quantity).
- `goods_receipts` — the supplier invoice (number `GRN-000001`, supplier, store, purchase_order_id nullable, supplier_invoice_number, invoice_date, due_date, totals) + `goods_receipt_lines` (purchase_order_line_id nullable, batch, amounts, returned_quantity). Unique `(organization_id, supplier_id, lower(supplier_invoice_number))` stops double entry of an invoice.
- `purchase_returns` (number `PRN-000001`, goods_receipt_id, reason, totals) + `purchase_return_lines` (goods_receipt_line_id, batch, amounts at the receipt's cost).
- `supplier_payments` (number `SPAY-000001`, supplier, amount, method `cash|bank_transfer|mobile_banking|cheque|card|other`, reference, paid_on).
- Supplier balance = `suppliers.opening_balance` + Σ receipts − Σ returns − Σ payments, computed on read (no stored balance column to drift). SC3: receipts at `payable_total`, plus charges and landed cost vouchers billed by the supplier (below).

Notifications module:
- `notifications` (Laravel's table with UUID `id`, `notifiable` morph, `type`, `data` JSON, `read_at`).

Deviations from the original sketch, by design:
- No separate `purchase_invoices` table: a goods receipt *is* the supplier invoice (stock and payable are posted in one transaction), which removes a class of "received but not invoiced" mismatches for retail use. Invoice-before-goods workflows can be added later as a status on the receipt.
- `stock_levels` has no `reserved` or `version` column: stock is decremented under a row lock at the moment of sale, so reservations and optimistic versions are unnecessary.
- No `CHECK (quantity >= 0)`: negative stock is a per-branch setting, enforced in the ledger after the row lock.
- `serial_numbers` as a stock register are deferred; Phase 5 captures serial numbers at sale time (`sale_line_serials`).

### Phase 5 — POS & sales (implemented)
Sales module (money `NUMERIC(18,2)`, quantities `NUMERIC(18,3)`, costs `NUMERIC(18,4)`, rates `NUMERIC(9,4)`):
- `sales` — the posted invoice: number `INV-{BRANCH}-000001` (per-branch sequence, prefix from the organization's `invoice_prefix`), branch, store, customer (NULL = walk-in), status `completed|cancelled`, `tax_mode` snapshot, currency, subtotal, item/invoice discount totals (+ invoice discount type, value and source `manual|customer_group`), tax_total, total, paid_total, change_total, due_total, cost_total (COGS snapshot), sold_at, created_by (cashier), cancellation fields. Immutable except for its cancellation (model guard). Indexes `(organization_id, branch_id, sold_at)`, `(organization_id, customer_id, status)`, `(organization_id, created_by, sold_at)`.
- `sale_lines` — snapshot of product name, variant, SKU, unit; quantity, unit_price, line discount (type/value/amount), invoice discount share, net_amount, tax_rate, tax_amount, line_total, unit_cost and cost_total.
- `sale_line_stock` — which batch (or untracked stock, batch NULL) each line was taken from, quantity and unit cost; used to restock cancellations (and returns in Phase 6) exactly.
- `sale_line_serials` — serial numbers sold; partial unique index `(organization_id, variant_id, lower(serial)) WHERE released_at IS NULL` stops selling the same serial twice; cancellation sets `released_at`.
- `sale_payments` — cash/card/mobile banking: kind `payment|reversal`, signed amount, tendered (cash), reference, branch, created_by, created_at. Reversals (negative) are written when a sale is cancelled.
- PostgreSQL triggers (`prevent_sales_mutation()`) make `sale_lines`, `sale_line_stock` and `sale_payments` append-only.

POS module:
- `held_sales` — parked carts per branch/store: label, customer, cart JSON (lines with quantities/discounts/serials, invoice discount, notes), lines_count, created_by. No prices: carts are priced again on resume. Deleted on checkout (inside the checkout transaction) or discard.

Shared:
- `idempotency_keys` — user_id, key, sha256 fingerprint (method, path, branch header, canonical body), status `processing|completed`, response status and body; unique `(user_id, key)`; pruned after 24 h by the scheduler (`model:prune`).

Deviations from the original sketch, by design:
- No `pos_terminals`: the cash register (Phase 6) plays that role. Sales already record branch, store and cashier.
- Customer balances are computed (opening balance + dues of completed sales; from Phase 6 minus return credits and customer payments).
- Payments of a sale live in `sale_payments` (Sales module); Phase 6 adds the organization-wide payments ledger and cash registers on top.

### Phase 6 — Money flows (implemented)
Payments module:
- `cash_registers` — branch, code (unique per organization, case-insensitive), name, active.
- `cash_register_sessions` — number `SES-{BRANCH}-000001`, register, branch, status `open|closed`, currency, opening_float, opened_by/at; on close expected_cash, counted_cash, variance, closing_notes, closed_by/at. Partial unique indexes: one open session per register and per user. Immutable once closed (model guard).
- `payments` — **the payments ledger**: branch, register session (nullable), direction `in|out`, method (`cash`, `card`, `mobile_banking`, `bank_transfer`, `cheque`), currency, amount (> 0), source_type (`sale`, `sale_cancellation`, `sale_return`, `customer_payment`, `customer_payment_void` (CT2), `expense`, `income`, `expense_void`, `income_void`, `cash_in`, `cash_out`) + source_id/number, customer, reference, description, created_by, created_at. Append-only (trigger `prevent_payments_mutation()`). Cash movements of a drawer are ledger rows with `source_type` `cash_in`/`cash_out` — no separate table.

Sales module additions:
- `return_reasons` — name (unique per organization), `restock_by_default`, active.
- `sale_returns` — number `RET-{BRANCH}-000001`, sale, branch, store, customer, status `pending|completed|rejected`, reason, notes, subtotal/tax_total/total, credited_total (applied to what the customer owed), refunded_total, requested_by/at, decided_by/at, rejection_reason. Only the decision of a pending return can change it.
- `sale_return_lines` — sale line, variant, quantity, restock flag, net/tax/line totals, unit_cost/cost_total, serials (JSON). Append-only.
- `sale_return_line_stock` — which sale-line allocation (and batch) restocked goods went back to, quantity, unit cost. Append-only.
- `sale_return_refunds` — method (incl. `loyalty_points`), amount, reference. Append-only. (The planned separate `refunds` table became this.)
- `customer_payments` — number `RCP-000001`, customer, branch, amount, method, reference, notes. Append-only, except one void (CT2).
- `sale_payments.method` now also allows `loyalty_points`.

Expenses module:
- `expense_categories` — type `expense|income`, name (unique per organization and type), active.
- `expenses` — type, number `EXP-000001` / `INC-000001`, branch, category, amount, method, reference, party, occurred_on, notes, void fields (SC3: `on_account`). Expenses and other income share one table (the planned `incomes` table became `type = income`).

Loyalty module:
- `loyalty_settings` — one row per organization: is_enabled, spend_amount, points_per_spend, point_value, min_redeem_points; LOY2: `expiry_months` (null = never, CHECK 1..120), `birthday_points`.
- `loyalty_tiers` (LOY2) — organization, name, min_points (lifetime earned threshold), bonus_percent (CHECK 0..500); unique (organization, name) and (organization, min_points).
- `loyalty_accounts` — balance (may go negative), lifetime_earned, lifetime_redeemed per customer; locked `FOR UPDATE` for every change.
- `loyalty_transactions` — **points ledger**: type (`earn`, `redeem`, `earn_reversal`, `redeem_reversal`, `refund`, `adjustment`, LOY2 `expiry`, `birthday`), signed points, balance_after, money value, sale, LOY2 `order_id` (web order, indexed with type: one earn per order), source document. Append-only (trigger `prevent_loyalty_mutation()`).

Layaways module (LAY1):
- `layaway_settings` — one row per organization: is_enabled, min_deposit_percent, max_days, forfeit_percent, reminder_days (CHECKed ranges).
- `layaways` — organization, branch, store, `number` (`LAY-{branch}-000001`, unique per organization), status (`open` / `completed` / `cancelled`), customer (required), currency, tax_mode, subtotal, item / invoice discount totals, tax_total, total, deposit_total, refund_total, forfeit_total, due_date, notes, created_by, completed_sale_id (FK sales), completed_at, cancelled_at / by / reason.
- `layaway_lines` — the priced cart lines frozen at opening: variant, names, sku, unit, quantity, unit_price, price_source, line_subtotal, discount_amount, tax_rate / amount, line_total, track_stock, unit_cost and the batch `stock_allocations` (jsonb) the set-aside took, so release and the pickup sale carry the same cost.
- `layaway_payments` — kind (`deposit` / `refund` / `forfeit`), method, wallet, amount, reference, created_by / at; **append-only** (trigger `layaway_payments_append_only`). Deposits and refunds are also payment-ledger entries (sources `layaway_deposit` / `layaway_refund`).

Deviations from the original sketch, by design: no `payment_methods` table (methods are a fixed list; organization-defined methods are added when a concrete need appears); no `cash_movements` table (they are ledger rows).

### E-commerce E4 — Storefront and media (implemented)
Full e-commerce schema plan: `docs/ecommerce/DATABASE_CHANGE_PLAN.md`.

Media module:
- `media` — disk, path, original_name, mime_type, size, width, height, alt, renditions jsonb (`{"320": path, …}`), checksum (sha-256; unique per organization, so identical uploads are stored once), created_by/updated_by. MF1: folder_id → media_folders (nullable, `SET NULL` on folder delete); index `(organization_id, folder_id, created_at)`.
- `media_folders` (MF1) — organization (`RESTRICT`), name varchar(60), created_by/updated_by, timestamps. Unique index `media_folders_organization_name_unique` on `(organization_id, lower(name))`. One level; admin-only.

Storefront module:
- `storefront_settings` — one row per organization (unique): is_enabled, site_name, meta_description.
- `storefront_domains` — host (lower-case, **globally** unique: a host serves one organization), is_primary.
- `theme_settings` — one row per organization: settings jsonb (normalized by `ThemeSchema`), custom_css.
- `menus` — name, location (`main|mobile|footer_1|footer_2|footer_3`, unique per organization), is_active.
- `menu_items` — menu (cascade), parent (self-reference, cascade), type (`custom` in E4), label, url, open_in_new_tab, is_visible, is_mega, mega_columns, image_media_id → media (`RESTRICT`), sort_order. Replaced as a whole tree on save.

No existing table changed in E4 (the idempotency scope change of ADR-014 lands with checkout in E8).

### E-commerce E5 — Content and homepage (implemented)

Storefront module:
- `banners` — placement (`hero_slider|home_promo`, CHECK), name (admin label), kicker, title, subtitle, link_url, button_label, secondary_link_url, secondary_button_label, desktop_media_id → media (`RESTRICT`, required), mobile_media_id → media (`RESTRICT`), text_color char(7), text_position (`left|center|right`), starts_at/ends_at (CHECK end > start), is_active, sort_order. Index `(organization_id, placement, is_active, sort_order)`.
- `homepage_sections` — type (validated by `Domain\SectionType`), title, subtitle, config jsonb (normalized per type; media ids for testimonial photos and the newsletter picture are protected by a tagged `MediaReferences` checker), is_enabled, starts_at/ends_at (CHECK), sort_order. SGP1: `placement` says which page it stands on.
- `homepage_section_items` — section (cascade), item_type (`banner` now; products/categories/brands later), item_id, sort_order; unique `(section_id, item_type, item_id)`. Banner deletion is refused while an item points at it.
- `menu_items` (changed, additive): `target_id uuid NULL` and type `page`; CHECK `(type = 'custom' AND url IS NOT NULL) OR (type <> 'custom' AND target_id IS NOT NULL)`; index `(organization_id, type, target_id)`.

Cms module:
- `cms_pages` — slug (unique per organization, case-insensitive, among non-deleted rows), title, body_html (sanitized), template (`default|faq|contact`), status (`draft|published`), published_at, seo_title, seo_description, soft delete.
- `faq_items` — group, question, answer_html (sanitized), is_active, sort_order.
- `contact_messages` — name, email, phone, subject, message, ip, handled_at, handled_by → users. Never edited.
- `newsletter_subscribers` — email (unique per organization, case-insensitive), status (`pending|subscribed|unsubscribed`), confirm_token_hash and unsubscribe_token_hash (sha-256, unique), confirmation_sent_at, confirmed_at, unsubscribed_at, ip.

All timestamps with an offset are converted to the application timezone before they are stored (`Shared\Application\Support\Instants`).

### E-commerce E6 — Online catalog (implemented)

OnlineCatalog module (1:1 web tables beside the POS catalog; slugs are lower-case `a-z0-9-`, ≤ 120, **unique per organization regardless of case** through expression indexes `(organization_id, lower(slug))` on PostgreSQL and SQLite):
- `product_listings` — product_id → products (**unique**, `RESTRICT`), slug, is_published (default false), published_at / unpublished_at (optional window; CHECK end > start on PostgreSQL), is_featured, is_new_until date, short_description varchar(500), description_html (sanitized), specifications jsonb (`[{label, value}]`, default `[]`), seo_title varchar(70), seo_description varchar(160), sort_weight int, created_by/updated_by. Index `(organization_id, is_published)`. A product without a row is not online; since WEB1 every new product gets a published row on create, and migration `2027_01_22_100000` backfilled the rest.
- `variant_listings` — variant_id → product_variants (**unique**, cascade), compare_at_price NUMERIC(18,2) NULL (CHECK > 0 on PostgreSQL; "above the selling price" is checked on save), image_id → product_images (`SET NULL` on delete). Rows exist only for variants with web data.
- `category_listings` — category_id → categories (**unique**, cascade), slug, is_visible (default true), image_media_id / banner_media_id → media (`RESTRICT`), description_html, seo_title, seo_description, author columns. Since WEB1 every new category gets a visible row on create (backfilled by `2027_01_22_100000`).
- `brand_listings` — brand_id → brands (**unique**, cascade), slug, is_visible (default true), logo_media_id → media (`RESTRICT`), description varchar(1000), seo_title, seo_description, author columns. Since WEB1 every new brand gets a visible row on create (backfilled by `2027_01_22_100100`).
- `related_products` — organization_id, product_id → products (cascade), related_product_id → products (cascade), kind (`related|frequently_bought`, CHECK on PostgreSQL), sort_order smallint; primary key `(product_id, related_product_id, kind)`; CHECK not self on PostgreSQL; index `(organization_id, product_id, kind)`. No surrogate id.
- `product_stats` — product_id → products (**primary key**, cascade), organization_id, units_sold_30d / units_sold_total NUMERIC(18,3), refreshed_at; index `(organization_id, units_sold_30d)`. A projection, not a ledger: each refresh replaces the organization's rows (net units of completed sales minus completed returns, and since SGP1 of web orders that stand as sales minus returned goods, without orders whose parcel the courier returned; never below zero). No rating columns yet (E10).
- `products` (index only, PostgreSQL): extension `pg_trgm` and `products_name_trgm_index` — GIN `(lower(name) gin_trgm_ops)` for substring search.

Catalog module:
- `attributes` — name varchar(60) and slug varchar(80), each unique per organization case-insensitively; display (`text|swatch|button`, default `button`, CHECK on PostgreSQL), is_filterable (default true), sort_order, author columns.
- `attribute_values` — attribute_id → attributes (cascade), value varchar(60) (unique per attribute, case-insensitive), swatch_hex char(7) NULL (`#rrggbb`, CHECK on PostgreSQL), sort_order; index `(attribute_id, sort_order)`. Products keep `products.options` / `product_variants.option_values` as the source of truth; no foreign key from products, so deleting an attribute never touches a product.

Storefront module:
- `storefront_settings` (changed, additive): `fulfilment_store_id` → stores NULL (`RESTRICT`) — the stock location for online availability.
- `homepage_section_items.item_type` now also `product|category|brand` (hand-picked records of catalog sections; no foreign key — records that disappear drop out when the section is read). `menu_items.type` also `category|brand`.

### E-commerce E7 — Customer accounts, cart and wishlist (implemented)

Geography module (**global** reference data — no `organization_id`, shared by every organization):
- `geo_divisions` — id smallint (fixed 1–8, primary key), code varchar(8) unique (BBS geocode), name_en varchar(60), name_bn varchar(60).
- `geo_districts` — id smallint (fixed 1–64, primary key), division_id → geo_divisions (`RESTRICT`, indexed), code varchar(8) unique (division code + district geocode), name_en, name_bn.
- `geo_thanas` (TH1) — id bigint, district_id → geo_districts (`RESTRICT`), name_en varchar(60), name_bn varchar(60); unique `(district_id, name_en)`. Seeded by its migration with 560 rows: the 495 upazilas of the BBS list (via nuhil/bangladesh-geocode, MIT) plus the Dhaka and Chattogram city thanas. Reference data only: orders and addresses keep the thana as text in `area`.
- Both are filled by the migration from `Geography/Infrastructure/Data/bangladesh.php` (8 divisions, 64 districts; 2018 government English spellings, official Bangla names). Fixed ids keep addresses meaningful when the data is reloaded. No upazila/thana table yet.

CustomerAccounts module:
- `customer_accounts` — customer_id → customers (**unique**, cascade), email varchar(254) (unique per organization regardless of case: expression index `(organization_id, lower(email))` on PostgreSQL and SQLite), phone varchar(11) NULL (`01XXXXXXXXX`), password (hashed), status (`active|disabled`, default `active`, CHECK on PostgreSQL), email_verified_at, email_verification_token_hash varchar(64) NULL unique (sha-256), email_verification_sent_at (the link is valid 24 hours from it), last_login_at, remember_token, timestamps. No soft delete: the row follows its customer.
- `customer_password_reset_tokens` — organization_id → organizations (cascade), email, token_hash (sha-256), created_at; primary key `(organization_id, email)` — one live token per e-mail and store, valid 60 minutes. No surrogate id.

Customers module:
- `customer_addresses` — customer_id → customers (cascade), label varchar(40) NULL, recipient_name varchar(120), phone varchar(11) (`01XXXXXXXXX`), division_id → geo_divisions and district_id → geo_districts (`RESTRICT`; "district in division" is checked on save), area varchar(100) (thana/area as typed), address_line varchar(255), postcode varchar(4) NULL, is_default_shipping, is_default_billing, timestamps, soft delete. Index `(organization_id, customer_id)`. The limit of 10 and the single default are enforced in `CustomerAddressBook` under a lock on the customer row (no partial unique index on the flags).

Cart module (no price columns anywhere — every read reprices, ADR-005):
- `carts` — organization_id, customer_id → customers NULL (cascade; **one cart per customer**: partial unique index `carts_customer_unique (customer_id) WHERE customer_id IS NOT NULL`), token_hash varchar(64) NULL unique (sha-256 of the guest cookie token), expires_at (guest carts: 30 days after the last change; customer carts: NULL), timestamps. Index `(organization_id, expires_at)` for `cart:prune`.
- `cart_items` — cart_id → carts (cascade), variant_id → product_variants (cascade), quantity NUMERIC(18,3) (CHECK > 0 on PostgreSQL), timestamps; unique `(cart_id, variant_id)`. No organization_id (reached through the cart).
- `wishlists` — organization_id, customer_id → customers (**unique**, cascade), timestamps.
- `wishlist_items` — wishlist_id → wishlists (cascade), product_id → products (cascade), variant_id → product_variants NULL (cascade), created_at. One entry per product and variant through two partial unique indexes (a plain unique index would let NULL variants repeat): `(wishlist_id, product_id) WHERE variant_id IS NULL` and `(wishlist_id, product_id, variant_id) WHERE variant_id IS NOT NULL`.

No existing table changed in E7. Deferred to E8 with checkout: `carts.coupon_code` / `converted_order_id` and the idempotency scope change (ADR-014).

### E-commerce E8a — Shipping, checkout and orders (implemented)

Shipping module:
- `shipping_zones` — name varchar(60), is_active, sort_order, author columns, timestamps. Index `(organization_id, sort_order)`.
- `shipping_zone_districts` — organization_id, zone_id → shipping_zones (cascade), district_id → geo_districts (`RESTRICT`). **Unique `(organization_id, district_id)`**: one zone per district per organization (the save action reports `DISTRICT_IN_OTHER_ZONE` first; the index catches concurrent saves).
- `shipping_methods` — zone_id → shipping_zones (cascade), name varchar(60), description varchar(160) NULL, fee NUMERIC(18,2), free_over NUMERIC(18,2) NULL (free when the goods total after tax reaches it), cod_allowed (default true), cod_fee NUMERIC(18,2) (default 0), eta_min_days / eta_max_days smallint, is_active, sort_order, author columns, timestamps. Index `(zone_id, sort_order)`. PostgreSQL CHECKs: amounts ≥ 0; `eta_min_days <= eta_max_days AND eta_max_days <= 30`.

OnlinePayments module:
- `payment_gateways` — code varchar(30) (`cod` \| `bank_transfer` in E8a), is_enabled, display_name varchar(60), instructions text NULL (shown after placement — bank details), settings json NULL (`bank_transfer`: `{hold_hours}` 1–168; `cod`: `{max_order_total}` amount or null), sort_order, author columns, timestamps. Unique `(organization_id, code)`. Rows are created with defaults on first use (COD on, bank transfer off). `mode` and encrypted credentials arrive with the online gateways (E8c).

Orders module (ADR-003; snapshots and append-only detail like `sales`):
- `orders` — number varchar(40) (`WEB-000001`, unique `(organization_id, number)`), customer_id → customers NULL (`RESTRICT`; **NULL for guests** — no customer record is created), customer_account_id → customer_accounts NULL (set null), branch_id / store_id (the fulfilment store the stock left from, `RESTRICT`), status varchar(20) (`pending_payment|confirmed|processing|shipped|delivered|cancelled|failed`), payment_status varchar(20) (`unpaid|paid`), payment_method varchar(30) (`cod|bank_transfer`), shipping_method_id → shipping_methods NULL (set null) + shipping_method_name varchar(60) and eta_min_days / eta_max_days (snapshot), currency char(3), tax_mode varchar(10), subtotal, tax_total, shipping_total, cod_fee, total, paid_total (default 0), cost_total (NUMERIC(18,2)), contact_name / contact_email / contact_phone, notes varchar(500) NULL, access_token_hash char(64) NULL (sha-256 of the guest token), courier_name / tracking_number varchar(100) NULL, placed_at, expires_at NULL (bank transfer while pending), confirmed_at, shipped_at, delivered_at, cancelled_at, cancelled_by → users NULL, cancel_reason varchar(200) NULL, ip varchar(45), user_agent varchar(255), timestamps. Indexes `(organization_id, status, placed_at)`, `(organization_id, customer_id, placed_at)`, `(status, expires_at)` (expiry job). PostgreSQL CHECK: all amounts ≥ 0.
- `order_lines` — order_id (`RESTRICT`), position, product_id, variant_id, snapshots product_name, variant_name, product_slug varchar(160) NULL (for the product link), sku, option_values json NULL, image_url, quantity NUMERIC(18,3) (CHECK > 0 on PostgreSQL), unit_price, compare_at_price NULL, line_subtotal (quantity × unit price, what the storefront shows as the line total), net_amount, tax_rate NUMERIC(9,4), tax_amount, line_total (net + tax), unit_cost NUMERIC(18,4), cost_total, created_at. Indexes `(order_id, position)`, `(organization_id, variant_id)`.
- `order_line_stock` — order_line_id, batch_id → batches NULL, quantity NUMERIC(18,3), unit_cost NUMERIC(18,4), movement_id NULL: the exact allocations used to restock on cancellation (mirrors `sale_line_stock`).
- `order_addresses` — order_id, kind (`shipping`; billing = shipping in E8a; unique `(order_id, kind)`), recipient_name, phone, email NULL, division_id + division_name, district_id + district_name, area NULL, address_line, postcode NULL, created_at. Ids and names are copies (no FKs), so the address reads the same forever.
- `order_status_history` — order_id, from_status NULL, to_status, note varchar(255) NULL, actor_user_id → users NULL (NULL = the shopper at placement or the system at expiry), created_at. Index `(order_id, created_at)`.
- PostgreSQL triggers (`prevent_order_detail_mutation`) reject `UPDATE`/`DELETE` on `order_lines`, `order_line_stock` and `order_status_history`. `orders` itself is updated by the workflow (status, payment, timestamps) under a row lock.
- WD1 (`2027_02_01_100000_allow_deleting_any_web_order`): the permanent delete of a web order sets `SET LOCAL pos.order_purge = 'on'` inside its transaction. Only then do the append-only trigger functions let rows go: `prevent_order_detail_mutation` allows `DELETE` and `UPDATE` (the purge only unlinks `cod_remittance_lines.order_id`), `guard_order_return_line` allows `DELETE`, and `prevent_loyalty_mutation` / `prevent_promotion_redemption_mutation` allow one `UPDATE`: `order_id` → `NULL` with every other column unchanged. Payments, refunds and stock movements stay append-only. The same migration adds `cod_remittance_lines.order_number` (backfilled, then `NOT NULL`) and makes `cod_remittance_lines.order_id` and `reviews.order_line_id` nullable; `down()` restores the previous trigger functions and leaves the columns (rows with `NULL` may exist by then).

Changes to existing tables:
- `idempotency_keys` (ADR-014; migration `database/migrations/2026_10_31_190000_scope_idempotency_keys.php`): new `scope varchar(80)` NOT NULL (`user:{id}` \| `customer:{account id}` \| `cart:{cart token hash}`; existing rows backfilled `user:{user_id}`), `user_id` nullable (set only for staff), unique `(scope, key)` replaces `(user_id, key)`.
- `carts.converted_order_id` → orders NULL (set null): a converted cart keeps its row and loses its lines. The one-cart-per-customer index becomes `carts_customer_unique (customer_id) WHERE customer_id IS NOT NULL AND converted_order_id IS NULL`.
- `storefront_settings.guest_checkout_enabled` boolean, default true.
- No schema change for the new values `stock_movements.type` `online_order` / `online_order_cancel`, `payments.source_type` `online_order` (`online_order_refund` reserved for E10) and `payments.method` `cash_on_delivery` (`online_gateway` reserved for E8c): those columns are plain strings checked by PHP enums.
- Not built in E8a: `payment_intents`, `payment_transactions`, `webhook_receipts` (E8c); couriers and shipments (built in E10a, below). `carts.coupon_code` and the promotions tables came with E8b.

### E-commerce E8b — Promotions, coupons and order discounts (implemented)

Promotions module (web channel only):
- `promotions` — name varchar(80), description varchar(200) NULL (shown to shoppers), type varchar(20) (`percent|fixed|free_shipping`), value NUMERIC(18,2) (default 0; `0.00` for free shipping), scope varchar(20) (`order|products|categories|brands`), min_subtotal / max_discount NUMERIC(18,2) NULL, trigger varchar(20) (`automatic|coupon`), starts_at / ends_at timestamptz NULL, show_countdown (default false), is_active (default true), usage_limit / usage_limit_per_customer integer NULL, author columns, timestamps. Indexes `(organization_id, trigger, is_active)`, `(organization_id, created_at)`. PostgreSQL CHECK `promotions_rules_check`: the three enums; percent `0 < value ≤ 100`; fixed `value > 0`; free shipping only with scope `order`; `show_countdown` needs `ends_at`, trigger `automatic` and a non-order scope; `ends_at > starts_at` when both are set; `min_subtotal ≥ 0`; `max_discount > 0`; limits ≥ 1.
- `promotion_targets` — organization_id, promotion_id → promotions (cascade), target_type varchar(10) (`product|category|brand`, CHECK on PostgreSQL), target_id uuid (no FK: products, categories or brands; existence is checked on save, deleted targets simply stop matching). Primary key `(promotion_id, target_type, target_id)`; index `(organization_id, target_type, target_id)`. Categories match their sub-categories at pricing time (not stored).
- `coupons` — promotion_id → promotions (cascade), code varchar(40), usage_limit integer NULL, used_count integer (default 0; projection of the redemptions with this code, incremented at placement under the row lock), is_active, author columns, timestamps. **Unique `(organization_id, lower(code))`** (expression index `coupons_code_unique`); index `(promotion_id, code)`. PostgreSQL CHECK: `code ~ '^[A-Z0-9-]{3,40}$'` (stored upper-case), `used_count ≥ 0`, `usage_limit ≥ 1`.
- `promotion_redemptions` — promotion_id → promotions (`RESTRICT`), coupon_id → coupons NULL (`RESTRICT`), order_id → orders (`RESTRICT`), order_number varchar(40), customer_id → customers NULL (set null), customer_account_id → customer_accounts NULL (set null), email varchar(255) (lower-case contact e-mail — per-customer limits of guests are counted by it), kind varchar(10) (`product|order|shipping`), amount NUMERIC(18,2), created_at. Indexes `(promotion_id, customer_id)`, `(promotion_id, email)`, `order_id`. PostgreSQL CHECK `amount ≥ 0` and kind; trigger `promotion_redemptions_append_only` (`prevent_promotion_redemption_mutation`) rejects `UPDATE`/`DELETE`. One row per promotion used by a placed order; cancelling the order does not remove it (E8b). The `RESTRICT` keys keep used promotions and codes from being deleted (the actions answer `IN_USE` first).

Orders module:
- `orders` gains discount_total NUMERIC(18,2) (default 0; goods discounts), shipping_discount NUMERIC(18,2) (default 0; the delivery fee waived by free delivery — `shipping_total` is what was charged) and coupon_code varchar(40) NULL (set only when the coupon was redeemed). PostgreSQL CHECK `orders_discounts_check`: both ≥ 0.
- `order_lines` gains discount_amount NUMERIC(18,2) (default 0): the line's product discount plus its share of the order discount, as `SaleCalculator` allocates it. PostgreSQL CHECK `0 ≤ discount_amount ≤ line_subtotal`.
- `order_promotions` — organization_id, order_id → orders (`RESTRICT`), promotion_id → promotions NULL (set null), name varchar(80) (snapshot), kind varchar(10) (`product|order|shipping`), amount NUMERIC(18,2), created_at. Index `order_id`. PostgreSQL CHECK amount ≥ 0 and kind; trigger `order_promotions_append_only` (the existing `prevent_order_detail_mutation`).

Cart module:
- `carts.coupon_code` varchar(40) NULL — one coupon per cart, normalized upper-case, re-checked on every pricing; an invalid code stays (ignored) until the shopper removes or replaces it.

Promotions keep no price or discount projection on products: card and product prices are computed per request from the live promotions (listing filters and sorting use the base price; E12 may index promotional prices).

### E-commerce E9 — Customer account area and reviews (implemented)

Reviews module:
- `reviews` — organization_id (`RESTRICT`), product_id → products (`RESTRICT`), customer_id → customers (`RESTRICT`), order_line_id → order_lines (`RESTRICT`; the delivered web order line that verifies the purchase — every review is a verified purchase), rating smallint, title varchar(120) NULL, body text (plain text, trimmed), status varchar(10) (`pending|approved|rejected`, default `pending`), rejection_reason varchar(200) NULL, moderated_by → users NULL (set null), moderated_at timestamptz NULL, timestamps. **Unique `(customer_id, product_id)`** (one review per customer and product; the action answers `REVIEW_EXISTS` first, the index catches parallel submits). Indexes `(organization_id, product_id, status, created_at)` (product page list and summary) and `(organization_id, status, created_at)` (moderation queue). PostgreSQL CHECK `reviews_rules_check`: `rating BETWEEN 1 AND 5`, the status enum, `char_length(body) BETWEEN 10 AND 2000`, title NULL or 1–120 characters, `rejection_reason` only when `rejected`, and `(status = 'pending') = (moderated_at IS NULL)` — an author's edit sets the review back to pending and clears the moderation columns.
- The rating summary (average with one decimal, count, distribution 1–5) is an aggregate query over approved rows per request; there is no rating projection on products in E9.

Orders module:
- `order_status_history.actor_type` varchar(10) NULL (`customer|staff|system`; PostgreSQL CHECK `order_status_history_actor_type_check`): `customer` for placement and a cancellation from the account area, `staff` for workflow steps (`actor_user_id` set), `system` for expiry. The table is append-only, so rows from before E9 stay NULL and the presenter derives the type (actor user → staff, first row → customer, otherwise system).
- No other order columns: a customer cancellation uses `cancelled_at` and `cancel_reason` (E8a) with `cancelled_by` NULL. The account order list uses the existing index `(organization_id, customer_id, placed_at)`; orders are the customer's by `orders.customer_id` only (guest orders keep it NULL and are not attached by e-mail).

### E-commerce E10a — Fulfilment: couriers, shipments and COD remittances (implemented)

Shipping module:
- `couriers` — organization_id (`RESTRICT`), name varchar(80), phone varchar(20) NULL, tracking_url_template varchar(500) NULL (absolute http(s) URL containing `{tracking}`, replaced by the url-encoded tracking number), is_active (default true), sort_order int (default 0), created_by / updated_by → users NULL (set null), timestamps. Unique expression index `couriers_name_unique (organization_id, lower(name))` (both drivers); index `(organization_id, sort_order)`. PostgreSQL CHECKs `couriers_tracking_template_check` (NULL or contains `{tracking}` and starts with `http://` / `https://`) and `couriers_name_check` (`length(trim(name)) > 0`). Shipments and remittances reference couriers with `RESTRICT`, so a used courier can only be deactivated (`IN_USE`).

Orders module (one migration, `2026_11_01_120200_create_shipments_and_cod_remittances_tables`):
- `shipments` — organization_id, order_id → orders (`RESTRICT`, **unique**: one shipment per order in E10a), courier_id → couriers NULL (`RESTRICT`), courier_name varchar(80) (snapshot), tracking_number varchar(60) NULL, status varchar(20) (`handed_over|in_transit|delivered|returned`), cod_amount NUMERIC(18,2) default 0 (what the courier collects: the order total of an unpaid COD order at hand-over, else 0), shipped_at timestamptz, delivered_at / returned_at timestamptz NULL, created_by → users NULL (set null), timestamps. Index `(organization_id, courier_id, status)`. PostgreSQL CHECK `shipments_rules_check`: the status enum, `cod_amount ≥ 0`, `delivered` ⇒ `delivered_at` set, `returned` ⇒ `returned_at` set. The row is updated as the parcel moves (status and times); its history is in `shipment_events`.
- `shipment_events` — organization_id, shipment_id → shipments (`RESTRICT`), status varchar(20), note varchar(200) NULL, occurred_at timestamptz (the courier's time; not before the hand-over), created_by → users NULL, created_at (when it was recorded). Index `(shipment_id, occurred_at)`. PostgreSQL CHECK `shipment_events_status_check`; trigger `shipment_events_append_only` (the E8a `prevent_order_detail_mutation()`).
- `cod_remittances` — organization_id, number varchar(40) (`REM-000001`, `document_sequences` key `cod_remittance`; unique `(organization_id, number)`), courier_id → couriers (`RESTRICT`), reference varchar(60) NULL (the courier's statement number), received_at **date**, method varchar(20) (`bank_transfer|cash|mobile_banking`), currency char(3), gross_amount / fee_amount / net_amount NUMERIC(18,2), expense_id → expenses NULL (`RESTRICT`; the "Courier fees" expense when the fee is above zero) and expense_number varchar(40) NULL (snapshot), note varchar(500) NULL, created_by → users NULL, created_at. Indexes `(organization_id, courier_id, received_at)`, `(organization_id, received_at)`. PostgreSQL CHECKs `cod_remittances_amounts_check` (`gross_amount > 0`, `0 ≤ fee_amount ≤ gross_amount`, `net_amount = gross_amount − fee_amount`) and `cod_remittances_method_check`; trigger `cod_remittances_append_only`.
- `cod_remittance_lines` — organization_id, remittance_id → cod_remittances (`RESTRICT`), order_id → orders (`RESTRICT`, nullable since WD1: `NULL` once the order was deleted for good), order_number VARCHAR(40) NOT NULL (WD1: copied from the order, so the line keeps it), amount NUMERIC(18,2) (the order total). **Unique `(organization_id, order_id)`**: an order is remitted once (the action checks `already_paid` first; the index catches a parallel remittance). Index `remittance_id`. PostgreSQL CHECK `cod_remittance_lines_amount_check` (`amount > 0`); trigger `cod_remittance_lines_append_only`.
- No change to `orders`: `courier_name`, `tracking_number`, `shipped_at`, `delivered_at` are still written on the order (lists, e-mails, storefront). Orders shipped before E10a have no `shipments` row. A remittance writes, per order, a `payments` row (`online_order`, in, `cash_on_delivery`, reference = REM number) and, for the fee, an `expenses` row with its `payments` row (`expense`, out, `cash_on_delivery`, no register session) — no new payment columns or values.

### SHIP1 — Courier API: Steadfast pickup requests and status sync (implemented)

Shipping module, `2027_01_23_100000_add_courier_api_to_couriers`:
- `couriers` **adds** `provider` varchar(20) NULL (PostgreSQL CHECK `couriers_provider_check`: NULL or `steadfast`), `api_key`, `secret_key`, `webhook_token` text NULL — encrypted by the model (`encrypted` cast, `APP_KEY`) and hidden from serialization. A courier with `provider` and both keys can take pickup requests.

Orders module, `2027_01_23_100100_add_courier_booking_to_shipments`:
- `shipments` **adds** `consignment_id` varchar(40) NULL (the courier's id, set once at booking), `courier_status` varchar(40) NULL (the courier's raw last status) and `courier_synced_at` timestamptz NULL. Partial unique index `shipments_courier_consignment_unique (courier_id, consignment_id) WHERE consignment_id IS NOT NULL` (webhook lookup; one shipment per consignment) and partial index `shipments_courier_sync_index (courier_synced_at) WHERE consignment_id IS NOT NULL AND status IN ('handed_over','in_transit')` for the scheduled check. `courier_status` and `courier_synced_at` join the shipment's mutable columns.
- Concurrency: the courier is called outside any transaction or row lock; a 60-second cache lock per order (`courier-booking:{id}`) stops two staff members booking the same order, and `ship()` re-checks the status under the order's row lock. Steadfast's `invoice` (= order number) is unique per merchant on its side.
- Rollback: both migrations only add nullable columns, a CHECK and indexes; `down()` drops them (keys and consignment ids are lost).

### SHIP2 — Courier API: Pathao (implemented)

Shipping module, `2027_01_24_100000_add_pathao_to_couriers`:
- `couriers` **adds** `api_options` jsonb NULL — the provider's non-secret settings; Pathao: `{store_id: int, sandbox: bool}`, NULL for Steadfast and couriers shipped by hand. The client id / secret use `api_key` / `secret_key` (encrypted, hidden).
- PostgreSQL CHECK `couriers_provider_check` is dropped and re-added as `provider IS NULL OR provider IN ('steadfast', 'pathao')`.
- Pathao's access token is not stored in the database: it is cached (`pathao-token:<sha256 of host, client id and secret>`) until shortly before it expires.
- Rollback: `down()` unlinks Pathao couriers (provider, keys and webhook token set NULL, so the narrower CHECK can return), restores the CHECK and drops `api_options`. Shipments and their consignment ids are kept.

### E-commerce E10b — Online returns and refunds (implemented)

Storefront module (`2026_11_01_130000_add_return_window_to_storefront_settings`):
- `storefront_settings.return_window_days` unsigned smallint, default 7 (days after `orders.delivered_at` a customer may ask for a return; 0 = no online returns). PostgreSQL CHECK `storefront_settings_return_window_check` (`BETWEEN 0 AND 60`).

Orders module (`2026_11_01_130100_create_order_returns_tables`):
- `orders.refunded_total` NUMERIC(18,2) default 0 — the sum of booked return refunds; workflow-mutable like `paid_total`. PostgreSQL CHECK `orders_refunded_total_check` (`0 ≤ refunded_total ≤ paid_total`). `orders.payment_status` gains the values `partially_refunded` and `refunded` (varchar, no CHECK list).
- `order_returns` — organization_id, order_id → orders (`RESTRICT`), number varchar(40) (`RTN-WEB-000001`, `document_sequences` key `order_return`; unique `(organization_id, number)`), status varchar(20) (`requested|approved|received|refunded|rejected|cancelled`), reason_code varchar(20) (`damaged|wrong_item|not_as_described|changed_mind|other`), customer_note / staff_note varchar(500) NULL, rejection_reason varchar(200) NULL, requested_by varchar(10) (`customer|staff`), override_window boolean (staff accepted it after the window, with a note), currency char(3), items_amount / shipping_refund / refund_amount NUMERIC(18,2), refund_method varchar(20) NULL (`cash|bank_transfer|mobile_banking`), refund_reference varchar(80) NULL, requested_by_user_id, approved_at/approved_by, rejected_at/rejected_by, received_at/received_by, refunded_at/refunded_by (users, set null), cancelled_at, timestamps. Indexes `(organization_id, status, created_at)`, `order_id`. PostgreSQL CHECK `order_returns_rules_check`: the enums, `items_amount ≥ 0`, `shipping_refund ≥ 0`, `refund_amount = items_amount + shipping_refund`, `refunded` ⇒ method and `refunded_at`, `rejected` ⇒ reason and `rejected_at`, `cancelled` ⇒ `cancelled_at`, `approved|received|refunded` ⇒ `approved_at`, `received|refunded` ⇒ `received_at`. The row changes as the return moves; its history is in `order_return_history`. There is no `order_refunds` table: the refund's method, reference, time and actor are on the return and the money is a `payments` row (source `online_order_refund`, direction out, reference id = the return).
- `order_return_lines` — organization_id, return_id → order_returns (`RESTRICT`), order_line_id → order_lines (`RESTRICT`; unique `(return_id, order_line_id)`, index `order_line_id`), requested_quantity NUMERIC(18,3) (as asked; never changes), quantity NUMERIC(18,3) (approved; staff may lower it, 0 = not returned), amount / tax_amount / cost_total NUMERIC(18,2) (the proportional share of the order line, remainder rule), restock boolean NULL (decided at receipt; NULL before), restocked_quantity NUMERIC(18,3) default 0, created_at. PostgreSQL CHECK `order_return_lines_rules_check` (`requested_quantity > 0`, `0 ≤ quantity ≤ requested_quantity`, amounts ≥ 0, `0 ≤ restocked_quantity ≤ quantity`); trigger `order_return_lines_guard` (function `guard_order_return_line()`): no deletes, and `return_id`, `order_line_id`, `organization_id`, `requested_quantity` never change.
- `order_return_line_stock` — organization_id, return_line_id → order_return_lines, order_line_stock_id → order_line_stock, batch_id → batches NULL (all `RESTRICT`), quantity NUMERIC(18,3) (CHECK `> 0`), unit_cost NUMERIC(18,4), movement_id uuid NULL (the `online_return` stock movement). Indexes `return_line_id`, `order_line_stock_id`. Which allocation of the original sale each restocked unit went back to: a later return of the same line only uses what is still free per allocation, so no allocation is restocked twice. Trigger `order_return_line_stock_append_only`.
- `order_return_history` — organization_id, return_id → order_returns (`RESTRICT`), from_status varchar(20) NULL, to_status varchar(20), note varchar(255) NULL, actor_user_id → users NULL (set null), actor_type varchar(10) (`customer|staff`, PostgreSQL CHECK `order_return_history_actor_type_check`), created_at. Index `(return_id, created_at)`. Trigger `order_return_history_append_only`.
- `order_return_notes` (WR1: organization, return → order_returns `RESTRICT`, `body` varchar(1000) non-blank (CHECK `length(btrim(body)) > 0`), actor user nullable → SET NULL, created_at timestamptz; index `(order_return_id, created_at)`): staff-only notes on a return, never shown to the shopper; append-only (trigger `order_return_notes_append_only`, `prevent_order_detail_mutation`).
- New values, no new columns elsewhere: stock movement type `online_return` (inbound, reference type `online_return`, at the allocation's unit cost); payment source `online_order_refund` (bank transfer and mobile banking without a register session; cash with the refunding user's open session in the order's branch); document sequence `order_return`.
- Shipping and COD fees are not part of `items_amount`; `shipping_refund` (granted at approval) is limited to `orders.shipping_total` minus the shipping refunds of the order's other active returns.

### E-commerce E11 — Blog, popup banner, blog menu links (implemented)

Cms module (`2026_11_01_140000_create_blog_tables`):
- `blog_categories` — organization_id (`RESTRICT`), name varchar(80), slug varchar(100), description varchar(300) NULL, sort_order unsigned smallint default 0, created_by / updated_by → users NULL (set null), timestamptz, soft delete. Index `(organization_id, sort_order)`; unique `blog_categories_org_slug_unique (organization_id, lower(slug)) WHERE deleted_at IS NULL`. PostgreSQL CHECKs `blog_categories_slug_check` (`^[a-z0-9]+(-[a-z0-9]+)*$`), `blog_categories_name_check` (not blank).
- `blog_posts` — organization_id (`RESTRICT`), category_id → blog_categories NULL (**set null**; a soft-deleted category's posts are also set to null by `ManageBlogCategories`), slug varchar(100), title varchar(160), excerpt varchar(300) NULL, body_html text NULL (sanitized, ADR-009), cover_media_id → media NULL (**set null**; a post that is not deleted keeps its cover through the media reference check), author_user_id → users NULL (set null), status varchar(20) default `draft` (`draft|published`), published_at timestamptz NULL (a future time = scheduled), seo_title varchar(70) NULL, seo_description varchar(160) NULL, reading_minutes unsigned smallint default 1, created_by / updated_by → users NULL, timestamptz, soft delete. Indexes `(organization_id, status, published_at)`, `(organization_id, category_id)`; unique `blog_posts_org_slug_unique (organization_id, lower(slug)) WHERE deleted_at IS NULL`. PostgreSQL CHECKs `blog_posts_status_check`, `blog_posts_slug_check`, `blog_posts_reading_minutes_check` (`≥ 1`), `blog_posts_published_at_check` (`status = 'draft' OR published_at IS NOT NULL`).

Storefront module (`2026_11_01_140100_add_popup_banners_and_blog_menu_links`):
- `banners.popup_delay_seconds` unsigned smallint NULL and `banners.popup_frequency` varchar(20) NULL. PostgreSQL: `banners_placement_check` rebuilt with `popup` (`hero_slider|home_promo|popup`); new `banners_popup_settings_check` — a popup has `popup_delay_seconds BETWEEN 0 AND 60` and `popup_frequency IN ('once_per_session','once_per_day','once_per_week')`, every other placement has both null.
- `menu_items.type` gains `blog`, `blog_category`, `blog_post` (varchar; PHP `MenuItemType`). PostgreSQL `menu_items_target_check` rebuilt: `custom` needs `url`, `blog` has no `target_id`, every other type needs `target_id`. Blog targets are not foreign keys (as page, category and brand targets): deleting a linked category or post is refused (`IN_USE`, `BlogReferences` tag) and the bootstrap drops targets that are gone or not readable.
- `homepage_sections.type` gains `blog_posts` (varchar, no CHECK list; config `{category_id, limit, view_all_url}` in the `config` jsonb column).

No change to `orders`: cancelling a paid order sets `status = cancelled`, `payment_status = refunded`, `refunded_total = paid_total` and writes a `payments` row (source `online_order_refund`, direction out) — the E10b columns and values.

### E-commerce E12a — SEO and storefront performance (implemented)

Storefront module (`2026_11_01_150000_add_allow_indexing_to_storefront_settings`):
- `storefront_settings.allow_indexing` boolean NOT NULL default `true` (after `return_window_days`). `false` = robots `Disallow: /`, sitemaps 404, every shell page noindex. Additive, no backfill (existing stores stay indexable).

OnlineCatalog module (`2026_11_01_150100_add_storefront_performance_indexes`, from the E12a query review):

| Index | PostgreSQL | SQLite | Serves |
|-------|-----------|--------|--------|
| `product_listings_live_window_index` | `(organization_id, published_at, unpublished_at) WHERE is_published` | `(organization_id, is_published, published_at, unpublished_at)` | the live candidate set, sitemap products, `MIN(published_at) > now` (cache expiry) |
| `product_listings_unpublish_index` | `(organization_id, unpublished_at) WHERE is_published AND unpublished_at IS NOT NULL` | `(organization_id, unpublished_at)` | `MIN(unpublished_at) > now` (cache expiry) |
| `product_variants_live_product_index` | `(product_id, sort_order) WHERE deleted_at IS NULL AND is_active` | `(product_id, is_active, sort_order)` | "has an active variant" (`EXISTS`) and the variant load of the candidate set |

Created with `CREATE INDEX IF NOT EXISTS`; `StorefrontIndexesTest` (PostgreSQL only) asserts they exist. Reviewed and left as is: images `(product_id, sort_order)`, stock `(store_id, variant_id)`, reviews `(organization_id, product_id, status, created_at)`, promotions `(organization_id, trigger, is_active)`, blog `(organization_id, status, published_at)`, search on the `lower(name)` trigram index (SKU match is a scan; search results are not cached). Assumed scale: a few thousand products per organization. `StorefrontIndexesTest` passed on PostgreSQL 18 (2026-11-11). `EXPLAIN` on production-sized data (G1c): [PERFORMANCE.md](PERFORMANCE.md) — the live-window and variant indexes are used; the cost of large categories is the in-PHP filtering, not SQL.

No table for the server cache: entries and the per-organization content version live in the configured cache store (`cache` table with the `database` store).

### E-commerce E12b — Bangla storefront and content translations (implemented)

Content translations (ADR-011): a nullable `translations` **jsonb** column `{"bn": {field: value}}` next to the base (English) columns, added by `Shared\Infrastructure\Persistence\TranslationsColumn::add()`. On PostgreSQL each gets `{table}_translations_check`: `translations IS NULL OR jsonb_typeof(translations) = 'object'`. Shape, allowed fields and lengths are enforced by the application (`TranslationInput`); the stored document has sorted keys, no empty locales, and is `NULL` when nothing is translated. No index on it: public reads fetch the column with the row, and the storefront search's Bangla-name match is an unindexed `lower(translations->'bn'->>'name') LIKE …` (Laravel JSON path; `json_extract` on SQLite) beside the trigram-indexed base-name match.

| Migration (2026_11_05_…) | Module | Tables gaining `translations` | Translatable fields |
|--------------------------|--------|-------------------------------|---------------------|
| `100000_add_translations_to_listings` | OnlineCatalog | `product_listings`, `category_listings`, `brand_listings` | product: `name` (base = `products.name`), `short_description`, `description_html`, `seo_title`, `seo_description`; category: `name` (base = `categories.name`), `description_html`, SEO; brand: `name` (base = `brands.name`), `description`, SEO |
| `100100_add_translations_to_content` | Cms | `cms_pages`, `faq_items`, `blog_categories`, `blog_posts` | page `title`, `body_html`, SEO; FAQ `question`, `answer_html`; blog category `name`, `description`; post `title`, `excerpt`, `body_html`, SEO |
| `100200_add_languages_to_storefront` | Storefront | `menu_items`, `banners`, `homepage_sections` | `label`; `kicker`, `title`, `subtitle`, `button_label`, `secondary_button_label`; `title`, `subtitle` + config texts (`body_html` of `rich_text`, `text` / `button_label` of `newsletter`) as flat keys |
| `100300_add_translations_to_shipping_methods` | Shipping | `shipping_methods` | `name`, `description` |
| `100400_add_translations_to_payment_gateways` | OnlinePayments | `payment_gateways` | `display_name`, `instructions` |
| `100500_add_translations_to_promotions` | Promotions | `promotions` | `name`, `description` |

The announcement bar's translations live inside the theme document (`theme_settings.settings → announcement.translations`, `{"bn": {"text": …}}` or null; `ThemeSchema` default null) — no column.

Store languages (Storefront `100200`, after `allow_indexing`):
- `storefront_settings.bangla_enabled` boolean NOT NULL default `true`; `default_locale` varchar(2) NOT NULL default `'en'`; `bangla_digits` boolean NOT NULL default `false`. PostgreSQL `storefront_settings_default_locale_check`: `default_locale IN ('en','bn') AND (bangla_enabled OR default_locale = 'en')`. Existing stores become bilingual with English as default.

Language of orders and accounts:
- `orders.locale` varchar(2) NOT NULL default `'en'` (Orders `100600_add_locale_to_orders`; PostgreSQL `orders_locale_check`: `locale IN ('en','bn')`) — the checkout request's language; existing orders are `en`. Line, delivery, promotion and address snapshots stay English.
- `customer_accounts.preferred_locale` varchar(2) NULL (CustomerAccounts `100700_add_preferred_locale_to_customer_accounts`; `customer_accounts_preferred_locale_check`: NULL or `en|bn`) — the language of the last sign-up / sign-in.

All additive, no backfill. Geography already had `name_bn` (E7); no change. The CHECKs and the jsonb search expression ran with the full suite on PostgreSQL 18 (2026-11-11).

### Supply chain SC1 — Supplier catalog, reorder rules and replenishment (implemented)

Inventory module (`2026_11_06_100000_create_replenishment_tables`):
- `stock_reorder_rules` — organization_id, branch_id (the store's branch, for branch scoping), store_id, variant_id → product_variants (all `RESTRICT`), min_qty `NUMERIC(18,3)` (reorder point), max_qty `NUMERIC(18,3)` NULL (order-up-to level; NULL = cover `coverage_days` of sales), is_active boolean default true, created_by / updated_by → users NULL (set null), timestamptz. Unique `(store_id, variant_id)`; index `(organization_id, variant_id)`. PostgreSQL CHECKs `stock_reorder_rules_min_check` (`min_qty >= 0`) and `stock_reorder_rules_max_check` (`max_qty IS NULL OR max_qty >= min_qty`). Without an active rule a store falls back to `product_variants.reorder_level` as minimum and no maximum.
- `replenishment_settings` — one row per organization (`organization_id` unique, `RESTRICT`), source_store_id → stores NULL (`RESTRICT`; the central store that replenishes the others), coverage_days / velocity_days / safety_days unsigned smallint (defaults 14 / 30 / 3), created_by / updated_by, timestamptz. PostgreSQL CHECKs: coverage `BETWEEN 1 AND 180`, velocity `BETWEEN 7 AND 180`, safety `BETWEEN 0 AND 60`. No row = the defaults with no source store; the row is created on the first save.

Purchasing module (`2026_11_06_100100_create_supplier_catalog_tables`):
- `supplier_products` — organization_id, supplier_id, variant_id → product_variants (all `RESTRICT`), supplier_sku varchar(64) NULL, unit_cost `NUMERIC(18,4)` (per base unit, tax-exclusive, as on purchase orders), pack_size `NUMERIC(18,3)` default 1, min_order_qty `NUMERIC(18,3)` NULL, lead_time_days unsigned smallint default 7, is_preferred boolean default false, last_purchase_cost `NUMERIC(18,4)` NULL and last_purchased_at timestamptz NULL (written only by goods receipts, for existing rows of the receipt's supplier), is_active boolean default true, created_by / updated_by, timestamptz. Hard delete. Unique `(supplier_id, variant_id)`; index `(organization_id, variant_id)`; **partial unique `supplier_products_preferred_unique (organization_id, variant_id) WHERE is_preferred`** — at most one preferred supplier per variant (created on PostgreSQL and SQLite). PostgreSQL CHECKs: `unit_cost >= 0`, `pack_size >= 1`, `min_order_qty IS NULL OR min_order_qty > 0`, `lead_time_days BETWEEN 0 AND 365`, `last_purchase_cost IS NULL OR last_purchase_cost >= 0`, `supplier_products_preferred_active_check` (`NOT is_preferred OR is_active`).
- `reorder_notification_runs` — organization_id, store_id (`RESTRICT`), run_on date (the organization-local day), items and recipients unsigned int, created_at timestamptz. Unique `(store_id, run_on)` — the claim that makes the daily reorder alert at most once per store and day; index `(organization_id, run_on)`. PostgreSQL CHECK `items > 0`.

Unchanged: `purchase_orders` (reorder drafts are ordinary `draft` orders, notes "Created from reorder suggestions."), `stock_transfers` (replenishment transfers are ordinary `in_transit` transfers; lines of batch-tracked goods are split one per batch taken), `product_variants.reorder_level` (still drives the low-stock alert and is the rule fallback). Inputs are read, not stored: on hand from `stock_levels`, in transit from `in_transit` transfer lines into the store, open orders from `ordered|partially_received` order lines (`quantity − received_quantity`), net units sold from `stock_movements`. All additive. The CHECKs and the partial unique index ran with the full suite on PostgreSQL 18 (2026-11-11).

### Supply chain SC2 — Requisitions, approvals and supplier quotes (implemented)

Purchasing module (`2026_11_07_100000_create_procurement_tables`). Foreign keys to organizations, branches, stores, variants, suppliers and parent documents are `RESTRICT` unless noted; author / actor columns → users `SET NULL`; timestamps timestamptz. Money `NUMERIC(18,2)`, unit costs and prices `NUMERIC(18,4)`, quantities `NUMERIC(18,3)`.

- `purchase_approval_settings` — one row per organization (`organization_id` unique), auto_approve_limit `NUMERIC(18,2)` default 10000, manager_limit `NUMERIC(18,2)` default 100000, require_po_approval boolean default true, created_by / updated_by. No row = the defaults. CHECK `purchase_approval_settings_limits_check` (`auto_approve_limit >= 0 AND manager_limit >= 0 AND auto_approve_limit <= manager_limit`).
- `purchase_requisitions` — organization_id, number varchar(30) (`PR-000001`, `SequenceGenerator` key `purchase_requisition`; unique `(organization_id, number)`), branch_id, store_id, status varchar(20) default `draft`, requested_by → users (`RESTRICT`), needed_by date NULL, notes varchar(1000) NULL, currency char(3), estimated_subtotal / estimated_tax / estimated_total (recomputed on every save), approval_level varchar(10) NULL (set on submit), submitted_at, approved_by NULL / approved_at (approved_at set with approved_by NULL = approved by the system), rejected_by / rejected_at / rejection_reason varchar(500), cancelled_by / cancelled_at / cancellation_reason varchar(500), converted_at, created_by / updated_by. Indexes `(organization_id, branch_id, status)`, `(organization_id, requested_by)`. CHECKs: `purchase_requisitions_status_check` (`draft|submitted|approved|rejected|cancelled|converted`), `_approval_level_check` (NULL or `none|manager|high`), `_amounts_check` (estimates ≥ 0), `_approved_check` (`approved` / `converted` need approved_at and approval_level), `_rejected_check` (`rejected` needs a reason), `_self_approval_check` (`approved_by IS NULL OR approved_by <> requested_by`).
- `purchase_requisition_lines` — organization_id, purchase_requisition_id (`CASCADE`), variant_id, quantity, estimated_unit_cost `NUMERIC(18,4)` (tax-exclusive), tax_rate `NUMERIC(9,4)` default 0, line_total `NUMERIC(18,2)` (incl. tax), suggested_supplier_id → suppliers NULL, notes varchar(255) NULL, converted_quantity default 0 (turned into POs or handed to an RFQ), sort_order. Index `(purchase_requisition_id, sort_order)`. CHECKs `_quantity_check` (`quantity > 0 AND estimated_unit_cost >= 0 AND line_total >= 0`), `_converted_check` (`0 <= converted_quantity <= quantity`).
- `purchase_requisition_status_history`, `purchase_order_status_history`, `rfq_status_history` — organization_id, the document id, from_status varchar(20) NULL, to_status varchar(20), note varchar(500) NULL, actor_user_id NULL (NULL = the system: automatic approval, released quantities), created_at. Index `(document id, created_at)`. **Append-only.**
- `rfqs` — organization_id, number (`RFQ-000001`, key `rfq`; unique `(organization_id, number)`), branch_id, store_id, status varchar(20) default `draft`, requisition_id → purchase_requisitions NULL, title varchar(150), needed_by / reply_by date NULL, notes varchar(2000) NULL, sent_at, closed_at, awarded_at, cancelled_at, created_by / updated_by. Indexes `(organization_id, branch_id, status)`, `(organization_id, status, reply_by)` (reminder scan). CHECK `rfqs_status_check` (`draft|sent|closed|awarded|cancelled`).
- `rfq_lines` — organization_id, rfq_id (`CASCADE`), variant_id, quantity, requisition_line_id → purchase_requisition_lines NULL, notes varchar(255), sort_order. Unique `(rfq_id, variant_id)`. CHECK `quantity > 0`.
- `rfq_suppliers` — organization_id, rfq_id (`CASCADE`), supplier_id, invited_at, sent_at NULL (request issued), emailed_at NULL and email NULL (queued e-mail and its address; NULL = send manually). Unique `(rfq_id, supplier_id)`; index `(organization_id, supplier_id)`.
- `supplier_quotes` — organization_id, rfq_supplier_id (unique, `CASCADE`: one answer per invited supplier, replaced on re-entry), status varchar(20), received_at, valid_until date NULL, notes varchar(1000), created_by / updated_by. CHECK `status IN ('received','declined')`.
- `supplier_quote_lines` — organization_id, supplier_quote_id (`CASCADE`), rfq_line_id (`CASCADE`), unit_price `NUMERIC(18,4)` (per base unit, tax-exclusive), quantity_offered NULL, lead_time_days smallint NULL, notes varchar(255). Unique `(supplier_quote_id, rfq_line_id)`. CHECK `unit_price >= 0`, `quantity_offered` NULL or > 0, `lead_time_days` NULL or 0–365.
- `rfq_awards` — organization_id, rfq_id, rfq_line_id, supplier_id, purchase_order_id (all `RESTRICT`), quantity, unit_price, created_at. Unique `(rfq_line_id, supplier_id)` (split awards: several suppliers per line, each once); index `rfq_id`. CHECK `quantity > 0 AND unit_price >= 0`. **Append-only.**
- `rfq_reminder_runs` — organization_id, rfq_id, run_on date (organization-local day), missing smallint, created_at. Unique `(rfq_id, run_on)` — the claim that makes the quotes-overdue reminder at most once per RFQ and day.
- `purchase_order_lines` gains requisition_line_id → purchase_requisition_lines NULL (`RESTRICT`, indexed; migration `2026_11_07_100100`): the requisition line a converted or awarded order line came from, so cancelling the order gives the quantity back.
- `purchase_orders` gains requisition_id → purchase_requisitions NULL, rfq_id → rfqs NULL, approved_amount `NUMERIC(18,2)` NULL (pre-approved amount; the order needs no approval while its total ≤ approved_amount × 1.05), approval_level varchar(10) NULL (set when submitted for approval), submitted_by / submitted_at, approved_by / approved_at, rejected_by / rejected_at, rejection_reason varchar(500). Indexes `(organization_id, requisition_id)`, `(organization_id, rfq_id)`. PostgreSQL: `purchase_orders_status_check` rebuilt with `pending_approval`; new `_approval_level_check`, `_approved_amount_check` (NULL or ≥ 0), `_self_approval_check` (`approved_by IS NULL OR submitted_by IS NULL OR approved_by <> submitted_by`). SQLite keeps the enum's CHECK inside the column, so the migration widens `status` to varchar(20) there instead. `down()` turns `pending_approval` orders back into drafts before restoring the old CHECK.

**Append-only enforcement:** PostgreSQL function `prevent_procurement_history_mutation()` with `BEFORE UPDATE OR DELETE` triggers `purchase_requisition_status_history_append_only`, `purchase_order_status_history_append_only`, `rfq_status_history_append_only`, `rfq_awards_append_only`; the models also use the `AppendOnly` trait (Sales), which refuses Eloquent updates and deletes on every driver.

Existing rows are untouched: orders keep their status, have no history before SC2 and no approval data. The CHECKs and the triggers ran with the full suite on PostgreSQL 18 (2026-11-11).

### Supply chain SC3 — Landed cost (implemented)

Three migrations; money `NUMERIC(18,2)`, unit costs and averages `NUMERIC(18,4)`, quantities `NUMERIC(18,3)`; foreign keys `RESTRICT` unless noted, actor columns → users `SET NULL`, timestamps timestamptz.

Inventory (`2026_11_08_100000_add_value_to_stock_movements`):
- `stock_movements.value` `NUMERIC(18,2)` NULL — the value a value-only movement added to its level. New type `landed_cost`: quantity 0, `unit_cost` = the per-unit increase of the average, `balance_after` = the unchanged quantity. PostgreSQL CHECK `stock_movements_value_only_check`: `(type = 'landed_cost') = (value IS NOT NULL) AND (type <> 'landed_cost' OR (quantity = 0 AND value > 0))`. Existing rows keep `value` NULL (no backfill needed). The ledger stays append-only (existing trigger).

Expenses (`2026_11_08_100100_add_on_account_to_expenses`):
- `expenses.on_account` boolean default false — owed to a supplier (landed cost on stock already sold): no `payments` row, not voidable. Existing rows false.

Purchasing (`2026_11_08_100200_create_landed_cost_tables`):
- `goods_receipts` gains `charges_total`, `charges_tax_total`, `landed_total`, `payable_total` (all default 0). **Backfill:** `landed_total = subtotal`, `payable_total = total` for existing receipts (no charges). CHECK `goods_receipts_landed_check` (all ≥ 0).
- `goods_receipt_lines` gains `landed_cost` `NUMERIC(18,2)` default 0 and `landed_unit_cost` `NUMERIC(18,4)` default 0. **Backfill:** `landed_unit_cost = unit_cost`. CHECK `goods_receipt_lines_landed_check` (both ≥ 0). Landed cost from later vouchers is not written here (it lives in `landed_cost_allocations`).
- `goods_receipt_charges` — organization_id, goods_receipt_id, type varchar(20), description varchar(120) NULL, amount, tax_amount default 0, allocation varchar(10), charge_supplier_id → suppliers NULL (NULL = on the receipt's own invoice), sort_order, created_at. Indexes `goods_receipt_id`, `(organization_id, charge_supplier_id)`. CHECK `goods_receipt_charges_values_check` (type `freight|duty|insurance|handling|other`, allocation `value|quantity`, `amount > 0`, `tax_amount >= 0`). **Append-only.**
- `landed_cost_vouchers` — organization_id, number varchar(30) (`LCV-000001`, `SequenceGenerator` key `landed_cost_voucher`; unique `(organization_id, number)`), branch_id, status varchar(10) default `draft`, voucher_date date, charge_supplier_id → suppliers (NOT NULL), reference varchar(64) NULL, notes varchar(1000) NULL, currency char(3), charges_total / tax_total / total, on_hand_total and consumed_total NULL (set on posting), expense_id → expenses NULL and expense_number varchar(40) NULL, posted_by / posted_at, created_by / updated_by, timestamps. Indexes `(organization_id, status)`, `(organization_id, branch_id, voucher_date)`, `(organization_id, charge_supplier_id)`. CHECKs `landed_cost_vouchers_status_check` (`draft|posted`), `_totals_check` (`charges_total >= 0 AND tax_total >= 0 AND total = charges_total + tax_total`), `_posted_check` (posted ⇒ `posted_at` set, `on_hand_total >= 0`, `consumed_total >= 0`, `on_hand_total + consumed_total = charges_total`).
- `landed_cost_voucher_charges` — organization_id, landed_cost_voucher_id (`CASCADE`), type, description, amount, tax_amount, allocation, sort_order. CHECK `landed_cost_voucher_charges_values_check` (as receipt charges). Replaced on every draft save.
- `landed_cost_voucher_receipts` — organization_id, landed_cost_voucher_id (`CASCADE`), goods_receipt_id, sort_order. Unique `(landed_cost_voucher_id, goods_receipt_id)`; index `goods_receipt_id`.
- `landed_cost_allocations` — one row per receipt line when a voucher is posted: organization_id, landed_cost_voucher_id, goods_receipt_id, goods_receipt_line_id, variant_id → product_variants, store_id, batch_id NULL, received_quantity, on_hand_quantity, amount, on_hand_amount, consumed_amount, average_cost_before / average_cost_after NULL (the level's), stock_movement_id → stock_movements NULL, sort_order, created_at. Indexes `landed_cost_voucher_id`, `goods_receipt_line_id`. CHECK `landed_cost_allocations_values_check` (amounts ≥ 0, `on_hand_amount + consumed_amount = amount`, `0 <= on_hand_quantity <= received_quantity`). **Append-only.**

**Append-only enforcement:** PostgreSQL function `prevent_landed_cost_mutation()` with `BEFORE UPDATE OR DELETE` triggers `landed_cost_allocations_append_only` and `goods_receipt_charges_append_only`; both models use the `AppendOnly` trait on every driver. Vouchers have no void, so posted rows are final.

Supplier balance (computed on read) = opening balance + Σ receipts' `payable_total` + Σ receipt charges billed by the supplier (amount + tax) + Σ posted vouchers billed by it (`total`) − Σ returns − Σ payments. Supplier performance (SC3) is a read model over existing tables; it adds no table. All changes are additive. The CHECKs and the triggers ran with the full suite on PostgreSQL 18 (2026-11-11).

### Phase 7 — Reporting (as built)

There are **no new tables, views or materialized views**. The Reports module is read models only: each report is a query class that aggregates the source tables in SQL (`GROUP BY`), scoped by organization and the user's branches. The shared sales definition (`SalesFacts`) reads:
- `sales` / `sale_lines` and `sale_returns` / `sale_return_lines`;
- `orders` / `order_lines` and `order_returns` / `order_return_lines`.

The other reports read:
- `stock_levels`, `stock_movements`, `batches`, `stock_reorder_rules`;
- `goods_receipts` and their lines, charges and landed cost allocations; `landed_cost_vouchers`; `purchase_returns`; supplier payments;
- customer payments, `payments`, `expenses`.

COGS comes from the `cost_total` snapshots on sale and order lines (and their return lines), which the stock ledger fills at the time of the movement. Nothing is stored for reporting. The dashboard caches its answer for 60 s in the application cache, not in the database.

Indexes added (`Reports/Infrastructure/Database/Migrations/2026_11_09_100000_add_reporting_indexes`):
- The migration is additive, with `CREATE INDEX IF NOT EXISTS` and `DROP INDEX IF EXISTS` on both drivers.
- It lives in the Reports module although the tables belong to other modules (the E12a OnlineCatalog precedent).
- Each index serves an organization-wide range scan that the existing `(organization_id, branch_id, …)` indexes cannot serve when no branch is chosen, or a date column the reports filter on that had no index.

| Index | Table (owner) | Serves |
|-------|---------------|--------|
| `sales_org_status_sold_at_index` | `sales (organization_id, status, sold_at)` (Sales) | completed sales by sale time; cancelled sales per cashier |
| `sale_returns_org_status_decided_at_index` | `sale_returns (organization_id, status, decided_at)` (Sales) | completed returns by completion time |
| `orders_org_status_delivered_at_index` | `orders (organization_id, status, delivered_at)` (Orders) | delivered web orders by delivery time; delivery income |
| `order_returns_org_status_refunded_at_index` | `order_returns (organization_id, status, refunded_at)` (Orders) | refunded web returns by refund time |
| `payments_org_created_at_index` | `payments (organization_id, created_at)` (Payments) | payment collections over every branch |
| `goods_receipts_org_invoice_date_index` | `goods_receipts (organization_id, invoice_date)` (Purchasing) | purchases, input tax, receipt charges by invoice date |
| `purchase_returns_org_created_at_index` | `purchase_returns (organization_id, created_at)` (Purchasing) | purchase returns in a period |

Stock movements, expiry, expenses and dues use existing indexes:
- `stock_movements (store_id, variant_id, created_at)`;
- `batches (organization_id, expires_on)`;
- `expenses (organization_id, type, occurred_on)`.

Daily summary tables or materialized views (the original plan) are still not built. G1c ran `EXPLAIN (ANALYZE, BUFFERS)` on production-sized data ([PERFORMANCE.md](PERFORMANCE.md)): covering indexes on `sale_lines` / `order_lines` made short ranges (today, 30 days) fast; twelve-month aggregates stay above the 300 ms target because they sum ~1 000 000 lines, and PERFORMANCE.md proposes a daily summary table for them.

### Phase 8 — AI (AI1)

One migration, `AI/Infrastructure/Database/Migrations/2026_11_10_100000_create_ai_tables` (additive, new tables only). UUID keys, timestamps timestamptz, foreign keys `RESTRICT` unless noted, users `SET NULL`. Nothing is stored that the model was shown or answered: no questions, prompts, answers or result rows.

`ai_settings` — one row per organization, created on the first save (no row = defaults):

| Column | Type | Notes |
|--------|------|-------|
| `organization_id` | uuid | unique |
| `enabled` | boolean, default true | the organization switch (AI also needs `AI_ENABLED` and a provider) |
| `monthly_token_budget` | bigint NULL | NULL = `AI_MONTHLY_TOKEN_BUDGET`; 0 = unlimited |
| `data_sharing_level` | varchar(20), default `aggregates` | PostgreSQL CHECK `ai_settings_sharing_check` (`aggregates` only in AI1) |
| `updated_by` | uuid NULL → users (`SET NULL`) | |

`ai_requests` — usage and audit log, one row per model-backed request (also failed ones; requests refused because AI is off are not logged). Append-only by convention; `created_at` only:

| Column | Type | Notes |
|--------|------|-------|
| `organization_id` | uuid | |
| `user_id` | uuid NULL → users (`SET NULL`) | NULL for the daily job |
| `feature` | varchar(30) | `ask`, `explain_reorder`, `insights`, `daily_insights`, `customer_insights` |
| `intent` | varchar(255) NULL | tool / report keys used, comma-separated |
| `params` | json NULL | `[{tool, params, ok}]`, ≤ 20 calls, validated scalar parameters only |
| `input_tokens`, `output_tokens` | unsigned int | input includes cache creation and cache reads |
| `model` | varchar(100) NULL | |
| `status` | varchar(20) | `ok` \| `refused` \| `failed` |
| `duration_ms` | unsigned int | |
| `error_code` | varchar(50) NULL | `AiUnavailable` reason, `AI_BUDGET_EXCEEDED` or `error` |
| `summary` | varchar(255) NULL | redacted ("2 tool call(s), 3 round(s), answer 412 chars"; "narrative 640 chars") |

Indexes `(organization_id, created_at)` (monthly budget sum) and `(organization_id, feature, created_at)` (usage by feature).

`ai_insights` — cached business insights of a whole scope:

| Column | Type | Notes |
|--------|------|-------|
| `organization_id` | uuid | |
| `scope_key` | varchar(36) | `all` or the branch id (a NULL branch would defeat the unique key) |
| `branch_id` | uuid NULL → branches | |
| `period` | varchar(10) | PostgreSQL CHECK `ai_insights_period_check` (`daily`, `monthly`) |
| `period_date` | date | the day, or the first of the month; organization-local |
| `with_cost` | boolean | facts computed with cost figures (served only to users with `products.view_cost`) |
| `facts` | json | the deterministic facts |
| `narrative` | text NULL | |
| `narrative_status` | varchar(20) | `ok`, `disabled`, `unavailable`, `budget_exceeded`, `refused`, `empty` |
| `model` | varchar(100) NULL | |
| `input_tokens`, `output_tokens` | unsigned int | |
| `generated_at` | timestamptz | |

Unique `ai_insights_scope_unique (organization_id, scope_key, period, period_date, with_cost)`: the daily job and concurrent first reads insert with `INSERT … ON CONFLICT DO NOTHING` (`insertOrIgnore`), so a scope-day is computed once. Only closed periods are stored; a row with a missing narrative is completed in place once AI is available. Running periods and multi-branch scopes use the cache store (15 min; customer insights 1 h), not the database.

`json` columns (not `jsonb`): the payloads are written and read whole, never queried. No other module's table changes. The CHECKs and the migration ran with the full suite on PostgreSQL 18 (2026-11-11).

### Sales commission HR3c (implemented)

- **`employees`** adds `commission_percent` numeric(5,2) NULL (CHECK 0–100): the percent of net till sales paid as commission.
- **`sales`** adds `sold_by_user_id` (FK `users`, set null on delete; NULL = the cashier `created_by` sold it) with index `(organization_id, sold_by_user_id, sold_at)`; commission reads `COALESCE(sold_by_user_id, created_by)`.
- **`payroll_lines`** adds `commission_sales` numeric(18,2) (the month's net sales the commission was figured on), `commission_percent` numeric(5,2) NULL (at the time), `commission` numeric(14,2) — part of `gross_earned`.
- Migrations `2027_01_17_100000_add_sold_by_to_sales` (Sales), `2027_01_17_100100_add_sales_commission` (Hr).

### Attendance against the roster HR3b (implemented)

- **`attendance_days`** adds: `shift_id` (FK `hr_shifts`, set null on delete — the shift the day was judged by, NULL = the usual hours), `late_minutes`, `early_minutes` (CHECK ≥ 0), `corrected_at` / `corrected_by` (a manager changed the clock times by hand; a device import then leaves the row alone); `source` CHECK gains `import`.
- Migration `2027_01_16_100000_add_duty_to_attendance_days`.

### Duty roster HR3a (implemented)

- **`hr_shifts`:**
  - columns: organization, optional branch, `name`, `code` (upper case; unique per organization), `starts_at` / `ends_at` (`time`), `break_minutes`, `color`, `is_active`, author columns;
  - CHECK `hr_shifts_values_check`: start ≠ end, break 0–719, colour `#rrggbb`;
  - an end at or before the start is a night shift ending the next day.
- **`duty_roster_entries`:**
  - columns: organization, branch, employee, `date`, `kind` CHECK `shift|off`, `shift_id` (FK restrict), `note`, author columns;
  - unique (employee, date); index (organization, branch, date);
  - CHECK `duty_roster_entries_kind_check`: `shift` needs a shift, `off` has none.
  - A day with no row follows `hr_settings`. Writes lock the existing rows; a unique clash becomes 409 `ROSTER_CHANGED`.
- Migration `2027_01_15_100000_create_duty_roster_tables`.

### Payroll HR2 (implemented)

- **`hr_settings`** adds the payroll settings: absence basis, half-day weight, lates per absence, unmarked as, overtime multiplier and hours basis, provident fund percents, net rounding, festival bonus percent / minimum service / pro-rata, `payroll_second_approver`.
- **`salary_structures`:**
  - columns: employee, `effective_from`, basic, house rent, medical, conveyance, other allowance, `tds_monthly`, `pf_enabled`, numeric(14,2) ≥ 0;
  - unique (employee, effective_from).
- **`payroll_runs`:**
  - columns: branch, `number` `PAY-`, `kind` CHECK `salary|bonus`, `period` char(7), festival name / percent, `status` CHECK `draft|approved|paid|cancelled`, totals, prepared / approved / cancelled by;
  - partial unique indexes: one live salary run per branch and month, one bonus run per branch, month and festival.
- **`payroll_lines`:**
  - snapshots of the employee and structure;
  - attendance figures and the unpaid-days breakdown;
  - earnings and deductions;
  - `net_pay`, `paid_amount`, `warnings` jsonb.
- **`payroll_payments`:** line, amount, method CHECK, paid on, reference; paid ≤ net is enforced under a row lock.
- **`employee_advances`:**
  - columns: `ADV-`, `kind` CHECK `advance|loan`, amount, installment, start period, `recovered_amount` ≤ amount, `status` CHECK `open|settled|cancelled`;
  - **`advance_recoveries`:** run, line, amount, reversed.

### HR: staff, attendance, leave HR1 (implemented)

- **`hr_settings`** (one per organization): `weekly_off_days` jsonb, `work_starts_at`, `work_hours_per_day`, late / half-day minutes, `earned_leave_days_per`.
- **`hr_branch_settings`:** `weekly_off_days` override per branch.
- **`departments`, `designations`:** name unique per organization.
- **`employees`:**
  - columns:
    - `code` `EMP-`, branch, optional unique `user_id`;
    - name / `name_bn`, phone, e-mail, NID, birth date, gender, address, emergency contact;
    - department, designation, `employment_type` CHECK, joined / confirmed / left on, `leaving_reason`, `status` CHECK;
    - `payment_method` CHECK `cash|bank|mobile`, bank name / account, mobile wallet.
  - Numbers are masked in lists and audit.
- **`attendance_days`:**
  - columns: employee, branch, `date`, `status` CHECK `present|absent|late|half_day|leave|holiday|weekly_off`, clock in / out (timestamptz), `worked_minutes`, `suggested_overtime_minutes`, `overtime_minutes` (approved), `source` CHECK `sheet|clock|leave|system`, `leave_request_id`, note, marked by;
  - unique (employee, date).
- **`holidays`:** date, name, optional branch.
- **`leave_types`:** `paid`, `days_per_year`, `accrual` CHECK `fixed|earned`, `carry_forward_max`, `requires_document`, `is_active`.
- **`leave_requests`:** type, dates, `half_day`, `days` numeric(5,1), reason, `status` CHECK `pending|approved|rejected|cancelled`, decided by / at / note.

### Kits and assemblies SC9 (implemented)

- **`product_components`:**
  - columns: organization, `kit_variant_id`, `component_variant_id`, `quantity numeric(18,3)`, `sort`;
  - unique (kit, component); CHECK quantity > 0; CHECK kit ≠ component.
  - Nesting is refused in the application under a per-organization advisory lock.
- **`stock_assemblies`:**
  - columns: organization, branch, store, `number` (`ASM-`), `kind` CHECK `assemble|disassemble`, kit variant, `quantity`, `kit_batch_id`, `kit_unit_cost numeric(18,4)`, `total_cost numeric(18,2)`, notes, created by, `posted_at`.
- **`stock_assembly_lines`:**
  - columns: component variant, `quantity` (BOM snapshot × kits), `unit_cost`, `total_cost`, `allocations` jsonb (batch, quantity, unit cost).
- **Stock movements:** new types `assembly_in` (inbound) and `assembly_out` (never negative).

### Forecast, branch limits, price history, cartons SC8 (implemented)

- **`replenishment_settings`:** `forecast_method` CHECK `recent|seasonal` (default `seasonal`), `trend_min`, `trend_max`.
- **`demand_events`:**
  - columns: name, starts / ends on, `uplift_percent`, `category_ids` jsonb, notes.
- **`purchase_approval_branch_limits`:**
  - one row per organization and branch;
  - CHECK 0 ≤ auto ≤ manager.
- **`supplier_price_history`:**
  - columns: supplier, variant, `unit_cost numeric(18,4)`, `source_type` (goods_receipt | supplier_quote | catalog), source id, `recorded_on`;
  - indexes: (supplier, variant, recorded_on) and (organization, variant, recorded_on);
  - a partial unique index on the source makes the back-fill idempotent.
- **Purchase order and receipt lines:** `pack_barcode_id` (set null when the barcode is removed), `pack_quantity`, `units_per_pack`, `pack_name`, `pack_unit_cost`.

### Storage locations SC7 (implemented)

- `storage_locations`:
  - columns: organization, store, `code` varchar(30), name, zone, `sort_order`, `is_active`, created / updated by, timestamps;
  - unique (store, lower(code)).
- `variant_locations`:
  - columns: organization, store, variant, location, `is_primary`, `sort`;
  - unique (store, variant, location);
  - one primary per (store, variant), as a partial unique index;
  - a foreign key (location, store) keeps every home in its own store.
- `stocktakes.scope` allows `location`.

### Batch recall and write-off approval SC6 (implemented)

- **`batches` recall columns:**
  - `recalled_at`, `recall_reason`, `recall_blocks_sales`, `recalled_by`;
  - lift columns.
- **`batch_recall_notices`:** batch, customer, masked phone, SMS message id, status; unique per recall and phone.
- **`stock_adjustments`:**
  - `status` `posted|pending_approval|rejected` (existing rows are `posted`);
  - approved / rejected by and at;
  - reject reason.
- **Replenishment / inventory settings:** `write_off_approval_limit numeric(18,2) default 5000.00`.
- **`alert_runs` kind:** `write_offs_pending`.

### Receiving quality and delivery tracking SC5 (implemented)

- **`goods_receipts.status`:** `posted` | `awaiting_inspection`; existing rows are `posted`.
- **`goods_receipt_lines`:**
  - `rejected_quantity` (default 0) and `accepted_quantity`;
  - `rejection_reason` CHECK `damaged|expired|short_expiry|wrong_item|quality|other`;
  - `rejection_note`.
- **`purchase_approval_settings.inspection_required`** (default false).
- **`purchase_orders.original_expected_date`.**
- **Append-only tables:**
  - `purchase_order_expected_date_changes` (from, to, reason, by, at);
  - `purchase_order_follow_ups` (kind `note|reminder`, note, next follow-up, by, at).
- **`alert_runs` kind:** `purchase_orders_overdue`.

### Bill discount, price variance, debit notes SC4b (implemented)

- **`goods_receipts`:** `bill_discount_type`, `bill_discount_value`, `bill_discount_total`, `variance_approved_by`, `variance_approved_at`.
- **`goods_receipt_lines`:** `bill_discount_amount numeric(18,2) default 0`, `ordered_unit_cost numeric(18,4)` and `price_variance_percent numeric(9,2)` (both null for direct receipts).
- **`purchase_approval_settings`:** `price_tolerance_percent numeric(5,2) default 2.00`.
- **`purchase_returns`:** `emailed_at`, `emailed_to`.

### Supplier bill allocations SC4a (implemented)

- `supplier_allocations`: organization, supplier, `credit_type` (payment | purchase_return | opening_balance) and credit id, `debit_type` (goods_receipt | receipt_charge | landed_cost_voucher | opening_balance | refund) and debit id, `amount numeric(18,2) > 0`, `allocated_on`, created by / at. CHECKs on the types.
- Code keeps Σ per credit ≤ the credit and Σ per bill ≤ the bill, under a transaction advisory lock per supplier.
- Voiding a payment deletes its allocations (audited).
- The migration backfills existing credits oldest due first.
- `alert_runs` kind `supplier_bills_due`.

### Phone preview links B22c (implemented)

- `builder_preview_links`: organization, builder document, `token_hash` (sha256, unique — the token itself is never stored), `expires_at` (24 h), created by / at, `revoked_at`. At most 5 live links per document, enforced under a lock on the document row.

### Outbound webhooks WH1 (implemented)

Migration `2027_01_19_100000_create_webhooks_tables` (Webhooks):
- `webhook_endpoints`: uuid, organization, `url` (varchar 2048), `description` (200, null), `events` jsonb (CHECK array), `secret` text (encrypted by the app), `is_active`, `created_by` / `updated_by` (users, null on delete), timestamps; index (organization, is_active).
- `webhook_deliveries`: uuid, organization, endpoint (cascade on delete), `event` (40), `event_id` uuid (the envelope id, kept on retry), `payload` **json** (not jsonb: key order and the signed bytes stay as built), `status` `pending|succeeded|failed` CHECK, `attempts` smallint, `response_status`, `response_body` (≤ 1 000 chars), `error` (40), `duration_ms`, `next_attempt_at`, `delivered_at`, timestamps; indexes (endpoint, created_at) and (organization, created_at). Pruned after `POS_RETAIN_WEBHOOK_DAYS` (pending kept).

### Click & collect BD3 (implemented)

Migration `2027_01_19_100000_create_pickup_points` (Shipping):
- `pickup_points`: uuid, organization (restrict), `store_id` → stores (restrict), `name` varchar(60) (CHECK non-blank), `instructions` varchar(300) NULL, `is_active` (default true), `sort_order`, `created_by` / `updated_by` (users, null on delete), timestamps; unique `(organization_id, store_id)` (one point per store), index `(organization_id, sort_order)`.

Migration `2027_01_19_100100_add_click_and_collect_to_orders` (Orders):
- `orders.fulfilment` varchar(10) (`delivery` | `pickup`, default `delivery`, CHECK), `pickup_point_id` → pickup_points NULL (restrict — a point with orders cannot be deleted), `pickup_point_name` varchar(60) NULL (snapshot), `ready_at` timestamptz NULL. CHECK `orders_pickup_point_check`: `(fulfilment = 'pickup') = (pickup_point_id IS NOT NULL)`. A pickup order has no `order_addresses` row and `shipping_method_id` NULL with `shipping_method_name` = the point's name.
- `sms_messages.purpose` CHECK gains `order_ready`.

### Layaways LAY1 (implemented)

Migration `2027_01_18_100000_create_layaways` (Layaways): the four tables above; `sale_payments.method` and `sale_lines.price_source` CHECKs gain `layaway`; `alert_runs.kind` gains `layaway_due`; `sms_messages.purpose` gains `layaway_due`. Stock movement types `layaway` (out, batches allocated, forbids negative stock) and `layaway_release` (in, at the allocated cost). `down` restores the previous CHECK lists `NOT VALID`.

### Loyalty upgrades LOY2 (implemented)

Migrations `2027_01_16_100000_add_loyalty_tiers_expiry_and_birthday` (Loyalty), `2027_01_16_100100_add_customer_date_of_birth` (Customers), `2027_01_16_100200_add_birthday_points_sms_purpose` (Sms).

- `loyalty_settings` + `expiry_months smallint null` (CHECK `loyalty_settings_expiry_months_check`: null or 1..120), `birthday_points integer default 0`.
- `loyalty_tiers` — id, organization_id (FK), name (40), min_points bigint, bonus_percent smallint default 0 (CHECK `loyalty_tiers_bonus_percent_check` 0..500), timestamps; unique (organization_id, name), unique (organization_id, min_points). Replaced whole on every settings save.
- `loyalty_transactions` + `order_id uuid null` (FK `orders`), index (order_id, type). Expiry rows: type `expiry`, source_type `expiry`, source_number = the cutoff date. Birthday rows: type `birthday`, source_type `birthday`, source_number = the year (one per customer per year; counted in `lifetime_earned`).
- `customers` + `date_of_birth date null`.
- `alert_runs_kind_check` re-created with `loyalty_expiry`, `loyalty_birthday` (one `loyalty:daily` run per organization per local day each).
- `sms_messages_purpose_check` adds `birthday_points`.
- Expirable points per customer = max(0, min(balance, sum of credits before the cutoff − sum of all debits ever)): FIFO without per-lot bookkeeping, computed from the ledger at run time.

### Bulk product edits & pack prices SC10 (implemented)

- `product_barcodes.price numeric(18,2) null` — the selling price of the whole pack (only on rows with `units > 1`); must divide into a whole per-unit price. Migration `2027_01_14_100000`.
- `sale_lines.price_source` CHECK adds `pack` (`2027_01_14_100100`, rebuilt as `sale_lines_price_source_check`).
- Bulk edits write through the existing `products` / `product_variants` columns inside one transaction with the products locked (`FOR UPDATE`); each product gets an `audit_logs` row `product.bulk_updated`. No new table.

### Branch receipts & numbering BR1 (implemented)

- **`sales.receipt_prints smallint not null default 0`** — receipt prints so far (incremented by `POST /sales/{id}/receipt-prints`; the second print on is a "COPY"). Migration `2027_01_13_100000`. Changed through the query builder, not the frozen sale model.
- `branches.settings.receipt_header` / `receipt_footer` (jsonb keys, ≤ 500 chars; null/absent = the organization's text).
- `organizations.settings.invoice_numbering` (`continuous` default | `fiscal_year`). Fiscal-year numbering uses `document_sequences` keys `sale:{branch_id}:{fiscal_year_start}` (one gap-free counter per branch and year) with prefix `{invoice_prefix}{BRANCH}-{YY}{YY+1}-` (or `-{YYYY}-` when the year starts in January); the continuous key `sale:{branch_id}` is untouched.

### Till money TM1 (implemented)

- **`sales.rounding_total numeric(18,2) not null default 0`** — the cash rounding (payable = total + rounding_total; signed). Migration `2027_01_11_100000`.
- `sale_payments.method` CHECK adds `bank_transfer`, `cheque` (the reference holds the transfer id / cheque number).
- `organizations.settings.cash_rounding` (`0.50` | `1.00`; absent = none). Default chart adds `6095 Rounding differences` (system key `rounding`, under 6010).

### Register close controls REG1 (implemented)

- **`cash_registers.blind_close boolean not null default false`**, **`cash_registers.variance_limit numeric(18,2) null`** (null = a variance never needs a manager).
- **`cash_register_sessions.counted_denominations jsonb null`** — `[{value: "500.00", count: 3}, …]`, the notes and coins the drawer was counted in (null when a total was typed); **`cash_register_sessions.variance_approved_by uuid null`** → users (null on delete): the manager whose PIN approved a variance beyond the limit. Migration `2027_01_10_100000`.
- `payments.source_type` may be `safe_drop` (a cash out dropped into the safe; `source_id` = the session like `cash_in` / `cash_out`).
- `pos_approvals.action` CHECK adds `register_close` (`details.session_id` = the session; consumed with the session id in `sale_id`). Migration `2027_01_10_100100`.

### Mobile wallets WAL1 (implemented)

- **`wallet varchar(20) null`** on `payments`, `sale_payments`, `sale_return_refunds` and `customer_payments`, with CHECK `<table>_wallet_check`: null, or one of `bkash`, `nagad`, `rocket`, `upay` with `method = 'mobile_banking'`. Existing rows stay null (shown as plain mobile banking). Migrations `2027_01_09_100000_add_wallet_to_payments`, `2027_01_09_100100_add_wallet_to_sale_payments`.
- `account_mappings.purpose` may be `mobile_bkash` / `mobile_nagad` / `mobile_rocket` / `mobile_upay` (no system account; unmapped they post to `mobile`).

### Cash flow, trial balance, general ledger, day book ACC3c (implemented)

- No schema change: computed from `journal_lines` / `journals` / `accounts` (`is_money` marks the cash for the cash flow statement).

### Financial statements ACC3b (implemented)

- **`accounts.statement_group varchar(40) null`** with CHECK `accounts_statement_group_check` (non_current_assets, current_assets, non_current_liabilities, current_liabilities, equity, revenue, other_income, cost_of_sales, operating_expenses, other_expenses). Null = the type's default. Read from the top-level account only: sub-accounts report under their top-level account's group. Migration `2027_01_08_110000_add_statement_group_to_accounts`.
- Statements are computed from `journal_lines` on request (no stored totals).

### Account mapping ACC3a (implemented)

- **`account_mappings`:** organization, `purpose` (a system key such as `sales` / `cash`, or `expense_category:<uuid>`), `branch_id` (null = whole organization; set only for the money purposes cash, card, mobile, bank, cash transfers), `account_id` → `accounts` (restrict), `updated_by`, timestamps. Unique `(organization_id, purpose, branch_id) NULLS NOT DISTINCT`; index `(organization_id, account_id)`.
- Posting resolves an account as: branch mapping of the line's branch → organization mapping → the `system_key` account. Journals keep the account they were posted to; changing a mapping never rewrites them.

### Bank reconciliation and period lock ACC2 (implemented)

- **`accounts`:** `is_money boolean not null default false` (backfilled for the cash, card, mobile, bank and cash_transfers system accounts), plus `bank_name`, `account_number` and `bank_branch`.
- **`bank_reconciliations`:** organization, account, `statement_date`, `statement_balance numeric(18,2)`, `status` CHECK `draft|finished`, finished by / at, created by / at. A partial unique index allows one draft per account.
- **`bank_reconciliation_lines`:** reconciliation, `journal_line_id` unique (a line is reconciled at most once).
- **`accounting_settings.locked_through date`** and **`journals.document_date date`:** an automatic journal moved past the lock keeps its document's date here.

### Accounting, remaining money flows ACC1b (implemented)

- No schema change. The new system accounts are ordinary `accounts` rows with a `system_key`, ensured per organization. Journals for `cash_in` / `cash_out` use the payments row as source (`payments.id` now settable through `LedgerEntry`).

### Accounting core ACC1 (implemented)

- `accounts` (organization, `code` unique per organization, name, `type` CHECK `asset|liability|equity|income|expense`, parent, `system_key` — unique per organization where set, `is_active`).
- `journals` (organization, branch or null, `number` unique per organization, date, memo, `kind` CHECK `post|reversal|manual|opening`, `source_type` / `source_id` / `source_number`, `reverses_journal_id` unique where set, created by / at). Unique `(organization, source_type, source_id, kind)` where a source is set — a document is posted once per kind.
- `journal_lines` (journal, account, branch, `debit` / `credit` numeric(18,2) — one of them positive, the other zero; `party_type` CHECK `customer|supplier` + party id, description).
- Triggers: `journals_append_only` / `journal_lines_append_only` (no UPDATE / DELETE) and deferred constraint triggers `journals_balanced` / `journal_lines_balanced` (debits equal credits at commit).
- `accounting_settings` (organization, `fiscal_year_start_month` 1–12 default 7, `posting_enabled`, `posted_from` date) and `accounting_posting_failures` (organization, source type / id unique, error, attempts, last attempt).

### Cart reminders and newsletter campaigns BD2b (implemented)

- `carts.reminder_sent_at`; storefront settings `cart_reminders`, `cart_reminder_after_hours` (1–72), `email_shipped`, `email_delivered`; `sms_messages.purpose` adds `cart_reminder`.
- `newsletter_campaigns` (organization, subject ≤ 150, body markdown, status CHECK `draft|sending|sent|failed` (`failed` since CM-01), recipients / sent counts, `last_subscriber_id` (CM-01: uuid cursor, no foreign key: the last subscriber mailed; subscribers go in id order, so a resume continues after it), created / sent by, sent at).

### Delivery areas and weight fees BD2a (implemented)

- `shipping_areas` (organization, district, name ≤ 80 unique per district ignoring case, `fee_adjustment numeric(18,2)` may be negative, active, sort order).
- `shipping_methods.weight_included_kg numeric(10,3)` (null = off), `fee_per_extra_kg numeric(18,2)`; `product_variants.weight_grams integer` (> 0).
- `order_addresses.area_id` (snapshot, no foreign key); `orders.shipping_base_fee`, `shipping_area_adjustment`, `shipping_weight_fee` (null before BD2a).

### Alerts and reminders R1 (implemented)

- `alert_runs` (kind, subject, local day; unique) — claims each daily alert once (summary per organization, expiry per store, open register per session, due reminders per organization).
- `organizations.settings.alerts` (jsonb keys, see the API); `sms_messages.purpose` adds `due_reminder`.

### Serial register and past-date valuation ST2d (implemented)

- `stock_movements.average_cost_after numeric(18,4)` — the level's weighted average right after the movement (written by the ledger; backfilled by replaying history).
- `serial_numbers` (organization, variant, `serial`, store or null, status CHECK `in_stock|in_transit|sold|returned_to_supplier|written_off`; unique organization + variant + lower(serial)) and append-only `serial_number_events` (serial, type, store, reference type / id / number, created by / at).
- `goods_receipt_lines.serials` and `purchase_return_lines.serials` (jsonb, null without serials).

### Pack barcodes and till price rules ST2c (implemented)

- `product_barcodes.units numeric(18,3)` (default 1, > 0) and `pack_name` — a pack barcode (carton = 24 units); stock and money stay per unit.
- `product_extra_categories` (MC1: organization, product, category; unique product + category): the categories a product is shown in besides its main `products.category_id`. Never holds the main category; a product without a main category has none. Deleting a category in use is refused (RESTRICT).
- `product_price_tiers` (organization, variant, `min_quantity` > 1, `price` ≥ 0; unique variant + min quantity).
- `product_branch_prices` (organization, variant, branch, `price` ≥ 0; unique variant + branch).
- `customer_groups.price_level` CHECK `retail|wholesale`; `sale_lines.price_source` CHECK adds `wholesale`, `tier`.

### Transfer receiving, requests and documents ST2b (implemented)

- `stock_transfers.status` adds `requested` and `rejected`; `requested_by` / `requested_at`, `rejected_by` / `rejected_at`, `rejection_reason`, `loss_total numeric(18,2)`; `dispatched_at` nullable (a request is not dispatched yet).
- `stock_transfer_lines`: `requested_quantity`, `received_quantity` (null until received; backfilled = quantity for received transfers), `damaged_quantity` (default 0), `receive_note`; CHECK received ≥ 0, damaged ≥ 0, received + damaged ≤ quantity.
- `purchase_orders.emailed_at`, `emailed_to`.

### Purchase discounts and bonus, short-close, direct returns ST2a (implemented)

- `purchase_order_lines` and `goods_receipt_lines`: `discount_percent numeric(7,4)` (0 ≤ x < 100), `bonus_quantity numeric(18,3)` (≥ 0); `goods_receipt_lines.effective_unit_cost numeric(18,4)` (the stock cost before landed cost; backfilled = `unit_cost`).
- `purchase_orders.status` adds `closed`; `closed_at`, `close_reason`.
- `purchase_returns.goods_receipt_id` and `purchase_return_lines.goods_receipt_line_id` nullable (returns without a receipt).

### Drawer openings and digital receipts POS1d (implemented)

- `pos_drawer_openings` (organization, branch, store, register session id + number copied, terminal, user, approved by, approval id, reason ≤ 200, opened at); append-only; index (organization, branch, opened at). `pos_approvals.action` CHECK adds `no_sale`.
- `sale_receipt_links` (organization, sale unique, token unique — 40 random letters / digits, created at): the public receipt link, made on first need.
- `sale_receipt_deliveries` (organization, sale, channel CHECK `sms|email`, recipient **masked only**, sms message id, status CHECK `queued|skipped|failed`, created by / at); append-only.
- `sms_messages.purpose` CHECK adds `sale_receipt`.

### Exchanges POS1c (implemented)

- `sale_returns.exchange_sale_id` (nullable, unique, FK → sales): the sale an exchange's returned value paid; set once (the immutability guard allows only this link).
- `sale_payments.method` and `sale_return_refunds.method` CHECKs add `exchange` (value moved from the return to the new sale; never in `payment_entries`).
- `pos_approvals.action` CHECK adds `return` (`details.sale_id` = the invoice).

### Store credit and gift cards POS1b (implemented)

- `store_credit_entries` (organization, customer, type CHECK `top_up|withdrawal|sale_payment|sale_reversal|refund|adjustment`, signed amount ≠ 0, `balance_after` ≥ 0, currency, method, reference, reference type / id / number, receipt number, note, store, created by / at); append-only; the balance is the last `balance_after`.
- `gift_cards` (organization, `code_hash` sha256 unique per organization, `code_last4`, kind CHECK `gift_card|voucher|credit_note`, initial value > 0, balance ≥ 0, currency, status CHECK `active|void`, expires at, customer, issued by / at, sale receipt number, source return, note, void reason / by / at) and append-only `gift_card_entries` (type CHECK `issue|redeem|sale_reversal|void`, signed amount, balance after, reference).
- `sale_payments.method` and `sale_return_refunds.method` CHECKs add `store_credit` and `gift_card` (the refunds table had none before).
- `idempotency_keys.response_body` is stored encrypted from now on.

### Till PIN, tills, approvals, prices and promotions at the till POS1a (implemented)

- `users`: `pin_hash`, `pin_set_at`, `pin_failed_count`, `pin_locked_until`. `login_activities`: channel `pin`, `pos_terminal_id`.
- `pos_terminals` (organization, store, name, `token_hash` sha256, created by, last used, revoked at).
- `pos_approvals` (organization, store, action `price_override|discount` CHECK, approver, requester, details jsonb, expires at, used at, sale id — used at and sale id set together).
- `promotions.channels` (`online` / `till`, at least one); `promotion_redemptions.sale_id` (exactly one of order / sale, CHECK).
- `sale_lines`: `list_price`, `price_source` `catalog|override|open` CHECK, `price_approved_by`, `price_approval_id`, `promotion_discount`, `promotion_name`; `sales`: `coupon_code`, `discount_approved_by`; append-only `sale_promotions` (sale, promotion, name, kind, amount).
- `products.open_price` boolean.

### Send Money payments, advance delivery charge and ad tracking BD1c (implemented)

- `payment_gateways` rows for `bkash_manual`, `nagad_manual`, `rocket_manual` (settings `account_number`, `account_type`, `hold_hours`; no column change).
- `order_payment_claims` (organization, order, method CHECK, purpose `full|advance` CHECK, amount numeric(12,2), sender phone, transaction id CHECK `[A-Z0-9]{6,40}`, status `submitted|confirmed|rejected` CHECK, reject reason, submitted / reviewed at, reviewed by, IP; partial unique `(organization_id, method, transaction_id) WHERE status <> 'rejected'`; index `(organization_id, status)`).
- `orders.advance_amount` numeric(18,2) default 0 (CHECK ≥ 0); `orders.tracking_ids` jsonb (`fbp`, `fbc`, `ttp`, `ttclid`, `gclid`); payment status `partially_paid` (not CHECK-constrained).
- `storefront_settings`: `cod_advance` `off|risky|all`, `cod_advance_amount` `delivery|fixed`, `cod_advance_fixed`, `cod_advance_hold_hours` (CHECKs).
- `tracking_settings` (one row per organization: Meta pixel id, Conversions API on/off, `meta_capi_token` encrypted with APP_KEY, test event code, GA4 measurement id, TikTok pixel id, `head_code`, `body_code`, last Conversions API status / error / time, updated by).

### Staff orders, order edits and cash-on-delivery checks BD1b (implemented)

- `orders`: `source` CHECK adds `staff`; `channel` (`phone|facebook|whatsapp|instagram|walk_in|other` CHECK, staff orders only), `created_by` → users (null on delete), `revision` smallint default 1 (CHECK ≥ 1); status `pending_confirmation` (status is not CHECK-constrained). Index `(organization_id, contact_phone)`.
- `order_edits` (organization, order, revision, reason, `before` / `after` jsonb — lines, totals, contact, address, delivery method, coupon — actor, created at); append-only (`prevent_order_detail_mutation`).
- `order_notes` (WO3: organization, order, `body` ≤ 1000 non-blank, actor user nullable → SET NULL, created at; index `(order_id, created_at)`): staff-only notes, never shown to the shopper; append-only (`prevent_order_detail_mutation`, so only a WO1 purge deletes them).
- `order_lines`, `order_line_stock`, `order_promotions` now use `prevent_order_content_mutation()`: UPDATE is always refused; DELETE only inside an order edit's transaction (`SET LOCAL pos.order_edit = 'on'`, switched off right after). Other append-only tables keep `prevent_order_detail_mutation()`.
- `blocked_phones` (organization, normalised phone, reason, created by, created at; unique `(organization_id, phone)`).
- `storefront_settings`: `cod_review` `off|risky|all` CHECK (default `off`), `cod_review_min_success_rate` 0–100 CHECK (default 70), `cod_review_new_numbers` boolean.

### SMS and phone sign-in BD1a (implemented)

- `sms_settings` (one row per organization: enabled, driver `log|http` CHECK, URL, method / body CHECKs, parameter names, `api_key` encrypted with APP_KEY, sender ID, extra params jsonb, success text, phone format CHECK, monthly limit, templates jsonb).
- `sms_messages` (organization, phone, purpose CHECK, body with codes masked, segments, encoding CHECK, driver, status `queued|sent|failed|skipped` CHECK, error, provider status / response (truncated, key removed), attempts, `dedupe_key` unique per organization when set — one SMS per order event — related type / id, sent at; indexes by organization + created and organization + status). Pruned after `POS_RETAIN_SMS_DAYS`.
- `sms_otps` (organization, phone, purpose `login|checkout|verify_phone` CHECK, `code_hash` HMAC-SHA256, attempts, expires / consumed at, IP; index organization + phone + purpose + created). Pruned after a day.
- `customer_accounts`: `email` and `password` nullable, `phone_verified_at`; unique `(organization_id, phone) WHERE phone_verified_at IS NOT NULL` (two accounts may have typed the same number; only one can own it).
- `storefront_settings`: `checkout_email` `required|optional|hidden` (default `optional`) and `checkout_phone_verification` `off|cod|all` CHECKs. `promotion_redemptions.phone` + index `(promotion_id, phone)`.
- `storefront_settings` (TH1, `2027_01_24_100100_add_checkout_address_settings_to_storefront`): `checkout_division` varchar(8) default `optional` (`required|optional|hidden`), `checkout_postcode` varchar(8) default `optional` (`optional|hidden`), `checkout_area` varchar(4) default `list` (`list|text`); PostgreSQL CHECK `storefront_settings_checkout_address_check`.
- `storefront_settings` (CF1, `2027_01_25_100000_add_checkout_custom_fields_to_storefront`): `checkout_custom_fields` jsonb NULL — the store's own checkout fields, `[{key, label, label_bn, type: text|textarea|number|date|select, required, options}]` (≤ 10; checked by `CheckoutCustomFields`). Null = none.
- `orders` (CF1, `2027_01_25_100100_add_custom_fields_to_orders`): `custom_fields` jsonb NULL — the shopper's answers, `[{key, label, type, value}]` with the labels of the time of ordering (later edits of the fields leave old orders as they were). Null = nothing answered. Both additive; `down()` drops the columns.
- `storefront_settings` (CF2, `2027_01_28_100000_add_checkout_form_settings_to_storefront`): `checkout_notes` varchar(8) NOT NULL DEFAULT 'optional' with CHECK `storefront_settings_checkout_notes_check` IN ('optional','hidden'); `checkout_field_labels` jsonb NULL — `{<field>: {en?, bn?}}` for the standard checkout fields (checked by `CheckoutFieldLabels`). Additive; existing rows get `optional` / null. `down()` drops both columns.

### Stock operations ST1 (implemented)

- `imports` (organization, type, status with CHECK, file path / name / size, options jsonb, row counters, timestamps per stage, `created_by`) and `import_errors` (import, row, column, message, row values jsonb, stage `check|run`; at most `pos.imports.stored_errors` per import). Imports module.
- `stocktakes` (organization, branch, store, `ST-` number, status `draft|counting|posted|cancelled`, scope `all|categories|products` + `scope_ids` jsonb, blind, notes, uncounted policy, started / posted / cancelled at + by, `adjustment_id`) with a partial unique index allowing **one open stocktake per store**; `stocktake_lines` (variant, batch, `system_quantity` snapshot taken at each count, `counted_quantity`, counted at / by, note, `is_extra`) unique per (stocktake, variant, batch). Inventory module. Posting writes one `count` stock adjustment whose lines keep counted / system pairs (Q1 CHECK `quantity = counted − system`).
- `supplier_payments` adds `voided_at`, `voided_by`, `void_reason`; new `supplier_refunds` (`SREF-` number, supplier, branch, currency, amount > 0, method CHECK, reference, `received_on`, notes, void columns). Both post to `payments` (the ledger) with sources `supplier_payment`, `supplier_refund`, `supplier_payment_void`, `supplier_refund_void`.

### Customer list figures and bulk actions CU1 (implemented)

- No new table. The customer list computes `due`, `total_spent`, `orders_count`, `last_purchase_at` and `has_online_account` per row with correlated subqueries on `customers.id`. Each owning module supplies its own part through the tagged contract `CustomerListFigures` (Sales: `sales`, `sale_returns`, `customer_payments`; Orders: `orders`; CustomerAccounts: `customer_accounts`; Loyalty: the tier filter on `loyalty_accounts.lifetime_earned`). Customers wraps them in a derived table so the figures can be filtered and sorted. Every subquery is built from the owning module's model, so it keeps the organization scope.
- Migration `2027_02_02_100000_add_customer_message_sms_purpose` (Sms): `sms_messages.purpose` CHECK gains `customer_message` (staff-written texts to selected customers, related `customer`). `down` restores the previous list.

### Live chat LC1a (implemented)

- Migration `2027_02_05_100000_create_live_chat_tables` (LiveChat; additive, its comment has the manual SQL and the undo):
  - `live_chat_settings`: one row per organization once saved (`enabled` false, `greeting`, `greeting_bn` varchar(200)). No row = off.
  - `live_chats`: `token_hash` char(64) unique (sha256 of the browser's token; the token itself is not stored), `customer_id` (nullable, set null), `signed_in` (false: the customer was only found by the phone number a guest typed), `name`, `phone` varchar(11), `language` en|bn, `status` open|closed, `assigned_to`, `last_position`, `shopper_position`, `staff_read_position`, `started_at`, `last_message_at`, `closed_at`, `closed_by`. Index (`organization_id`, `status`, `last_message_at`). Unread for staff = `shopper_position > staff_read_position`.
  - `live_chat_messages`: `chat_id` (cascade), `position` 1, 2, 3 … (unique per chat), `role` shopper|staff, `user_id` (staff), `client_id` uuid (unique per chat), `body` text (not blank), `created_at`. Never changed.
- LC1b, migration `2027_02_06_100000_add_live_chat_cards_hours_and_quick_replies` (additive, manual SQL and undo in its comment): `live_chat_settings` + `hours` jsonb, `away_message`, `away_message_bn` varchar(200), `quick_replies` jsonb; `live_chat_messages` + `attachment` jsonb (`{type: product|order, id}` or `{type: image, path, width, height}`), and the CHECK now lets `body` be blank when there is an attachment. An attachment keeps only the id: product and order are read when the message is shown, so a deleted one leaves an empty card.
- Pictures are files on the private disk (`storage/app/private/live-chat/{organization}/`), written anew without the camera's data.
- No IP address or user agent is stored. Chats have no time limit yet.

### Customer page: timeline and staff notes CU1b (implemented)

- Migration `2027_02_03_100000_create_customer_notes_table` (Customers): `customer_notes` — `id` uuid, `organization_id` (FK restrict), `customer_id` (FK `customers`, restrict), `body` varchar(2000) with CHECK `length(btrim(body)) > 0`, `is_pinned` boolean default false, `created_by` / `updated_by` (FK `users`, set null), `created_at` / `updated_at` timestamptz; index `(customer_id, created_at)`. Tenant-scoped (`BelongsToOrganization`). Not append-only: the author or a user with `customers.manage` edits or removes a note; the audit log keeps the text of every change. Additive; `down` drops the table.
- Migration `2027_02_03_100100_add_sms_messages_phone_index` (Sms): index `sms_messages (organization_id, to_phone, created_at DESC)` for the messages sent to one phone. Additive; on a busy production table it can be built with `CREATE INDEX CONCURRENTLY` outside a transaction (manual SQL in the migration).
- The timeline has no table of its own: each owning module answers through the tagged contract `CustomerTimelineSource` (Sales: `sales`, `sale_returns`, `customer_payments`, limited to the viewer's branches; Orders: `orders`, `order_returns`; Loyalty: `loyalty_transactions` without `sale_id` / `order_id`; StoredValue: `store_credit_entries`; Customers: `customer_notes`, the joining date, and `sms_messages` through the Sms contract `SmsHistory`). Each source reads its newest rows at or before the page's `before`, using existing indexes on `customer_id`.

### Merging duplicate customers CU1c (implemented)

- Migration `2027_02_07_100000_add_customer_merges` (Customers; additive, manual SQL in its comment): `customers.merged_into_id` (FK `customers`, restrict; partial index where not null) and `merged_at`. CHECK `customers_merged_check`: a merged customer is archived, has `merged_at`, and is not merged into itself. When the kept customer is merged later, earlier duplicates point at the last one.
- **Append-only tables stay append-only.** The triggers of `payments`, `customer_payments`, `loyalty_transactions`, `promotion_redemptions` and `store_credit_entries` (functions `prevent_*_mutation`) let one more change through: `customer_id` from a duplicate to the customer it was merged into, every other column unchanged (`follows_customer_merge(old, new)`). The merge must already be recorded in `customers`; no session setting switches the triggers off.
- Loyalty and store credit balances are joined into the kept customer's account; opening balances are added. Journals are not changed: a posted line keeps its party.
- `down` restores the five trigger functions and keeps the two columns, the only record of where a merged customer went.
- **A new table with a foreign key to `customers` needs a merge step** (`CustomerMergeStep`, see [MODULE_STRUCTURE.md](MODULE_STRUCTURE.md)); `CustomerMergeTest` fails without one.

### Product groups on the shop page SGP1 (implemented)

- Migration `2027_02_08_100000_add_placement_to_homepage_sections` (Storefront; additive, manual SQL in its comment): `homepage_sections.placement` varchar(20) NOT NULL DEFAULT `'home'`, CHECK `homepage_sections_placement_check` (`home`, `shop`). Every existing row is `home`; `sort_order` counts per organization and placement. No new index: an organization has at most 50 sections.
- Data: every organization with a `storefront_settings` row and no shop group gets two (`best_sellers`, `new_arrivals`; titles in English and Bangla). New stores get them when their settings are first saved.
- `down` switches the shop groups off before it drops the column, so they do not turn up on the homepage.

### Uploaded files in backups OPS1 (implemented)

- Migration `2027_02_10_100000_add_files_to_system_backups` (System; additive): `system_backups.files_status` varchar(20) NULL, CHECK `system_backups_files_check` (`skipped`, `succeeded`, `failed`), `files_count` and `files_bytes` bigint NULL (the whole copy after the run, not only what was new), `files_error` text NULL. NULL on runs made before it, which copied only the database.
- `status` is `running` until the dump, the files and the off-site copies are done, and then still says how the database dump went; a run with `status = 'succeeded'` can have `files_status = 'failed'`. `offsite_status` covers both off-site commands.
- Manual SQL: `ALTER TABLE system_backups ADD COLUMN files_status varchar(20), ADD COLUMN files_count bigint, ADD COLUMN files_bytes bigint, ADD COLUMN files_error text; ALTER TABLE system_backups ADD CONSTRAINT system_backups_files_check CHECK (files_status IS NULL OR files_status IN ('skipped', 'succeeded', 'failed'));`

### Credit terms CT1 (implemented)

Three migrations, manual SQL in their comments:

- `2027_02_09_100000_add_credit_terms_to_customer_groups` (Customers): `customer_groups.credit_limit` NUMERIC(18,2) NULL (CHECK ≥ 0) and `credit_days` smallint NULL (CHECK 1–365; null = 30). `customers.credit_limit` becomes nullable without a default, and **every 0 becomes null**: null follows the group, 0 means no credit.
- `2027_02_09_100100_add_pay_by_date_to_sales` (Sales): `sales.due_date` date NULL and `credit_approved_by` uuid NULL → `users` (SET NULL). Not backfilled: earlier credit sales have no date and are never overdue. Partial index `sales_open_credit_index (customer_id, due_date) WHERE due_total > 0 AND status = 'completed'`.
- `2027_02_09_100200_add_credit_approvals` (Pos): `pos_approvals_action_check` also allows `credit`.
- What is overdue is not stored. `CustomerOverdue` works it out from the opening balance, open credit sales, completed returns and customer payments.

### Collecting dues CT2 (implemented)

One migration, `2027_02_11_100000_add_voids_and_balances_to_customer_payments` (Sales), manual SQL in its comment:

- `customer_payments.balance_before` and `sales.balance_before` NUMERIC(18,2) NULL: what the customer owed just before the document, for its receipt. Null for a walk-in sale and for everything before CT2; not backfilled. Never used to work out a balance.
- `customer_payments.voided_at`, `voided_by` (→ `users`, SET NULL) and `void_reason` varchar(255); CHECK `customer_payments_void_check`: date and reason together or not at all.
- Trigger `customer_payments_append_only` now runs `prevent_customer_payment_mutation()`. It lets through one void (no other column changed) and a recorded customer merge (CU1c), nothing else.
- A voided payment counts nowhere: every sum over `customer_payments` needs `voided_at IS NULL` (`CustomerPayment::notVoided()`). `payments` gets an opposite row with source type `customer_payment_void`; the journal is the reversal of the payment's own, dated on the day of the void.

### Buying on account in the online store CT3 (implemented)

One migration, `2027_02_12_100000_add_on_account_to_orders` (Orders), manual SQL in its comment:

- `orders.payment_method` may be `on_account`. `orders.credit_days` smallint NULL: the customer's days to pay when they ordered. `orders.due_date` date NULL: the pay-by day, set at delivery. `orders.credited_total` NUMERIC(18,2) default 0: what returns took off the debt; `order_returns.credited_total`: that part of one refund.
- CHECK `orders_on_account_check`: an order on account has a customer and `credit_days`, `paid_total` 0, and a `due_date` once delivered. `orders_refunded_total_check` now reads, for these orders, `refunded_total + credited_total <= total`; for all others it is unchanged and `credited_total` is 0.
- `order_returns_rules_check` allows a refunded return without a method when all of it came off the debt; `order_returns_credited_total_check`: between 0 and `refund_amount`.
- Partial index `orders_on_account_index (customer_id, status) WHERE payment_method = 'on_account'`.
- What a customer owes is not stored. Every sum of dues needs these orders too: delivered, `total − credited_total` (`CustomerDebts`, filled by `OnAccountOrders`).

## 3. Indexing strategy

- Every tenant table: composite index starting with `(organization_id, …)`; branch tables `(organization_id, branch_id, …)`.
- Hot POS lookups: `product_barcodes (organization_id, barcode)` unique; `product_variants (organization_id, lower(sku)) WHERE deleted_at IS NULL` unique. Storefront search: trigram GIN index on `lower(products.name)` (`pg_trgm`, PostgreSQL only, E6). Storefront live listings: partial indexes on published `product_listings` windows and live `product_variants` (E12a). The Bangla-name search on `translations` jsonb (E12b) has no index (a GIN / trigram expression index can follow if `EXPLAIN` asks for it). G1c: trigram GIN indexes for the staff searches — `orders` (number, contact name / phone / e-mail), `customers` (code, name, phone, e-mail), `sales.number`; `sales (organization_id, sold_at, id)` for the newest sales ([PERFORMANCE.md](PERFORMANCE.md)).
- Case-insensitive uniqueness uses expression indexes, e.g. `brands (organization_id, lower(name))`, and partial indexes such as `customers (organization_id, phone) WHERE deleted_at IS NULL AND phone IS NOT NULL` — valid on PostgreSQL and SQLite alike.
- Ledgers: `stock_movements (store_id, variant_id, created_at)` for stock history; `(reference_type, reference_id)` for drill-down to the source document.
- Reports (Phase 7): `(organization_id, status, <event time>)` on `sales` (`sold_at`), `sale_returns` (`decided_at`), `orders` (`delivered_at`) and `order_returns` (`refunded_at`); `(organization_id, created_at)` on `payments` and `purchase_returns`; `(organization_id, invoice_date)` on `goods_receipts` (see § Phase 7). G1c covering indexes `sale_lines (sale_id) INCLUDE (…measures)` and `order_lines (order_id) INCLUDE (…measures)` for the sales facts, built `CONCURRENTLY` ([PERFORMANCE.md](PERFORMANCE.md)). BRIN on large append-only `created_at` columns, or summary tables, are proposals there.

## 4. Concurrency model

- Web order placement (E8a) locks the shopper's cart row first, then posts stock through the same ledger; staff steps and cancellation lock the `orders` row; the expiry job takes due orders with `FOR UPDATE SKIP LOCKED` (PostgreSQL) so it never waits on, or doubles, a staff action.
- COD remittances (E10a): one transaction locks the named `orders` rows `FOR UPDATE` in ascending id order, checks every order under the lock (all or nothing), allocates the `REM-` and `EXP-` numbers from locked `document_sequences` rows, then writes the remittance, its lines and per order the COD payment through the same locked path as *Record COD payment*; a second remittance of the same order waits for the lock and then finds it paid (`already_paid`), and `cod_remittance_lines (organization_id, order_id)` is unique as a backstop. Shipment updates lock the order row, then the `shipments` row. Bulk *Mark processing* takes each order's lock in its own transaction.
- Online returns (E10b): every step locks the `orders` row `FOR UPDATE`, then the `order_returns` row (one lock order everywhere). A request computes what is still returnable under the order lock, so two parallel requests cannot both take the last unit; approval re-values lines against the other active returns under the same lock; receipt reads `order_return_line_stock` per allocation before posting `online_return` through the stock ledger (which locks `stock_levels` as below); a refund checks `refunded_total + refund_amount ≤ paid_total` under the order lock and, for cash, posts through the register session (row locked). `RTN-WEB-` numbers come from locked `document_sequences` rows.
- Paid cancellations (E11): one transaction locks the `orders` row `FOR UPDATE`, re-checks status and payment status under the lock, books the refund (cash: the user's `register_sessions` row is locked by the payments ledger), restocks and closes the order; a second cancel finds it `cancelled` (`INVALID_STATUS_TRANSITION`) and the `Idempotency-Key` replays the first response. The e-mail is sent after commit.
- Promotion usage limits (E8b): inside the placement transaction, after the cart lock and a first pricing, the `promotions` rows that carry a usage limit and the order would use, and the `coupons` row of the code it would redeem, are locked `FOR UPDATE` (promotions in ascending id order, then the coupon); the cart is priced again under the locks (at most three rounds) and the redemptions are appended before commit, so two placements cannot both take the last use. Unlimited promotions are not locked. A limit reached meanwhile reprices without it → `409 TOTAL_CHANGED`. PostgreSQL-only `PromotionConcurrencyTest` covers two placements racing for a single-use coupon (passed on PostgreSQL 18, 2026-11-11).
- Every stock posting (adjustment, transfer, receipt, return; checkout from Phase 5; web orders from E8a) locks `stock_levels` rows `FOR UPDATE` in ascending `store|variant|batch` order, creating missing rows first with `INSERT … ON CONFLICT DO NOTHING` so there is always a row to lock.
- Supplier catalog (SC1): making a row preferred locks the variant's catalog rows `FOR UPDATE`, unsets the previous preferred row and sets the new one in one transaction; the partial unique index `(organization_id, variant_id) WHERE is_preferred` rejects a concurrent second preferred row. Reorder rule upserts lock the store's existing rules for the given variants `FOR UPDATE` before writing; settings saves lock the organization's row. The daily reorder alert claims `(store_id, run_on)` with `INSERT … ON CONFLICT DO NOTHING` (`insertOrIgnore`) before notifying, so overlapping runs never notify twice.
- Procurement (SC2): every requisition, purchase order and RFQ transition re-reads its row `FOR UPDATE` and checks the status under the lock, so two approvers (or an approve and a cancel) cannot both succeed; the loser gets `INVALID_STATUS_CHANGE`, and the `Idempotency-Key` replays the first answer to a retry. Convert locks the requisition, then its lines; award, close and cancel lock the RFQ, then (to give quantities back) the requisition and its lines; recording a quote locks the RFQ. Approval-settings saves lock the organization's row. The quotes-overdue reminder claims `(rfq_id, run_on)` with `insertOrIgnore` before notifying.
- Landed cost vouchers (SC3): posting locks the voucher row `FOR UPDATE` and checks it is still a draft (a second post gets `INVALID_STATUS_CHANGE`; the `Idempotency-Key` replays the first answer), then locks the affected `stock_levels` rows in the ledger's `store|variant|batch` order before reading on-hand quantities, so the attribution and the revaluation see the same stock and cannot deadlock with a stock posting. Draft edits and deletes lock the voucher row.
- Receiving locks the purchase order row and returning locks the receipt lines first, so two concurrent receipts (or returns) cannot both take the last open (or returnable) quantity.
- `register_sessions` row is locked when posting cash payments.
- Document numbers allocated from locked `document_sequences` rows.
- Transactions are short: pricing is computed before the transaction and re-validated inside it.
- Deadlock/serialization failures (`40P01`, `40001`) are retried a bounded number of times by a transaction helper.

## 5. Local databases

| Database | Purpose |
|----------|---------|
| `pos` | Development |
| `pos_test` | Automated tests (PHPUnit `RefreshDatabase`) |
| `pos_e2e` | Full-stack Playwright backend (re-seeded before every run; create once as the superuser, owner `pos_app`) |

Owner role `pos_app` (no superuser). Bootstrap with `backend/database/scripts/create_local_databases.sql` — see [DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md).
