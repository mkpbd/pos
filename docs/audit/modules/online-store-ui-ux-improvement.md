# UI/UX improvement 12: Online store (admin)

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `442ced33`)
- **Status:** rows 1–4 approved ("yes, implement rows 1–4 with the recommended options") and implemented; checks in section 8.
- **Scope of this pass.** The store's admin pages outside the visual page builder:
  - store settings, menus, homepage sections, banners, festivals;
  - web categories and brands, size guides, redirects;
  - payment methods (gateways);
  - the product's online listing (inside the product editor).

  The work these pages are used for: **set up the store → arrange menus and the homepage → add banners and festival campaigns → describe categories and size guides → connect payment gateways**.
- **Method:**
  - I counted, per file, the shared helpers the 50 files of `storefront`, `online-catalog` and `online-payments` use: `UnsavedGuard`, required marks, the outside-click guard, `ConfirmDialog`, empty states.
  - I read the menus page and its item editor, the size guide, banner, festival, homepage section and web category / brand windows, store settings and payment methods.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".
- **Not in this pass: the page builder** (`store-builder`, 146 files). It is a separate editor with its own autosave, leave guard and versions, and needs its own review.

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Store settings | `/storefront` | `storefront.view` (edit: `.manage`) | name, search engines, checkout, domains |
| Theme | `/storefront/theme` | `storefront.view` | colours, fonts, draft / publish |
| Menus | `/storefront/menus` | `storefront.view` | header, footer and other menus |
| Homepage, banners, festivals | `/storefront/homepage`, `/banners`, `/festivals` | `storefront.view` | what the shop front shows |
| Web categories, brands, size guides | `/storefront/categories`, `/brands`, `/size-guides` | `online_catalog.view` | shop texts and size charts |
| Redirects | `/storefront/redirects` | `storefront.manage` | old links |
| Payment methods | `/storefront/payments` | `payment_gateways.manage` | bKash, Nagad, cards… |

## 2. What already works well (keep it)

- **Theme** keeps a draft, says "unsaved" / "draft" / "live", asks before leaving with unsaved changes, and confirms publish and discard.
- **The page builder** autosaves and blocks leaving while a save is pending (not reviewed further here).
- **The product's online listing** reports unsaved changes to the product editor, which already guards them (module 1).
- **AI drafts** are reviewed side by side and approved one by one, or in a batch after a confirm. Nothing reaches the shop unreviewed.
- **Deletes** (menus, banners, size guides, redirects, sections) ask first.
- The menu editor counts unsaved changes, has *Undo*, and saves the whole tree at once.

## 3. Usability problems found

### UX-OS-01: Medium. Unsaved menu changes are dropped by picking another menu or leaving

**Where:** menus.

**Problem.**
- The item editor holds the whole tree (links, sub-menus, order) until *Save*, and says so ("· unsaved changes").
- Picking another menu in the list on the left shows that menu and silently drops the unsaved tree. A sidebar link, Back or closing the tab do the same.
- A menu switch only changes `?menu=` in the address, so even a page-level guard would not see it.

**Proposal.**
- With unsaved items, picking another menu first asks: "Discard unsaved changes to Main menu?" *Discard changes* / *Cancel*.
- The shared `UnsavedGuard` for links, Back and closing the tab.

| | Before | After |
|---|---|---|
| Another menu / a link with unsaved items | changes gone, no warning | asked first |

### UX-OS-02: Medium. Content windows close on a stray click and lose their work

**Where:** the windows that edit a size guide (with its measurement table), a banner, a homepage section, a festival campaign, a web category or a web brand.

**Problem.**
- These are long, scrolling windows: a size chart typed cell by cell, a banner with texts, links, images and dates, a festival with its landing, hero and bar.
- A click just outside the window, easy on a laptop when the window is nearly full height, closes it. Everything typed is lost.

**Proposal.**
- A click outside does nothing in those windows (as in modules 5–11). *Cancel*, × and Esc still close them.

| | Before | After |
|---|---|---|
| Stray click outside a typed size chart / banner / section | all lost | window stays |

### UX-OS-03: Low. The banner and size guide windows do not mark their required fields

**Where:** banner, size guide.

**Problem.**
- A banner needs a *Name* and an *Image* (the desktop one); a size guide a *Name* and a *Title*. Nothing marks them. The window says so only after *Save*, possibly scrolled away.

**Proposal.**
- The shared required marks on those fields and the "Fields marked * are required." note.

| | Before | After |
|---|---|---|
| Required fields marked | 0 of 4 | 4 of 4 |

### UX-OS-04: Low. Typed gateway keys and store settings are lost on leaving

**Where:** payment methods (one form per method, with account details, instructions and limits); store settings (its forms with their own *Save*).

**Problem.**
- Typing a method's account details and instructions and then following a link (for example to read the store settings) drops them without a word.
- The same holds for the store settings forms.

**Proposal.**
- One `UnsavedGuard` per page that asks when any of its forms has unsaved changes.
- Each form tells the page when it is dirty; the forms and their save rules do not change.

| | Before | After |
|---|---|---|
| A link with typed payment details or settings | lost, no warning | asked first |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed:** the page builder (`store-builder`), the store assistant, redirects and domains beyond a look, the theme's sub-cards. I make no claim about them.
- **Considered, not proposed: list empty states.** The lists here are short (menus, banners, festivals, size guides) and not filtered, except redirects, which have a search with its own empty text.
- **Considered, not proposed: a confirm before saving a menu.** Saving is the user's explicit action, the tree is visible, and *Undo* exists until then.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-OS-01 | ask before another menu drops unsaved items; `UnsavedGuard` | `storefront/pages/menus-page.tsx`, i18n `storeAdmin` | low |
| 2 | UX-OS-02 | no close on outside click: size guide, banner, homepage section, festival, web category, web brand windows | `size-guides-page.tsx`, `banners-page.tsx`, `homepage-page.tsx` / `section-editor.tsx`, `festival-dialog.tsx`, `web-taxonomy-pages.tsx` | low |
| 3 | UX-OS-03 | required marks + note, banner and size guide | `components/banner-form.tsx`, `size-guides-page.tsx` | low |
| 4 | UX-OS-04 | page guard while a form is unsaved, payment methods and store settings | `online-payments/pages/payment-methods-page.tsx`, `storefront/pages/storefront-settings-page.tsx` | low |

All rows are frontend only: no API, database, permission or publishing change. Nothing is saved or published for the user. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/storefront`, `online-catalog`, `online-payments`: **48 test files, 301 tests passed** (`.claude/reports/uxos-baseline-vitest.log`, HEAD `442ced33`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the module tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions taken while implementing

- **Menus (UX-OS-01).**
  - The page now listens to the item editor's existing "unsaved" state (`onDirtyChange`).
  - Picking another menu with unsaved items opens the shared `ConfirmDialog` "Discard unsaved changes to {menu}?" (*Discard changes* / *Cancel*). Picking the open menu, or any menu with nothing unsaved, switches at once.
  - Opening a newly created menu goes through the same question. *Cancel* keeps the new menu in the list.
  - Deleting the open menu clears the state.
  - `UnsavedGuard` covers links, Back and closing the tab.
  - A new key `storeAdmin.menus.discardConfirm`; the editor's own *Discard* button keeps `storeAdmin.menus.discard`.
- **Content windows (UX-OS-02).** `onInteractOutside` prevents closing on 8 windows:
  - size guide; banner (banners page);
  - homepage section (edit); the section editor's two banner windows (new / edit);
  - festival; web category; web brand.

  The homepage's *Add section* type picker has nothing typed and still closes on an outside click. The size guide and banners windows are covered by tests; the other six use the same one-line change.
- **Required marks (UX-OS-03).**
  - Banner: *Name* (`FormField required`) and *Image* (the shared `RequiredStar`, since the image is picked, not typed).
  - Size guide: *Name (for you)* and *Title*. Its note is hidden for a read-only user.
  - The banner form is shared with the page builder, so the marks show there too.
- **Pages of several forms (UX-OS-04).**
  - A small shared hook, `lib/dirty-parts.ts`: the page provides a reporter through context, and each form calls `useReportDirty(key, dirty)` with the dirty state it already computes. One `UnsavedGuard` per page, because the router allows one blocker at a time.
  - Store settings report 7 forms: store details, return window, new domain, sharing (WhatsApp number), COD advance, COD review rate, cart reminder delay. The cards that save on a switch hold nothing unsaved.
  - Payment methods report each method's form (react-hook-form `isDirty`).
  - Save rules are unchanged.
- **Not changed:** any API, payload, permission, publishing or payment logic.

## 8. Results and checks

Files changed:
- `frontend/src/features/storefront/pages/menus-page.tsx`, `size-guides-page.tsx`, `banners-page.tsx`, `homepage-page.tsx`, `storefront-settings-page.tsx`;
- `frontend/src/features/storefront/components/section-editor.tsx`, `banner-form.tsx`, `sharing-card.tsx`, `cod-advance-card.tsx`, `cod-review-card.tsx`, `shopper-emails-card.tsx`;
- `frontend/src/features/storefront/festivals/festival-dialog.tsx`;
- `frontend/src/features/online-catalog/pages/web-taxonomy-pages.tsx`;
- `frontend/src/features/online-payments/pages/payment-methods-page.tsx`;
- new `frontend/src/lib/dirty-parts.ts`;
- `frontend/src/i18n/{en,bn}/store-admin.ts` (3 keys each);
- new test `frontend/src/features/storefront/ux-os-online-store.test.tsx` (5 tests).

| Finding | Before | After (as built) |
|---|---|---|
| UX-OS-01 | another menu / a link drops unsaved items silently | asked first; nothing unsaved switches at once |
| UX-OS-02 | stray click closes 8 content windows, work lost | windows stay |
| UX-OS-03 | 0 of 4 required fields marked | 4 of 4 + note |
| UX-OS-04 | typed payment details or settings lost on leaving | asked first; nothing typed leaves at once |

Checks run (logs in `.claude/reports/`):

| Check | Result | Log |
|---|---|---|
| `npm run typecheck` | exit 0 | `uxos-typecheck.log` |
| `npm run lint` | exit 0 (one older warning in `store-builder`, not this change) | `uxos-lint.log` |
| `npm run build` | exit 0 | `uxos-build.log` |
| new tests | 5 passed | `uxos-vitest-new.log` |
| new tests, fixes stashed | 5 failed | `uxos-vitest-without-fix.log` |
| new tests, only `onInteractOutside` removed (size guide, banners) | 2 failed (those two) | `uxos-vitest-without-outside.log` |
| module tests | 49 files, 306 passed (baseline 48 files, 301) | `uxos-vitest-module.log` |
| page builder (shares the banner form) | 138 files, 1214 passed, 3 skipped | `uxos-vitest-builder.log` |
| full Vitest `--maxWorkers=4` | 580 files passed, 1 skipped; 4512 tests passed, 3 skipped (baseline module 11: 4507) | `uxos-vitest-full.log` |

Not done: real-browser and responsive checks (no Playwright without your go-ahead). The outside-click guard on the homepage section, section banner, festival and web category / brand windows is not covered by a test of its own.
