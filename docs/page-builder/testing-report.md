# Page builder — testing report (2026-12-23)

All runs on the Windows dev box. The backend ran on PostgreSQL `pos_test`, not SQLite. Nothing was tested in a real browser: no Playwright run, which is the project's default.

## Baseline (before any change)

| Suite | Result |
|---|---|
| Frontend vitest: `src/features/store-builder`, `src/storefront/builder`, `src/features/content` | 1439 passed, 3 skipped, 0 failed |
| Backend: `php artisan test --filter='Builder\|StoreBuilder\|Homepage'` (Storefront) | 688 passed, 0 failed (56 291 assertions) |

## After PB1

| Check | Result |
|---|---|
| `BuilderDuplicatePagePb1Test` (new): copy is unpublished and the source is unchanged (draft, revision, live version), audit `from: copy` + `source_id`; home with a running A/B test → copy's test is a draft and the source keeps running; custom HTML kept for the admin and left out (counted) for staff without the permission; header refused (`NOT_COPYABLE`), taken address 409, `landing:home` / `home` / bad slug / missing title 422; view-only user 403; another organization 404 | 5 passed (71 assertions) |
| Backend builder regression (same filter + PB1) | 693 passed, 0 failed (56 362 assertions) |
| `duplicate-page-dialog.test.tsx` (new): suggested name and address, request body, the editor opens on the copy; home page duplicate, inline 409, empty-address check with no request, "left out" message; viewers see no button; address helper | 4 passed |
| Frontend vitest: builder + storefront builder + content + i18n (with the error-code snapshot updated for `NOT_COPYABLE`) | 1460 passed, 3 skipped, 0 failed |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (no warnings in changed files) · 0 |
| `vendor/bin/pint` on changed PHP | passed |

## After PB2

| Check | Result |
|---|---|
| `inspector/bangla-first.test.ts` + `inspector/bangla-first-inspector.test.tsx` (new) | 11 passed |
| Frontend vitest: builder + storefront builder + content + translations + i18n | 1496 passed, 0 failed |
| Full frontend vitest | 4565 passed, 3 skipped, 0 failed (591 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 · 0 |

## After PB3

| Check | Result |
|---|---|
| `pb3-node-menu.test.tsx` (new): canvas right-click selects only that item and lists its actions with Delete last; Delete asks first; Duplicate adds a copy; Esc closes; a section shows Save as template; a Layers row opens the same menu; Show until… opens its panel; the menu key opens the menu of the selection | 5 passed |
| `canvas.test.tsx` (extended): `context-menu` is read as a canvas message; right-click on a node posts it and blocks the browser menu; outside nodes nothing is sent; menu key and Shift+F10 (not F10 alone) reach the editor | 25 passed (file) |
| Full frontend vitest (mini toolbar ⋯, Layers and Show on / Show until suites included) | 4571 passed, 3 skipped, 0 failed (592 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (no warnings in changed files) · 0 |

Not checked in a real browser: the menu's position over the scaled canvas, and the browser's own handling of the menu key inside the iframe.

## After PB4

| Check | Result |
|---|---|
| `BuilderVersionRetentionPb4Test` (new): with 50 versions nothing goes; the 52nd publish removes version 2 but keeps the named version 1; a named version 3 is skipped; a finished review's link to a removed version is cleared and the review stays; a saved copy stays; a removed version's restore is 404, named ones still render; the activity line; a 120-version history is cut to 50 at the next publish (71 removed, one audit row), another page and another organization untouched, numbers not reused; the theme keeps its newest 50 (`theme_versions_pruned`) | 3 passed (69 assertions) |
| Backend: `php artisan test --filter='Builder\|StoreBuilder\|Homepage\|Theme'` on `pos_test` | 765 passed, 0 failed (59 240 assertions) |
| Full frontend vitest (history texts, i18n parity) | 4571 passed, 3 skipped, 0 failed (592 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` · `vendor/bin/pint` | 0 · 0 (no warnings in changed files) · 0 · passed |

An earlier backend run stopped part way (exit 4, no test output) when the session was interrupted; it was run again in full with the result above.

## After PB5

| Check | Result |
|---|---|
| `BuilderSeoCanonicalPb5Test` (new): nofollow and a trimmed preferred address are saved and returned before `translations`; off / blank leaves the keys out; a `/p/…` path is accepted; `javascript:`, `ftp:`, `//…`, `/\…`, a bare path, an address with a space and one over 2048 characters are 422 at `seo.canonical`, a non-boolean nofollow at `seo.nofollow`; the shell head has the preferred canonical (path made absolute), robots `nofollow` / `noindex, nofollow`, a matching `X-Robots-Tag`, no hreflang and no `inLanguage`; pages without the settings and a 404 are unchanged | 3 passed (81 assertions) |
| `pb5-seo-canonical.test.tsx` (new): address check, normalize / problems, robots text, render payload, SPA head with Bangla on (canonical = preferred, no hreflang) and off; `seo-panel.test.tsx` (model read / write, switch and field, inline and server errors) | 45 passed (3 files with B9) |
| Backend: `php artisan test --filter='Builder\|StoreBuilder\|Homepage\|Theme\|Storefront'` on `pos_test` | 873 passed, 0 failed (61 112 assertions) |
| Full frontend vitest | 4581 passed, 3 skipped, 0 failed (594 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` · `vendor/bin/pint` | 0 · 0 (no warnings in changed files) · 0 · passed |

Found while testing: the document API's `BuilderJson::seo()` rebuilt a fixed shape and dropped the new keys on save; fixed to keep them when set.

Not checked in a real browser or with a search engine's URL inspection tool.

## After MF1 (media folders)

| Check | Result |
|---|---|
| `MediaFoldersMf1Test` (new): create (name trimmed and spaces collapsed), unique ignoring case (409), blank / too long refused, listed by name with counts, rename (own name in another case allowed, another folder's refused), delete keeps the pictures unfiled, all audited; upload into a folder, `?folder=` and `?folder=none`, move many / none changed / out of folders, no storefront cache bump on a move, edited copy keeps the folder, bad folder / ids / duplicates refused; other organization's folders and pictures invisible (404 / 422), store editors may list and filter but not change, cashiers forbidden | 3 passed (83 assertions) |
| `media-folders-mf1.test.tsx` (new): folder list with counts, open a folder, empty folder text, create (server "exists" shown under the name), rename, delete with its count; select two and move, move one (default another folder, "Not in a folder" sends null), upload into the open folder; no move controls without folders; picker folder filter | 4 passed (media folder: 18 passed) |
| Backend: `php artisan test --filter='Media\|Storefront\|Cms\|OnlineCatalog\|Builder'` on `pos_test` | 1027 passed, 0 failed (63 472 assertions) |
| Full frontend vitest | 4583 passed, 3 skipped; 2 failed on the first run (a Bengali digit in a Bangla message, and the checked-in backend error-code list missing the 3 new codes), both fixed and re-run: `src/i18n` + `src/features/media` 35 passed |
| `npm run typecheck` · `npm run lint` · `npm run build` · `vendor/bin/pint` | 0 · 0 · 0 · passed |

The migration ran on `pos_test` (RefreshDatabase) only, not on the local `pos` database. Not checked in a real browser.

## After PB6 (duplicate a popup)

| Check | Result |
|---|---|
| `BuilderDuplicatePopupPb6Test` (new): a live, switched-on popup copied with the same content and settings (bar layout, priority, label), the copy off and unpublished with a new `popup:` key (a sent `key` ignored), the source unchanged and still the only one served to shoppers, audit `from: copy` + `source_id`, the copy publishes and switches on; custom HTML kept for the admin and left out (counted) for an editor without the permission; title required; `storefront.view` only → 403; another store → 404 | 3 passed |
| `BuilderDuplicatePagePb1Test` (PB1, re-run) | 5 passed |
| `pb6-duplicate-popup.test.tsx` (new): popup row Duplicate with its hint, dialog without an address and with the popup texts, posts `{title}` only, opens the copy, reports left-out custom HTML; viewers get no button | 2 passed (store-builder pages: 94 passed) |
| Backend: `php artisan test --filter='Builder\|StoreBuilder\|Homepage\|Theme\|Popup'` on `pos_test` | 773 passed, 0 failed (59 430 assertions) |
| Full frontend vitest | 4587 passed, 3 skipped, 0 failed (596 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` · `vendor/bin/pint` | 0 · 0 · 0 · passed |

Not checked in a real browser.

## After PB7 (duplicate a global section)

| Check | Result |
|---|---|
| `BuilderDuplicateGlobalPb7Test` (new): a published global shown on a page copied with the same content and ids, unpublished, `context` page, used by no page, a new `global:` key (a sent `key` ignored); the source, its page and its usage unchanged; audit `from: copy`, `source_id`, `context`; the copy publishes and a page can show both; a header global stays a header global; custom HTML kept for the admin and left out (counted) for an editor without the permission; title required; `storefront.view` only → 403; another store → 404 | 3 passed |
| All duplicate tests (PB1, PB6, PB7) | 11 passed (168 assertions) |
| `pb7-duplicate-global.test.tsx` (new): global row Duplicate with its hint, dialog without an address and with the global texts, posts `{title}` only, opens the copy, the globals list is loaded again; viewers get no button | 2 passed (store-builder pages: 96 passed) |
| Backend: `php artisan test --filter='Builder\|StoreBuilder\|Homepage\|Theme\|Popup\|Global'` on `pos_test` | 776 passed, 0 failed (59 480 assertions) |
| Full frontend vitest | 4588 passed, 1 failed, 3 skipped: `inventory/pages/sc9-assemblies.test.tsx` could not find its preview table under full-suite load; no inventory file is changed here, and the file passes on its own (10 passed) |
| `npm run typecheck` · `npm run lint` · `npm run build` · `vendor/bin/pint` | 0 · 0 · 0 · passed |

Not checked in a real browser.

## After PB8 (one publish flow for computer and phone)

| Check | Result |
|---|---|
| `quick-editor.test.tsx`: new test — after publishing on a phone, the success message and the warning about a global section the page uses that is not published; it fails on the old phone code (11 passed, 1 failed) and passes on the new | 12 passed |
| Store-builder and storefront vitest (desktop publish, schedule, review, "Also publish" tests unchanged) | 1479 passed, 3 skipped (184 files), before the new test |
| Full frontend vitest | 4590 passed, 3 skipped, 0 failed (596 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (one existing warning in `inspector/content-forms.tsx`, not changed here) · 0 |

No backend change, so no backend tests were run. Not checked in a real browser.

## After PB9 (right-click menu for several selected items)

| Check | Result |
|---|---|
| `pb3-node-menu.test.tsx`: 3 new tests — a right-click on one of two selected items keeps both selected and opens "2 selected items: actions" with the group actions, Delete all last; Duplicate all adds one copy of each; Delete all asks first; a right-click outside the selection selects only that item; the menu key and a Layers row in the selection open the group menu; Duplicate all on items in two columns is off and says why. With the old editor wiring the 3 fail; with the new all 8 pass (3 runs in a row) | 8 passed |
| `editor-b12.test.tsx` (group toolbar, now on the shared checks) | passed (13 with the file above) |
| Store-builder vitest | 1245 passed, 3 skipped (144 files) |
| Full frontend vitest | 4593 passed, 3 skipped, 0 failed (596 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (only the existing warning in `inspector/content-forms.tsx`) · 0 |

No backend change, so no backend tests were run. Not checked in a real browser.

### Real-browser run and fixes after PB9

The editor was driven in Chromium with a mocked backend (`/run-pos` skill, `scenarios/builder-right-click.mjs`). The screenshots showed two problems, both fixed:

| Problem | Fix | Check |
|---|---|---|
| Right-click menus stuck at 128px wide, shortcuts cut off | `w-max max-w-72` on the menu (105a2498) | screenshots: one line per item, Ctrl+D in full |
| After Duplicate all, the toolbar covered the original button | `toolbarPosition` goes below when above hides another item and below hides less than half as much (shares of each item) | `canvas-frame.test.tsx` 4 new tests (the wide-heading one fails with a pixel-area rule); screenshots: toolbar under the copies, single text keeps it above; store-builder + storefront vitest 2487 passed, 3 skipped; typecheck · lint · build 0 · 0 · 0 |

## What the tests check

The backend tests read the stored document back through the API. They check the copied draft content and revision, that the source is unchanged, and the audit row in `audit_logs`, so the check covers what is actually saved, not just what the screen shows.

## Round 2 audit (2026-12-23)

| Check | Result |
|---|---|
| Saved pages, local `pos` DB, read-only (`SET TRANSACTION READ ONLY`, rolled back): every builder document's draft and live version through `PrepareBuilderContent` (the save rules: schema, sanitizer, references) in its own context | 25 documents (10 pages, 4 headers, 4 footers, 5 zones, 2 popups): 25 / 25 drafts and 17 / 17 live versions pass; all schema v1 |
| Browser walk (Chromium, mocked backend): 18 steps across the library, canvas, properties panel, devices, layers, sections, undo / redo, shortcuts, publish dialog, Easy mode | All work. Templates, media and page list not checked (mock limits) |
| Toolbar follow-up: a column with its item's exact box was counted twice | `canvas-frame.test.tsx` 24 passed (the new test fails without the fix); browser: after Ctrl+D on a section with a spacer section below, the toolbar sits under the copy (y 261–293), not over the original's button |

## After R1 (toolbar beside the first item's words)

| Check | Result |
|---|---|
| `canvas-frame.test.tsx`: 4 new tests — the top heading's toolbar goes right of its words; right of longer words; never over the item's own words (no room → below); without ink (older canvas) → below | 29 passed with `ink.test.ts` |
| `ink.test.ts` (new): words and links, not the full-width block; nothing measurable → null; no Range boxes → null | 2 passed |
| Browser (run-pos): top heading selected | toolbar x 845–1201, y 58–90: right of "Fresh sweets every morning", the text under it visible (before: y 90–122, over the text) |
| Browser: text and button selected; Duplicate all; Ctrl+D with a spacer section below | unchanged (above; below the button; under the copies; under the copied section) |
| Store-builder + storefront vitest | 2493 passed, 3 skipped (247 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (only the existing warning) · 0 |

## After R5 (toolbar beside the words for any item)

| Check | Result |
|---|---|
| `canvas-frame.test.tsx`: new test — the text under the heading gets the spot right of its words; without ink (words fill the box) it stays above | 28 passed |
| Existing placement tests (PB9 below after Duplicate, spacer section, R1, stays-above) | pass unchanged; a first version that let the spot sit outside the item (right margin) or in a section's empty top row failed 4 of them, so the spot now needs words in the top row and must fit inside the item |
| Browser (run-pos): text under the top heading selected | toolbar x 830–1186, y 101–133: right of "Baked by hand since 1998.", heading words visible (before: x 425–781, y 65–97, over the heading) |
| Browser: heading; button; Duplicate all | unchanged (right of the heading's words; below the button; under the copies) |
| Browser: Ctrl+D on a section with a spacer section below | toolbar y 159–191 in the copy's top row beside its heading (before: under the copy); off the original |
| Store-builder + storefront vitest | 2494 passed, 3 skipped (247 files) |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (only the existing warning) · 0 |

## R2 (browser smoke scenario)

| Check | Result |
|---|---|
| `builder-smoke.mjs` on the current code | 16 / 16 steps ok, about 1 min |
| The same with the menu's `w-max` removed and the toolbar placed without item boxes (old G9–G11 behaviour), restored afterwards | 5 steps fail: `toolbar (425,90 356×32) covers text`, `menu items cut off: Duplicate Ctrl+D`, `toolbar (349,218 296×32) covers item 6 of section 1`, and others |
| First draft | 2 steps failed, both in the scenario, not the product. `add-by-drag` read only the first section, but the drop makes a new section (the drag works). In the `?` step the body click was intercepted (the audit script had ignored that error); the step now blurs the focus instead |

## R3 (wider mocked backend)

| Check | Result |
|---|---|
| `builder-smoke.mjs` with the 3 new steps | 19 / 19 ok, about 1.5 min |
| Template insert | "Welcome hero" inserted after the selected section; its heading on the canvas; `instantiated` = `neutral-hero` |
| Image from the media library | the picker lists 2 pictures, and 1 with the folder "Shop front"; the picked picture is saved (`media_id`) and drawn on the canvas (`/favicon.svg`) |
| Page list (`/admin/storefront/pages`) | loads; "Your pages 2" with Sweets and Eid offers |
| `builder-right-click.mjs` on the new mock | passes |
| Calls only the catch-all answers (empty list) | comments, presence, globals, page check, reviews, insights, theme presets, demo stores: no screen errors |
| First draft | `image-from-media-library` failed: the inspector kept the Style tab from an earlier step, so "Choose image" was hidden. The step now opens the Content tab |
| Seen on the screenshots | G13: a new Image's toolbar covers the heading or button above it (R6 proposed) |

## R4 (live pages on the storefront)

| Check | Result |
|---|---|
| `storefront:builder-check-live` on the local `pos` database (development data, read-only, rolled back) | 17 / 17 live documents pass the save rules and render in English and Bangla; 34 payloads dumped (4 stores: home, header, footer, shop-page top zone; 1 landing page) |
| First run | 4 home pages failed: the cache store is the database, so rendering wrote cache rows, and the READ ONLY transaction refused them. The command now uses an in-memory cache. Several stores' `home` pages overwrote each other's dump files; the file names now start with the organization id |
| `live-pages.check.test.tsx` with the 34 payloads | 34 / 34 render: no error, no console error, every section drawn |
| Same test without `BUILDER_LIVE_DUMP` | 1 skipped |
| Same test on broken copies of a payload | a section without an id fails (React key error logged). `data`, `media`, an element's `props` or a column's `elements` set to null, or `columns` not a list, render quietly: the renderer guards them, so they pass |
| First harness | every header, footer and home page failed with `useStorefront must be used inside the storefront layout`; the test now wraps the renderer like the storefront layout and the builder canvas do (bootstrap context and notices) |
| `BuilderCheckLiveR4Test` (pos_test) | 3 passed. (1) 2 live pages of 3 (a draft-only one is skipped), 4 dumps, builder row counts and the document unchanged. (2) A live version with an unknown element type → exit 1, named with `save rules:`. (3) `--organization` limits the check |
| Backend Storefront suite (pos_test) · Pint | 858 passed · ok |
| Frontend `typecheck` · `lint` | 0 · 0 (only the existing warning) |

## R6 (toolbar over a picture, G13)

| Check | Result |
|---|---|
| `canvas-frame.test.tsx`: 2 new tests | a picture under a heading with the next item tight → its own top-right corner `{598, 72}`; words in that corner (a caption), no `words` (older canvas) or an item shorter than toolbar + 8 px → above as before |
| `ink.test.ts`: 2 new `wordsOf` tests | words only (a picture is not words); null for a picture or an empty item |
| First version | failed the new test: with no ink, the item's own box counted as its content in the top row, so R1's spot moved past the item's right edge. R6 now uses the plain top-right corner |
| `builder-smoke.mjs` (toolbar checked after adding the empty Image and after picking a tall picture) | 19 / 19 ok. Picture case: toolbar in the picture's top-right corner, heading above fully visible |
| Same with the frame not passing `words` (old behaviour), restored afterwards | fails: `toolbar (425,188 292×32) covers item e_61wmqs` |
| `builder-right-click.mjs` | passes |
| Store-builder + storefront vitest | 2497 passed, 4 skipped; 1 failure in `storefront-checkout.test.tsx` (BD2a area message) under full-suite load. Re-run alone: 28 / 28 passed; not touched by R6 |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (only the existing warning) · 0 |

## Round 3 audit (2026-12-23)

| Check | Result |
|---|---|
| Browser walk (Chromium, mocked backend, scratch scenario): devices, keyboard delete, long heading, copy / paste style, hide, 409, 422, offline, undo after template, version history, Bangla, dark, 1280×720 | All work except G14. G15 is a mock gap |
| Toolbar layout check per device | desktop: clear; tablet and mobile with the heading selected: toolbar covers the text below; long heading on desktop: same |
| Delete dialog title, re-run on a clean editor | text → "Delete this text?", button → "Delete this button?", heading → "Delete this heading?" |
| Text inspector in light and dark | both show the text in the rich-text field |
| Console errors | only the expected 409, 422 and offline ones |

No product code changed in round 3.

## R7 (toolbar at the canvas's top edge, G14)

| Check | Result |
|---|---|
| `canvas-frame.test.tsx` | 31 passed. The R1 test "no room right of the words → below" now expects the heading's own top-right corner `{598, 2}`. New: an item shorter than toolbar + 4 px, or a corner that hides a badge as much as below hides the text, → below as before |
| `builder-smoke.mjs`, 3 new steps (top heading on tablet, on mobile, long heading on desktop) | 22 / 22 ok |
| Same with R7 switched off, restored afterwards | fails the 3 new steps, e.g. `toolbar (439,98 356×32) covers text` |
| Screenshots | tablet: over "rning"; long heading: over ", baked by hand with"; mobile: over the first line "Fresh sweets every" (the toolbar is as wide as the phone). Text and button clear in all three |
| `builder-right-click.mjs` | passes |
| Store-builder + storefront vitest | 2499 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 (only the existing warning) · 0 |

## R8 (version history in the browser mock, G15)

| Check | Result |
|---|---|
| `builder-smoke.mjs` with the new `version-history` step | 23 / 23 ok in 2 runs. A first run failed `add-by-drag` once (the spacer was not dropped), unrelated to R8; it passed in the next 2 runs |
| Same with a mock restore that leaves the draft as it was, restored afterwards | fails `version-history` (the canvas never shows "Sweets for Eid") |
| Screenshots | history: saved copy, "Eid sale" with Live and View, version 1; compare: version 2 on the left, the draft on the right, the change list with the heading and button text changes. Found G16 (a toast over the compare screen's top-right buttons) |
| `builder-right-click.mjs` (same mock, now with a live version) | passes |

## Round 4 audit (2026-12-23)

| Check | Result |
|---|---|
| Browser walk (Chromium, mocked backend, scratch scenarios): keyboard, editing text on the page, inner row, Style on mobile, Easy mode, zoom, checks panel, Bangla, a 40-section page, a scrolled item | All work except G17–G19 |
| Editing text on the page: Enter / double-click to start; Tab / click away / Esc to end | Enter and double-click start it; Tab and click away save; Esc drops the typing (G17) |
| 40-section page (161 layers) | load 1171 ms, select 161 ms, edit 69 ms, duplicate 78 ms, Layers 259 ms |
| Accessible name of the checks rail button | "Check page 1 warning" |
| `php artisan storefront:builder-check-live` on local `pos` (read-only) | 17 / 17 live documents pass |
| Console errors | none |

No product code changed in round 4. First-pass script misses, re-checked with targeted probes and not counted as findings: Easy mode (the Column inspector was showing), zoom (it is a label), Ctrl+F and Alt+↑ (Layers panel closed), Enter (checked too early).

## R9 (Esc keeps the typing, G17)

| Check | Result |
|---|---|
| `canvas-edit.test.tsx` | the old "Escape cancels" test now expects a commit with the typed value; new: Escape or Tab with nothing typed is a cancel. Canvas + shortcut tests 53 passed |
| `builder-smoke.mjs`, new step `edit-on-page-esc` (double-click the text, type, Esc, then Ctrl+Z) | 24 / 24 ok: the draft keeps "Fresh daily.", Ctrl+Z takes it out |
| Same with the old `use-canvas-editing.ts`, restored afterwards | fails `edit-on-page-esc` |
| `builder-right-click.mjs` | passes |
| Store-builder + storefront vitest | 2500 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 · 0 |

## R10 (format bar placement, G18)

| Check | Result |
|---|---|
| `format-bar.test.ts` (new, 5 tests) | nothing around → above left; heading words on the left → above right `{16, 644}`; words across and the button below left → below right `{90, 644}`; no room above → below; neither fits → kept on screen; never past the right edge |
| `builder-smoke.mjs`, new step `format-bar` (double-click the text under the heading, bar clear of the heading's words and the button) | 25 / 25 ok |
| Same with the old `format-bar.tsx`, restored afterwards | fails: `format bar (425,67) covers heading` |
| Screenshots | desktop: above, right of "Fresh sweets every morning"; mobile: below, right of "Order now" |
| `builder-right-click.mjs` | passes |
| Store-builder + storefront vitest | 2505 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 · 0 |

First version of the smoke check sat in the `edit-on-page-esc` step and passed against the old code: by then earlier steps had put a divider between the heading and the text. It now runs on the untouched page.

## R11 (named disabled buttons, G19)

| Check | Result |
|---|---|
| `editor.test.tsx` (header, no address) | Preview draft: `aria-disabled`, not `disabled`, description "Preview needs a store address…", no wrapper with a tabindex |
| `editor-b16.test.tsx` (someone else editing) | Publish: `aria-disabled`, description "Someone else is editing this page"; pressing it shows that and opens nothing; after Take over no `aria-disabled` |
| `builder-smoke.mjs`, new step `disabled-buttons-named` | 26 / 26 ok: Preview draft and Preview on your phone are `aria-disabled` with "store address" in their description; no tab stop in the top bar without a role and a name |
| Same with the old `toolbar.tsx`, restored afterwards | fails `disabled-buttons-named` |
| Browser: hover Preview draft; Enter on the phone preview | tooltip with the reason; toast "Needs a store address — add a domain under Settings & domains", no dialog |
| `builder-right-click.mjs` | passes |
| Store-builder + storefront vitest | 2505 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 · 0 |

## Round 5 audit (2026-12-23)

| Check | Result |
|---|---|
| Browser walk (Chromium, mocked backend, scratch scenarios): Add panel, command box, undo / redo, links, image picker, drag, Show on, column layouts, tablet windows, leaving unsaved | All work except G20–G25 |
| Command box, first open, local dev server | input ready after 365 ms (second open 161 ms); with the code 600 ms slow, fast typing goes to the page (G22) |
| Editor at 820 × 1180 / 1024 × 768 / 1280 × 800 | canvas 135 / 339 / 595 px, zoom 10 / 25 / 44 % (G21) |
| Unsafe link addresses (`javascript:alert(1)`, `shop`) | field marked invalid; link box for words refuses `javascript:` |
| `php artisan storefront:builder-check-live` on local `pos` (read-only) | 17 / 17 live documents pass |

No product code changed in round 5. First-pass script misses, re-checked with targeted probes and not counted as findings: the image step (the Add panel button toggled the panel shut), the steps after it (the media dialog was still open), the first undo / redo readings (autosave was read before it had saved), the command box test that did not wait for the box.

## R12 (toolbar of a thin item, G20)

| Check | Result |
|---|---|
| `canvas-frame.test.tsx` | 33 passed. New: a Divider under a short heading → above on the right; words running across → stays left. Changed on purpose: two "stays above" cases now sit above on the right, where they hide less (100 px of the heading instead of 300; clear of the button) |
| `builder-smoke.mjs`, `add-by-click` now checks the new Divider's toolbar against the heading's and the text's words | 26 / 26 ok (one run had a one-off `image-from-media-library` timeout; the re-run passed) |
| Same with the old `toolbar-position.ts`, restored afterwards | fails `add-by-click`: `Divider toolbar (425,65) covers the heading's words` |
| Browser look (desktop, mobile, Spacer) | desktop: above on the right, clear; mobile: the heading wraps and counts as one box, so it stays on the left; Spacer right under the Divider: stays on the left (the right side covers the Divider about as much) |
| Store-builder + storefront vitest | 2510 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 · 0 |

## R13 (tablet-sized windows, G21)

| Check | Result |
|---|---|
| `b24c-easy-shell.test.tsx`, new "R13 tablet-sized windows" | 15 passed: 1024 px opens with the panel closed and Add opens it; 820 px and Layers; Easy mode at 820 px (Templates starts closed too, its rail item opens it); 1280 px as before |
| Same with the old `editor.tsx` / without the Easy-mode guard | 2 / 1 of the new tests fail |
| `builder-smoke.mjs`, new step `tablet-window` | 27 / 27 ok: at 820 × 1180 the left panel is closed, the canvas is at least 380 px wide, Layers opens the panel |
| Same with the old `editor.tsx`, restored afterwards | fails `tablet-window` |
| Browser: canvas width and zoom at 820 / 1024 / 1280 px | 423 px 31 % / 627 px 46 % / 595 px 44 % (before: 135 px 10 % / 339 px 25 % / 595 px 44 %) |
| Browser: Easy mode at 820 px | panel closed, phone view at 100 % (before the Easy-mode guard: Templates open, canvas 115 px) |
| `builder-right-click.mjs` | passes |
| Store-builder + storefront vitest | 2514 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 · 0 |

## R14 (command box ready at once, G22)

| Check | Result |
|---|---|
| New `editor-r14.test.tsx` (own file: the loaded code is kept per module) | passes: an idle task is queued at open; after it runs, the first Ctrl+K shows the box in the same render |
| Same without the preload / with an idle task that does nothing | fails (`expected 0 to be greater than 0` / `Unable to find … command-box`) |
| `builder-smoke.mjs`, `command-box` now checks the code was fetched before the first Ctrl+K and that "spacer" typed at once lands in the box | 27 / 27 ok |
| Same with an idle task that does nothing, restored afterwards | fails `command-box`: `the command box code was not fetched before the first Ctrl+K` |
| Browser: request timing | `command-box.tsx` fetched at +1.3 s, before the editor was ready (+2.0 s) |
| Browser: box code 600 ms slow, "spacer" typed at 60 ms a key, Ctrl+K 1000 / 300 / 0 ms after a canvas click | "spacer" every time; comment box never opens (before: empty search, comment box open) |
| Browser: Ctrl+K right after a page reload and a click (the round 5 probe) | "spacer" or "sacer" (1 of 2 runs): the click's message arrives after the box opened and blurs its input for about 60 ms — the edge noted under R14 |
| `builder-right-click.mjs` | passes |
| Store-builder + storefront vitest | 2515 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 · 0 |

## R15 (items hidden on a device, G23)

| Check | Result |
|---|---|
| `compile-styles.test.ts`: `markHidden` writes the faded, outlined rule in the device's range instead of `display:none`; without it, `display:none` as before | passes |
| New `editor-r15.test.tsx`: `hiddenOnDevice` (outermost only); in Mobile view the text set off on phones gets the canvas tag "Not on phones" and a Layers mark (the sample's spacer, already off on phones, too); none on desktop or tablet | passes |
| Same with the editor not passing the hidden list / without the Layers mark | fails (`Unable to find … device-hidden-e_text` / `… layer-device-hidden`) |
| `builder-smoke.mjs`, new `device-hidden` step: Advanced → Show on mobile off; Mobile view: the text is visible at opacity < 0.5 with the tag; turning it back on removes the tag | 28 / 28 ok |
| Same with the canvas not marking (`markHidden: false`), restored afterwards | fails `device-hidden` (the text is not visible) and, from the state it leaves, `layers-section-duplicate` |
| Browser look (screenshot `smoke-10-device-hidden`) | tag at the item's top-right, clear of its words; the item selectable, inspector and toolbar shown; tablet and desktop views unchanged; saved `visibility` `{desktop:true, tablet:true, mobile:false}` |
| `builder-right-click.mjs` | passes |
| Store-builder + storefront + i18n + dark-mode guard vitest | 2538 passed, 4 skipped (the tag's `bg-neutral-700` is allow-listed as the audience badge's is) |
| `npm run typecheck` · `npm run lint` · `vite build` | R15's files: no type errors · 0 errors · builds. `tsc -b` as a whole currently stops on another session's unfinished web-returns files, not on R15 |

## R16 (Ctrl+K for a link while editing text, G24)

| Check | Result |
|---|---|
| `canvas-edit.test.tsx`: in the rich text being edited, Ctrl+K sends the link request (no editor key), the Link button's tooltip reads "Link (Ctrl+K)", a key pressed before the answer is held off, and keys work again after it | passes |
| Same with the Ctrl+K branch doing nothing / without holding keys | fails (`expected … to have a length of 2 but got 1` / `expected true to be false`) |
| `editor-b12.test.tsx`: the shortcut sheet lists "Link the selected words" | passes |
| Browser probe before the fix of the typing gap: "hand" selected, Ctrl+K, "/shop" + Enter typed at 40 ms a key | the keys went into the text: `<p>Baked by /shop</p><p>&nbsp;since 1998.</p>` |
| After: same at normal speed | `<p>Baked by <a href="/shop">hand</a> since 1998.</p>`, saved |
| After, with the link box's code 600 ms slow | the words stay as they were; the box opens late without the first keys |
| After, without the idle / edit-start fetch | the words stay; the box isn't ready for the typing |
| Ctrl+K → link input focused | 383 ms the first time when the code is still loading, then 69–80 ms |
| `builder-smoke.mjs`, new `link-key` step: Ctrl+K opens the box with the focus, the words unchanged; "/shop" + Enter links "hand", saved; Ctrl+Z takes it back | 29 / 29 ok |
| Same with the Ctrl+K branch doing nothing, restored afterwards | fails `link-key` (`toBeFocused`) |
| `builder-right-click.mjs` | passes |
| Full vitest | 4686 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

## R17 (Add panel search words, G25)

| Check | Result |
|---|---|
| `b24c-easy-shell.test.tsx`, new test: "ছবি" and "photo" find Image (not Heading), "carousel" Hero slider, "বাটন" Button, "spacer" Spacer; "photo zzzz" finds nothing and says so | passes |
| Same with the old search (name or hint only) | fails (`Unable to find … add-image`) |
| `builder-smoke.mjs`, `add-search` now also searches "ছবি" (Image) and "separator" (Divider) | 29 / 29 ok |
| Same with the old `add-panel.tsx`, restored afterwards | fails `add-search` |
| `builder-right-click.mjs` | passes |
| Full vitest | 4687 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

## Round 6 audit (2026-12-24)

| Check | Result |
|---|---|
| Browser walk (Chromium, mocked backend, scratch scenarios): clipboard keys, Ctrl+D, Delete, undo / redo, Esc and arrow selection, inner row columns and handles, View menu, Bangla and dark admin, Tab order | All work |
| Toolbar placement against each item's words, windows 1280 / 1366 / 1440 / 1536 / 1600, Desktop / Tablet / Mobile | The first heading's toolbar covers the text below at 1280–1440 (Desktop) and 1366 (Tablet) (G26); a click there hits a toolbar button. Fine at 1536 and up |
| Mobile view, text selected | covers the heading's last line; no free spot (noted, not a finding) |
| `php artisan storefront:builder-check-live` on local `pos` (read-only) | 17 / 17 live documents pass |

No product code changed in round 6. A first probe read the saved draft before autosave had sent it, and its clicks on the text landed on the heading's toolbar; re-measured through the canvas and with arrow-key selection.

## R18 (toolbar of the first heading on a laptop, G26)

| Check | Result |
|---|---|
| `canvas-frame.test.tsx`: the first heading on a laptop gets the spot below on the right; stays below on the left when the right hides about as much (no words known); a heading taller than the toolbar keeps R7's own corner | 3 new tests pass (36 in the file) |
| Same with the old `toolbar-position.ts` | fails the first new test |
| Browser, each item's toolbar against the other items' words, 1280 / 1366 / 1440 Desktop, 1366 / 1600 Tablet and Mobile | no item's toolbar covers another's words, except the Mobile text over the heading's last line (no free spot, as in round 6) |
| Browser, a click on the text's words after selecting the heading, 1280 / 1366 / 1440 | selects the text (before: the heading's toolbar took the click) |
| `builder-smoke.mjs`, new `laptop-window` step (1366 × 768, each item of the first section, words measured from text nodes) | 30 / 30 ok |
| Same with the old `toolbar-position.ts`, restored afterwards | fails `laptop-window`: `toolbar of item 1 (406,82) covers the words of item 2`, and `toolbar-heading-tablet`; two later steps time out after it |
| `builder-right-click.mjs` | passes |
| Full vitest | 4703 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

## Round 7 audit (2026-12-24)

| Check | Result |
|---|---|
| Browser walk (Chromium, mocked backend, scratch scenarios): inspector typing and undo, per-device text size, every rail panel, a ready-made palette on the canvas, Easy mode switch, rail button names | All work |
| Alt+↑ / Alt+↓ with an item selected on the page | selects the previous / next item, does not move it (G27) |
| `php artisan storefront:builder-check-live` on local `pos` (read-only) | 17 / 17 live documents pass |

No product code changed in round 7. The palette probe first read the old colour because the mocked backend answered each save with the old settings; with a mock that keeps what was saved, the canvas turns blue at once and stays.

## R19 (Alt+↑ / Alt+↓ move the item on the page, G27)

| Check | Result |
|---|---|
| `editor-r19.test.tsx`: from the canvas (moves one place, stays selected, stops at the end without the selection jumping, one undo step, a plain ↓ still selects); from the editor window with the focus on the page; several selected move as a block; in the phone view only the phone order changes (saved `device_order`); the shortcut sheet lists the keys under "Changing the selection" | 5 new tests pass |
| `canvas.test.tsx`: `isEditorShortcut` passes Alt+↑ / Alt+↓ (not Alt+←, not Ctrl+Alt+↑); the canvas posts `alt: true` with the key | pass (21 in the file) |
| Same tests before the change | all 5 editor tests and both canvas tests fail |
| Browser (Chromium, mocked backend): Alt+↑ with the focus on the editor page and with the focus inside the canvas frame | the text moves above the heading in both |
| `builder-smoke.mjs`, new `alt-move` step (Alt+↑ on the text, a plain ↓, Ctrl+Z) | 31 / 31 ok |
| Same with the old `editor.tsx`, restored afterwards | fails `alt-move` |
| `builder-right-click.mjs` | passes |
| Full vitest | 4708 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

The first smoke runs failed on the step itself, not on R19: an earlier step had put a Divider between the heading and the text (so Alt+↑ rightly swapped the text with the Divider), the heading's toolbar covered the middle of the text's row, and the key was pressed before the canvas had reported the click. The step now checks the text's place among its column's items, clicks the text's first words, and waits for its toolbar. One run failed to open the editor with "Invalid hook call" (Vite optimising its dependencies on a cold start); the next run was clean.

## Round 8 audit (2026-12-24)

| Check | Result |
|---|---|
| Browser walk (Chromium, mocked backend, scratch scenarios): Spacing and Border fields with the keyboard, the Link field's labels and set-up hints, Copy style, the Page panel, Easy mode | All work |
| Width of the ⋯ menus (toolbar, group toolbar, Layers item and section) against the right-click menu | 128 px each, items wrap onto two or three lines (G28); right-click 229 px |
| Link field with 3 pages, 40 categories, 20 brands and 60 posts | 134 options, no search, first-letters typing only (G29) |
| Paste style after copying a button's style, on a heading | greyed out with no reason (G30) |
| `php artisan storefront:builder-check-live` on local `pos` (read-only) | 17 / 17 live documents pass |

No product code changed in round 8. The first probes read the wrong panel (the Escape that closed nothing selected the column), and a check for wrapped menu items counted every item, the right-click menu's too; the menus were judged by their measured widths and screenshots instead.

## R20 (⋯ menus wide enough for their items, G28)

| Check | Result |
|---|---|
| Browser, menu widths (English): toolbar ⋯, group toolbar ⋯, Layers item ⋯, Layers section ⋯ | 229 / 270 / 189 / 288 px (were 128 each); the right-click menu stays 229 |
| Browser, the same menus in Bangla | 185 / 234 / 180 / 282 px; no item's words on more than one line |
| `builder-smoke.mjs`, new `menus-one-line` step (toolbar, group, Layers item and section, top bar More page actions) | 32 / 32 ok |
| Same with the five menu files as before, restored afterwards | fails `menus-one-line`: `toolbar ⋯: items on more than one line: Computers and tablets only \| Select the column \| Paste after this Ctrl+V` |
| `builder-right-click.mjs` | passes |
| Full vitest | 4716 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

No jsdom test: jsdom lays nothing out, so a menu's width can only be seen in the browser. The Comments and Templates ⋯ menus got the same class but were not opened in the browser (the mocked backend has no comments or saved templates).

## R21 (a Link field you can search, G29)

| Check | Result |
|---|---|
| `r21-link-search.test.tsx`: "eid" finds the page and the post under their groups, picking the post links `/blog/p7` and closes the list, the current link is marked, the search starts empty when opened again; words in any order and the group name ("sweets categories", "3 brand"); Enter picks the first match, Esc closes without a change; nothing matching says so, No link and Custom link… stay findable | 4 new tests pass (fail before: the list has no search box) |
| Existing link tests (`b24a-links`, `inspector`, `b17-forms`, `b19-forms` and the rest of `inspector/`) | 402 pass; the Bangla check now reads the list's group headings from `[cmdk-group-heading]` |
| Browser, 3 pages + 40 categories + 20 brands + 60 posts (134 options) | "eid" leaves "Eid offers" and "Best Eid offers this year" (list 136 px tall); ↓ and Enter pick the post; the focus returns to the field |
| Browser, the field closed next to the Look dropdown | same height, width, border, background, radius, font and padding |
| `builder-smoke.mjs`, new `link-search` step ("chat" lists WhatsApp chat, Messenger chat and Call us; "checkout" + Enter links `/checkout`; Ctrl+Z puts `/shop` back) | 33 / 33 ok |
| Same with the old `fields.tsx`, restored afterwards | fails `link-search` (no search box takes the focus) |
| `builder-right-click.mjs` | passes |
| Full vitest | 4720 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

The search box's name comes from cmdk's own `label` (an `aria-label` on the input is overridden by the label cmdk links to it).

## R22 (Paste style says why it is unavailable, G30)

| Check | Result |
|---|---|
| `editor-r22.test.tsx`: nothing copied (right-click menu: greyed out, "Copy the style of something first."); a button's style on a heading (the sentence with button / heading) while heading → text pastes with plain "Paste style"; the "2 selected" menu's Paste style to all ("…doesn’t fit any of the selected items."); Bangla (no English words in the item) | 4 new tests pass; with the old five files 3 fail (the Bangla one passes there, as no reason is shown at all) |
| `pb3-node-menu.test.tsx` | passes; the group item's expected name now includes its reason |
| `builder-smoke.mjs`, new `paste-style-reason` step (Copy style on the button; the heading's toolbar ⋯ shows the reason, each item's name still on one line; heading + text: the group ⋯ shows the "fits none" reason) | 34 / 34 ok |
| Same with the old five files, restored afterwards | fails `paste-style-reason` (the item has no reason under its name) |
| `builder-right-click.mjs` | passes |
| Full vitest | 4724 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

The reason wraps under the item's name inside the menu's 288 px (screenshot `smoke-paste-style-reason`).

## Round 9 audit (2026-12-24)

| Check | Result |
|---|---|
| Browser walk (Chromium, mocked backend, scratch scenarios `r9a`–`r9f`): Delete and Ctrl+Z, a section's background colour, a second section from Add and from a drop, Spacer and Inner row, the heading moved by its toolbar grip, a Layers row moved by its grip | All work |
| A new Image right after using the Style tab | opens on Style; Choose image is hidden on Content (G31) |
| An Image with no picture, on the page | an empty white box, no icon or words (G32) |
| A column with every item deleted | a striped strip with no words; the nearby + adds a column (G33) |
| A Layers row dragged by its name | words of the rows highlighted, the row stays (G34) |
| `php artisan storefront:builder-check-live` on local `pos` (read-only) | 17 / 17 live documents pass |

No product code changed in round 9. The first probes pressed Delete without answering its confirmation, clicked the column toolbar's + expecting an element (it adds a column), and dragged a Layers row by its name; each was re-run the right way, and the last one became G34.

## R23 (a new item opens on its Content tab, G31)

| Check | Result |
|---|---|
| `editor-r23.test.tsx`: the heading on Style, Add → Image opens on Content with Choose image; a new Button opens on Content, then Style picked, the text and heading keep Style; the command box ("divider") adds on Content | 3 new tests pass; with the old `inspector.tsx` the first and the last fail |
| `builder-smoke.mjs`, `image-from-media-library` now puts the heading on Style first and expects the new Image's Content tab selected (it used to click Content itself) | 34 / 34 ok |
| Same with the old `inspector.tsx`, restored afterwards | fails `image-from-media-library` (the Content tab is not selected) |
| `builder-right-click.mjs` | passes |
| Full vitest | 4727 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

## R24 (empty boxes say what to do, G32 and G33)

| Check | Result |
|---|---|
| `canvas-r24.test.tsx`: an Image with no picture shows "Choose a picture" (one whose picture is missing stays a plain box); a click on it posts `click` and `image-replace`, a click elsewhere in the box only `click`; the empty-column CSS carries the words, in Bangla too; the draft preview keeps an empty `aria-hidden` box and the storefront leaves the image out | 3 new tests pass; with the old `canvas-app.tsx` / `page-renderer.tsx` the first two fail |
| `editor-r24.test.tsx`: `image-replace` on an image with no picture opens "Choose a picture"; on one with a picture, "Replace picture" | 2 new tests pass; with the old `editor.tsx` the first fails |
| Browser probe (`r24a`): Add → Image shows the hint; clicking it opens the picker; a click on the box corner does not; an empty column's `::before` reads "Drag an element here, or click one in Add" | as expected; screenshots `r24a-1-image`, `r24a-3-column` |
| `builder-smoke.mjs`: `image-from-media-library` clicks the hint (picker "Choose a picture", Esc); new step `empty-column-hint` (Inner row, `::before` text, Ctrl+Z) | 35 / 35 ok |
| Same with the old `canvas-app.tsx`, restored afterwards | fails `image-from-media-library` and `empty-column-hint` |
| `builder-right-click.mjs` | passes |
| Full vitest | 4732 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |

## R25 (no text selection in Layers rows, G34)

| Check | Result |
|---|---|
| Browser probe (`r25c`), old `layers-panel.tsx`: a press on the Button row and a drag to the Heading row, from five start points | from the name (inside the row's button) nothing is selected; from the row's left edge, indent, placeholder and right edge the words of Heading and Text are selected ("Heading Fresh sweets every morning … Text Baked by hand…") |
| Same probe with R25 | no words selected from any start point |
| `layers-panel.test.tsx`: the tree is `select-none`, the search box is not inside it | 1 new test passes (jsdom selects no text; the browser step below is the real check) |
| `builder-smoke.mjs`, new step `layers-no-text-select` (drag from a row's left edge to another row: no selection, order unchanged) | 36 / 36 ok |
| Same with the old `layers-panel.tsx`, restored afterwards | fails `layers-no-text-select`: `words selected in Layers` |
| `builder-right-click.mjs` | passes |
| Full vitest | 4733 passed, 4 skipped |
| `npm run typecheck` · `npm run lint` · `npm run build` | 0 · 0 errors · 0 |
