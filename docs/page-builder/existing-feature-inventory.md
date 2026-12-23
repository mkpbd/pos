# Page builder — existing feature inventory (2026-12-23)

Checked against the brief's sections A–K. "Yes" means the code path exists **and** is covered by the passing test baseline (see [current-architecture-audit.md](current-architecture-audit.md)). Paths are under `frontend/src/features/store-builder/` unless stated.

## A. Drag and drop

| Item | Status | Where |
|---|---|---|
| Drag from library, reorder, move between containers | Yes | `add-panel.tsx`, `drop-targets.ts`, `device-drop.ts`, `layers-panel.tsx` |
| Duplicate, delete, copy / paste (also to other pages) | Yes | `mini-toolbar.tsx`, `clipboard.ts`, `clipboard-menu.tsx`, `copy-to-pages.tsx` |
| Multi-select and group actions | Yes | `selection.ts`, `group-ops.ts` (B12) |
| Drop indicators, snapping, column resize | Yes | `drop-targets.ts`, `snapping.ts`, `column-resize.ts` |
| Undo / redo | Yes | `store.ts`, `undo-memory.ts` |
| Keyboard shortcuts + cheat sheet | Yes | `shortcut-sheet.tsx` (26 entries), `commands.ts`, Ctrl+K `command-box.tsx` |

## B. Component library

About 70 element types (`backend/.../Domain/Builder/ElementRegistry.php`): basic (heading, text, image, button, spacer, divider, inner row), media (video, gallery, carousels, before/after, photo grid, map), layout (section / columns / inner row, tabs, accordion), marketing (CTA, countdown, pricing, comparison, testimonials / review wall, team, counters, steps, FAQ, marquee, trust badges, flash-sale bar), commerce (product grid / carousel / tabs, spotlight, bundle, shop the look, category / brand strips, order form), site parts (logo, menu, cart, search, language switch, social / payment icons), forms (`form` with text, email, phone, textarea, number, select, radio, checkbox(es), date), motion (animated icon, illustration, scroll story) and `custom_html` (sanitized, permission-gated). 211 built-in templates (`backend/resources/builder-templates`).

## C. Properties panel

Content / Style / Advanced tabs with element-specific forms (`inspector/`), shared controls (`controls/`: colour, gradient, typography, spacing box, border, shadow, hover), per-element visibility and schedule (`inspector/advanced-tab.tsx`). Only relevant groups show (`inspector/style-groups.ts`).

## D. Responsive

Desktop / tablet / phone canvas at real breakpoints (iframe), per-device styles and visibility, device-specific order (`device-order-edit.ts`), phone preview (`phone-preview.tsx`), zoom (`canvas-zoom.ts`).

## E. Templates and reusable sections

Section and page templates, preview before insert (`templates/preview-bar.tsx`), "My sections" (save, rename, duplicate, import / export `.json`), global sections (`global-panel.tsx`), demo looks, build-for-me wizard.

## F. Media

Media library picker, upload by drop, alt text, search by name and alt, crop / edit (`Media/Domain/ImageEdit.php`), renditions, in-use protection on delete and replace. **No folders.**

## G. Page management

Create (blank / template / wizard / import), rename, change address, delete with confirmation, draft / published / scheduled / waiting-for-approval badges, per-page views and orders. **Duplicate page: added in PB1** (see [completed-features.md](completed-features.md)).

## H. Save, preview, publish

Autosave + manual save, draft preview link (`builder_preview_links`), publish / unpublish / discard, publish later (`builder_schedules`), approval flow (`builder_reviews`), publish dependencies (theme, header, footer, globals) in one dialog, page check before publish.

## I. Undo and versions

Undo / redo, history, versions panel with restore, named checkpoints, side-by-side compare (`publishing/side-by-side.tsx`, `GET documents/{id}/compare`).

## J. SEO

Page title, description, OG image, `noindex`, Bangla title / description, Google / social previews (`inspector/seo-panel*.tsx`); canonical is emitted automatically (`storefront/builder/seo-meta.ts`). PB5 added a custom canonical (preferred address) and `nofollow`. No meta keywords (deliberately obsolete).

## K. Editing experience

Guided tour, tips, Easy mode, element tree with search (`layers-search.ts`), breadcrumb, selection outlines, focus mode (Ctrl/⌘+\\), inspector fold, phone quick editor (B24d), comments with mentions, presence, page check with one-click fixes, bilingual UI (English / Bangla). **No right-click context menu.**

## Round 2 — checked in a real browser (2026-12-23)

Chromium, mocked backend, `/run-pos` driver. "Works" = done click by click and the saved draft or screen checked.

| Area | Result |
|---|---|
| Component library search ("div" → Divider only) | Works |
| Add by click (after the selection) | Works — draft: heading, divider, text, button |
| Drag from the library onto the page | Works — blue drop line while dragging; lands as a new section, selected |
| Properties panel: edit heading text | Works — canvas updates as you type |
| Undo / redo (Ctrl+Z, Ctrl+Shift+Z) | Works |
| Style tab, Desktop / Tablet / Mobile switch | Works (tablet 768 px at 100 %) |
| Layers tree, select a section, Ctrl+D | Works — the copy lands after the original |
| Global panel empty state, Ctrl+K command box, ? shortcut sheet, ⋯ menu, Publish dialog (page check, now / later, note), Easy mode switch | Work |
| Right-click menus (one item, several) | Work after the width fix (105a2498) |
| Templates panel, media library, page list | **Not checked** — the mocked backend returns no data in the shape these expect |
