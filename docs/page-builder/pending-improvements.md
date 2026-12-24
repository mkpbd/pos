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

Round 5 proposals (2026-12-23), waiting for approval:

10. **R12 — toolbar of a thin item (G20).** Done: when the spot above on the left hides part of another item and neither the R5 nor the R6 spot helps, the toolbar stays above but slides to the item's right edge, when that hides less than half as much. A Divider under a short heading gets its toolbar above on the right, clear of the words. Below on the right was left out: it would move a selected text's toolbar under it, which changes more than G20 needs. Known limits: a heading that wraps (on a phone) counts as one box of words, so the right side hides as much and the toolbar stays on the left; so it does when the right side covers about as much of another thin item (a Divider right above a new Spacer).
11. **R13 — tablet-sized windows (G21).** Done: when the editor opens in a window narrower than 1280 px (768–1279 px; smaller ones get the quick editor), it starts with the left panel closed; its rail item, or any panel opened from elsewhere, shows it again. In Easy mode the panel Easy mode picks (Templates) starts closed too, and the canvas shows the phone view at 100 %. Measured: 820 px → canvas 423 px at 31 % (was 135 px at 10 %); 1024 px → 627 px at 46 % (was 25 %); 1280 px and wider unchanged (44 % at 1280). Decided when the editor opens, like the quick editor; resizing an open editor changes nothing. Known limit (not R13): at 31 % the items under the top heading are shorter than the toolbar, so the heading's toolbar sits over them.
12. **R14 — command box ready at once (G22).** Done: the editor fetches the command box's code while the browser is idle after the editor opens (`whenIdle` in `on-demand.tsx`, at the latest after 3 s; a failed fetch is tried again on open). In the browser the code arrives before the editor has finished loading; with the box's code 600 ms slow, typing "spacer" right after Ctrl+K fills the box and the comment box stays shut. Remaining edge, not fixed: a canvas click whose message reaches the editor after Ctrl+K (seen only on the dev server, Ctrl+K within about 150 ms of the click) still blurs the box's input for a moment, so one letter can be lost; the editor's "a click on the page takes focus off any field" rule would need a guard for that, which touches every field.
13. **R15 — items hidden on a device (G23).** Done: in the editor only (`compileStyles(..., { markHidden })`, set by the canvas page), an item that does not show on the current device stays on the canvas at 40 % opacity with a dashed outline instead of `display:none`. The editor's overlay puts a "Not on phones" (tablets / computers) tag at its top-right corner, under a "Who sees this" badge when it has one, with a hint pointing to Advanced → Show on; its Layers row gets the same mark (`device-hidden.tsx`). Only the outermost hidden item is tagged. The item can be selected and edited there. Shoppers' pages, Preview and the published page do not change. Saved pages are untouched: the per-device `visibility` stays as it was.
14. **R16 — Ctrl+K for a link while editing text (G24).** Done: in a text with formatting being edited on the page, Ctrl+K (⌘K) asks for a link exactly as the format bar's Link button does (`use-canvas-editing.ts`), instead of the browser's own Ctrl+K. The shortcut sheet's "Editing text on the page" group lists it, and the format bar's Bold, Italic and Link tooltips name their keys. The link box's code is fetched while the editor is idle and again when such a text starts being edited, so it takes the focus about 70 ms after Ctrl+K (383 ms the first time without that). Keys pressed in that gap are held off, so they can no longer replace the selected words or split the paragraph (seen in the probe before the fix); they are dropped, and the box shows what was typed after it opened. A plain text (heading, button label) keeps Ctrl+K to itself, as B12 set; it has no links.
15. **R17 — Add panel search words (G25).** Done: the Add panel's search looks through an element's name, hint, type and the command box's words (Bangla names and everyday words, `elementWords` in `command-words.ts`, now shared by both), using the command box's matcher without its loose letter matching. Every word of the search has to be found somewhere in them, in any order (before, the whole search had to appear as typed in the name or the hint). The list keeps its groups and order.

Round 6 proposals (2026-12-24), waiting for approval:

16. **R18 — toolbar of the first heading on a laptop (G26).** Done: when there is no room above, the spot below hides part of the next item and neither the spot beside the words nor R7's own corner helps (the item is thinner than the toolbar), the toolbar stays below but slides to the item's right edge (`toolbar-position.ts`, as R12 does above), when that hides less than half as much. The next item's words usually end on the left, so it hides none of them. R7 still comes first for a taller item (the owner's choice for G14). Measured: at 1280, 1366 and 1440 (Desktop) and 1366 (Tablet) no item's toolbar covers another item's words, and a click on the text's words selects the text. The smoke scenario's new `laptop-window` step checks each item of the first section at 1366 × 768.

Round 7 proposals (2026-12-24), waiting for approval:

17. **R19 — Alt+↑ / Alt+↓ move the item on the page too (G27).** Done: with an item selected on the page (not while editing its text or typing in a field), Alt+↑ / Alt+↓ move it one place up or down with the toolbar's own Move up / Move down (`commands.step`; several selected: `stepMany`, as a block), so the move follows the current device's order, keeps the item selected and is one undo step. A column moves only in the computer order, as in Layers. The canvas passes Alt with ↑ / ↓ to the editor (`isEditorShortcut`, the `key` message's new optional `alt`), the editor's key handler and its window listener read it, plain ↑ / ↓ keep selecting, and the shortcut sheet lists Alt+↑ / Alt+↓ under "Changing the selection" as well as under Layers. An item already first or last stays put, and the selection does not jump. Someone else editing (read-only): the move is refused as every other edit is.

Round 8 proposals (2026-12-24), waiting for approval:

18. **R20 — ⋯ menus wide enough for their items (G28).** Done: the ⋯ menus opened from small icon buttons (the item toolbar, the group toolbar, the Layers item and column rows, a comment, a template, the top bar's More page actions) take the right-click menu's `w-max max-w-72`, so each item reads on one line beside its shortcut, up to 288 px; a hint under an item still wraps. Style only, in the builder's own menus; the shared dropdown is unchanged for the rest of the admin. Measured: toolbar ⋯ 128 → 229 px, group ⋯ 128 → 270, Layers item ⋯ 128 → 189, Layers section ⋯ 128 → 288; Bangla 185 / 234 / 180 / 282, nothing wrapped. The smoke scenario's new `menus-one-line` step checks the toolbar, group, Layers and top bar menus.
19. **R21 — a Link field you can search (G29).** Turn the Link field's dropdown into a list with a search box at the top (the existing Popover and Command parts, as the command box uses), with the same groups, options, values and greyed-out set-up hints. Any word of the search matches, in any order (the command box's matcher), and the keyboard keeps working (↑ / ↓, Enter, Esc). Saved links do not change.
20. **R22 — Paste style says why it is unavailable (G30).** When Paste style is greyed out, a second line says why, as Make global… does: nothing copied yet ("Copy the style of an item first"), the copied style does not fit ("The copied style is from a button; paste it on a button"), or a global block ("Edit the global block to change its style"). Same in the group toolbar's Paste style to all.

Not planned (by design): file-upload form field, real-time co-editing, meta keywords, page scripts.

Not verified: PB1–PB9 and MF1 were not exercised in a real browser (no Playwright run, per the project's default); coverage is unit / feature tests only.
