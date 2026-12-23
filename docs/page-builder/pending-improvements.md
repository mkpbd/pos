# Page builder — pending improvements (2026-12-23)

Open, in proposed order. Details and evidence: [feature-gap-analysis.md](feature-gap-analysis.md).

Round 1 (G1–G8 and the PB3 follow-up, PB9) is done. Round 2 proposals, waiting for approval, in order of user benefit:

1. **R1 — toolbar at the top of the page (G11).** Done (owner chose the corner): the toolbar sits in the first item's top row, right of its words, when that hides none of the item and clearly less of the others.
   - **R5:** Done (owner asked for it): the same spot for any item whose toolbar above would hide the item before it (seen: selecting the text under the top heading hid most of the heading's words; below would hide the button as much). Only beside words in the item's top row and inside the item; below wins a tie.
2. **R2 — browser smoke scenario (G12).** Done: `.claude/skills/run-pos/scenarios/builder-smoke.mjs`, run before each page-builder commit. It runs the round-2 walk (library search, add by click and drag, edit, undo / redo, Style tab, devices, layers, section duplicate, command box, `?` sheet, publish dialog). It also checks the layout: the toolbar must not sit on another item (heading, text, button, after Duplicate all, after a section Ctrl+D), and right-click menus must not be cut off. No product code.
3. **R3 — wider mocked backend.** Done. `builder-mock.mjs` now has:
   - two section templates, with their insert route;
   - the Image element;
   - a media library (two pictures, one folder);
   - picture URLs in `resolve`.

   The page list works with the existing documents route. The smoke scenario covers the three: inserting a template, picking a picture with the folder filter, and the page list. Calls only the catch-all answers are logged in `backend.unmocked`.
   - **R6 (G13):** Done (owner asked for it). When above hides another item and neither below nor beside the words hides clearly less, the toolbar sits in the item's own top-right corner, over the item itself. That happens only when:
     - no words of the item are there (a picture, a video, an empty item; the canvas now reports each item's words);
     - the item is taller than the toolbar and holds it across;
     - it hides less than half as much of the others.

     On an older canvas without words, nothing changes.
4. **R4 — saved pages on the storefront.** Done: `php artisan storefront:builder-check-live [--organization=<id>] [--dump=<dir>]` checks, read-only, every live builder document:
   - It runs in a READ ONLY transaction that is rolled back, with an in-memory cache.
   - Each live document must pass today's save rules.
   - It must render the way the storefront API serves it, in English and Bangla.
   - It exits 1 on any failure.

   `--dump` writes the payloads. `BUILDER_LIVE_DUMP=<dir>` then runs `frontend/src/storefront/builder/live-pages.check.test.tsx`: each payload must render with the storefront's own renderer, with no error, no console error, and every section drawn. Local `pos` data: 17 / 17 live documents pass; 34 / 34 payloads render.

Round 3 proposals (2026-12-23), waiting for approval:

5. **R7 — toolbar at the canvas's top edge (G14).** Done (owner chose the own corner). When there is no room above, below would cover another item and there is no room beside the item's words, the toolbar sits in the item's own top-right corner, over the end of its first line, instead of over the next item. Only when the item is taller than the toolbar and the corner hides less than half as much of the others. On mobile the toolbar is as wide as the phone, so it hides the heading's first line; the text and button stay clear. Not done: the narrower, icons-only toolbar. The smoke scenario checks tablet, mobile and a long heading.
6. **R8 — version history in the browser mock (G15).** Done: `builder-mock.mjs` answers the version routes (list, render, compare, restore, named copy, rename, delete) with version 2 live; the smoke step `version-history` saves a named copy, compares version 2 with the draft and restores it. No product code.

Round 4 proposals (2026-12-23), waiting for approval:

7. **R9 — Esc while editing text (G17).** Done (owner chose (a)): Esc keeps the typing and finishes, as Tab and a click outside do; Ctrl+Z takes it back. Esc with nothing typed changes nothing. The shortcut sheet lists Esc and Tab as "Finish editing — your typing is kept (Ctrl+Z takes it back)" in English and Bangla; the field's screen-reader label says "Tab or Escape saves". Not done: (b), Esc that cancels.
8. **R10 — format bar off the item above (G18).** Done: the bar tries four spots — above on the left, above on the right, below on the left, below on the right — and takes the first that hides the least of the other items, counted on what each draws (a heading's words, not its full-width box). Desktop: above, right of the heading's words; phone: below, beside the button.
9. **R11 — named disabled buttons (G19).** Done: the wrapper spans are gone. Preview, the phone preview and Publish (another person editing, no permission) stay focusable buttons with their own names. They are `aria-disabled`, carry the reason as their description, look dimmed, show the reason in their tooltip, and pressing one shows the reason instead of acting.

Not planned (by design): file-upload form field, real-time co-editing, meta keywords, page scripts.

Not verified: PB1–PB9 and MF1 were not exercised in a real browser (no Playwright run, per the project's default); coverage is unit / feature tests only.
