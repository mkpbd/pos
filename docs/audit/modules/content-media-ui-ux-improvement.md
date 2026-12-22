# UI/UX improvement 14: Content & Media

- **Date:** 2026-12-22 · branch `phase-8-ai` (HEAD `9ee61b21`)
- **Status:** rows 1–4 approved ("yes, implement rows 1–4 with the recommended options") and implemented; checks in section 8.
- **Scope of this pass.**
  - Content: pages, blog posts and categories, FAQ, contact messages, newsletter sign-ups, form submissions.
  - Media library: upload, alt text, image editor (crop, rotate, focal point), the media picker other modules use.

  The work these pages are used for: **write a page or blog post (by hand, from a starter or with AI) → publish or schedule it → answer FAQs → read messages and form submissions → keep the image library tidy**.
- **Method:**
  - I counted, per file, the shared helpers the 32 non-test `.ts` / `.tsx` files of `content` and `media` use: `UnsavedGuard`, required marks, the outside-click guard, `ConfirmDialog`, empty states.
  - I read the page and blog editors, the FAQ, blog category, AI write / improve, image editor and alt text windows, and the list pages' empty states.
  - Click counts come from the UI code. No real browser (no Playwright without your go-ahead), so responsive and visual checks are "not done".

## 1. Pages and who uses them

| Page | Route | Permission | Used for |
|---|---|---|---|
| Pages | `/content/pages`, `/new`, `/:id` | `cms.manage` | about, policies, landing pages |
| Blog | `/content/blog`, `/new`, `/:id` | `cms.manage` | posts, categories, scheduling |
| FAQ | `/content/faq` | `cms.manage` | questions and answers |
| Messages, newsletter | `/content/messages`, `/content/newsletter` | `cms.manage` | contact form, sign-ups |
| Form submissions | `/content/forms/:id?` | `forms.view` | answers to page-builder forms |
| Media library | `/media` | `media.manage` | images, alt text, editing |

## 2. What already works well (keep it)

- **Deletes ask first** (6 files use `ConfirmDialog`); deleting a page says when its page-builder design goes too.
- **Replacing work asks first:** a page starter over written text, AI text over the existing text, AI translation over Bangla already typed, leaving HTML code mode.
- **The rich text editor** only reports user edits (`onUpdate`), so a loaded page does not look changed.
- **Lists have empty states** (9 files); pages, blog, form submissions and the media library tell "nothing yet" from "nothing matches".
- **The image editor** saves a copy by default; *Replace* is a separate, explained choice.
- **Form submissions** open in a side panel with their own address, so Back closes them.

Before this pass: `UnsavedGuard` in 0 files, required marks in 0 files, outside-click guard in 0 windows, unsaved-state tracking in 0 editors.

## 3. Usability problems found

### UX-CM-01: Medium. A written page or blog post is lost on leaving

**Where:** page editor, blog post editor.

**Problem.**
- These are the longest forms in the app: title, address, a full rich-text body (often several screens), SEO texts, Bangla translations, status and schedule; pages also custom CSS.
- Nothing is saved until *Save*. *All pages* / *All posts*, a sidebar link, Back, closing the tab, and on a saved page *Design this page* (which opens the page builder) all drop the work without a word.
- Neither editor tracks whether it has unsaved changes.

**Proposal.**
- Each editor compares its form with the saved page / post; while they differ, the shared `UnsavedGuard` asks before links, Back and closing the tab.
- Saving resets the comparison. Creating (which moves to the new address) and deleting (which goes back to the list) do not ask.

| | Before | After |
|---|---|---|
| A link / Back with an unsaved page or post | all lost, no warning | asked first |

### UX-CM-02: Medium. Content windows close on a stray click and lose their work

**Where:** FAQ entry (question, rich-text answer, topic, Bangla), blog categories (inline add / edit form), AI write / improve (brief and the generated text), image editor (crop, rotate, focal point), image alt text.

**Problem.**
- A click just outside the window closes it. The FAQ, AI and image editor windows are nearly full height (`90svh`–`94svh`), so a click beside them is easy.
- A generated AI text is gone and must be generated again; a careful crop must be redone.

**Proposal.**
- A click outside does nothing in those 5 windows (as in modules 5–13). *Cancel*, × and Esc still close them.
- The media picker (choosing images, nothing typed) and the small "replace the Bangla?" question keep closing on an outside click.

| | Before | After |
|---|---|---|
| Stray click outside a typed FAQ / AI text / crop | all lost | window stays |

### UX-CM-03: Low. Required fields are not marked

**Where:** page editor, blog post editor, FAQ entry, blog category.

**Problem.**
- The forms reject a missing title, address, FAQ question or answer, or category name, but only after *Save*.

**Proposal.**
- The shared required marks and the "Fields marked * are required." note:
  - page and blog post: *Title*, *Address* (filled in from the title until edited);
  - FAQ: *Question*, *Answer*;
  - blog category: *Name*, *Address*.

| | Before | After |
|---|---|---|
| Required fields marked | 0 of 8 | 8 of 8 |

### UX-CM-04: Low. Messages and sign-ups lists say "none yet" when a search finds nothing

**Where:** contact messages, newsletter sign-ups.

**Problem.**
- A search with no result shows "No messages · Messages sent with the contact form of your store appear here", or "No sign-ups yet · Add a newsletter section to your homepage to collect them", even when there are hundreds. The status filter on sign-ups does the same.
- Pages, blog, form submissions and the media library already say "No … match".

**Proposal.**
- With a search (or, for sign-ups, a status) set: "No messages match your search" / "No sign-ups match these filters", without the setup hint.

| | Before | After |
|---|---|---|
| Search with no result | "none yet" + setup hint | "no match" |

## 4. Not reviewed in this pass, and considered but not proposed

- **Not reviewed in depth:** the page-builder design card beyond its link, the upload zone, the form-submission detail panel, the rich-text editor's own menus. I make no claim about them beyond the counts above.
- **Considered, not proposed: autosave for pages and posts.** Saving can publish (status *Published*, or a schedule), so an automatic save could put half-written text on the store. The leave guard keeps the user in charge.
- **Considered, not proposed: a confirm before marking a message handled.** It is reversible from the *Handled* tab.

## 5. Proposed fix plan (for approval)

| Row | Finding | Change | Files | Risk |
|---|---|---|---|---|
| 1 | UX-CM-01 | unsaved = form differs from saved; `UnsavedGuard` | `content/pages/page-editor-page.tsx`, `blog-post-editor-page.tsx` | low |
| 2 | UX-CM-02 | no close on outside click, 5 windows | `content/pages/faq-page.tsx`, `components/blog-categories-dialog.tsx`, `components/content-ai-menu.tsx`, `media/components/image-editor-dialog.tsx`, `media/pages/media-library-page.tsx` | low |
| 3 | UX-CM-03 | required marks + note | `page-editor-page.tsx`, `blog-post-editor-page.tsx`, `faq-page.tsx`, `blog-categories-dialog.tsx` | low |
| 4 | UX-CM-04 | "no match" empty states | `content/pages/messages-page.tsx`, `newsletter-page.tsx`, i18n `content` | low |

All rows are frontend only: no API, database, permission or publishing change. Nothing is saved, published or sent for the user. Each row gets a test; the existing tests must stay green.

## 6. Baseline and verification

- Baseline before any change: `features/content`, `media`: **14 test files, 75 tests passed** (`.claude/reports/uxcm-baseline-vitest.log`, HEAD `9ee61b21`).
- Planned checks after the change:
  - typecheck, lint, build;
  - the new tests, and the same tests with the fixes removed (they must fail);
  - the module tests and the full Vitest suite (`--maxWorkers=4`).

  Browser checks: not done unless you ask (no Playwright).

## 7. Decisions taken while implementing

- **Page and blog editors (UX-CM-01).**
  - Unsaved = the form differs from the saved page / post (compared as JSON, as in modules 11 and 13). The baseline is the form as first shown, and it is reset after each save.
  - The rich text editor reports only user edits, so opening a page does not count as a change.
  - One `UnsavedGuard` per editor covers links (including *Design this page*), Back and closing the tab. Creating (moves to the new address) and deleting (goes back to the list) pass without asking.
- **Windows (UX-CM-02).** `onInteractOutside` prevents closing on the FAQ entry, AI write / improve, image editor and alt text windows. The blog categories window does so only while a category form is open; showing the list alone, it still closes on an outside click. The media picker and the "replace the Bangla?" question are unchanged.
- **Required marks (UX-CM-03).**
  - Page and blog post: *Title*, *Address* (`FormField required`), with the note at the top of the main card.
  - FAQ: *Question* (`FormField required`) and *Answer* (the shared `RequiredStar`, since the rich text editor is laid out by hand).
  - Blog category: *Name*, *Address*, with the note in the inline form.
- **Empty states (UX-CM-04).** Messages: with a search, "No messages match your search"; without one, the existing texts per tab. Sign-ups: with a search or a status, "No sign-ups match these filters". New keys `content.messages.noMatch`, `content.newsletter.noMatch` (English and Bangla).
- **Not changed:** any API, payload, permission or publishing logic.

## 8. Results and checks

Files changed:
- `frontend/src/features/content/pages/page-editor-page.tsx`, `blog-post-editor-page.tsx`, `faq-page.tsx`, `messages-page.tsx`, `newsletter-page.tsx`;
- `frontend/src/features/content/components/blog-categories-dialog.tsx`, `content-ai-menu.tsx`;
- `frontend/src/features/media/components/image-editor-dialog.tsx`, `media/pages/media-library-page.tsx`;
- `frontend/src/i18n/{en,bn}/content.ts` (2 keys each);
- new test `frontend/src/features/content/ux-cm-content-media.test.tsx` (6 tests).

| Finding | Before | After (as built) |
|---|---|---|
| UX-CM-01 | an unsaved page / post lost on leaving, no warning | asked first; saved or untouched leaves at once |
| UX-CM-02 | stray click closes 5 windows, work lost | windows stay |
| UX-CM-03 | 0 of 8 required fields marked | 8 of 8 + note |
| UX-CM-04 | a search with no result says "none yet" + setup hint | "no match" |

Checks run (logs in `.claude/reports/`):

| Check | Result | Log |
|---|---|---|
| `npm run typecheck` | exit 0 | `uxcm-typecheck.log` |
| `npm run lint` | exit 0 (one older warning in `store-builder`, not this change) | `uxcm-lint.log` |
| `npm run build` | exit 0 | `uxcm-build.log` |
| new tests | 6 passed | `uxcm-vitest-new.log` |
| new tests, fixes stashed | 6 failed | `uxcm-vitest-without-fix.log` |
| new tests, only `onInteractOutside` removed (FAQ, AI) | 2 failed (those two) | `uxcm-vitest-without-outside.log` |
| module tests | 15 files, 81 passed (baseline 14 files, 75) | `uxcm-vitest-module.log` |
| full Vitest `--maxWorkers=4` | 582 files passed, 1 skipped; 4524 tests passed, 3 skipped (module 13: 4518) | `uxcm-vitest-full.log` |

Not done: real-browser and responsive checks (no Playwright without your go-ahead). The outside-click guard on the blog categories, image editor and alt text windows is not covered by a test of its own.
