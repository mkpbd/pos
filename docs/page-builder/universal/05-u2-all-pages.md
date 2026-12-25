# Step U2: every admin page as a whole

Date: 2026-12-25. Status: built, tested and accepted. Based on the [technical design](03-technical-design.md), section 13, and the [Customers pilot](04-u1-customers-pilot.md).

## 1. What works now

170 admin pages can be designed with the page builder: Customers at all three levels (U1), and 169 more at level 1, the frame.

| On these 169 pages | |
|---|---|
| Title and description | Own words in English and Bangla. The description can be left out |
| The page itself | Maximum width, spacing, background, border and text style, for each device |
| Around the page | Heading, text, picture, button, icon, notice, accordion, tabs, divider, spacer, inner row, icon box, icon list |
| The inside of the page | Stays as it is. Columns, fields and parts follow in U4 to U8 |

The page itself cannot be deleted or hidden, and neither can its title.

**How to start:** open the page, then **Design this page** in the account menu. Or open **Page designs**: it now has a search, groups by part of the admin, and "Only pages with a design".

**Pages of one record** (one sale, one supplier): open a record first, then *Design this page*. The canvas shows that record. The design applies to all of them. This computer remembers the record, the design does not hold it.

### Titles that stay

Some titles are data: an invoice number, a supplier's name. A design cannot replace them.

| Kind of page | Pages | Title | Description |
|---|---:|---|---|
| Normal page (with Customers) | 119 | own words | own words, or left out |
| Title only, or a description made of data | 18 | own words | left out at most |
| Title made of data | 33 | stays | left out at most |

## 2. Pages that are not included

| Page | Reason |
|---|---|
| `/platform/organizations`, `/pos/sign-in`, `/two-factor/setup` | Planned as "none" in the inventory |
| The page builder itself and *Page designs* | A broken design must not lock anyone out of the tool that repairs it |
| 3 print pages | Need paper rules. Decided after U8 |
| `/system-status/errors`, `/system-status/errors/:errorId` | **Change to the plan.** Only the platform administrator opens them. That person belongs to no organization, and a design does |

So the total is 170, not 172. A test fails when a new admin page is neither in the list nor among these exceptions.

## 3. How it was checked

**In a real browser, on a real backend with demo data** (test database, 170 pages, each page of one record with a record):

| Check | Result |
|---|---|
| Starting design against the original page, 1440 px: place, size, colour and text of 14,772 items | The same on 168 pages. The other two differ only in a clock and in an unused value of an icon |
| The same at 390 px (phone), 12,691 items | The same result |
| Own title and description, a note above and below | Right on all 170 pages, no page wider than the window |
| Bars that stay while scrolling | Same behaviour |
| Every page on the editor's canvas; the heading was clicked | Right on 169. The till has no visible heading, so it was checked by eye |
| Requests that change data, sent from the canvas | None on any page |
| Data written into the browser's storage from the canvas | None on any page, after the correction below |

**Three mistakes were found this way and corrected:**

1. *The till on the canvas could change a real cart.* The till keeps its cart and its lock in the browser, and all tabs share them. The canvas may now read that storage but not write it.
2. *Long amounts broke into three lines on a phone* on designed pages. A text rule of the builder reached into the page. This also concerned the Customers pilot.
3. *A language change opened the page again* and typed text was lost. The page now stays.

**Automatic tests:**

| Suite | Result |
|---|---|
| Backend, Storefront and Authentication, on PostgreSQL | 1,019 passed |
| Frontend, all | 4,912 passed, 4 skipped (as before) |
| Browser walks | `builder-smoke` 36 steps, `app-design-customers` 24 steps, `app-design-pages` 11 steps (new), all pass |

## 4. How it is put together

| Piece | Where (`frontend/src/`) |
|---|---|
| The table of the 169 pages: address, name, which words can change | `features/app-designs/frames.ts` |
| Around every page in the routes | `features/app-designs/design-frame.tsx`, used by `framed()` and `guarded()` in `app/routes.tsx` |
| A page drawn by its design | `features/app-designs/framed-page.tsx` |
| Own title and description | `components/common/page-head.ts`, read by `PageHeader` and `PageTitle` |
| The remembered record | `features/app-designs/record-address.ts` |
| The list on the server (generated) | `backend/app/Modules/Storefront/Domain/Builder/app-pages.json` |

- **The pages were not rewritten.** 12 files got `<PageTitle>` around a title that did not use the shared page header. Nothing else in them changed.
- **Permissions come from the routes.** The generated list says what the page's route asks for: every group must hold, and one permission of a group is enough. Nobody can design a page they may not open.
- **A design is chosen when the page is opened.** If one goes live or is taken off meanwhile, it shows the next time, so nothing typed is lost. Since [U5](08-u5-record-pages.md) this also holds when the language is changed.
- No table, column or index was added.

### Adding or changing a page

1. A new page in the routes: add one row to `frames.ts`.
2. Write the server's list: `UPDATE_APP_PAGES=1 npx vitest run src/features/app-designs/manifest.test.ts`. Do the same after a change of a route's permission.
3. **The id of a page comes from its address.** If an address changes, existing designs of the page are lost to it unless its earlier id is kept. Decide this before renaming a route.

## 5. Size

Files loaded, gzip:

| | Before U2 | After |
|---|---:|---:|
| Admin, any page | 583.5 KB | 584.4 KB |
| Page with a design, on top of that | 232.8 KB | **45.5 KB** |
| Page builder, on top of that | 436.4 KB | 441.8 KB |
| Store page | 498.0 KB | 491.2 KB |

The page renderer was split first. Admin pages no longer load the store's elements. The table of pages is loaded only by the builder, the list and *Design this page*.

## 6. Good to know, and limits

- **The till fills the window.** Content above it moves the *Pay* button down by its height, below the edge on a small screen. Put notes below it, or leave them out.
- Some pages are narrower than the window and centred. Content around them starts at the edge of the full width; give it the same maximum width to line it up.
- Without a chosen record the canvas shows a note in place of the page. What stands around it can still be edited.
- If the language is changed while a page is open and the design in that language cannot be loaded, the original page opened and typed text was lost. **Solved in [U5](08-u5-record-pages.md):** the page keeps the design it has.
- Images, fonts and all limits of [U1, section 6](04-u1-customers-pilot.md) still apply: no approval step, no A/B test, no preview link, no export and import, no templates, one design for the whole organization, and the full editor on phones.

## 7. Next

U3, the editor items: rename, lock, ungroup, property search, reset, laptop width, pressed and disabled style.
