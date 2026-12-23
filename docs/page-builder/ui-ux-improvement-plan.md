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

### PB9 — Right-click menu for several selected items (done)

1. **Existing behavior:** with several items selected, a right-click selected only the clicked item, so the group was lost.
2. **User difficulty:** after building a selection, the natural right-click undid it; the group actions sat only in the small "N selected" toolbar.
3. **Root cause:** PB3 left the group menu out (YAGNI) and always selected one item.
4. **Improvement:** a right-click (or the menu key, or a Layers row) on an item of the selection keeps it and lists the group actions; disabled items say why; outside the selection it behaves as before.
5. **Benefit:** the selection survives the gesture people reach for first; one list for one item or many.
6. **Frontend:** `group-menu.tsx` (`GroupMenuItems`), `use-group-checks.ts` (`useGroupChecks`), `node-menu.tsx` (group branch), `mini-toolbar.tsx` (shared checks), `editor.tsx` (`openNodeMenu`, menu key). No new texts.
7. **Backend / database:** none.

### PB4 — Keep the newest 50 published versions (done)

1. **Existing behavior:** every publish stored a full copy forever; *Version history* said "Every publish is kept".
2. **User difficulty:** none today (local data is small), but a busy shop's history list and storage grow without end.
3. **Root cause:** no retention for published versions (saved copies already had a limit of 20).
4. **Improvement (owner decision):** each publish keeps the newest 50 published versions, every named one and the live one; the history text says so and tells people that naming a version keeps it.
5. **Benefit:** bounded history with a clear way to keep important versions.
6. **Frontend:** `VERSION_LIMIT` in `publishing-api.ts`; history texts (page and theme) in English and Bangla; an activity label.
7. **Backend:** `Publishing/BuilderVersionRetention`, called from both publish paths; audited. **Database:** none.

### PB5 — Preferred address (canonical) and nofollow (done)

1. **Existing behavior:** page SEO had title, description, image and *Hide from search engines*; the canonical was always the page's own address and links were always followed.
2. **User difficulty:** a shop that publishes the same content elsewhere (or two landing pages for one campaign) could not tell search engines which address is the original, nor keep them from following a page's links.
3. **Root cause:** no `canonical` / `nofollow` in the SEO schema, render payload, shell or SPA head.
4. **Improvement:** a *Don't let search engines follow this page's links* switch and a *Preferred address (canonical)* field with an inline check and a note showing what is sent.
5. **Benefit:** standard SEO controls without custom code; bad addresses are refused before saving.
6. **Frontend:** `seo-panel.tsx` (`CanonicalField`, switch), `seo-panel-model.ts`, `storefront/builder/validate.ts` (`canonicalAddress`), `seo-meta.ts`, `use-document-meta.ts`; English and Bangla texts.
7. **Backend:** `BuilderDocumentSchema::seo()` / `canonicalAddress()`, `BuilderJson::seo()`, `BuilderPageRenderer::seo()`, `StorefrontShellController` head and `X-Robots-Tag`. **Database:** none.

### MF1 — Media library folders (done)

1. **Existing behavior:** the media library and the picture picker showed every image newest first, with search by file name or alt text.
2. **User difficulty:** a shop with hundreds of images (products, banners, seasonal campaigns) scrolls pages to find one; the picker has the same problem inside the builder.
3. **Root cause:** `media` had no grouping column.
4. **Improvement:** one level of folders; a folder list with counts beside the images (a row on phones); select images and *Move to folder*; uploads go into the open folder; the picker gets a folder filter.
5. **Benefit:** images grouped the way the shop works (Eid sale, Logos, Banners); fewer pages to scroll in the picker.
6. **Frontend:** `features/media/components/media-folders.tsx` (`FolderNav`, `FolderFilter`, `FolderNameDialog`, `MoveToFolderDialog`), library page, picker, upload zone, `api.ts` hooks; English and Bangla texts.
7. **Backend:** `ManageMediaFolders`, `MoveMedia`, `MediaFolderController`, `GET /media?folder=`, `folder_id` on upload and on media payloads. **Database:** `media_folders`, `media.folder_id` (nullable, SET NULL).

### PB6 — Duplicate a popup or bar (done)

1. **Existing behavior:** a popup could be made blank or from a template; to make a variant (another offer, another page) people rebuilt it.
2. **User difficulty:** seasonal popups differ in a line or a picture; rebuilding layout, trigger, pages and schedule each time is slow and error-prone.
3. **Root cause:** duplicate existed only for pages (PB1) and templates.
4. **Improvement:** a Duplicate button on each popup row; name only; the copy is switched off and unpublished, and the editor opens on it.
5. **Benefit:** variants in seconds without risk to the live popup.
6. **Frontend:** `popups-card.tsx`, `duplicate-page-dialog.tsx` (popup mode), `page-rows.tsx` (`DuplicateButton` hint), `api.ts`; English and Bangla.
7. **Backend:** `DuplicateBuilderPage` and `ManageBuilderDocuments::createPopup` accept a popup copy; same endpoint. **Database:** none.

### PB7 — Duplicate a global section (done)

1. **Existing behavior:** a global section was made blank or from a page's section; a variant (another strip for another season) meant rebuilding it.
2. **User difficulty:** changing the original changes every page that shows it, so trying a variant was risky.
3. **Root cause:** no duplicate for global sections (G8).
4. **Improvement:** a Duplicate button on each global row; name only; the copy is for the same place, unpublished and on no page until added.
5. **Benefit:** safe variants of shared sections; the live pages stay as they are.
6. **Frontend:** `global-sections-card.tsx`, `duplicate-page-dialog.tsx` (global texts), `api.ts` (refresh the globals list); English and Bangla.
7. **Backend:** `DuplicateBuilderPage` and `ManageBuilderDocuments::createGlobal` accept a copy; same endpoint. **Database:** none.
