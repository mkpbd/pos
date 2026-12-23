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
