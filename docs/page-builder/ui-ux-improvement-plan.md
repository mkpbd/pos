# Page builder — UI/UX improvement plan (2026-12-23)

The editor already follows the layout the brief recommends: toolbar on top (page name, save status, undo / redo, devices, preview, publish), left rail and panel (add, sections / templates, layers, globals, colours & fonts), canvas in the centre, inspector on the right (content / style / advanced). No redesign is planned. The B24 analysis already worked through the first-day and daily journeys; its fixes are in (B24a–d).

## The workflow today

Create page (blank / template / wizard / import / **duplicate**) → edit on the canvas (double-click text, drop pictures, mini toolbar) → page check → preview link → publish now / later / ask for approval. Each step is one screen; none was found to need an extra screen.

## Improvements

### PB1 — Duplicate page (done)

1. **Existing behavior:** a page could only be copied through export → import or through a saved template.
2. **User difficulty:** making next month's campaign from this month's meant 6–10 steps and a file download.
3. **Root cause:** no copy action on the document.
4. **Improvement:** a copy icon on the home, campaign and content-design rows opens "Duplicate “Name”" with the name `Name (copy)` and the address `<address>-copy` filled in; Duplicate opens the editor on the copy.
5. **Benefit:** 3 clicks; the live page is never touched.
6. **Frontend:** `pages/duplicate-page-dialog.tsx`, `DuplicateButton` in `pages/page-rows.tsx`, `useDuplicateDocumentMutation` in `api.ts`, English and Bangla words.
7. **Backend:** `POST /storefront/builder/documents/{id}/duplicate`, `DuplicateBuilderPage`.
8. **Database:** none.

### PB2 — Bangla first in the side panel (done)

1. **Existing behavior:** with *Edit in: বাংলা* the canvas showed and inline-edited Bangla, but the side panel's main fields still edited English; Bangla sat in a folded box under them.
2. **User difficulty:** a Bangla shop owner typed into the main field and changed the English text, then saw no change on the page.
3. **Root cause:** every element form binds its main fields to the base (English) props.
4. **Improvement:** while editing Bangla the main fields edit Bangla and the box is "English".
5. **Benefit:** the side panel and the page agree; one place to type.
6. **Frontend:** `inspector/bangla-first.ts`, `bangla-first-context.ts`, `LocaleContentForm` in `inspector/inspector.tsx`, `NodeBangla`, an English mode for the shared `BanglaTranslations` box.
7. **Backend / database:** none.

### PB3 — Right-click menu (done)

1. **Existing behavior:** right-click on the canvas did nothing useful (the browser's menu for an iframe); actions sat in the mini toolbar and its ⋯ menu, or a Layers row's ⋯.
2. **User difficulty:** people used to design tools right-click first; on a busy section the small toolbar is easy to miss.
3. **Root cause:** no `contextmenu` handling in the canvas or Layers.
4. **Improvement:** right-click an item (canvas or Layers) → its actions at the pointer, Delete last; menu key / Shift+F10 from the keyboard.
5. **Benefit:** one gesture to every action of an item, the same list in both places.
6. **Frontend:** `node-menu.tsx` (`NodeMenuItems`, `NodeContextMenu`), `node-menu-context.ts`, `canvas-app.tsx` listener, `canvas-frame.tsx` `onContextMenu` + `menuPoint`, editor wiring, Layers row handler; mini toolbar ⋯ uses the shared items.
7. **Backend / database:** none.

### PB4 — Keep the newest 50 published versions (done)

1. **Existing behavior:** every publish stored a full copy forever; *Version history* said "Every publish is kept".
2. **User difficulty:** none today (local data is small), but a busy shop's history list and storage grow without end.
3. **Root cause:** no retention for published versions (saved copies already had a limit of 20).
4. **Improvement (owner decision):** each publish keeps the newest 50 published versions, every named one and the live one; the history text says so and tells people that naming a version keeps it.
5. **Benefit:** bounded history with a clear way to keep important versions.
6. **Frontend:** `VERSION_LIMIT` in `publishing-api.ts`; history texts (page and theme) in English and Bangla; an activity label.
7. **Backend:** `Publishing/BuilderVersionRetention`, called from both publish paths; audited. **Database:** none.
