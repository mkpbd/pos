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

### Proposed next (needs approval)

- **B24e Bangla-first inspector (G2):** for shops whose default language is Bangla, the main text fields edit Bangla and English becomes the optional box. Frontend `inspector/fields.tsx`, inline edit, page check; backend review of base-locale rules.
- **Right-click menu (G4):** the same actions as the mini toolbar ⋯ menu, on canvas and layers. Frontend only, plus one canvas protocol message.
