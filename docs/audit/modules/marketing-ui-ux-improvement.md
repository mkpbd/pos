# UI/UX improvement 13: Marketing, Promotions & Reviews

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `5da8757e`)
- **Status:** rows 1–5 approved ("yes, implement rows 1–5 with the recommended options") and implemented; checks in section 8.
- **Scope of this pass.**
  - Promotions and coupons: list, editor, coupons, redemptions, report.
  - Marketing: campaigns, short links, social posts (composer, Meta app, page connection), product feeds, tracking pixels, newsletter campaigns.
  - Reviews and product questions.

  The work these pages are used for: **write an offer → hand out coupons → promote it (campaign, short link, social post, newsletter) → watch the results → moderate what shoppers say**.
- **Method:**
  - I counted, per file, the shared helpers the 32 non-test `.tsx` files of `promotions`, `marketing` and `reviews` use: `UnsavedGuard`, required marks, the outside-click guard, `ConfirmDialog`, empty states.
  - I read the promotion editor and its coupons panel, the campaign, short link and post windows, the Meta app card, tracking pixels, the newsletter editor, the review reject window and the questions page.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Promotions | `/promotions`, `/promotions/:id` | `promotions.view` (edit: `.manage`) | offers, coupons, redemptions, report |
| Campaigns, short links | `/marketing/campaigns`, `/marketing/short-links` | `marketing.view` | campaign tags and tracked links |
| Social posts | `/marketing/social` | `social.view` | Facebook / Instagram posts, Meta app |
| Product feeds | `/marketing/feeds` | `social.view` | catalogue feeds |
| Tracking pixels | `/marketing/tracking` | `marketing.view` | Meta, GA4, TikTok, custom code |
| Newsletter | `/marketing/newsletter`, `/:id` | `cms.manage` | write, test and send a campaign |
| Reviews, questions | `/reviews`, `/reviews/questions` | `reviews.view` (moderate: `.moderate`) | approve / reject reviews, answer questions |

## 2. What already works well (keep it)

- **Deletes and sends ask first** (11 files use `ConfirmDialog`): promotions (with an "in use, deactivate instead?" step), coupons, short links, posts, feeds, tracking token, newsletter send, reviews, questions.
- **Lists have empty states** (10 files), including the filtered ones.
- **The promotion editor** checks every field before saving and lists server errors next to their fields; the till / all-branches rule is explained in place.
- **The post composer** shows a live checklist (caption, photos, networks, time) and keeps a post that saved but did not publish as a draft.
- **Newsletter, tracking pixels and the Meta app card** already know when they have unsaved changes (`dirty`): *Save* is off until something changes, and sending a newsletter with unsaved edits is blocked.
- **Rejecting a review** asks for an optional reason shown to its author.

Before this pass: `UnsavedGuard` in 0 files, required marks in 0 files, outside-click guard in 0 windows.

## 3. Usability problems found

### UX-MK-01: Medium. Promotion edits vanish on switching tab or leaving

**Where:** promotion editor (`/promotions/:id`), tabs *Details · Coupons · Redemptions · Report*.

**Problem.**
- The *Details* form holds about 15 fields (name, offer, targets, channels, trigger, schedule, limits, Bangla texts) until *Save changes*.
- Opening the *Coupons* tab (to check a code) or *Report* unmounts the form. Coming back shows the saved promotion: every unsaved edit is gone, with no warning. The tab only changes `?tab=` in the address.
- *All promotions*, a sidebar link, Back or closing the tab also drop the edits; so does leaving a half-written new promotion.

**Proposal.**
- Keep the *Details* form mounted while another tab is shown (hidden, not removed), so its edits wait for the user's return.
- The shared `UnsavedGuard` for links, Back and closing the tab, while the form differs from the saved promotion. Saving or creating clears it.

| | Before | After |
|---|---|---|
| *Coupons* tab and back, with unsaved edits | edits gone | edits still there |
| A link with unsaved edits | lost, no warning | asked first |

### UX-MK-02: Medium. A typed newsletter, tracking code or Meta app setting is lost on leaving

**Where:** newsletter editor (subject + message, 14-row editor), tracking pixels (IDs, token, head / body code), Meta app card on the social page.

**Problem.**
- All three already compute `dirty` and keep *Save* off without changes, but nothing stops a link, Back or closing the tab. A newsletter message written for ten minutes disappears on one click of the back arrow.

**Proposal.**
- The shared `UnsavedGuard` on the three, fed by their existing `dirty`. Saving clears it; creating a newsletter draft (which moves to its own address) does not ask.

| | Before | After |
|---|---|---|
| Back arrow with an unsaved newsletter / tracking code / app setting | lost, no warning | asked first |

### UX-MK-03: Medium. A half-written answer to a question is dropped by answering another

**Where:** product questions.

**Problem.**
- One answer form is open at a time. Clicking *Answer* on another question, or changing tab (*Waiting / Published / Rejected*), page or product filter, closes it and throws the typed answer away without a word.
- Moderators answer a queue of questions one after another, so this is easy to hit.

**Proposal.**
- While the open answer differs from the saved one, those actions first ask: "Discard your answer to {name}?" *Discard answer* / *Cancel*.
- `UnsavedGuard` for links, Back and closing the tab.
- *Cancel* in the answer form stays as it is (an explicit choice).

| | Before | After |
|---|---|---|
| *Answer* on another question with typed text | text gone | asked first |

### UX-MK-04: Low. Edit windows close on a stray click and lose their work

**Where:** post composer (product, photos, caption, link, networks, time), campaign, short link, coupon usage limit, reject-review reason.

**Problem.**
- A click just outside the window closes it. The composer is nearly full height (`92svh`), so a click beside it is easy, and the caption, chosen photos and schedule are lost.

**Proposal.**
- A click outside does nothing in those 5 windows (as in modules 5–12). *Cancel*, × and Esc still close them. The generated-codes window (read-only) and the QR window keep closing on an outside click.

| | Before | After |
|---|---|---|
| Stray click outside a typed post / campaign / link | all lost | window stays |

### UX-MK-05: Low. Required fields are not marked

**Where:** promotion editor, newsletter editor, campaign window, short link window.

**Problem.**
- The forms reject a missing promotion name or discount value, newsletter subject or message, campaign name, or short link page, but only after *Save*, possibly scrolled away (the promotion form is two columns long).

**Proposal.**
- The shared required marks and the "Fields marked * are required." note:
  - promotion: *Name*, the discount value (*Percent off* / *Amount off*), the products / categories picker when the offer targets them, *Where it applies*;
  - newsletter: *Subject*, *Message*;
  - campaign: *Name*; short link: *Page*.
- The post composer keeps its own checklist instead.

| | Before | After |
|---|---|---|
| Required fields marked | 0 | promotion 3–4, newsletter 2, campaign 1, short link 1 |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed in depth:** product feeds, the page connection card, the QR window, campaign results and the promotion report charts. I make no claim about them beyond the counts above.
- **Considered, not proposed: a confirm before rejecting a question.** A rejected question can still be answered and published, so the step is reversible.
- **Considered, not proposed: a confirm before saving a promotion.** Saving is the user's explicit action; the state badge and the rule note already explain what it does.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-MK-01 | keep *Details* mounted across tabs; `UnsavedGuard` | `promotions/pages/promotion-editor-page.tsx` | low |
| 2 | UX-MK-02 | `UnsavedGuard` from the existing `dirty` | `marketing/pages/newsletter-pages.tsx`, `pages/tracking-page.tsx`, `components/meta-app-card.tsx` | low |
| 3 | UX-MK-03 | ask before another answer / tab / page / product filter drops typed text; `UnsavedGuard` | `reviews/pages/questions-page.tsx`, i18n `reviews` | low |
| 4 | UX-MK-04 | no close on outside click, 5 windows | `marketing/components/post-composer.tsx`, `campaign-dialog.tsx`, `short-link-dialog.tsx`, `promotions/components/coupons-panel.tsx`, `reviews/components/reject-review-dialog.tsx` | low |
| 5 | UX-MK-05 | required marks + note | `promotion-editor-page.tsx` (and its picker / channels fields), `newsletter-pages.tsx`, `campaign-dialog.tsx`, `short-link-dialog.tsx` | low |

All rows are frontend only: no API, database, permission, pricing or sending change. Nothing is saved, sent, published or discounted for the user. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/promotions`, `marketing`, `reviews`: **18 test files, 134 tests passed** (`.claude/reports/uxmk-baseline-vitest.log`, HEAD `5da8757e`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the module tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions taken while implementing

- **Promotion editor (UX-MK-01).**
  - The *Details* tab content is rendered with `forceMount` and `hidden` while another tab is shown, so the form keeps its state. The other tabs still mount only when opened.
  - Unsaved = the form differs from the saved promotion (compared as JSON, as in module 11). Saving resets that baseline.
  - One `UnsavedGuard` covers links, Back and closing the tab. Creating a promotion (which moves to its own page) and deleting one (which goes back to the list) pass without asking.
  - A read-only user never sees the question.
- **Newsletter, tracking, Meta app (UX-MK-02).**
  - Each uses its existing `dirty`; nothing about saving changed.
  - Newsletter: only a draft can be unsaved. Creating the draft and deleting it pass without asking.
  - The Meta app card is the only form on the social page, so it owns the page's guard (the router allows one blocker).
- **Question answers (UX-MK-03).**
  - The answer form reports whether its text differs from the saved answer.
  - *Answer* on another question, a status tab, the page buttons, the product filter and *Only this product* first ask "Discard your answer to {name}?" (*Discard answer* / *Cancel*) when it does.
  - Typing in the search box is not gated; it is a deliberate action and its results may still contain the open question.
  - `UnsavedGuard` covers links, Back and closing the tab.
  - New keys `reviews.q.discardTitle`, `discardText`, `discardConfirm` (English and Bangla).
- **Outside clicks (UX-MK-04).** `onInteractOutside` prevents closing on the post composer, campaign, short link, coupon usage limit and reject-review windows. The generated-codes and QR windows (read-only) still close.
- **Required marks (UX-MK-05).**
  - Promotion: *Name*, the discount value (hidden for free shipping), the products / categories / brands picker (shown only when the offer targets them) and *Where it applies* (a star on the card title, since the boxes are a group). The note is hidden for a read-only user.
  - Newsletter: *Subject*, *Message* (draft only). Campaign: *Name*. Short link: *Page*.
  - The post composer keeps its checklist.
- **Not changed:** any API, payload, permission, pricing, discount, sending or publishing logic.

## 8. Results and checks

Files changed:
- `frontend/src/features/promotions/pages/promotion-editor-page.tsx`, `components/target-picker.tsx`, `components/coupons-panel.tsx`;
- `frontend/src/features/marketing/pages/newsletter-pages.tsx`, `pages/tracking-page.tsx`, `components/meta-app-card.tsx`, `components/post-composer.tsx`, `components/campaign-dialog.tsx`, `components/short-link-dialog.tsx`;
- `frontend/src/features/reviews/pages/questions-page.tsx`, `components/reject-review-dialog.tsx`;
- `frontend/src/i18n/{en,bn}/reviews.ts` (3 keys each);
- new test `frontend/src/features/promotions/ux-mk-marketing.test.tsx` (6 tests).

| Finding | Before | After (as built) |
|---|---|---|
| UX-MK-01 | another tab or a link drops unsaved promotion edits | edits kept across tabs; a link asks first |
| UX-MK-02 | typed newsletter / tracking / app settings lost on leaving | asked first; nothing typed leaves at once |
| UX-MK-03 | *Answer* on another question drops a typed answer | asked first |
| UX-MK-04 | stray click closes 5 edit windows, work lost | windows stay |
| UX-MK-05 | 0 required fields marked | promotion up to 4, newsletter 2, campaign 1, short link 1, + note |

Checks run (logs in `.claude/reports/`):

| Check | Result | Log |
|---|---|---|
| `npm run typecheck` | exit 0 | `uxmk-typecheck.log` |
| `npm run lint` | exit 0 (one older warning in `store-builder`, not this change) | `uxmk-lint.log` |
| `npm run build` | exit 0 | `uxmk-build.log` |
| new tests | 6 passed | `uxmk-vitest-new.log` |
| new tests, fixes stashed | 6 failed | `uxmk-vitest-without-fix.log` |
| new tests, only `onInteractOutside` removed (campaign, reject review) | 2 failed (those two) | `uxmk-vitest-without-outside.log` |
| module tests | 19 files, 140 passed (baseline 18 files, 134) | `uxmk-vitest-module.log` |
| full Vitest `--maxWorkers=4` | 581 files passed, 1 skipped; 4518 tests passed, 3 skipped (module 12: 4512) | `uxmk-vitest-full.log` |

Not done: real-browser and responsive checks (no Playwright without your go-ahead). The Meta app card guard and the outside-click guard on the post composer, short link and coupon limit windows are not covered by a test of their own.
