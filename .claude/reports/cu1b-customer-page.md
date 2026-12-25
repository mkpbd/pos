# CU1b — customer page, one timeline, staff notes

## Backend
- Table `customer_notes` (Customers migration `2027_02_03_100000`), model `CustomerNote`, action `CustomerNotes` (audited add / update / delete).
- Index `sms_messages (organization_id, to_phone, created_at DESC)` (Sms migration `2027_02_03_100100`).
- Contract `Customers\Application\Contracts\CustomerTimelineSource` (TAG `customers.timeline`); query `CustomerTimeline` (permission filter, merge, inclusive `before` cursor, no split of same-moment events, actor names via `UserDirectory`).
- Sources: `SalesCustomerTimeline` (sales.view|payments.view, branch-limited), `OrderCustomerTimeline` (web_orders.view), `LoyaltyCustomerTimeline` (loyalty.view, rows without sale/order), `StoreCreditCustomerTimeline` (store_credit.view), `CustomerSmsTimeline` (sms.view, via new Sms contract `SmsHistory` / `EloquentSmsHistory`, no otp/test), `CustomerOwnTimeline` (notes + joined).
- Routes: `GET customers/{customer}/timeline`, `GET|POST customers/{customer}/notes`, `PATCH|DELETE customer-notes/{customerNote}`; `show` and `web-activity` now `withTrashed()`; `show` adds figures (`CustomerList::withFigures`).
- Test `Customers/Tests/Feature/CustomerPageTest.php` (6).

## Frontend
- `pages/customer-page.tsx` + `customer-page.design.ts` (frame `/customers/:customerId` → `customers.customer`, registry PARTS + LAYOUTS, route guarded `customers.view`).
- `components/customer-timeline.tsx`, `components/customer-notes.tsx`; `StatementTab` / `LoyaltyTab` exported from the account sheet; list name links to the page (`useListState`).
- api.ts: timeline infinite query, notes query, `useCustomerNoteMutation`; `Customer.created_at`.
- i18n en/bn (46 keys). Test `cu1b-customer-page.test.tsx` (5).

## Checks
- CustomerPageTest 6/6. Pint ok. Regression (Customers, Sales, Orders, Loyalty, StoredValue, Sms, CustomerAccounts) 460/460; --filter=AppPageDesign 36/36.
- tsc 0; oxlint 0 errors (no warnings in own files).
- vitest cu1b 5/5; DESIGNED=1 and reversed on customers: 59/59 each; page-marks + manifest ok after regenerating app-pages.json.
- Wider vitest (customers, app-designs, store-builder, i18n, app, hr, web-orders): 2054 pass, 1 flake (pb3-node-menu, passes alone).
- run-pos walk: desktop, phone (overflow 0), builder canvas — ok.

## Not done
- Dev DB migrations (need "db").
