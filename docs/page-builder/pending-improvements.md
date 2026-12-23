# Page builder — pending improvements (2026-12-23)

Open, in proposed order. Details and evidence: [feature-gap-analysis.md](feature-gap-analysis.md).

Round 1 (G1–G8 and the PB3 follow-up, PB9) is done. Round 2 proposals, waiting for approval, in order of user benefit:

1. **R1 — toolbar at the top of the page (G11).** Done (owner chose the corner): the toolbar sits in the first item's top row, right of its words, when that hides none of the item and clearly less of the others.
   - **R5:** Done (owner asked for it): the same spot for any item whose toolbar above would hide the item before it (seen: selecting the text under the top heading hid most of the heading's words; below would hide the button as much). Only beside words in the item's top row and inside the item; below wins a tie.
2. **R2 — browser smoke scenario (G12).** Done: `.claude/skills/run-pos/scenarios/builder-smoke.mjs`, run before each page-builder commit. It runs the round-2 walk (library search, add by click and drag, edit, undo / redo, Style tab, devices, layers, section duplicate, command box, `?` sheet, publish dialog). It also checks the layout: the toolbar must not sit on another item (heading, text, button, after Duplicate all, after a section Ctrl+D), and right-click menus must not be cut off. No product code.
3. **R3 — wider mocked backend.** Add templates, media and page-list routes to `builder-mock.mjs` so those panels can be checked in the browser too.
4. **R4 — saved pages on the storefront.** Today saved pages are checked against the server's save rules (25 / 25 pass, see testing-report). Add a read-only check that each published page also renders in the storefront without errors.

Not planned (by design): file-upload form field, real-time co-editing, meta keywords, page scripts.

Not verified: PB1–PB9 and MF1 were not exercised in a real browser (no Playwright run, per the project's default); coverage is unit / feature tests only.
