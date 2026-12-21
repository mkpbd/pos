# Module audit 12: Online store (admin)

- **Date:** 2026-12-21 · branch `phase-8-ai` (HEAD `d855658a`)
- **Status:** fix plan rows 1–2 **implemented** on 2026-12-22 (fix A for OS-01, with pickup points in OS-02; row 3 not done). See section 8.
- **Method:** I read the code, then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-store-probe.log`). I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `storefront/*` (settings, domains, theme and theme drafts, custom CSS, menus, homepage, banners, festivals, size guides, redirects, SEO), `storefront/builder/*` (documents, publishing, schedules, reviews, templates, edit locks), `forms/*`, online catalog (web listings, web categories and brands, AI help), `payment-gateways/*`; public `store/*` resolution and the storefront web shell |
| Backend read | `Storefront/Presentation/Routes/api.php` and `web.php` (permissions per group); `StorefrontAdminController` (settings, domains, custom CSS); `ResolveStorefront` middleware (host → organization); `SaveTheme` + `Domain/CustomCssPolicy`; `PrepareBuilderContent`; `BuilderReviewController` / `BuilderReviews`; `RedirectController`; `OnlinePayments/.../PaymentGatewayController` and model; `Shipping/.../PickupPointController` (for OS-02); `config/pos.php` (`registration_enabled`, `frontend_url`) |
| Frontend read | `storefront/pages/*` (settings, menus, redirects), `store-builder/pages/*` (pages list, dialogs), `online-catalog/pages/*` |

## 2. What is already in good shape

- **Permissions.** Every admin route sits under `storefront.view`, `storefront.manage` or `storefront.publish` (publishing, schedules, review approval, publish-all), `forms.view` / `forms.manage`, or `payment_gateways.manage`. Builder publishing also takes the document's edit lock.
- **Custom CSS** needs `storefront.custom_css` (kept with the Organization Admin, ADR-016) and passes `CustomCssPolicy`, which refuses `<`, `@import`, `expression(`, `javascript:`, `vbscript:`, `behavior:`, `-moz-binding`, `@charset` and `@namespace`.
- **Builder content** is sanitized element by element in `PrepareBuilderContent` before it is stored.
- **Payment gateways** are the offline methods only (bank transfer, cash on delivery, Send Money): no secret keys are stored or returned.
- **Redirects** validate both paths, refuse reserved store pages, live pages and loops, and allow an external `https` target on purpose (the merchant's choice).
- **Closed or suspended stores** answer 404 on their host; only signed-in staff of that organization with `storefront.view` may preview a closed store.
- **List state.** The redirects list keeps its page in the URL and resets it when the search or source changes; editing is in a dialog, so there is no detail page to come back from. The pages list keeps its tab in the URL.

## 3. Findings

### OS-01: High (security). Any shop can claim any host name, including the platform's own

`POST /storefront/domains` accepts any well-formed host that no other shop holds yet. There is no reserved list and no proof that the shop owns the domain. `ResolveStorefront` then serves that shop for every request on the host, and the storefront web shell answers every path except `api`, `sanctum`, `storage`, `admin`, `docs` and `up`.

**Evidence** (probe; `app.url` is `localhost` in tests):

```
A claims app host => 201
A claims unrelated company host => 201
GET / on app host => 200 shows Shop A=yes
```

So any user with `storefront.manage` in any organization can do two things:

1. Take the platform's own host. Its home page and every other non-admin path then show their shop, which is a phishing surface on the platform's trusted domain.
2. Squat on another business's domain before that business adds it. If the business's DNS already points at the platform, visitors see the squatter's shop.

Self-registration is off by default (`POS_REGISTRATION_ENABLED=false`), so on a default install only organizations created by the platform admin can do this. With registration on, anyone can.

- **Fix A (recommended): reserve the platform's hosts.** Adding or changing a domain refuses (422 on `host`) these hosts and any name under them:
  - the hosts of `app.url` and `pos.frontend_url`;
  - the hosts in `sanctum.stateful`;
  - a new optional `POS_RESERVED_HOSTS` list (comma-separated, for extra platform names).

  **Single-domain installs:** the deployment guide supports a shop and its back office on one host. Such an install sets a new `POS_STORE_ON_APP_HOST=true`, which lets that host be used as a shop domain (the other reserved names stay refused). The check runs only when a domain is added or changed, so existing domains keep serving either way. Upgrading single-domain installs only need the setting if they later re-add their domain. No DB change. A read-only check lists existing domains that would now be reserved, so they can be reviewed before deploying.
- **Fix B (optional, larger, needs a schema change): prove domain ownership.** Each new domain gets a verification token. It serves only after the shop publishes a DNS TXT record and presses *Verify*. Existing domains would be marked verified, so live shops keep working. This needs two new columns on `storefront_domains` (a migration), a DNS lookup and a settings UI. I recommend it only if self-registration will be turned on.
- **Files (A):** `Storefront/Presentation/Http/Controllers/StorefrontAdminController.php` (store and update domain), a small `ReservedHosts` rule in Storefront, `config/pos.php`, `.env.example`, `docs/DEPLOYMENT_GUIDE.md`, tests, API docs.

### OS-02: Medium (access control). Branch-limited staff can move online stock and orders to any branch

The storefront's fulfilment store decides which store's stock web orders take. Since WS-01, it also decides which branch owns them. Pickup points do the same for pickup orders. Anyone with `storefront.manage` can change the fulfilment store (and anyone with `shipping.manage` can add a pickup point) to any active store of the organization, whatever their branches.

**Evidence** (probe; an Online Store Manager limited to branch `B2`):

```
B2-only OSM moves fulfilment MAIN -> B2 store => 200
B2-only OSM sets fulfilment to MAIN store (not their branch) => 200
```

So a manager of one branch can point the whole online store at another branch's stock, or pull it into their own branch, and its orders follow. Accounting refuses the same kind of organization-wide change from a branch-limited user (AC-01).

- **Fix (recommended):**
  - Changing `fulfilment_store_id` needs access to every branch: 403 otherwise, like AC-01. Other storefront settings are unchanged.
  - Creating, changing or deleting a pickup point needs access to its store's branch (both the old and the new store when it moves): 403 otherwise. This part touches the Shipping module, because the rule is the same one.
- **Files:** `StorefrontAdminController::updateSettings` (or `SaveStorefrontSettings`), `Shipping/Presentation/Http/Controllers/PickupPointController.php`, tests, API docs. Frontend: none needed. The existing error text shows the 403 message.
- **DB change:** none.

## 4. Not issues (checked and ruled out)

- **A builder review approved by the person who sent it:** approving needs `storefront.publish`, and anyone with that permission can publish directly anyway, so a self-approval check would add nothing.
- **Stored scripts through custom CSS or builder blocks:** see section 2.
- **Gateway credentials in the API:** none are stored.
- **External redirect targets:** intended. Only shop staff with `storefront.manage` can create them, and they apply only to that shop's host.
- **Admin list filters lost on navigation:** see section 2. There is no list-to-detail flow that loses state in this module.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | OS-01 (A) | Refuse platform hosts (app URL, frontend URL, Sanctum stateful hosts, optional `POS_RESERVED_HOSTS`) and their sub-domains when adding or changing a shop domain; `POS_STORE_ON_APP_HOST=true` allows the app host for single-domain installs. Tests, deployment guide note. Read-only pre-deploy check for existing domains. | None |
| 2 | OS-02 | Changing the fulfilment store needs all-branch access; pickup point writes need access to the store's branch. Tests. | None |
| 3 | OS-01 (B), optional | DNS TXT ownership verification for new domains; existing domains marked verified. | **Yes**: two columns on `storefront_domains` |

## 6. Baseline test results (executed 2026-12-21, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Storefront + OnlineCatalog tests (`pos_test`; OnlinePayments has no test folder, and its gateway endpoints are covered by Orders and OnlineCatalog tests) | 939 passed (61824 assertions) | `.claude/reports/audit-store-phpunit.log` |
| Vitest storefront, store-builder, online-catalog, online-payments | 1515 passed, 3 skipped (187 files) | `.claude/reports/audit-store-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-store-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. OS-01: fix A only (recommended), or A and B? Also: is `POS_STORE_ON_APP_HOST` (default off) the right default? Off protects multi-shop installs; a new single-domain install must turn it on before adding its domain. B is the full answer if self-registration will be enabled, but it changes the schema and adds a verification step for merchants.
2. OS-02: should pickup points (Shipping module) be included in this fix, as recommended, or left for a separate change?

## 8. Implementation results (rows 1–2, 2026-12-22)

Open items: OS-01 fix A only, with `POS_STORE_ON_APP_HOST` off by default. OS-02 includes pickup points. Row 3 (domain ownership verification) is not done.

| Finding | As built | Main files |
|---|---|---|
| OS-01 | New `Storefront\Application\Support\ReservedHosts`. It reserves the hosts of `app.url`, `pos.frontend_url` and `sanctum.stateful` (with ports and schemes stripped), plus `pos.reserved_hosts` (`POS_RESERVED_HOSTS`), and every name under them. `POST /storefront/domains` refuses such a host with a `host` validation error. `pos.store_on_app_host` (`POS_STORE_ON_APP_HOST`, default false) leaves the platform's own hosts out for single-shop installs; the explicit list still applies. A domain's host cannot be changed after creation, so the check runs on add only. | `backend/app/Modules/Storefront/Application/Support/ReservedHosts.php` (new), `Presentation/Http/Controllers/StorefrontAdminController.php`, `config/pos.php`, `.env.example`, `docs/DEPLOYMENT_GUIDE.md` |
| OS-02 | `PATCH /storefront/settings` answers 403 when `fulfilment_store_id` changes (to another store or to null) and the user cannot access every branch. Re-sending the current value is not a change, so the settings form keeps working for everyone. `PickupPointController` checks `canAccessBranch` on the store's branch when creating, changing (current store, and the new one when `store_id` changes) and deleting: 403 otherwise. The list stays readable. | `StorefrontAdminController.php`, `backend/app/Modules/Shipping/Presentation/Http/Controllers/PickupPointController.php` |

**Change from the plan: loopback names are never platform hosts.** Sanctum's default stateful list contains `localhost`, `127.0.0.1` and `::1`, and local development serves its demo shops on `*.shop.localhost`. A read-only check of the local `pos` database showed 7 of its 8 shop domains under `localhost`. Reserving those names would only block developers, because nobody outside a machine can reach them. So `localhost`, `*.localhost`, `127.*` and `::1` are dropped from the derived platform hosts. A name in `POS_RESERVED_HOSTS` is always refused.

**Pre-deploy check (read-only).** This lists existing domains that the rule would now refuse. They keep serving; the list is for review only:

```
php artisan tinker --execute='foreach (DB::table("storefront_domains")->pluck("host") as $h) { if (($r = App\Modules\Storefront\Application\Support\ReservedHosts::covering($h)) !== null) echo $h, " -> ", $r, PHP_EOL; }'
```

| Check | Result | Log |
|---|---|---|
| New `OnlineStoreAuditFixesTest` (3 tests). Reserved hosts: the app, frontend and explicit hosts and the names under them are refused; look-alike names, `kids.shop.localhost` and `127.0.0.1` are accepted; nothing serves on the app host; with `POS_STORE_ON_APP_HOST` the app host and its `www` are accepted but the explicit list is still refused. Fulfilment store: a B2-only manager gets 403 moving it or clearing it and 200 re-sending the current value with other settings, and the same user granted `branches.access_all` can change it. Pickup points: a B2-only manager gets 403 adding at, changing or deleting the main store's point, can manage a B2 point, and can still read the full list | 3 passed (55 assertions) | `.claude/reports/fix-os-phpunit-new.log` (the same log holds the re-run below) |
| Re-run of the tests the first regression caught, with the new test: `StoreBuilderLocalPreviewTest` (adds `shop.localhost`, which led to the loopback exception) and `RegistrationTest` (reads `.env.example`, whose line endings my edit had changed; restored to LF) | 13 passed (111 assertions) | `fix-os-phpunit-new.log` |
| Backend Storefront + OnlineCatalog + Shipping + Orders + Authentication (`pos_test`) | 1239 passed (69238 assertions) | `fix-os-phpunit.log` |
| Pint | passed | (console) |
| Pre-deploy check on the local `pos` database (read-only) | no existing domain is reserved | (console) |

No frontend change: a refused change shows the server's 403 message through the existing error handling. No DB change and no migration. Not run: Playwright (off by default), the frontend suites (nothing changed there). Not tried in a real browser.
