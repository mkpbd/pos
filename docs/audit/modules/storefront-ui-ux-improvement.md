# UI/UX improvement 17: Public storefront (customer site)

- **Date:** 2026-12-23 · branch `phase-8-ai` (HEAD `4cb8c651`)
- **Status:** rows 1–3 approved and implemented (2026-12-23); not committed yet. Results in section 8.
- **Scope of this pass.** The customer's path through the shop:
  - shopping: shop, search, category, brand, product, quick view, wishlist;
  - buying: cart (page and drawer), checkout, order confirmation, order tracking, receipt;
  - customer account: sign in, register, password reset, profile and password, addresses, orders, returns, my reviews.

  The work these pages are used for: **find a product → put it in the cart → check out → follow the order → come back (account, returns, reviews)**.

  Not in this pass: theme rendering (`builder/`, `sections/`, `effects/`, `demos/`), already reviewed with the store builder in module 12; landing pages and the assistant.
- **Method:**
  - I counted, per file, the helpers the 71 non-test files of `account`, `cart`, `catalog`, `checkout`, `orders`, `pages`, `wishlist`, `reviews` and `receipts` use: required/optional marking, leave guards, saved drafts, confirm windows, outside-click guards, empty states, live regions, error focus.
  - I read the checkout page, the account and sign-in forms, the address, review, return, cancel-order and cancel-return windows, the cart lines and every list's empty state.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

Everyone may use the shopping and buying pages; the account pages need a signed-in customer.

| Page | Route | Used for |
|---|---|---|
| Shop, search, category, brand | `/shop`, `/search`, `/category/:slug`, `/brand/:slug` | browse and filter |
| Product | `/product/:slug` | choose options, add to cart, reviews and questions |
| Cart, wishlist | `/cart`, `/wishlist` (and the cart drawer) | change quantities, coupons |
| Checkout | `/checkout` | contact, address, delivery, payment |
| Order, tracking, receipt | `/order/:number`, `/track-order`, `/receipt/:token` | follow an order |
| Sign in, register, password reset | `/account/login`, `/account/register`, … | get into the account |
| Account | `/account`, `/account/profile`, `/account/addresses` | details, password, saved addresses |
| My orders, returns, reviews | `/account/orders`, `/account/returns`, `/account/reviews` | cancel, ask for a return, review |

## 2. What already works well (keep it)

- **Checkout keeps a draft.** What the customer types is saved per customer (or guest) as they type and restored on return, so a stray link does not lose it; the draft is cleared after the order is placed.
- **Checkout puts the focus on the first wrong field**, or on the problem message, after a failed attempt.
- **Optional fields say "(optional)"** in the label: checkout, address, register, profile, cancel reason, return comments, review title, contact form. This is the right pattern for a public site (few optional fields, mostly required). It is consistent, so no "*" marks are proposed.
- **Destructive steps ask first:** deleting an address or a review, cancelling an order ("Keep order"), cancelling a return.
- **Empty states are specific:** the listing says "no match" with *Clear filters* when filters are set, and names the search term for a search; orders have one message per filter; cart, wishlist, returns and reviews have their own.
- **Live feedback:** 34 files use `role="status"`, `role="alert"` or `aria-live`. Order tracking moves the focus to the result. Submit buttons show "…ing" and are disabled while saving.
- **The return-request and cancel-order windows keep what was chosen** if they are closed and opened again; their state lives outside the window.

Before this pass:
- leave guard: 0 files, but checkout has its draft;
- outside-click guard: 0 windows;
- show-password control: 0 of 10 password fields.

## 3. Usability problems found

### UX-SF-01: Medium. The address and review windows lose what was typed on a stray click

**Where:** *My addresses → Add / Edit address* (`account/addresses-page.tsx`); *Write a review* / *Edit review* on the product page and on *My reviews* (`reviews/review-dialog.tsx`).

**Problem.**
- Both windows close when the customer taps outside them, which is easy on a phone (most shoppers here).
- Their form is inside the window, so closing it throws away a typed address (name, mobile, district, area, street) or a written review and its star rating.
- The return-request and cancel-order windows do not have this problem (see section 2).

**Proposal.**
- These two windows ignore a click outside them, as admin windows do since module 13. The X, *Cancel* and Escape still close them.

| | Before | After |
|---|---|---|
| Tap outside a half-filled address or review | window closes, text lost | window stays |

### UX-SF-02: Low. Passwords cannot be shown while typing

**Where:** 10 password fields in 5 forms:
- sign in (1);
- register (2);
- password reset (2);
- profile → change password (3);
- profile → set a password for a phone-only account (2).

**Problem.**
- On a phone keyboard a mistyped password is common. The customer cannot see what they typed, so a wrong sign-in or a "passwords do not match" error costs another attempt.
- Neither the storefront nor the admin site offers a "Show password" control.

**Proposal.**
- The storefront's shared `TextField` gets a small eye button for `type="password"` fields: *Show password* / *Hide password* (English and Bangla), `aria-pressed`. It is off by default and reverts on every new page.
- One change in `account/form-controls.tsx` covers all 10 fields. `autoComplete`, validation and what is sent are unchanged.

| | Before | After |
|---|---|---|
| Check a typed password | not possible | one tap |

### UX-SF-03: Low. Removing a cart line gives no confirmation

**Where:** the trash button on each line of the cart page and the cart drawer (`cart/cart-lines.tsx`).

**Problem.**
- One tap removes the line and nothing says so. Sighted customers see a line vanish, and on a long cart it is easy to miss which one.
- Screen-reader users hear nothing, and their focus falls back to the page because the button they pressed is gone.

**Proposal.**
- After a successful remove, show the store's usual notice: "{item} was removed from your cart." It is announced through the existing polite live region.
- Move the focus to the cart's heading (page) or the drawer's title, so keyboard users keep their place.
- No undo (see section 4).

| | Before | After |
|---|---|---|
| Feedback after removing a line | none; focus lost | a notice, focus on the cart heading |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed in depth:** theme sections and effects, landing pages, the shopping assistant, blog and content pages. I make no claim about them beyond the counts above.
- **Considered, not proposed: "*" required marks.** The storefront marks the optional fields instead, consistently (section 2).
- **Considered, not proposed: a leave guard on checkout.** The saved draft already covers it, without blocking the customer.
- **Considered, not proposed: "Undo" after removing a cart line.** Re-adding would:
  - fire the ad pixels' AddToCart again (BD1c);
  - possibly not restore the line (stock or price may have changed);
  - need an action button in the store's notices, which today only have *Dismiss*.

  The new notice names the product, so the customer knows what to look for again.
- **Considered, not proposed: leave guards on profile and password forms.** They are short, and keeping typed passwords around is not wanted.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-SF-01 | no close on outside click: address and review windows | `account/addresses-page.tsx`, `reviews/review-dialog.tsx` | low |
| 2 | UX-SF-02 | show / hide password in the shared `TextField`; 2 keys (en, bn) | `account/form-controls.tsx`, `i18n/{en,bn}/account.ts` | low |
| 3 | UX-SF-03 | notice and focus after removing a cart line; 1 key (en, bn) | `cart/cart-lines.tsx` (and the cart page / drawer heading for focus), `i18n/{en,bn}/cart.ts` | low |

All rows are frontend only: no API, database or price change. Nothing is saved for the customer, and the cart is changed only by the customer's own tap, as today. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `frontend/src/storefront`: **98 test files, 1218 tests passed** (`.claude/reports/uxsf-baseline-vitest.log`, HEAD `4cb8c651`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the storefront tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions taken while implementing

- **Outside click (UX-SF-01).** The address and review windows ignore a tap outside them; the X, *Cancel* and Escape still close them. The return, cancel-order and cancel-return windows, the quick view, size guide, photo viewer and the cart and filter drawers are unchanged.
- **Show password (UX-SF-02).**
  - The shared `TextField` adds an eye button to every `type="password"` field: 10 fields in 5 forms, with no change to the forms themselves.
  - The button has one fixed name, "Show password" / "পাসওয়ার্ড দেখুন", with `aria-pressed` saying whether the password is shown. This is the accessible pattern for a toggle, so 1 key was added instead of the 2 planned.
  - The icon switches to an eye with a line through it while the password is shown.
  - The button is disabled with the field, and the password is hidden again whenever the form is opened afresh.
  - `autoComplete`, validation and what is sent are unchanged.
- **Cart line removed (UX-SF-03).**
  - After a successful remove, the store's notice says "{item} was removed from your cart." (with the option, e.g. "Kids Tee (Red / M)"), announced through the existing polite live region.
  - The focus moves to the cart page's heading, or to the drawer's title when the line was removed in the drawer.
  - The remove runs as before. The notice and the focus wait for the server's answer (`mutateAsync`, because the line's own row is gone by then).
  - A failed remove still shows its error on the line, as before.
  - New key `cart.line.removed` (English and Bangla).
- **Not changed:** any API, payload, price, stock or cart rule. There is no undo (section 4).

## 8. Results and checks

Files changed, under `frontend/src/storefront/`:
- `account/addresses-page.tsx`, `reviews/review-dialog.tsx`;
- `account/form-controls.tsx`;
- `cart/cart-lines.tsx`, `cart/cart-page.tsx`, `cart/mini-cart.tsx`;
- `i18n/{en,bn}/account.ts`, `i18n/{en,bn}/cart.ts` (1 key each);
- new test `ux-sf-storefront.test.tsx` (6 tests).

| Finding | Before | After (as built) |
|---|---|---|
| UX-SF-01 | 0 of 2 input windows kept open on an outside tap | 2 of 2 |
| UX-SF-02 | 0 of 10 password fields can be shown | 10 of 10 |
| UX-SF-03 | removing a line: no message, focus lost | a notice naming the item; focus on the cart heading or drawer title |

Checks run (logs in `.claude/reports/`):

| Check | Result | Log |
|---|---|---|
| `npm run typecheck` | exit 0 | `uxsf-typecheck.log` |
| `npm run lint` | exit 0 (one older warning in `store-builder`, not this change) | `uxsf-lint.log` |
| `npm run build` | exit 0. The first run failed on a type error in the new test (`toggles[1]` may be undefined); fixed and run again | `uxsf-build.log` |
| new tests | 6 passed | `uxsf-vitest-new.log` |
| new tests, fixes stashed | 6 failed (as they should) | `uxsf-vitest-without-fix.log` |
| storefront tests | 99 files, 1224 passed (baseline 98 files, 1218); no existing test needed a change | `uxsf-vitest-module.log` |
| full Vitest `--maxWorkers=4` | 585 files passed, 1 skipped; 4539 tests passed, 3 skipped (module 16: 4533) | `uxsf-vitest-full.log` |

Not done: real-browser and responsive checks (no Playwright without your go-ahead).
