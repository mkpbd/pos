# Step U1: the base and the Customers pilot

Date: 2026-12-25. Status: built, tested and accepted. Based on the [technical design](03-technical-design.md), section 13.

## 1. What works now

The Customers page (`/customers`) can be designed with the existing page builder, at all three levels.

| Level | On the Customers page |
|---|---|
| Frame | Title and description in own words (English and Bangla), spacing, background, extra content around the parts |
| Items | 9 columns of the customer list, 5 columns of the groups list, 3 header buttons, 3 filters, 2 tabs: rename, move, leave out, column width |
| Parts | 6 parts (title and buttons, tabs, search and filters, customer list, page numbers, customer groups): move, put into columns, style for each device, take off and put back |

How to start: open Customers, then **Design this page** in the account menu, or open **Page designs** in the menu.

Three parts are needed by the page and cannot be deleted or hidden: title and buttons, customer list, page numbers. The same is true for the title, the *Customer* and *Actions* columns, the *Customers* tab, and the *Name* and *Actions* columns of the groups.

## 2. The six points of "done"

| Point | Result | How it was checked |
|---|---|---|
| 1. Same page without a design | Yes | The page's earlier tests pass, unchanged |
| 2. Add, move, edit, hide, delete; survive save, reload, publish | Yes | Browser walk, editor tests |
| 3. Search, filters, paging, export, permissions on the designed page | Yes | Page tests; search, paging, tabs and the *New customer* form also in the browser |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Yes | Browser walk with screenshots |
| 5. A failing design shows the original | Yes | Tests, and a server error in the browser |
| 6. Forms send the same data | Not touched | The customer and group forms open as dialogs. They are not part of the design and were not changed |

## 3. How it is put together

| Piece | Where |
|---|---|
| What the page offers the builder | `frontend/src/features/customers/pages/customers-page.design.ts` |
| List of pages | `frontend/src/features/app-designs/registry.ts` |
| The same list on the server (generated) | `backend/app/Modules/Storefront/Domain/Builder/app-pages.json` |
| Drawing a page with or without its design | `frontend/src/features/app-designs/app-page.tsx`, `part-view.tsx` |
| Canvas: the real page, without menu, locked against changes | `frontend/src/features/app-designs/canvas/` |
| Rules for parts in the editor | `frontend/src/features/store-builder/app-parts-edit.ts`, `page-check-app.ts` |
| Rules for parts on the server | `AppPages.php`, `AppElementProps.php`, `BuilderDocumentSchema::appPartErrors` |
| Who may do what | `BuilderAccess.php` |

No table, column or index was added. A design is a row in `builder_documents` with kind `app`.

## 4. Adding the next page

**Since [U4](07-u4-list-pages.md) there is a shorter way:** the page marks its parts, columns and buttons where it draws them. Use that for new pages. What follows is how the pilot was done; Customers still works like this.

1. Write `<page>.design.ts` beside the page: its parts, and the columns, inputs and buttons of each.
2. Let the page hand over its parts to `AppPage` and ask `part.label`, `part.mark` and `part.columns` for words, buttons and columns. Tables use `ColumnTable`.
3. Add the page to `registry.ts` and write the server's list: `UPDATE_APP_PAGES=1 npx vitest run src/features/app-designs/manifest.test.ts`. A test on each side fails when the two lists differ.
4. The page's existing tests must pass without a change.

**Cost for Customers:** a definition of 70 lines, and 160 lines added and 133 removed in the page itself. Most of these are the two tables written as column lists. The editor and the server need nothing for a further page.

## 5. Size

Compared with a build of the commit before (gzip, files loaded at the start):

| | Before | After |
|---|---|---|
| Admin, any page | 577.7 KB | 583.5 KB |
| Customers, on top of that, without a design | 41.9 KB | 46.2 KB |
| Customers with a design, on top of that | – | 232.8 KB, once, then from the browser's cache |
| Store page | 495.8 KB | 498.0 KB |

The 232.8 KB is the store's page renderer with all its elements, although an admin page can use only 14 of them. Without a published design nobody loads it. It should be split before many pages have a design; the best moment is step U2. **Done in [U2](05-u2-all-pages.md): now 45.5 KB.**

## 6. Not possible on admin pages yet

These parts of the builder are switched off there, on purpose, and the server refuses them too where they have a request of their own:

- Approval before publishing, A/B tests, preview links, export and import, duplicating a design.
- Templates, global sections, the theme and site styles, the AI writer, products and other store elements, custom HTML.
- Moving effects, background video, edge shapes, section width and own fonts.
- The small editor for phones: on a phone the full editor opens.
- A part twice on a page.

What to know as a designer:

- A design is the same for everyone in the organization. Designs for each role or branch are not included.
- A button the designer has no permission for is not drawn on their canvas. It is still in the list on the right.
- Leaving something out is for looks only. It is not access control, and the editor says so.

## 7. Update on a server

No migration. After the code: `php artisan pos:permissions:sync`, the usual cache steps, and the frontend build. Custom roles need `app_design.manage` and `app_design.publish` added by hand. `APP_DESIGNS_ENABLED=false` switches all designs off at once and deletes nothing.

## 8. Checks

- `backend/app/Modules/Storefront/Tests/Feature/AppPageDesignsU1Test.php`: permissions, other organizations, drafts, publish rules, reset, switch.
- Frontend: `app-page.test.tsx`, `customers-page-design.test.tsx`, `app-canvas.test.tsx`, `read-only-window.test.ts`, `manifest.test.ts`, `page-designs.test.tsx`, `app-parts-edit.test.ts`, `app-page-editor.test.tsx`.
- Browser: `node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/app-design-customers.mjs` (24 steps, fake backend).
- Not checked: a real server with real data in the browser.
