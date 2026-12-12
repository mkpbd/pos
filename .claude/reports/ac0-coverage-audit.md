# AC0: permission coverage audit (read-only)

Date: 2026-12-12 · Branch `phase-8-ai` (working tree as found, including other sessions' uncommitted edits) · No source files changed.

## Method
- `php artisan route:list --json -v` (PHP 8.4) gave every `/api/v1` route with its resolved middleware: 845 routes. 743 are staff routes (`auth:sanctum`), 24 are shopper routes (`auth:customer`) and 78 need no login (storefront, health, staff login/PIN, the till-terminal probe, the Meta OAuth callback).
- 652 staff routes have `can:` middleware. For the other 91, I read the controller or action: 15 use `EnsurePlatformAdmin`, 17 are self-service (auth/profile/notifications) and the remaining 59 check permissions in code (`Gate::any`, `canAny`, `requireAny`, presenter `scopeVisible`/`assertVisible`, action checks).
- Gate::before only grants catalog permissions. Every `can:` value is in the catalog except `attributes.read`, which is a `Gate::define` (products.view | attributes.manage).
- Frontend: I compared `app/navigation.ts` and `app/routes.tsx` (`guarded()` / `RequirePermission`), the tab configs, and the API calls of the screens below with the endpoint guards.

## Summary

| Severity | Count |
|---|---|
| OPEN (staff route with no guard, not meant to be open) | 0 |
| WEAK (guard weaker than the data) | 2 |
| UI (nav/route guard does not match the endpoints) | 6 |
| BRANCH (not limited to accessible branches) | 3 |

Every built-in role works end to end. Most UI findings only affect custom roles with unusual permission combinations. That matters for AC1/AC2, because per-user overrides and the matrix screen will make those combinations common.

## OPEN: none

Guards for all 91 staff routes without `can:` were found in code:
- **Self-service:** `auth/*` (me, logout, password, tokens, 2FA, login-activity, pin/verify), `profile/*`, `notifications*`, `hr/me`, `hr/me/payslips*` (own linked employee), `hr/attendance/clock` (self, or another employee needs `attendance.manage` + branch).
- **Reference data:** `geography/divisions|districts`. This is open to any staff user, which is harmless.
- **Checked in the controller:**
  - `cash-registers` GET: any of `cash_registers.*` + branch filter.
  - `register-sessions` index/show: `.view` + branch, or `.operate` for own sessions only.
  - `register-sessions/{id}/close`: own session, or `cash_registers.manage`, plus branch.
  - `pos/drawer-openings` GET: `cash_registers.view` | `pos.no_sale`.
  - `sales` index/show: `sales.view` + branch, or `pos.sell` for own sales.
  - `return-reasons` GET: any of `returns.*`.
  - `customers/{id}/statement`: `sales.view` | `payments.view`.
  - `customers/{id}/due-reminder`: `customers.manage` | `payments.collect`.
  - `loyalty/*` GET: `loyalty.*` | `customers.view` | `pos.sell`.
  - `inventory/stocktakes*` GET: `inventory.view` | `inventory.stocktake`, plus branch.
  - `imports*`: per import type permission.
  - `reports`, `reports/{key}`: per report permission.
  - `hr/employees`, `leave-*`, `leave-types`, `settings`: any-of checks + branch.
  - `purchasing/approvals`, `approval-settings` GET, `requisitions*`, `orders/{id}/approve|reject`: `requireAny`.
  - `shipping/areas|couriers|zones` GET: `shipping.manage` | `web_orders.view`.
  - `web-orders/quote`: create | edit.
  - `web-orders/{id}/cancel`: manage | refund.

The new routes are guarded:
- **WAL1:** no new routes. Wallet fields ride on checkout, payments and organization, which are already guarded.
- **REG1:** `cash-registers` PUT (close controls) needs `cash_registers.manage`. Safe drops go through `register-sessions/{id}/cash-movements` (`cash_registers.operate`). `register_close` approval needs an approver with `cash_registers.manage`, and blind close is enforced on the server in `PaymentsPresenter::sessionReport`.
- **ACC3:** `accounting/mappings` GET needs `accounting.view`; PUT needs `accounting.manage` plus all-branch access. `accounting/statements/{statement}` needs `accounting.view` and uses `BranchScope`.
- **Cms/Storefront:** all routes have `can:`. HTML-mode pages need `storefront.custom_html` and page CSS needs `storefront.custom_css` (checked in `SavePage`).

The public routes cannot reach staff data. They resolve the organization from the storefront host (`ResolveStorefront`), and shopper routes use the `customer` guard.

## WEAK

| Module | Method + path | Current guard | Finding | Suggested fix |
|---|---|---|---|---|
| Purchasing | GET `purchasing/requisitions/estimates`; GET `purchasing/requisitions/{id}` (`estimated_unit_cost`) | `requireAny(purchases.view, purchases.request, purchases.approve, purchases.approve_high)` | The **Cashier** role has `purchases.request`. These endpoints return estimated unit costs: supplier catalog cost, last goods-receipt cost or the variant purchase price. The cashier sees this cost data without `products.view_cost`. | Return estimates and line costs only with `products.view_cost` or `purchases.view`. Otherwise send `null`, like `SaleController` does with cost. |
| Sales / Payments (REG1) | GET `sales/summary` | `can:sales.view` | The **Cashier** role has `sales.view`. The summary shows the day's money per payment method for their branches. That reveals cash taken, so a blind-close cashier can work out the expected drawer cash, which defeats REG1's blind close. | Hide the per-method money block unless the user holds `cash_registers.view` or `reports.view`. Or drop `sales.view` from Cashier: `pos.sell` already gives them their own sales list. |

## UI (nav / route guard vs endpoints)

| Screen | Current guard | Endpoint guard | Finding | Suggested fix |
|---|---|---|---|---|
| Media picker (`features/media/components/media-picker.tsx`), used by the content rich-text editor, blog/page editors, storefront banners/menus/theme/size guides, the store builder and online-catalog taxonomy | Screen guards: `cms.manage`, `storefront.view/manage`, `online_catalog.view/manage` | GET/POST `media` needs `media.manage` | The picker is shown without checking `media.manage`. Only the social post composer checks it. A role with `cms.manage`, `storefront.manage` or `online_catalog.manage` but no `media.manage` gets a 403 when inserting an image. Built-in roles are fine: Online Store Manager has `media.*`. | Hide or disable the picker without `media.manage`, like `post-composer`. Or let GET `media` also accept `storefront.manage`, `cms.manage`, `online_catalog.manage` and `products.manage`. |
| Register close: variance approval (`registers/components/session-dialogs.tsx` `VarianceApproval`) | Close is offered to the session owner (`cash_registers.operate`) | `branches` GET needs `branches.view`; `pos/approvers` and `pos/approvals` need `pos.sell` | An operator without `pos.sell` or `branches.view`, such as a back-office cash desk, cannot get the manager approval a large variance needs, so they cannot close their session. | For `action=register_close`, accept `cash_registers.operate` on `pos/approvers` and `pos/approvals` (check in the controller). Take the store or branch from the session instead of GET `branches`. |
| HR → Settings tab / `hr/settings` route | `hr.manage` (the HR nav entry also accepts `hr.manage`) | GET `hr/settings` needs `hr.view` or `payroll.view` | A role with `hr.manage` but no `hr.view` sees the HR nav and the Settings tab, but the page load returns 403. | GET should also accept `hr.manage` and `payroll.manage`. Or make the tab guard `hr.view` + `hr.manage`. |
| HR → My payslips (`hr/payslips`) and My leave | `leave.request` | `hr/me/payslips` needs only a linked employee | A linked employee whose role lacks `leave.request` cannot reach their own payslips, although the API allows it. | Show the tab and route for any linked employee (from `hr/me`), or document that `leave.request` is the "staff self-service" permission. |
| Store builder → Pages, Reviews tab (`store-builder/pages/pages-page.tsx`) | Fetches the review queue when the user has `storefront.publish` | GET `storefront/builder/reviews` needs `storefront.manage` | A user with `storefront.publish` but no `storefront.manage` gets a 403 on the queue. Approving and sending back also need manage + publish. | Enable the query on `storefront.manage` && `storefront.publish`. |
| POS customer picker and new-customer duplicate check (`pos/components/customer-picker.tsx`, `new-customer-dialog.tsx`) | `pos.sell` (and `customers.create` for the dialog) | GET `customers` needs `customers.view` | A role with `pos.sell` but no `customers.view` gets a 403 when searching customers at the till. Built-in Cashier is fine. | Gate the picker on `can('customers.view')`, or add `customers.view` to the till's minimum permission set in the AC2 matrix. |

I checked these and they match: `hr/advances` (give/cancel need `payroll.manage` + `payroll.pay`, and the page uses `.every`), `organization` (sections gated per permission), `web-orders/new` (customer search gated on `customers.view`), `cash-registers/sessions` (route excludes manage-only users, like the API), `inventory/valuation` and the product editor (both need `products.view_cost`), and requisitions (supplier picker gated on `suppliers.view`).

## BRANCH

| Module | Method + path | Current guard | Finding | Suggested fix |
|---|---|---|---|---|
| Users | GET `users`, GET `users/{user}` | `can:users.view` | Results are not limited to `accessibleBranchIds()`. A Branch Manager (`users.view`, branch-limited) sees every user in the organization with their email, roles and branches. Writes are protected by the escalation guard. | When `accessibleBranchIds()` is not null, limit results to users with a membership in those branches. Return 404 on show for others. Relevant to AC1 (branch roles). |
| Sales | GET `customers/{id}/statement` | `sales.view` \| `payments.view` | The statement (`Sales\Application\Queries\CustomerAccount::statement`) is scoped only by organization. A branch-limited user sees the customer's invoices and payments from every branch. | If per-branch privacy is wanted, filter lines by accessible branches but keep the balance org-wide. Customers are org-level by design, so this needs an owner decision. |
| Pos / Payments (REG1) | POST `pos/approvals` (`register_close`) | `can:pos.sell`; the approver needs `cash_registers.manage` in the branch of `store_id` | `GiveApproval` checks that `details.session_id` exists in the org, but not that the session's branch matches the branch of `store_id`. A requester with access to two branches could get a manager of branch A to approve a close in branch B. | In `GiveApproval` for `REGISTER_CLOSE`, require `session.branch_id === store.branch_id`. Or derive the store from the session. |

## Unsure / notes
- **Store builder `custom_html` element:** it is saved with `storefront.manage` only. Its HTML goes through `HtmlSanitizer`, which strips scripts, event handlers and iframes, so it is probably safe. But CMS pages require `storefront.custom_html` for HTML mode, which is inconsistent. The owner should decide whether the builder element should need it too.
- **`accounting.view` exposes the financial statements** (P&L, balance sheet, cash flow) without `reports.financial`. This is consistent for built-in roles, since Branch Manager has both. The AC2 matrix should present `accounting.view` as a financial permission.
- **`/system-status` nav entry has no permission on purpose:** it shows public health only, and platform admins get the operations view. The public `GET health` also returns `environment`, which is minor information disclosure.
- **Not branch-scoped, possibly by design:** `audit-logs` (`audit.view`, Accountant/Admin) and `gift-cards` (organization-level instruments).
- **Concurrent edits:** another session is editing Users. `UserController@index` already has an "AC1: also users holding the role in a branch" filter. Findings reflect the files as read on 2026-12-12.
- **Not checked:** I did not verify branch scope on every guarded GET (about 650 routes). I checked HR, Sales, Payments, Accounting, Inventory stocktakes, Purchasing approvals and Users. Scratch data is in the session scratchpad (`routes.tsv`, the full route/guard table) and is not part of the repo.
