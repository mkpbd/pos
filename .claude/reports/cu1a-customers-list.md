# CU1a: customer list (2026-12-26)

Goal: Customers list with money and activity columns, smart filters, a row menu with quick actions, keys and bulk actions. Owner choices are in memory `customers-livechat-plan.md`.

## Backend
- **Contract:** `Customers/Application/Contracts/CustomerListFigures` (tag `customers.list_figures`). Tagged implementations in `SalesServiceProvider`, `OrdersServiceProvider`, `CustomerAccountsServiceProvider` and `LoyaltyServiceProvider`:
  - Sales: due, shop spent / count / last.
  - Orders: online spent / count / last.
  - CustomerAccounts: `has_online_account`.
  - Loyalty: the `tier` filter, by `min_points`.
- **Query:** `Customers/Application/Queries/CustomerList::withFigures()` puts the correlated subqueries in a derived table, so the figures can be filtered and sorted.
- **`GET /customers`:** new filters `ids[]`, `joined_from` / `joined_to`, `online_account`, `tier`, `due` and `inactive_days`, plus figure sorts. Money filters and sorts need `sales.view` (otherwise 403). Rows carry `figures` (only with `sales.view`) and `has_online_account`.
- **Bulk endpoints:** `POST /customers/bulk/group` and `POST /customers/bulk/message`, both `customers.manage`. The message endpoint is idempotent and limited to 10 per minute.
- **SMS:** new purpose `customer_message` (`SmsSender::CUSTOMER_MESSAGE`, `SmsMessage::PURPOSES`), with migration `2027_02_02_100000_add_customer_message_sms_purpose`. It has NOT been run on the dev DB.
- **Test:** `Customers/Tests/Feature/CustomerListFiguresTest` (4 tests).

## Frontend
- **API:** `customers/api.ts` adds the types, list params (ids sent as `ids[n]`), `joinedRange`, and the bulk mutations. After a payment the list refreshes.
- **Page:** `customers-page.tsx` gets:
  - new columns: select, total spent, orders, last purchase;
  - filters: last purchase, online, tier, joined, sort, owes money;
  - page size;
  - row menu: call, WhatsApp, receive payment, open account, archive / restore;
  - keys: `/` J K X Enter E N.
- **Bulk bar:** `components/customer-bulk-actions.tsx` (group dialog, SMS dialog, export selected).
- **Shared table:** `ColumnTable` gets an optional `rowProps`.
- **Page builder marks:** added in `customers-page.design.ts`; app-pages.json regenerated. Stage only the customers.list lines.
- **Tests:**
  - New: `customers/cu1-customer-list.test.tsx` (8 tests).
  - Updated expectations for the new select column and the archive item in the menu: customers-page-design, customers-loyalty-audit, app-canvas, and the run-pos scenario `app-design-customers.mjs`.

## Checks
- Backend: CustomerListFiguresTest passes 4/4. Pint passes. A first regression run was spoiled by a parallel test run on pos_test (deadlock, then a reset schema); it was re-run on its own.
- Frontend: typecheck 0 errors, lint exit 0.
  - Targeted vitest: customers, app-designs and page-marks pass.
  - DESIGNED=1 / reversed: only the known failure "cashier registers a customer" (not mine).
  - run-pos screenshots: list, menu, SMS dialog, phone (no sideways scroll).
  - Scenario `app-design-customers` passes.
