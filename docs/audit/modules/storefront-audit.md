# Module audit 17: Public storefront (customer site)

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `dfac85ba`)
- **Status:** audited; row 1 approved, implemented and committed (section 8).
- **Method:** I read the code by risk area: who can see or change a cart, address, order, return, review or payment claim; sign-in and password reset; order tracking; and the shopper's language. I then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-storefront-probe.log`). I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `store/cart*` (cart, items, coupon, clear), `store/wishlist*`; `store/account/*` (register, login, logout, forgot / reset password, e-mail verification, `otp/*`, profile, phone, password, addresses); `store/checkout*` (options, preview, place, direct, phone verify); `store/orders/track`, `store/orders/{number}`, `store/orders/{number}/payment-claims`; `store/account/orders*`, `store/account/returns*`, `store/account/reviews*`; `store/products/{slug}/reviews|questions` |
| Backend read | `Cart`: `CartController`, `ShoppingCart` (`update`, `remove`, `ownerQuery`), `Wishlists`. `CustomerAccounts`: `AccountController`, `AddressController`, `CustomerAddressBook`, `CustomerSession`, `PasswordResets`, `PhoneSignIn`, `CustomerProfile`, `RegisterCustomerRequest`, `NormalizesMobile`. `Orders`: `StoreOrderController`, `OrderTracking`, `StorePaymentClaimController`, `AccountOrderController`, `AccountReturnController`, `PlaceOrder` (validation). `Reviews`: `CustomerReviews`. `Storefront`: `ResolveStorefront`, `LocaleContext`. `Authentication`: `ApplyStaffLocale` (for comparison). `Shared`: `TenantUnique`. `lang/bn.json`, `lang/bn/validation.php` |
| Frontend read | `storefront/http.ts`, `form-errors.ts`, `i18n/locale.ts`; `account/*` (sign-in, register, profile, password, addresses); `cart/quantity.ts`, `cart/coupon-messages.ts`; `checkout/checkout-page.tsx`, `checkout/placement-errors.ts`; `orders/*` (account orders, returns, track order); `wishlist/wishlist-button.tsx`; `pages/listing-page.tsx` |

## 2. What is already in good shape

- **Carts belong to their owner.** A cart is found by the signed-in customer, or by the hash of the guest cookie (with an expiry). Changing or removing a line looks it up inside that cart only, so another shopper's line ID gives 404. The wishlist works the same way.
- **Addresses, orders, returns and reviews belong to the customer.** Every lookup is scoped to the signed-in customer's ID. Another customer's address, order, return or review gives 404. `Order` also carries the organization scope.
- **Order pages for guests.** The order page needs the signed-in owner or the order's secret token (stored hashed, compared in constant time). Anything else gives 404. The payment-claim form uses the same check, or the number plus phone from the track page.
- **Order tracking** needs the order number and the phone it was placed with. A wrong pair and an unknown number give the same 404. It is limited to 10 lookups a minute per IP.
- **Sign-in.**
  - A wrong password and a disabled account give the same `INVALID_CREDENTIALS`.
  - The password check also runs for unknown e-mails, against a dummy hash, so timing gives nothing away.
  - The session ID is regenerated on sign-in. Sign-out does not end a staff session in the same browser.
  - Sign-in, registration, password reset and one-time-code routes have their own throttle.
- **Reviews** are only possible after an order with the product was delivered. There is one review per product, also under parallel submits (unique index). New reviews wait for moderation.
- **Checkout** is idempotent, and the server recomputes every total (`TOTAL_CHANGED` returns the fresh preview).
- **Refusals are translated in the app.** The storefront maps each business refusal code to its own English and Bangla text: cart, coupon, checkout, wishlist, sign-in, one-time codes and links.
- **Lists keep their state in the URL.** This covers shop listings (filters, sort, page), account orders (`?status=&page=`) and returns (`?page=`). The track page takes `?number=` from the order SMS.

## 3. Findings

### SF-01: Medium (i18n). On a Bangla store, the server's field messages stay in English

**What the shopper sees.** On a store with Bangla on, a shopper browsing in Bangla still gets English text under form fields whenever the server rejects a value. Examples:
- registering with an e-mail that already has an account: "The email has already been taken.";
- a wrong current password on the password page: "The current password is incorrect.";
- an expired reset link;
- at checkout, a saved address or pickup point that no longer qualifies;
- in the cart, a quantity over the limit or a part quantity of a whole-unit product.

The rest of the page is in Bangla.

**Evidence.**
- Probe on a store with Bangla on, every request with `?lang=bn` (`.claude/reports/audit-storefront-probe.log`):
  - `POST /store/account/register` → "The name field is required.", "The email field must be a valid email address.", "The password field must be at least 8 characters.";
  - `POST /store/cart/items` → "The quantity field must be a number.";
  - `GET /store/orders/track` → "The number field is required.".
- The app shows these texts as they are:
  - `applyServerErrors` puts them under the fields of every account form (`storefront/form-errors.ts`);
  - checkout shows them through `translateMessage`, which returns non-key text unchanged;
  - the cart quantity box (`cart/quantity.ts`) and the wishlist button show them directly.
  
  Both of those last two files say in a comment that the server "answers in the request's language when it can". It does not.

**Root cause.**
- `ResolveStorefront` works out the shopper's language (`?lang=`, cookie, store default) into `LocaleContext`. That drives product names, pages and the store's own e-mails, but it never sets Laravel's locale, so `lang/bn/validation.php` is not used.
- `ApplyStaffLocale` does this for staff only. Its comment says storefront routes are "left alone".
- Separately, a few shopper messages are plain English strings that are not passed through `__()`:
  - `Wishlists::add`;
  - `ShoppingCart` quantity rules;
  - `CustomerProfile` current password;
  - `PasswordResets` token;
  - `PhoneAccountController` and `NormalizesMobile` phone format;
  - `PlaceOrder` pickup point, saved address and district.
  
  The phone-format text already has a Bangla entry in `lang/bn.json`, but nothing uses it.

**Solution (recommended).**
1. In the storefront middleware, set Laravel's locale to the resolved shopper language for the request, and restore it afterwards, the same way `ApplyStaffLocale` does.
2. Pass the shopper-facing literal messages above through `__()`, and add their Bangla entries to `lang/bn.json`. Add `lang/bn/validation.php` attribute names for shopper fields that lack one, such as `quantity`, `variant_id` and `number`.
3. Correct the two frontend comments. No frontend logic change is needed, because the app already shows the server's field text.

**What does not change.**
- English stores and `?lang=en` get exactly the same texts as today.
- Error codes, status codes and response shapes are unchanged.
- Shopper e-mails are queued, and queued jobs already run in the default locale (`AuthenticationServiceProvider::runJobsInTheDefaultLocale`). Their language still comes from `LocaleContext` and the order, as now.
- Staff alerts raised during checkout (new order, cancelled, return requested, question) are database notifications that store data, not translated text.

**Files.**
- `backend/app/Modules/Storefront/Presentation/Http/Middleware/ResolveStorefront.php`, or a small middleware next to it;
- `Cart/Application/Actions/{ShoppingCart,Wishlists}.php`;
- `CustomerAccounts/Application/Actions/{CustomerProfile,PasswordResets}.php`;
- `CustomerAccounts/Presentation/Http/Controllers/PhoneAccountController.php` and `Requests/NormalizesMobile.php`;
- `Orders/Application/Actions/PlaceOrder.php`;
- `lang/bn.json`, `lang/bn/validation.php`;
- `frontend/src/storefront/cart/quantity.ts`, `wishlist/wishlist-button.tsx` (comments only).

**API / DB change.** None. The message language now follows `?lang=` on storefront requests.

**Risk.** Low. The shopper flows run through the server's translations only for message text. I will rerun Storefront, Cart, CustomerAccounts, Orders, Reviews and OnlineCatalog to catch any test that asserts an English field message under `?lang=bn`.

**Tests.**
- New feature test: with `?lang=bn`, register (missing fields, duplicate e-mail), the cart quantity limit, order tracking and wishlist give Bangla field messages; the same requests with `?lang=en` or no `lang` give today's English texts.
- After a Bangla request, a queued customer e-mail is still built in the default locale.

## 4. Not issues (checked and ruled out)

- **Another shopper's cart line, address, order, return or review:** all give 404 (section 2).
- **Guessing order numbers on the order page:** the page needs the owner or a random token. Number plus phone on the track page is limited to 10 tries a minute per IP.
- **Account enumeration on sign-in:** the answer and the timing are the same for unknown e-mails, wrong passwords and disabled accounts.
- **Duplicate e-mail on registration** says the e-mail is taken. This is the usual trade-off for a shop, and the route is throttled. Left as is.
- **Refusal codes in Bangla:** the storefront already has its own text per code (section 2). Only field validation texts are affected (SF-01).
- **Listing, order and return filters:** kept in the URL (section 2).

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | SF-01 | Storefront requests use the shopper's language for server messages; shopper literal messages go through `__()` with Bangla entries; missing attribute names; two comments corrected. Tests. | None |

## 6. Baseline test results (executed 2026-12-22, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Cart, CustomerAccounts, Reviews, Storefront (`pos_test`) | 932 passed (61407 assertions) | `.claude/reports/audit-storefront-phpunit.log` |
| Vitest `src/storefront` | 1218 passed (98 files) | `.claude/reports/audit-storefront-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-storefront-probe.log` |

The probe ran before the backend baseline, not at the same time.

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. SF-01: is it acceptable that the Bangla store now shows Laravel's Bangla validation texts? These are the same texts staff already see in the admin in Bangla.

## 8. Implementation results (row 1, 2026-12-22)

| Finding | As built | Main files |
|---|---|---|
| SF-01 | `ResolveStorefront` sets Laravel's locale to the shopper's resolved language for the request and restores it afterwards. JSON requests take it from `?lang=`, otherwise the store default; this is the language that already drives the content. Nine shopper messages that were plain strings now go through `__()`: cart whole units and the maximum quantity, wishlist "not available", current password, reset link, phone format (two places), pickup point, saved address and district. Five Bangla texts were added to `lang/bn.json`; the other four already existed but were unused. Fifteen shopper field names were added to `lang/bn/validation.php`, such as `recipient_name`, `postcode`, `pickup_point_id`, `number` and `sender_phone`. The form-submission e-mail to staff is sent during the shopper's request, so it is now built in the default locale explicitly (`->locale(config('app.locale'))`). No frontend change was needed: every `/store/*` call already sends `?lang=`, and the app shows the server's field text. The two frontend comments that said so are now true. | `backend/app/Modules/Storefront/Presentation/Http/Middleware/ResolveStorefront.php`, `Storefront/Infrastructure/Notifications/SendFormSubmissionNotifications.php`, `Cart/Application/Actions/{ShoppingCart,Wishlists}.php`, `CustomerAccounts/Application/Actions/{CustomerProfile,PasswordResets}.php`, `CustomerAccounts/Presentation/Http/{Controllers/PhoneAccountController,Requests/NormalizesMobile}.php`, `Orders/Application/Actions/PlaceOrder.php`, `backend/lang/bn.json`, `backend/lang/bn/validation.php` |

**A test changed with the behaviour.** `Authentication/Tests/Feature/StaffLocaleTest::test_the_storefront_is_unaffected` sent the shopper's `?lang=bn` and expected English. Under SF-01 that request is Bangla by design. The test now sends no `lang`, which keeps its purpose: a staff user's language and `X-Locale` never change storefront messages. The `ApplyStaffLocale` comment now points to `ResolveStorefront`.

| Check | Result | Log |
|---|---|---|
| New `Storefront/Tests/Feature/ShopperMessageLanguageTest` (2 tests), with `?lang=bn` on a store with Bangla on. Covered: registration (required, e-mail format, an e-mail already taken), cart whole units and maximum, order tracking, wrong current password, wishlist. Each gives the Bangla text. With `?lang=en`, or no `lang`, the texts are English as before. The locale is `en` again after each request, and the confirmation e-mail is queued with no request locale. `StoreBuilderFormsTest` now also checks that the three form e-mails, one sent during a `?lang=bn` request, are built in `en`. | 8 passed (with `StoreBuilderFormsTest`) | `.claude/reports/fix-sf-phpunit-new.log` |
| Pint (Storefront, Cart, CustomerAccounts, `PlaceOrder`, Authentication files) | passed | `fix-sf-pint.log` |
| Backend Storefront, Cart, CustomerAccounts, Reviews, Orders, OnlineCatalog, Cms, Shared, Authentication, AI (`pos_test`) | 1590 passed, 1 skipped, 2 failed (1593). Failure 1: `StaffLocaleTest` above, now fixed. Failure 2: `RouteGuardsTest`, which existed before this change (see below). | `fix-sf-phpunit.log` |
| Rerun: `StaffLocaleTest`, `ShopperMessageLanguageTest`, `RouteGuardsTest` | 12 passed; `RouteGuardsTest` fails as before | `fix-sf-phpunit-rerun.log` |

**Failure that existed before, not part of this change.** `Shared/Tests/Feature/RouteGuardsTest` lists three routes that are not in its public or controller-authorized lists:
- `GET store/geo/thanas` and `GET geography/thanas`, added by `4c71bbd1` (TH1, 2026-12-20);
- `POST courier-webhooks/{courierId}`, added by `dfc0d19e` (SHIP1, 2026-12-20).

This change touches no route. Adding the three routes to the test's lists, each with its reason, is a follow-up for those features. *Update:* done afterwards. `store/geo/thanas` and `geography/thanas` join their divisions and districts entries. `courier-webhooks/{courierId}` has its own entry: the courier's webhook token is compared in constant time, an unset token is never accepted, and the route is throttled to 120 a minute. Shared suite passed (`.claude/reports/fix-rg-shared.log`).

No DB change and no migration. No new error code. Docs: CHANGELOG, `docs/API_DOCUMENTATION.md` (language of a request). Not run: the frontend suites (nothing changed there), and Playwright (off by default). Not tried in a real browser.
