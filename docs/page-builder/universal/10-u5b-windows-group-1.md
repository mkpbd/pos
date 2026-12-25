# Step U5b, first group: windows of suppliers, the catalog and reviews

Date: 2026-12-26. Status: built and tested, waiting for acceptance. Follows the [pilot](09-u5b-windows.md), which says how a window gets a design and what the rules are.

## 1. What works now

**Seven more windows can have a design of their own.** Together with the pilot's two there are nine.

| Window | Page | Opened by | Items | Cannot be left out |
|---|---|---|---:|---|
| Supplier: new and edit | Suppliers | *New supplier*, *Edit* in a row; *Edit* on a supplier's own page | 15 | Name |
| Category: new and edit | Catalog | *New category*, *Edit*, *Add a sub-category* | 7 | Name |
| Brand: new and edit | Catalog, tab *Brands* | *New brand*, *Edit* | 6 | Name |
| Unit: new and edit | Catalog, tab *Units* | *New unit*, *Edit* | 9 | Name, code |
| Tax rate: new and edit | Catalog, tab *Tax rates* | *New tax rate*, *Edit* | 6 | Name, rate |
| Attribute: new and edit | Catalog, tab *Attributes* | *New attribute*, *Edit* | 9 | Name, *Shown as*, *Filter in the shop*, the values |
| Reject a review | Reviews | *Reject* on a review | 5 | Nothing in the form |

Items: the inputs, the title, the text below it and the buttons. In every window the title, the form, the buttons and the button that saves stay.

What can be done in each window is the same as in the pilot: own name and help text for an input in English and Bangla, another place, a share of the row, leaving it out; own words for *Cancel*; own texts between the parts; own style per device.

**The windows for a category, a brand and a unit are shared with the product form.** *Quick add* there opens the same window, so it shows the same design.

**A window with a published design now opens with its inputs at once.** Before, grey lines showed for a moment at the first opening, because the design was fetched when the window opened. Now it is fetched while the page is open. This holds for every window that is on its page before it opens, the pilot's two included. A window in a tab counts from the moment its tab is open.

## 2. The points of "done"

For each of the seven windows:

| Point | Met | How it was checked |
|---|---|---|
| 1. Same as before without a design; old tests pass unchanged | Yes | Full test run (section 3). Browser walk: no design is asked for, and the window with its starting design is the same to the pixel |
| 2. Add, move, edit, hide, delete; survive save, reload, publish | Yes | The editor works on a window as in the pilot (walk `app-design-windows`). In this group: canvas and publish for all seven; another name, a help text and leaving out for the supplier window |
| 3. Search, filters, paging, export, permissions | Yes | The page behind is not touched. Each window follows the permission of its page: server test |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Partly | Desktop and phone (390 px, not wider than the screen) for all seven. Dark and Bangla for the supplier window. Tablet was not run for this group |
| 5. A failing design shows the original | Yes | Supplier window in the browser: a design that cannot be loaded, and `?original=1`. Unit tests for the way it works |
| 6. Forms: errors at the right input, same data sent | Yes | Browser walk: each window sends the same data with its starting design as without one; the supplier window also with an input left out. The tests of the pages run with designs (section 3): messages of the server show at their inputs |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | The same warnings as before this step |
| All frontend tests | 5,263 tests: 5,259 pass, 4 skipped, none fail. The run held the work of two other sessions in the same folder (Customers list, HR windows) |
| Unit tests `window-design.test.tsx` | 18 pass, 4 new: a window on its page has its design fetched meanwhile and opens with its inputs in the same go; nothing is asked for without a published design, nor with `?original=1`; a design that could not be fetched leaves the window as it was built. With the new path taken out, the first of them fails |
| Marks in the code against the lists (`page-marks.test.ts`, `manifest.test.ts`) | Pass, the nine windows included |
| Tests of suppliers, supply chain, catalog, reviews, products, customers and page designs on designed pages (`DESIGNED=1`, 495 tests) | 494 pass, 1 fails as before U5b (products in Bangla). Before the windows opened at once, 7 more failed here: they read a window in the moment it opens |
| The same with every order turned round (`DESIGNED=reversed`) | 493 pass, 2 fail as before U5b (products in Bangla, product editor) |
| Server test `AppPageDesignsU5bTest`, PostgreSQL 18 | 6 tests, 195 checks, pass. New: each of the seven windows gets its starting design, goes live, and is given to someone who may open its page; what the server asks for when a form is sent empty is marked as needed, for eight forms |
| Server tests of Storefront, Authentication, Catalog and Suppliers | 1,107 tests: 1,104 pass. The 3 that failed are in `AppPageDesignsU1Test` and belong to the Customers list (CU1): its new first column changed the order these tests expect. The session that works on CU1 corrected them in the working folder; with that, all 34 page design tests pass (2,708 checks). That correction is theirs to commit |
| Formatting of the server test (Pint) | Pass |
| Browser walk `app-design-windows-g1` (new) | 32 steps, all pass. The only console errors are the two refusals the walk asks for (500) |
| Browser walks from before | `builder-smoke` 36 steps, `app-design-customers` 24, `app-design-pages` 12, `builder-u3` 9, `app-design-lists` 15, `app-design-forms` 12, `app-design-windows` 19, all pass |
| Build | Passes |

**What the server test found.** The attribute window let a design leave out *Shown as* and *Filter in the shop*. The server asks for both with every new attribute, so both are marked as needed now.

## 4. What changed in the code

| Piece | Where (`frontend/src/`) |
|---|---|
| The seven windows in the list | `features/app-designs/windows.ts` |
| Their parts | `features/suppliers/components/supplier-window.design.ts`, `features/catalog/components/catalog-windows.design.ts`, `features/reviews/components/review-windows.design.ts` |
| Marks | `features/suppliers/components/supplier-dialog.tsx`, `features/catalog/pages/catalog-page.tsx`, `features/catalog/components/attributes-section.tsx`, `features/products/components/quick-add-dialog.tsx`, `features/reviews/components/reject-review-dialog.tsx`, `features/reviews/pages/reviews-page.tsx` |
| A title text that is live | `windowHead` in `features/app-designs/parts.ts` |
| Design fetched while the page is open | `WindowReady` in `features/app-designs/window-frame.tsx`, called from `Dialog` (`components/ui/dialog.tsx`) through `ready` of `components/common/page-window-designs.ts`; `features/app-designs/designed-page-loader.ts` |
| Server list (generated) | `backend/app/Modules/Storefront/Domain/Builder/app-pages.json` |
| Server test | `backend/app/Modules/Storefront/Tests/Feature/AppPageDesignsU5bTest.php` |
| Browser walk | `.claude/skills/run-pos/scenarios/app-design-windows-g1.mjs` |

No new table, route, permission or setting. No migration.

**How "fetched while the page is open" works.** A `Dialog` with a window id draws nothing more, but asks the designs of windows to get ready. If the signed-in user has a published design for that window, the design is fetched and the code that draws designs is loaded. When the window opens and both are there, it is drawn in the same go. If one is missing, the window waits with grey lines as before. Without a published design nothing is fetched or loaded.

## 5. Size

Measured in the build of this step (gzip), which also holds the other sessions' work:

| | Size |
|---|---:|
| Page builder (editor) | 483.5 kB (482.2 at the pilot) |
| Canvas | 446.1 kB, inside its budget of 463.6 |
| First window with a design, on top of the admin | 50.2 kB, of which 47.8 is the code that draws any designed page |

The admin without a design was not measured against a build from before this step. What every admin page gets more is small: the piece that asks for a window's design, and the loader of the drawing code. The editor stays over its budget of 385.3 kB, as before U1; that decision is still open.

## 6. Good to know, and limits

- **Cost of opening at once:** one request for each window with a published design, when the page it is on opens (for a window in a tab: when its tab opens). The design is kept after that. A window without a published design costs nothing.
- **A window that is put on the page only when it opens** still shows grey lines the first time. In this group that is the rejection of a review.
- **The canvas shows a window only to someone who may open it on the page.** The attribute window needs the right to manage attributes, the rejection of a review the right to moderate reviews, and a review in the list.
- **The window of a review on the canvas** shows the first review of the list.
- **The attribute window:** only the filter address can be left out. Its list of values is one item: it can be moved as a whole, and its rows are not items of their own.
- **The supplier window is the same on the suppliers list and on a supplier's own page.** Both show its design.
- The limits of the [pilot, section 6](09-u5b-windows.md) apply as well.

## 7. Not in this group yet

| Window | Why not yet |
|---|---|
| Web category and web brand (online catalog) | The record is loaded inside the window, and the form holds pictures, a text editor, the AI writer and the Bangla block. Its inputs sit in a shared piece that has to be taken apart first |
| Coupons: usage limit, generated codes | They sit on the page of one promotion and need a coupon there; the form of the usage limit is wrapped around title and buttons |
| Label pickers, bulk edit of products, AI writer | No plain form: a picker, a choice of actions, a tool |
| Stock adjustment, receive payment, store credit | Stock and money: with the protected pages in U8 |
| The rest of Customers | After the work on the Customers list (CU1) has landed |

These are group 1b. The first line and the usage limit of a coupon are done: see the [report of group 1b](12-u5b-windows-group-1b.md). Then group 2 (HR) as in the [pilot's plan](09-u5b-windows.md), section 8.

## 8. Update on a server

No migration, no new permission, no new setting. Backend and frontend together, then the usual cache steps and the frontend build.
