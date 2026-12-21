# Module audit 11: Web orders & Shipping

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `44749a2f`)
- **Status:** fix plan rows 1–2 **implemented** on 2026-12-21 (option A for row 1). See section 8.
- **Method:** I read the code, then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-orders-probe.log`). WS-02 comes from reading the frontend code. I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `web-orders/*` (list, print, show, staff create / edit / quote, confirm-payment, process, confirm, ship, courier booking, shipment sync / events, ready, deliver, record COD payment, payment claims, cancel, returns, blocked phones, phone report), `orders/pick-list`, `web-order-returns/*`, `cod-remittances/*`, `courier-webhooks/{courierId}`; storefront `store/checkout*`, `store/orders/*` (track, show, payment claims), `store/account/orders*` and returns; `shipping/*` (zones, methods, areas, couriers, pickup points) |
| Backend read | `Orders/Presentation/Routes/api.php` (permissions, `idempotent`, throttles); `WebOrderController`, `StoreOrderController`, `StorePaymentClaimController`, `CourierWebhookController`, `CodRemittanceController`; actions `CancelOrder`, `RecordCodRemittance`, `OrderReturnWorkflow`, `OrderWorkflow`, `SyncCourierShipments::apply`; `Shipping/Infrastructure/EloquentCourierGateway::webhookOrganization`, `CourierController` presenter, `Courier` model; `Reports/Application/Support/SalesFacts::onlineScope`; `Users/Domain/Roles/SystemRole` (Accountant, OnlineStoreManager); `User::accessibleBranchIds` |
| Frontend read | `web-orders/pages/web-orders-board.tsx`, `web-order-pages.tsx`, `components/order-entry-form.tsx`; `web-returns/pages/web-return-pages.tsx`, `components/order-returns-card.tsx`; `cod-remittances/pages/remittance-pages.tsx`; `shipping/pages/*` |

## 2. What is already in good shape

- **Money writes are idempotent.** Every staff write that moves money or stock (confirm payment, deliver, record COD payment, cancel, returns, return approve / receive / refund, COD remittances, staff order create / edit) requires an `Idempotency-Key`.
- **Locking.** `RecordCodRemittance` locks the orders in id order (no deadlock between two remittances) and `CancelOrder`, `OrderWorkflow`, `OrderReturnWorkflow`, `PaymentClaimWorkflow` and `EditOrder` lock the order before changing it. Cancelling returns stock to the exact `order_line_stock` batches.
- **Courier webhook.** No login, but the courier's webhook token is required and compared with `hash_equals`; an unset token never matches. The organization comes from the courier row, not the request. Unknown consignments are acknowledged and ignored. A repeated status is a no-op, and a final shipment status (delivered, returned) is never moved back. The route is throttled (120 a minute).
- **Courier credentials.** `api_key`, `secret_key` and `webhook_token` are encrypted at rest and hidden from serialization. The courier list returns the webhook URL and token only to users with `shipping.manage`.
- **Storefront order access.** Viewing an order needs the owning customer account or the order's access token (compared by hash), otherwise 404. Tracking needs the order number and phone and is throttled. Payment claims go through the same check.
- **Permissions.** Viewing needs `web_orders.view`, workflow steps `web_orders.manage`, refunds `web_orders.refund`, remittances `web_orders.remit`; cancelling a paid order needs `web_orders.refund` (checked in the controller). Shipping writes need `shipping.manage`.
- **Web orders board** keeps its filters and page in the URL, and the order detail's back arrow returns to the filtered board.

## 3. Findings

### WS-01: Medium (access control). Staff web-order screens ignore the user's branches

Every web order has a `branch_id`: the branch of the storefront's fulfilment store, or for a pickup order the branch of its pickup point's store (`PlaceOrder`). The reports already count web orders by that branch: `SalesFacts::onlineScope` limits them to the user's branches. The Orders module never checks it. No staff endpoint calls `accessibleBranchIds()` or `canAccessBranch()`.

So a user limited to one branch sees, and can act on, the web orders of every branch. This covers the list and its counts and export, print, the pick list, the order page, the workflow steps, cancel and refund, returns, and COD remittances. The built-in Accountant (`web_orders.view`, `.remit`, `.refund`) and Online Store Manager (`web_orders.*`) roles can both be limited to branches.

**Evidence** (probe: one order fulfilled from the main branch; users limited to a second branch `B2`):

```
order branch is main=yes
OnlineStoreManager@B2 list=200 rows=1 show=200 cod=200
  confirm other-branch order=422 INVALID_STATUS_TRANSITION   (authorization passed; refused only for the order's status)
Accountant@B2 list=200 rows=1 show=200 cod=200
OnlineStoreManager no-branches list=200 rows=1
```

The same B2 user's sales reports leave that order out. The two screens disagree. A branch-limited accountant can also cancel and refund another branch's paid order by bank transfer or mobile banking. Cash refunds already need an open till in the order's branch.

- **Option A (recommended): scope by branch, like the reports.** Users who may access all branches (Organization Admin, `branches.access_all`) see no change.
  - `GET /web-orders` (rows, status counts, export), `GET /web-orders/print`, `POST /orders/pick-list`: only orders whose `branch_id` is one of the user's branches.
  - Every `/web-orders/{id}` endpoint (show, the workflow steps, edit, cancel, returns, payment claims): 404 for an order outside the user's branches, the same answer as an unknown id.
  - `POST /web-orders` (staff order): 403 when the user cannot access the fulfilment store's branch.
  - `web-order-returns` list, show and actions: by the order's branch (list filtered, 404 otherwise).
  - `cod-remittances`: the list and detail show only remittances whose orders all belong to the user's branches. Recording one with an order outside them fails like an unknown order does today.
  - Unchanged: blocked phones and the phone report (an organization-wide fraud list), the storefront, and the courier webhook.
- **Option B: keep web orders organization-wide.** Write it down as intended (an ADR and the API docs), and change nothing.

**Compatibility risk for option A.** A user with web-order permissions but without the fulfilment branch assigned (and without `branches.access_all`) would see an empty board after the change. The probe's Online Store Manager with no branches currently sees every order. Before deploying, run this read-only check on each environment. It lists such users so that the fulfilment branch or `branches.access_all` can be granted first:

```sql
-- Read-only. Users who hold a web_orders permission (org-wide role, branch role or grant),
-- lack branches.access_all, and are not assigned the storefront fulfilment store's branch.
WITH fulfilment AS (
    SELECT ss.organization_id, s.branch_id
    FROM storefront_settings AS ss
    JOIN stores AS s ON s.id = ss.fulfilment_store_id
),
web_staff AS (
    SELECT ru.user_id FROM role_user AS ru
    JOIN permission_role AS pr ON pr.role_id = ru.role_id
    WHERE pr.permission_name LIKE 'web\_orders.%'
    UNION
    SELECT bru.user_id FROM branch_role_user AS bru
    JOIN permission_role AS pr ON pr.role_id = bru.role_id
    WHERE pr.permission_name LIKE 'web\_orders.%'
    UNION
    SELECT pu.user_id FROM permission_user AS pu
    WHERE pu.permission_name LIKE 'web\_orders.%' AND pu.effect = 'grant'
)
SELECT u.id, u.email, u.organization_id
FROM users AS u
JOIN web_staff AS w ON w.user_id = u.id
JOIN fulfilment AS f ON f.organization_id = u.organization_id
WHERE NOT EXISTS (
        SELECT 1 FROM role_user AS ru
        JOIN permission_role AS pr ON pr.role_id = ru.role_id
        WHERE ru.user_id = u.id AND pr.permission_name = 'branches.access_all')
  AND NOT EXISTS (
        SELECT 1 FROM permission_user AS pu
        WHERE pu.user_id = u.id AND pu.permission_name = 'branches.access_all' AND pu.effect = 'grant')
  AND NOT EXISTS (
        SELECT 1 FROM branch_user AS bu
        WHERE bu.user_id = u.id AND bu.branch_id = f.branch_id)
ORDER BY u.organization_id, u.email;
```

Checked against the real schema: it runs on the local `pos` database and returns 0 rows there (2026-12-21). It is not run on any other environment automatically. A user with a deny override on `branches.access_all` is a rare edge case that it does not model.

- **Files (option A):** `Orders/Presentation/Http/Controllers/WebOrderController.php`, `StaffOrderController.php`, `OrderPickListController.php`, `WebOrderReturnController.php`, `WebOrderPaymentClaimController.php`, `CodRemittanceController.php`, `Application/Actions/RecordCodRemittance.php` (or a small shared `BranchScope` helper for orders), new tests, API docs. Frontend: none needed (the lists just return fewer rows).
- **DB change:** none.

### WS-02: Low (UX). Return and remittance pages lose the list's filters on the way back

The web returns and COD remittance lists keep their filters in the URL. But their rows link to the detail page without the list state, and the detail back arrows always go to the bare `/web-returns` and `/cod-remittances`. Coming back loses the status, search and page.

A return opened from the web order's *Returns* card also "goes back" to the returns list instead of the order. The web orders board already does this correctly (`state={listState}`, back to `listPath`).

- **Fix:** rows pass `useListState()`, and the order's returns card passes the order's path. The detail back arrows use `useBackTo('/web-returns')` and `useBackTo('/cod-remittances')`. This is the same shared hook used in modules 8–10.
- **Files:** `web-returns/pages/web-return-pages.tsx`, `web-returns/components/order-returns-card.tsx`, `cod-remittances/pages/remittance-pages.tsx`, and tests.
- **DB change:** none.

## 4. Not issues (checked and ruled out)

- **A COD remittance recorded twice for the same orders, at once:** the orders are locked in id order and the key is required.
- **A courier webhook for another organization's parcel:** the tenant comes from the courier whose token matched, and the shipment is looked up by that courier's id.
- **A late "in transit" webhook undoing a delivery:** `SyncCourierShipments::apply` does not move a final shipment status. A refused order transition is logged and acknowledged, so the courier does not retry forever.
- **Courier secrets in the API:** hidden on the model, encrypted at rest, and the webhook token is only shown to `shipping.manage`.
- **Shipping pages' filter state:** the zones, couriers and pickup-points pages have no search, filters or pagination, so there is nothing to keep.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | WS-01 | Option A: staff web orders, returns, pick list, print and COD remittances limited to the user's branches (404 / filtered); staff order creation checks the fulfilment branch. Tests per endpoint group. Read-only pre-deploy user check in the docs. | None |
| 2 | WS-02 | Web return and COD remittance detail back arrows return to the filtered list (or to the order they were opened from). Tests. | None |

## 6. Baseline test results (executed 2026-12-21, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Orders + Shipping tests (`pos_test`) | 183 passed (6409 assertions) | `.claude/reports/audit-orders-phpunit.log` |
| Vitest web-orders, web-returns, cod-remittances, shipping | 194 passed (24 files) | `.claude/reports/audit-orders-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-orders-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser. No real courier API call (tests use fakes).

## 7. Open items needing a decision

1. Row 1: option A (scope by branch, recommended) or option B (keep organization-wide and document it)? Option A can empty the board for online-store staff who are not assigned the fulfilment branch, so they need that branch or `branches.access_all` granted before deploying.

## 8. Implementation results (rows 1–2, 2026-12-21)

Open item 1: option A (scope by branch), as recommended.

| Finding | As built | Main files |
|---|---|---|
| WS-01 | New `Order::inBranches(?array)` scope and `OrderAccess` helper (the user's `accessibleBranchIds()`; returns by their order; remittances when all their orders are in scope). Explicit route bindings for `{webOrder}`, `{orderReturn}` and `{codRemittance}` resolve only records in the user's branches, so every staff endpoint taking one answers 404 for another branch's record without per-method checks. The list, counts and export, print, the quote's `order_id`, and the returns and remittances lists are filtered. `ProcessOrdersInBulk`, `ConfirmOrdersInBulk`, `BookCourierParcels::many`, `BuildOrderPickList` and `RecordCodRemittance` take an optional `?array $branchIds` (default null = unchanged for other callers), so another branch's order is `NOT_FOUND` / 404 / `not_found` like an unknown id. `POST /web-orders` answers 403 when the user cannot access the fulfilment store's branch. | `backend/app/Modules/Orders/Infrastructure/Models/Order.php`, `Presentation/Http/Support/OrderAccess.php` (new), `OrdersServiceProvider.php`, controllers `WebOrderController`, `StaffOrderController`, `OrderPickListController`, `WebOrderReturnController`, `CodRemittanceController`, the five actions |
| WS-02 | `useBackTo(fallback, from?)` gained an optional list of extra origins (existing callers unchanged). The web returns and COD remittances lists pass `useListState()` to the detail and new pages; their back arrows use `useBackTo('/web-returns', ['/web-orders/'])` and `useBackTo('/cod-remittances', ['/web-orders/'])`. The order page's returns card and remittance link pass the order as the way back, as do creating a return from the order and recording a remittance. | `frontend/src/lib/use-url-filters.ts`, `features/web-returns/pages/web-return-pages.tsx`, `web-returns/components/order-returns-card.tsx`, `cod-remittances/pages/remittance-pages.tsx`, `web-orders/pages/web-order-pages.tsx` |

**Existing tests updated (expected by WS-01):** eight Orders feature tests created Accountant or Online Store Manager users with no branch and then worked on the main branch's orders. With WS-01 those users see no orders, which is the compatibility risk described in section 3. Each now gets the order's branch, as a real deployment needs. Their permission assertions are unchanged. The tests: `CodControlsTest::test_permissions`, `EditOrderTest::test_edits_are_idempotent_isolated_and_need_the_permission`, `FulfilmentTest::test_remittance_permissions`, `OrderPickListTest::test_mark_processing_moves_confirmed_orders_through_the_workflow`, `OrderReturnsTest::test_permissions_view_versus_refund`, `SendMoneyPaymentsTest::test_claims_are_isolated_and_need_the_permission`, `StaffOrdersTest::test_entering_is_idempotent_and_needs_the_permission`, `WebOrderWorkflowTest::test_permissions`.

**Behaviour note:** for a user outside the order's branch, a permission failure on `/web-orders/{id}/…` is now 404 instead of 403, because the order is not found before the permission is checked. Users in the branch still get 403.

**Not changed (cross-module read contracts):** the customer profile's web activity, marketing attribution and conversions, and order previews read orders through Orders contracts and keep their own rules.

| Check | Result | Log |
|---|---|---|
| New `WebOrderBranchScopeTest`: a second-branch accountant cannot remit the order (`REMITTANCE_INVALID`, `not_found`), sees no remittance (list 0, detail 404); a second-branch online store manager sees an empty board and zero counts, gets 404 on the order, print, process, cancel, pick list, quote and the return (detail and approve), `NOT_FOUND` in bulk process and confirm, an empty returns list and 403 on entering a staff order; the main branch's users see and work on all of it; the admin and a user granted `branches.access_all` see every order | 2 passed (83 assertions) | `.claude/reports/fix-ws-phpunit-new.log` |
| Backend Orders + Shipping (`pos_test`), after the eight test updates | 185 passed (6492 assertions) | `fix-ws-phpunit.log` |
| Backend modules calling the order endpoints: Accounting `WebOrderPostingTest`, Authentication `StaffLocaleTest`, Inventory `BatchRecallWebOrdersTest`, Loyalty `WebOrderPointsTest`, Marketing `MarketingTest` and `MetaConversionsTest`, OnlineCatalog `ProductAffinitiesTest`, Promotions `PromotionCheckoutTest`, all Customers and Sms tests | 92 passed (2013 assertions) | `fix-ws-phpunit-consumers.log` |
| `RouteGuardsTest` | fails on `store/geo/thanas` only, a known failure that predates this change (not an Orders route) | `fix-ws-phpunit.log` (first run) |
| Pint | passed (formatting fixed on the changed files) | `fix-ws-pint.log` |
| New `web-orders-shipping-audit.test.tsx`: returns back to the filtered list, back to the order from the returns card, fallback for direct and foreign origins; remittances back to the filtered list and back to the order | 4 passed | `fix-ws-vitest-new.log` |
| Vitest web-orders, web-returns, cod-remittances, shipping, lib | 246 passed (31 files) | `fix-ws-vitest.log` |
| Full vitest | 4415 passed, 3 skipped, 0 failed | `fix-ws-vitest-full.log` |
| Typecheck, lint (oxlint), build | 0 errors; build ok | `fix-ws-tsc.log`, `fix-ws-lint.log`, `fix-ws-build.log` |

No DB change and no migration. The pre-deploy query in section 3 was run read-only on the local `pos` database only (0 rows). Not run: Playwright (off by default). Not tried in a real browser. No real courier API call.
