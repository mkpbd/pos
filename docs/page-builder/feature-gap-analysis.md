# Page builder — feature gap analysis (2026-12-23)

Only gaps verified in code are listed. Everything else in the brief already exists ([existing-feature-inventory.md](existing-feature-inventory.md)).

| # | Gap | Evidence | Priority | Decision |
|---|---|---|---|---|
| G1 | **No "Duplicate page".** The only ways to copy a page were export → import, or save as template → new page from template. | No `documents/{id}/duplicate` route; start-screen rows had edit / view / delete only. | P1 | **Done in PB1.** |
| G2 | **Bangla-first inspector (B24e).** For Bangla-default shops the main fields still edit English; Bangla sits in a secondary box. | `inspector/fields.tsx`; open item in STORE_BUILDER_PLAN §B24d. | P1 | **Done in PB2** (frontend only; server base-text rules kept). |
| G3 | **Published versions are never pruned.** Every publish adds a full snapshot; checkpoints are capped at 20, versions are not. | `BuilderCheckpoints::MAX_CHECKPOINTS`; no pruning for `kind = version`. | P2 | **Done in PB4** (owner decision: keep newest 50 + named + live; measured 53 versions / 88 kB locally). |
| G4 | **No right-click menu** on the canvas or the layers tree. | No `contextmenu` handler in `store-builder` or `storefront/builder`. Mini toolbar ⋯ and layer row actions cover the same actions. | P2 | **Done in PB3** (canvas + Layers + menu key; one additive canvas message). |
| G5 | **SEO: no custom canonical or `nofollow`.** | `inspector/seo-panel-model.ts` has title, description, image, `noindex`. Canonical is automatic. | P2 | **Done in PB5** (preferred address: full URL or `/` path; nofollow switch; server and SPA head). |
| G6 | **Media library has no folders.** | `media` table has no folder column; search by name / alt exists. | P2 | **Done in MF1** (Media module: one level of folders, move, picker filter). |
| G7 | **Quick editor repeats the desktop publish orchestration.** | Noted as follow-up in STORE_BUILDER_PLAN §B24d. | P2 (debt) | **Done** (PB8: `publishing/use-publish-flow.ts`). |
| G8 | Popups and global sections cannot be duplicated from their lists. | Only templates and (now) pages have duplicate. | P2 | **Done** (popups in PB6, global sections in PB7). |

Not gaps (intentional):

- **File-upload form field** — left out on purpose (anonymous uploads to the store's storage are a security and storage risk).
- **Real-time co-editing** — the lock + presence + comments model is deliberate; it avoids merge conflicts on structured JSON.
- **Meta keywords** — ignored by search engines.
- **Arbitrary page scripts** — refused by design; custom HTML is sanitized and permission-gated.

## Round 2 — found in a real browser (2026-12-23)

The brief's "potential additions" all exist already: layers tree (`layers-panel.tsx`), global design system (theme + global sections), reusable components (My sections, global sections), copy / paste between pages (`clipboard.ts`, `copy-to-pages.tsx`), autosave, version history (`publishing/`), keyboard shortcuts (`shortcut-sheet.tsx`), responsive controls (per-device styles, order, visibility), component search (Add panel search, Ctrl+K), beginner / advanced modes (Easy mode). No duplicates were added.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G9 | Right-click menus stuck at 128 px, shortcuts cut off | screenshot; `DropdownMenuContent` takes the 0 px anchor's width | P1 | **Done** (105a2498) |
| G10 | After Duplicate the toolbar covers the originals | screenshot | P1 | **Done** (302da956); follow-up for a column with the same box as its item (uncommitted) |
| G11 | With the first item of the page selected there is no room above, so the toolbar goes below and covers the next item (the text under the top heading) | screenshot `a04` | P2 | **Done** (R1; R5 for any item): beside the item's words in its top row; the canvas reports each item's ink |
| G12 | Visual bugs pass every jsdom test: G9–G11 were only seen on screenshots | found by screenshots, not tests | P2 | **Done** (R2): `run-pos/scenarios/builder-smoke.mjs` checks toolbar overlap and menu clipping in Chromium; it fails on the old G9–G11 code |
| G13 | The toolbar of a new Image (empty, or a tall picture) covers the heading or button right above it: no room below, and no words to sit beside | screenshots `fail-image-from-media-library`, `r3-image-set` (R3 run) | P2 | **Done** (R6): over the Image's own top-right corner when no words are there; the smoke scenario checks both the empty and the picked Image |

## Round 3 — found in a real browser (2026-12-23)

Walk: devices (tablet, mobile), keyboard delete + undo, a long heading, copy / paste style, hide an item, save conflict (409), invalid save (422), offline, undo after a template insert, version history, Bangla, dark, a 1280×720 window. Mocked backend, Chromium.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G14 | An item at the canvas's top edge (the first item, or any item scrolled to the top) whose words fill its top row: no room above, no room beside its words, so the toolbar goes below and covers the next item. Seen with a 3-line heading on desktop, and the normal heading on tablet and mobile (narrower frame, so the words reach the right edge) | screenshots `r3a-long-heading`, `r3a-toolbar-mobile`; layout check "heading toolbar covers e_story" on tablet, mobile, long heading | P2 | **Done** (R7): over the item's own top-right corner, not the next item, when nothing else fits; the smoke scenario checks tablet, mobile and a long heading |
| G15 | The browser mock has no version-history routes, so the history panel opens empty and restore / compare are never exercised in a browser | `backend.unmocked` lists the versions route; screenshot `r3a-version-history` | P3 | **Done** (R8): the mock answers the version routes; the smoke scenario saves a copy, compares and restores |

| G16 | A toast from the last action ("“Smoke copy” is saved…") sits over the compare screen's top-right buttons ("Restore “Before” to the draft", the change count) until it fades | screenshot `smoke-08-compare` (R8 run) | P3 | Noted; no change proposed (it fades after a few seconds, and Escape or its close button dismisses it) |

Checked and working (no change): Delete / Backspace opens "Delete this <type>?" with the right type for heading, text and button, and Ctrl+Z brings the item back; hide from Layers (struck through, gone from the canvas); 409 opens "This page changed in another tab" with *Load their version* / *Keep mine*; 422 shows "Can't save — 1 problem", which opens the problem; offline shows "Offline — will retry", then saves; undo after a template insert; every button has a name; Bangla: all editor text is Bangla (English left is page content and the effect sample "Abcd"); dark mode; 1280×720 has no horizontal scroll.

Not a finding: the first walk saw "Delete this heading?" with text selected. A clean re-run gives the right title for each type; the first walk had left the heading selected after its mobile step failed. Also noted, no change proposed: at 1280×720 with both side panels open the desktop canvas drops to 44 %; both panels already collapse.

## Round 4 — found in a real browser (2026-12-23)

Walk: keyboard-only editing (arrows, Enter to edit, Tab order, focus mode, Layers shortcuts), editing text on the page with the format bar, inner row, Style tab on mobile, Easy mode, the zoom label, the checks panel, Bangla toolbar labels, a 40-section page, an item scrolled to the top edge. Mocked backend, Chromium.

| # | Finding | Evidence | Priority | Decision |
|---|---|---|---|---|
| G17 | Editing text on the page: Esc throws the typing away, but the shortcut sheet (`?`) lists Esc as "Finish editing" ("এডিট শেষ করুন"). Tab, Enter in a one-line field, or a click outside keep it. Only the field's screen-reader label says "Escape cancels" | probe: type, Esc → draft unchanged; type, Tab or click away → saved | P2 | **Done** (R9): Esc keeps the typing and finishes, as Tab does; Ctrl+Z takes it back. The sheet, the field label and the Bangla manual say so |
| G18 | While a text is edited on the page, its format bar (bold, italic, link, lists) sits right above it and covers the item above (the heading over the text) | screenshot `r4e-dblclick` | P3 | **Done** (R10): the bar tries above-left, above-right, below-left, below-right and takes the one that hides least of the other items' ink; the smoke scenario checks it |
| G19 | With no page address, the disabled Preview and phone-preview buttons sit in `<span tabindex="0">` wrappers (so their tooltip still shows). The phone-preview one is a tab stop with no name; screen readers say nothing there | Tab walk: `… Preview > SPAN > Publish` | P3 | **Done** (R11): Preview, phone preview and Publish stay focusable buttons with their names, `aria-disabled` and the reason as their description; pressing one shows the reason |

Checked and working (no change):
- ↑ / ↓ move the selection (heading → text → button → text).
- Enter starts editing the selected text on the page. So do a double-click and a click away; Tab saves.
- Ctrl+F and Alt+↑ / ↓ work in the Layers panel, where the sheet lists them ("In the Layers panel").
- Ctrl+\ hides both panels (canvas 915 → 1366 px) and brings them back.
- Tab reaches the canvas.
- Inner row is added after the selection, with its toolbar clear.
- The Style tab on mobile says "Styling for Mobile".
- Easy mode shows fewer controls and a "More options" link; its switch is labelled.
- The zoom percentage is a label ("scaled to fit the space between the panels"), not a control.
- The checks panel lists the warning, the tip and the speed score. The rail button reads "Check page 1 warning".
- Bangla toolbar labels and placement are fine.
- A 40-section page (161 layers, 38 KB draft): load 1.2 s, select 161 ms, edit to canvas 69 ms, Ctrl+D 78 ms, Layers 259 ms. No console errors.
- An item scrolled to the top edge has its toolbar clear (R7).
- Local `pos` live pages: `storefront:builder-check-live` 17 / 17 pass.
