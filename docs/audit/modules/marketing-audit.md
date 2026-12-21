# Module audit 13: Marketing, Promotions & Reviews

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `99b4678b`)
- **Status:** fix plan rows 1–2 **implemented** on 2026-12-22 (fix A for MK-01; row 3 not done). See section 8.
- **Method:** I read the code, then ran a throw-away probe test on `pos_test` (not committed; output in `.claude/reports/audit-marketing-probe.log`). I did not test in a real browser because Playwright is off unless requested.

## 1. Scope

| Layer | Files |
|---|---|
| Routes | `promotions/*`, `coupons/*`; `marketing/*` (campaigns, landing pages, short links, stats, tracking); public `go/{code}`, `store/visits`, `store/insights/events`; `storefront/builder/insights`; `social/*` (settings, accounts, posts, caption suggestions, product feeds), `social/meta/connect` and `callback`, public `feeds/{channel}/{token}.{format}`; `reviews/*` (reviews and questions moderation), public `store/products/{slug}/reviews` and `questions`, `store/account/reviews` |
| Backend read | `Promotions`: `SavePromotionRequest`, `SavePromotion`, `ManageCoupons`, `PromotionController`, migrations (channels, coupon index); `Sales/Application/Services/TillPromotions.php` (how the till applies them). `Marketing`: `TrackingSettingsController`, `ShortLinkController`, `Domain/ShortLinkTarget`, `FollowShortLink`, `ManageShortLinks`. `Social`: `MetaConnectController`, `ConnectMeta`, `SocialAccount` / `SocialSettings` models. `Reviews`: `CustomerReviews`, `ModerateReview`, `ModerateProductQuestion`. `Users/Domain/Roles/SystemRole.php` (who holds which permission) |
| Frontend read | `features/promotions/pages/*`, `features/marketing/pages/*` (campaigns, short links, newsletter, social, feeds, tracking), `features/marketing/components/social-posts.tsx`, `features/reviews/pages/*` |

Newsletter campaigns are served by the Cms module (module 14); only their admin pages under `marketing/` are looked at here.

## 2. What is already in good shape

- **Permissions.** Every admin route sits under `promotions.view` / `promotions.manage`, `marketing.view` / `marketing.manage`, `social.view` / `social.manage`, `reviews.view` / `reviews.moderate` or `storefront.view`. The built-in roles that hold them are the Organization Admin and the Online Store Manager.
- **Pasted tracking code** (`head_code` / `body_code`, raw on every shop page) also needs `storefront.custom_html`, kept with the Organization Admin; anyone else gets 403 `CUSTOM_HTML_FORBIDDEN`. The Conversions API token is write-only and is left out of the audit log.
- **Short links** only point at a store path: `//`, `\`, schemes, spaces, control characters and `/go` itself are refused, so `/go/<code>` cannot be used as an open redirect. Clicks are counted with an atomic increment, and bots are not counted.
- **Facebook connect.** The OAuth `state` is random, single use, kept for 10 minutes and bound to the user and organization. Page tokens and the app secret are encrypted at rest and never serialized.
- **Product feeds** use a 64-character random token per channel, which can be rotated.
- **Reviews.** A customer can review only a product from a delivered order line, once per product (a unique index backs the check). Edits go back to *pending*, and only the author can change or delete a review. Approve, reject and delete lock the row and are audited. Product questions are moderated and audited the same way.
- **Coupons.** Codes are unique per organization, ignoring case, in the database (`coupons_code_unique` on `lower(code)`). A code that orders used cannot be deleted. Redemptions are safe under concurrency (`PromotionConcurrencyTest`).
- **Promotions.** The server checks the values: percent ≤ 100, positive amounts, end after start, free delivery on the order scope and online only. A promotion's trigger cannot change once it has codes. Every change is audited.
- **Lists that keep their state.** Reviews, questions, short links (page), social posts and campaigns (status, page) keep their filters in the URL.

## 3. Findings

### MK-01: Medium (access control, money). Branch-limited staff can set discounts on every branch's till

Since POS1a a promotion says where it applies: the online store, the till, or both. Promotions have no branch: a promotion with the *till* channel applies at every till of the organization (`TillPromotions` passes no branch to the pricing). Anyone with `promotions.manage` can create one, or add *till* to an existing one, whatever their branches. That includes an Online Store Manager limited to one branch.

**Evidence** (probe; an Online Store Manager limited to branch `B2`):

```
B2-only OSM creates order-wide 90% till promotion => 201 channels=["till"]
B2-only OSM adds till to an online promotion at 80% => 200
```

So a manager of one branch can put a large discount on every branch's sales at the counter. That discount does not go through the till's manager approval for price changes. Accounting (AC-01) and the online store's fulfilment store (OS-02) already refuse organization-wide changes from branch-limited staff.

- **Fix A (recommended): till promotions need access to every branch.** For a user who cannot access every branch, these answer 403:
  - creating a promotion whose channels include *till*;
  - changing or deleting a promotion that has *till*, or adding *till* to one;
  - adding, changing or deleting coupon codes of a till promotion.

  Online-only promotions are unchanged for everyone. The editor hides the *Till* option for such users and shows till promotions read-only. No DB change.
- **Fix B (larger, needs a schema change): branch-specific till promotions.** A new `branch_ids` on promotions limits a till promotion to chosen branches, and a branch-limited user may only choose their branches. This needs a migration, changes in the till pricing and in the editor. I recommend it only if branches really run their own offers.
- **Files (A):** `Promotions/Presentation/Http/Controllers/PromotionController.php` and `CouponController.php` (or `SavePromotion` / `ManageCoupons` / `DeletePromotion`), tests, API docs; `features/promotions/pages/promotion-editor-page.tsx` (hide the option); CHANGELOG.

### MK-02: Low (UX). Promotion and campaign lists forget their filters

| List | What is lost |
|---|---|
| Promotions | Search, status, trigger and page are kept only in the component. Opening a promotion and pressing *All promotions*, or reloading, resets them. |
| Campaigns | Status and page are in the URL, but search is not. The campaign page's back arrow goes to `/marketing/campaigns`, which drops the *Archived* tab and the page. |
| Newsletter campaigns | The page is kept only in the component. The back arrow goes to `/marketing/newsletter`. |

Other modules use the shared hooks for this (`useUrlFilters`, `useListState`, `useBackTo` in `lib/use-url-filters.ts`; HR-02, WS-02).

- **Fix:** keep those filters in the URL with `useUrlFilters`. The list's links pass `useListState()`, and the back links use `useBackTo(...)`, so *back* returns to the same filtered page. Frontend only.
- **Files:** `features/promotions/pages/promotions-page.tsx`, `promotion-editor-page.tsx`; `features/marketing/pages/campaigns-page.tsx`, `newsletter-pages.tsx`; a new test file.

## 4. Not issues (checked and ruled out)

- **Script injection through tracking code:** gated by `storefront.custom_html` (section 2).
- **Open redirect through short links:** refused (section 2).
- **Facebook connect CSRF or connecting another organization's page:** the state is bound to the user and organization and used once.
- **Fake reviews:** need a delivered order line; anonymous product questions are moderated and throttled.
- **Duplicate coupon codes under concurrency:** enforced by a unique index.
- **Branch scoping of reviews, campaigns, short links and social posts:** these belong to the organization's online store, not to a branch, so organization scoping is the right level.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | DB change |
|---|---|---|---|
| 1 | MK-01 (A) | Writes to till promotions (create, change, add *till*, delete, their coupon codes) need all-branch access: 403 otherwise. The editor hides *Till* for those users. Tests. | None |
| 2 | MK-02 | Promotions, campaigns and newsletter lists keep filters in the URL; back links return to them. Tests. | None |
| 3 | MK-01 (B), optional | Branch-specific till promotions (`branch_ids`). | **Yes**: a column on `promotions` |

## 6. Baseline test results (executed 2026-12-22, before any change)

| Check | Result | Log |
|---|---|---|
| Backend Promotions + Marketing + Social + Reviews + `Sales/TillPromotionsTest` (`pos_test`) | 127 passed (3510 assertions) | `.claude/reports/audit-marketing-phpunit.log` |
| Vitest promotions, marketing, reviews | 127 passed (17 files) | `.claude/reports/audit-marketing-vitest.log` |
| Probe (throw-away, not committed) | 1 passed; output above | `.claude/reports/audit-marketing-probe.log` |

Not run: Playwright (off by default). Not tried in a real browser.

## 7. Open items needing a decision

1. MK-01: fix A only (recommended), or also B (branch-specific till promotions, a schema change)?
2. MK-01: with fix A, should a branch-limited user still be able to *see* till promotions (recommended: yes, read-only), or should they be hidden?

## 8. Implementation results (rows 1–2, 2026-12-22)

Open items: MK-01 fix A only; till promotions stay visible, read-only, to users without every branch. Row 3 (branch-specific till promotions) is not done.

| Finding | As built | Main files |
|---|---|---|
| MK-01 | New `Promotions\Presentation\Http\Support\TillPromotionAccess`. When the user cannot access every branch (`accessibleBranchIds() !== null`), it answers **403 `TILL_PROMOTION_FORBIDDEN`** for: creating a promotion with `till` in `channels`; changing or deleting a promotion that has `till` (so removing it is refused too), or adding `till`; adding, changing or deleting coupon codes of such a promotion. It is a `BusinessRuleViolation` with status 403, so the API sends its message (a plain 403 is shown as the generic "You are not allowed to perform this action."). Online-only promotions are unchanged. In the editor, `useHasAllBranches()` (new, mirrors the server rule) makes a till promotion read-only with a note, hides *Save* and *Delete* and the code tools, and disables the *Till* box on other promotions with the reason. The new error code has English and Bangla messages. | `backend/app/Modules/Promotions/Presentation/Http/Support/TillPromotionAccess.php` (new), `PromotionController.php`, `CouponController.php`; `frontend/src/features/auth/use-auth.ts`, `features/promotions/components/channels-field.tsx`, `pages/promotion-editor-page.tsx`, `i18n/{en,bn}/errors.ts`, `i18n/{en,bn}/promotions.ts`, `i18n/backend-error-codes.txt` |
| MK-02 | The promotions list keeps `q`, `status`, `trigger` and `page` in the URL (`useUrlFilters`), the campaigns list adds `q` to its URL, and the newsletter list keeps `page`. Their links pass `useListState()` (the campaigns table, the results-by-campaign card, *Results*, *New*, and the page opened after creating). The back links and the page after deleting use `useBackTo(...)`. Tab changes on a promotion and period changes on a campaign keep the way back. | `features/promotions/pages/promotions-page.tsx`, `promotion-editor-page.tsx`; `features/marketing/pages/campaigns-page.tsx`, `newsletter-pages.tsx`, `components/use-stats-range.tsx` |

**What this means for existing users.** The built-in Online Store Manager has no `branches.access_all`. After this change, only the Organization Admin, and managers granted `branches.access_all` (user permission overrides), can change till promotions. Online promotions are unaffected. This is the same rule as OS-02 for the fulfilment store.

**Correction to module 12.** While testing MK-01 I found that the API shows every plain 403 (`AccessDeniedHttpException`) as "You are not allowed to perform this action.". OS-02 (module 12, committed in `99b4678b`) uses a plain 403, so its own message does not reach the user, although that report says it does. The refusal itself works. Showing OS-02's message would need the same `BusinessRuleViolation` change; not done here because module 12 is closed.

| Check | Result | Log |
|---|---|---|
| New `TillPromotionAccessTest` (2 tests). A manager limited to one branch gets 403 `TILL_PROMOTION_FORBIDDEN` (with its message) creating a till or online-and-till promotion; changing, switching off, removing the till from or deleting such a promotion; adding, changing or deleting its codes; and adding the till to an online promotion. The same user can create (no channels = online) and change online promotions and their codes, and can still read till promotions, their codes and the list. Nothing changed in the database. The same manager granted `branches.access_all`, and the Organization Admin, can do all of it | 2 passed (70 assertions) | `.claude/reports/fix-mk-phpunit-new.log` |
| Backend Promotions + Marketing + Social + Reviews + Sales + Cart + Orders (`pos_test`) | 455 of 457 passed (12116 assertions). The 2 failures pass when run alone: `SaleSerialRegisterTest` 4/4 and `CheckoutAddressFieldsTest` 5/5. Neither touches promotions; both depend on test order. | `fix-mk-phpunit.log`, `fix-mk-serial-rerun.log`, `fix-mk-thanas-rerun.log` |
| Pint (Promotions) | passed | `fix-mk-pint.log` |
| New `features/promotions/marketing-audit.test.tsx` (7 tests): till promotion read-only with note, no *Save*, *Delete* or code tools; *Till* box disabled on an online promotion; open to a user with every branch; promotions list filters from the URL, back link after opening and after switching tabs; plain back link when opened by URL; campaigns search in the URL and back link; newsletter page in the URL and back link | 7 passed | `fix-mk-vitest-new.log` |
| Error-code snapshot (`backend-error-codes.txt`, every code has a message) | updated with `TILL_PROMOTION_FORBIDDEN`; passes | `fix-mk-codes.log` |
| Frontend typecheck, lint | 0 errors (lint: 1 warning, already there before, in `store-builder/inspector/content-forms.tsx`) | `fix-mk-tsc.log`, `fix-mk-lint.log` |
| Full vitest | 4422 passed, 3 skipped (566 files) | `fix-mk-vitest-full.log` |
| Build | ok | `fix-mk-build.log` |

No DB change and no migration. The existing promotion tests needed one fixture change: `promotionManager` now holds `branches.access_all`, since it edits till promotions; the new `branchPromotionManager` is the one without. Not run: Playwright (off by default). Not tried in a real browser.
