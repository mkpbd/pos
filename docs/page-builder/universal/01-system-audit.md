# Universal page builder: system audit (phase 1)

Date: 2026-12-25. Code read at commit `c5a21df4`. This is a read-only audit: nothing was changed or run against a database. Counts come from scripts over the source and are close, not exact.

Related documents: [page inventory](02-page-inventory.md), [technical design](03-technical-design.md). The older audits in the folder above describe the store builder in more detail and stay valid.

## 1. Summary

- The existing builder is complete enough to be the base. It has a canvas, structure panel, properties, drag and drop, undo, autosave, versions, publishing, approval, scheduling and device styles.
- It designs the online store only. No admin page is connected to it today.
- 13 of 33 store routes can be designed. 0 of 179 admin routes can.
- Admin pages are hand-written React. There is no shared table component, no page definition and no field id that a builder could hold on to.
- The way checkout and the order page were opened up (a separate element type for each block) works, but costs about 80 files per page. It cannot be repeated for the admin pages. A general adapter is needed.

## 2. What the builder has

As it was before the first step. Renaming, locking, ungrouping, the search for a property, resetting, the laptop width, and the pressed and disabled looks were added in [U3](06-u3-editor-items.md).

| Area | State | Notes |
|---|---|---|
| Canvas, click to select, inline text | Exists | Same-origin iframe, messages checked by origin and version |
| Add, delete, duplicate, copy and paste, copy style | Exists | Also as a right-click menu and keyboard shortcuts |
| Drag and drop, move with keys, column resize | Exists | On the page and in Layers |
| Layers: expand, search, drag, hide, multi-select | Exists | |
| Layers: rename an item | Missing | Names are generated from the content |
| Layers: lock an item | Missing | Only the whole page has an editing lock |
| Group | Partial | Selected elements can be wrapped in a row or a new section |
| Ungroup | Missing | |
| Undo and redo | Exists | |
| Properties: content, style, advanced | Exists | Three tabs, not the 11 groups of the brief |
| Beginner and advanced mode | Exists | Called Easy mode |
| Search for a property | Missing | |
| Reset a style to its default | Partial | Single values can be cleared; no reset for a group or an element |
| Hover and keyboard-focus style | Exists | |
| Active and disabled style | Missing | |
| Devices | Partial | Desktop, tablet (up to 1023 px), mobile (up to 639 px). No laptop |
| Global sections, templates, saved blocks | Exists | |
| Site styles (colours, fonts, corners) | Exists | For the store only |
| Input, card and table presets | Not found | |
| Draft, autosave, preview, publish, unpublish, publish later | Exists | |
| Versions, compare, restore, checkpoints | Exists | |
| Review and approval, comments, who is editing | Exists | |
| Export and import | Exists | |
| Page check before publishing | Exists | |
| Permissions | Partial | View, manage and publish for the whole store builder. None per page or per component |

### Component library

118 element types, 13 of them store sections that can also be used as elements.

| Group in the brief | State |
|---|---|
| Layout: section, row, column, inner row, spacer, divider, tabs, accordion | Exists |
| Layout: modal, drawer | Exists as pop-up pages (centred, slide-in, bars, full screen) |
| Form: text, e-mail, mobile, number, date, long text, drop-down, radio, checkbox | Exists |
| Form: time, drop-down with search | Only inside the checkout design |
| Form: password, file upload | Not offered, on purpose. A designed form must not collect them |
| Data: chart, counter, product lists, order details | Exists for store data |
| Data: general table bound to application data | Missing |
| Content: heading, text, image, video, button, icon, list, badge | Exists |
| Advanced: custom HTML | Exists, cleaned on the server and limited to a permission |

## 3. How it is built

| Part | Where |
|---|---|
| Editor | `frontend/src/features/store-builder` (about 36,000 lines; `editor.tsx` 2,318) |
| Renderer, styles, registry | `frontend/src/storefront/builder` |
| Canvas | `builder-canvas.html`, `storefront/builder/canvas/canvas-app.tsx` (969 lines) |
| Server | `backend/app/Modules/Storefront` (`Domain/Builder`, `Application/Builder`) |
| Data | `builder_documents` (draft), `builder_versions` (snapshots that never change), and tables for schedules, comments, presence and preview links |

A page is JSON: sections, then columns, then elements. The same renderer draws the live page and the canvas. Styles are compiled to CSS that targets `[data-b="<id>"]`. Limits are 60 sections, 400 items and 256 KB for each document.

`builder_documents` is unique on organization and `key`. `kind` is plain text with no database check, so a new kind needs no table change. Queries and route binding are limited to a fixed list of kinds, so older code ignores a kind it does not know.

## 4. How admin pages are built

| Fact | Number |
|---|---:|
| Admin routes | 179 |
| Files with a table | 128 |
| Tables (written by hand, no shared table component) | about 180 |
| Column headings | 938 |
| `FormField` uses / plain labels | 607 / 448 |
| `PageHeader` uses / hand-written page titles | 75 / 45 |
| Cards | 293 |
| Identical table wrappers (`overflow-x-auto rounded-md border`) | 159 |

What helps:

- All pages are loaded in one route map (`app/routes.tsx`), so one wrapper can reach all of them.
- `PageHeader`, `FormField`, `PaginationBar`, `ConfirmDialog` and the loading and empty states are shared.
- All requests go through one API client. The exceptions are file downloads and the builder's own uploads and live updates.
- Reports already define columns as data (`features/reports/columns.ts`), and exports already have a registry of lists (`features/exports/lists.ts`).

What is in the way:

- A table cell belongs to its heading only by position. Hiding a column in the design needs a real column definition first.
- `FormField` has no id. A label or width cannot be saved for a field that has no name.
- Page blocks are plain JSX inside one component. A block can only be moved after it is given a name.

## 5. Compatibility risks found

| Risk | Detail |
|---|---|
| Two sets of design tokens | The store uses `--sf-*`, the admin uses `--primary` and so on. Builder elements need a mapping to look right in the admin, in light and dark |
| Bundle size (uncompressed) | Admin 221 KB, builder editor 296 KB, store 488 KB. The renderer must not load on admin pages that have no design |
| Tests depend on today's screens | Hundreds of test files find admin controls by role and name. The default output must stay the same |
| Two languages | Every changed label needs English and Bangla, as store designs already have |
| Parallel work | Other sessions commit to the same branch and touch the same builder files |
| Shared publish permission | Review, schedule and take-over checks use `storefront.publish` directly. Admin designs need their own check |

## 6. Broken features

No fault was found in this round. The last full check (R25, 2026-12-24) passed: type check, lint, build, 4,733 unit tests and 36 browser steps. The commits after it (CB4, OP1) report their own passing runs and were not repeated here.
