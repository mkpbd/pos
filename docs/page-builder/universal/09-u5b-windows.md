# Step U5b: windows and forms opened from a page (pilot: Customers)

Date: 2026-12-26. Status: the way it works and the pilot are built and tested, waiting for acceptance. The other windows follow in groups (section 8). Based on the [technical design](03-technical-design.md), sections 5 to 7 and 13, and the [pages for one record](08-u5-record-pages.md).

## 1. What works now

**A window opened from a page can have a design of its own.** The pilot is the two windows of *Customers*:

| Window | Opened by | Parts | Items |
|---|---|---|---:|
| Customer: new and edit | *New customer*, *Edit* in a row | Title, form, buttons | 15 |
| Customer group: new and edit | *New group*, *Edit* on the *Groups* tab | Title, form, buttons | 7 |

| In a window | What can be done |
|---|---|
| **Inputs** | Own name and own help text in English and Bangla, move, leave out, take the whole row, half, a third or two thirds of it |
| **Buttons** | Own words for *Cancel*, move, leave *Cancel* out |
| **Title and the text below it** | Leave the text out. Own words where the title is not live |
| **The three parts** | Own style for each device; own texts between them |
| **The window as a whole** | A design can also keep the window in one piece and put its own content above or below it |

**How an owner gets there:** on the page, the account menu has *Design a window of this page* with the page's windows. The list *Page designs* shows each window below its page ("Window of the page Customers"), and finds it by the name of the page too.

**On the canvas** the page behind is loaded and the window stands open on it. Clicks select and change nothing. The customer group window shows on its tab.

**What a window needs stays.** The input for the name, the button that saves and the three parts cannot be left out. The editor says why, and the server refuses the design. A window can always be closed by its × and by Escape, so *Cancel* may go.

**A window sends the same data as before.** An input that is left out keeps its value. If the server finds a mistake in it, the input shows again with its message.

**The window keeps the design it was opened with.** A design that goes live meanwhile shows the next time the window opens.

**Without a published design nothing changes:** no extra element, no request, no code. `?original=1` on the page shows the window as it was built, and so does a design that cannot be loaded or lacks a needed part.

## 2. The points of "done"

For the two windows of the pilot:

| Point | Met | How it was checked |
|---|---|---|
| 1. Same as before without a design; old tests pass unchanged | Yes | Full test run of the frontend (section 3). Unit test: the window has no element or attribute more and makes no request. Browser walk: the window with its starting design is the same to the pixel |
| 2. Add, move, edit, hide, delete; survive save, reload, publish | Yes | Browser walk, steps 2 to 9: rename, help text, move, leave out, own text between title and form, reload, publish |
| 3. Search, filters, paging, export, permissions | Yes | The page behind is not touched by a window's design. The window follows the permissions of its page: server test |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Yes | Browser walk: 820 and 390 px not wider than the screen, dark, Bangla |
| 5. A failing design shows the original | Yes | Browser walk and unit tests: design not loaded, a needed part missing, `?original=1` |
| 6. Forms: errors at the right input, same data sent | Yes | Browser walk and unit tests: the data sent is the same; the message of an input the design leaves out brings the input back |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | The same warnings as before this step |
| All frontend tests | 5,232 tests: 5,227 pass, 4 skipped, 1 fails. The one that fails belonged to another change in the branch (a new input on the product form had no entry in the page's list yet); it passes since that was added |
| New unit tests `window-design.test.tsx` | 14 pass: without a design, with one (words, help text, order, share of the row, leaving out), same data sent, an input with a mistake comes back, focus on the first input, three ways back to the original, the design a window was opened with, the canvas, and a window inside a designed part of a page. With the cut between window and page taken out, the two tests for it fail |
| Marks in the code against the lists (`page-marks.test.ts`, `manifest.test.ts`) | Pass, the two windows included |
| Tests of features and shared pieces on designed pages (`DESIGNED=1`, 3,833 tests) | 3,825 pass, 3 skipped, 5 fail. 2 fail as before U5b. 1 is new and expected: it reads the customer window in the same moment it opens, and a window with a design shows grey lines first (section 6). 1 is a test of the store builder that cannot run in this mode. 1 was the product form input named above |
| The same with every order turned round (`DESIGNED=reversed`) | 3,817 pass, 3 skipped, 13 fail. 7 fail as before U5b. 2 more read the first column of a table by its place (couriers, pickup points; not run in this mode before). The other 4: the customer window and the store builder test named above, and 2 from the product form input, whose entry was being written at that moment |
| Server tests, PostgreSQL 18 | Storefront 980 pass, Authentication 112 pass. New `AppPageDesignsU5bTest`: 5 tests, 80 checks: a window's own design beside its page's, what it needs, what its form has to send, permissions, another organization |
| Formatting of the server test (Pint) | Pass |
| Browser walk `app-design-windows` (new) | 19 steps, all pass. The only console errors are the refusals the walk asks for (one 422, two 500) |
| Browser walks from before | `builder-smoke` 36 steps, `app-design-customers` 24, `app-design-pages` 12, `builder-u3` 9, `app-design-lists` 15, `app-design-forms` 12, all pass |
| Build | Passes |

## 4. How it is put together

A window is a small page of its own. It has an entry in the page registry, its own parts and its own design document. For the server it is one more page in the list: no new table, route, permission or setting.

| Piece | Where (`frontend/src/`) |
|---|---|
| The list of windows: id, page it is opened from, name | `features/app-designs/windows.ts` |
| Parts and items of a window, beside its page's | `<page file>.design.ts`, with `windowHead`, `windowPart`, `windowButtons` from `features/app-designs/parts.ts` |
| Which window a dialog is | `window="window.customers.customer"` on `Dialog` (`components/ui/dialog.tsx`) |
| Title, text below it and row of buttons | Mark themselves: `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter` |
| What stands between them | Marked as on a page: `PagePart`, `PageFields`, `name` on `FormField`, `PageItem` |
| Switching designs of windows on | `setWindowDesigns` (`components/common/page-window-designs.ts`), called by the admin (`main.tsx`), the canvas and the tests |
| Drawing a window by its design | `features/app-designs/window-frame.tsx`, `framed-window.tsx`, `AppWindow` in `app-page.tsx` |
| The list on the server (generated) | `backend/app/Modules/Storefront/Domain/Builder/app-pages.json` |

Rules of the way it works:

1. **Id** `window.<module>.<name>`. The window stands after its page in the registry and takes its address, group and permissions.
2. **Its design is its own document** (`app:window.customers.customer`). The design of the page does not hold it, so each can be published and reset by itself.
3. **Chosen at opening.** Which version to draw is read from what `auth/me` said when the window opens. No request is made for a window without a published design.
4. **A window is never a piece of the page's part it is drawn in.** Every dialog and every side sheet cuts the tie to the design of the page around it. An input in a window with the same name as one on the page stays the window's own.
5. **A shared window** (one component for many pages, such as the window for brands, units and customer groups) carries the marks once. A page that gives it an id gets a window that can be designed; the others stay as they are.
6. **On the canvas** the window is open and does not lock what is behind it; `isOpenForDesign(id)` lets a page show the right tab or record.

### Adding a window

1. An entry in `windows.ts` and its parts in the page's `.design.ts`.
2. `window="…"` on its `Dialog`; `PagePart id="form"` around the body; `name` on every `FormField`; `PageItem` around the buttons.
3. A line in `WINDOW_SOURCES` of `features/app-designs/page-marks.test.ts`, so the marks in the code and the list are compared.
4. `UPDATE_APP_PAGES=1 npx vitest run src/features/app-designs/manifest.test.ts` writes the server's list.
5. What the server asks for when the form is sent empty is marked as needed (`AppPageDesignsU5bTest`).

## 5. Size

Files loaded, gzip:

| | Before U5b | Now |
|---|---:|---:|
| Admin, any page | 591.4 KB | 594.2 KB |
| Customers, on top | 41.7 KB | 41.8 KB |
| Page with a design, on top | 46.7 KB | 46.7 KB |
| Page builder, on top | 481.4 KB | 482.2 KB |
| Store page | 497.4 KB | 501.2 KB |

"Before U5b" is the build at the end of U5. "Now" also holds what other work brought into the same branch since (blog post parts, deleting web orders, the regular price), so not all of the difference is this step.

The editor stays over the budget of `npm run check:builder-bundle` (385.3 KB), as before U1. The decision named in the [U5 report](08-u5-record-pages.md), section 5, is still open.

## 6. Good to know, and limits

**Small differences with a design:**

- A window with a published design opens with its inputs at once: its design is fetched while the page it is on is open (built with the [first group](10-u5b-windows-group-1.md)). Only a window that is put on the page when it opens shows grey lines for a moment the first time.
- The window's parts have one more wrapper each. With the starting design the window looks the same to the pixel on a desktop screen; on tablet and phone it is not wider than the screen.

**What cannot be changed yet:**

- **The other windows.** The two of Customers and the seven of the [first group](10-u5b-windows-group-1.md) have marks. Section 8 has the plan.
- **Side sheets** (windows that slide in from the edge). They cut the tie to the page's design already; their own design comes with the first sheet that is marked.
- **Questions to confirm** (*Delete this customer?*). Their words are live and they have no form.
- **Windows of protected functions** (payments, stock, ledger, access). They come with the protected pages in U8.
- **Windows of the point of sale, of the store builder and of the shop.**
- **A title with a live name in it** ("Edit Salma") keeps its own words.
- The width of a window and its place on the screen.

**What to know as a designer:**

- In the editor a window is called a page in some texts ("Parts of this page", "The page needs …"). The names of its parts say what they are: *Title of the window*, *Form*, *Buttons*, *The window itself*.
- The canvas shows the window for a new record.
- *Open the page* in the toolbar opens the page behind the window, not the window.
- The limits of [U5, section 6](08-u5-record-pages.md) apply to windows as well.

## 7. Update on a server

No migration, no new permission, no new setting. Backend and frontend together, then the usual cache steps and the frontend build.

**Rolling back:** a frontend before U5b does not know the windows. A published design of a window is not drawn then and the window shows as it was built. Nothing is lost.

## 8. Next: the other windows, in groups

162 files of the admin and the shop hold a dialog, 22 a side sheet; 119 of them have a form. After taking away what is not in this step (store builder 23, point of sale 12, shop 9, shared pieces 2) about 116 files with a dialog remain. Proposed order, each group a step with tests and a check with the owner:

| Group | Modules | Files |
|---|---|---:|
| 1 | Customers (the rest), suppliers, catalog (brands, categories, units, taxes: one shared window), products, online catalog, promotions, labels, reviews | about 14. Suppliers, catalog and reviews are done: [report](10-u5b-windows-group-1.md), which lists what is left |
| 2 | HR | 15 |
| 3 | Purchasing, procurement, supply chain | 17 |
| 4 | Web orders, web returns, shipping, sales, returns | 23 |
| 5 | Store admin, content, media, marketing, webhooks | 23 |
| 6 | Branches, registers, profile, system, platform, expenses | about 8, together with U6 |
| With U8 | Accounting, COD remittances, gift cards, layaways, stock, roles, users | about 16 |

In each group a window that pays, refunds, posts or moves stock is left for U8, as with the pages.

Then, as planned: **U6** settings, reports and other pages (26).
