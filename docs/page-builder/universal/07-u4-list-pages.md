# Step U4: the list pages

Date: 2026-12-25. Status: built, tested and accepted. Based on the [technical design](03-technical-design.md), section 13, and the [Customers pilot](04-u1-customers-pilot.md).

## 1. What works now

All **74 list pages** of the admin can be designed part by part: 73 new ones and Customers, the pilot.

| Group | Pages |
|---|---:|
| Purchasing and suppliers | 11 |
| Stock | 10 |
| Sales, returns, promotions, cash registers, web orders | 9 |
| Staff (employees, shifts, leave, payroll, advances, own payslips and roster) | 9 |
| Online store (page list, banners, festivals, categories, brands, size guides, couriers, pickup points, redirects) | 9 |
| Content and media | 7 |
| Payments, expenses, accounting | 6 |
| Marketing and reviews | 6 |
| Products, catalog, imports | 3 |
| Branches, audit log, sign-ins | 3 |
| Customers | 1 |

| On these pages | What can be done |
|---|---|
| **Columns** | Own heading in English and Bangla, move, leave out, set a width. The cells move with their heading |
| **Buttons, filters, tabs** | Own words, move, leave out |
| **Parts** (title and buttons, tabs, search and filters, list, page numbers, and others such as totals) | Move, put side by side, own style for each device. Parts the page can do without can be taken off and put back |

Together these are 339 parts with 943 items, 435 of them columns.

**What a page needs stays.** 202 parts and 200 items cannot be hidden or deleted, for example the list itself, its main column and the page title. The editor says why, and the server refuses to publish without them.

### From one page to the next

New in the builder: the button beside the title, **Go to another page**. It lists the admin pages in groups and shows which ones have a draft or a published design. Choosing a page opens its design, or makes the first one from the page as it is today. What was changed on the open page is saved first.

The command box (`Ctrl+K`) finds the admin pages too. On an admin page it had no other pages until now.

A page of one record (one sale, one supplier) can be opened from this list once it has a design, or once a record of it was opened with *Design this page*. Otherwise it is greyed and says so.

### Designs made before this step

A design from before treats the page as one piece. It keeps working and looks the same. To change single columns and buttons, press **Edit each part separately** in the side panel, or choose a part in the Add panel. The own title and description are kept, and Undo puts the page back together. New designs start with the parts.

## 2. The points of "done"

| Point | Result | How it was checked |
|---|---|---|
| 1. Same page without a design | Yes | Old tests pass unchanged. The HTML of all 170 pages was compared with the build before U4: identical |
| 2. Add, move, edit, hide, delete; survive save, reload, publish | Yes | On all 74 pages with a design that changes everything it may (section 3) |
| 3. Search, filters, paging, export, permissions | Yes | 518 actions on original and designed pages gave the same requests and the same result |
| 4. Computer, tablet, phone; light and dark; English and Bangla | Yes | Compared at three sizes, one of them dark and in Bangla |
| 5. A failing design shows the original | Yes | Tests, and a server error in the browser |
| 6. Forms send the same data | Not touched | Forms open as windows. They are not part of the design and were not changed |

## 3. How it was checked

**In a real browser, on a real backend with demo data** (test database):

| Check | Result |
|---|---|
| Page without a design against the build before U4 | 170 pages: the same HTML |
| Starting design against the original page: place, size, colour and text of 6,091 items at 1440 px, 4,915 at 390 px, 5,892 at 820 px (dark, Bangla) | 63 of 74 pages are identical to the pixel. The other 11 are explained in section 6 |
| A design that renames 748 items, turns every order round and hides 254 items, at 1440 and 390 px | Each of the 868 cells under its right heading, new words and order right, hidden items gone, no page wider than the window |
| Search, next page, filters, export, "New …" and opening a row, on original and designed page | 518 steps, all the same |
| Signed in as cashier and as floor manager | Designed pages show what the original shows. Closed pages stay closed |
| Every page on the editor's canvas, items clicked | All 74 open. All 64 clicks picked the item that was clicked. No request that changes data |
| Designs from before this step | All 74 drawn right |

**Automatic tests:**

| Suite | Result |
|---|---|
| Backend, Storefront and Authentication, on PostgreSQL | 1,033 passed |
| Frontend, all | 5,064 passed, 4 skipped (as before) |
| Type check, code style, build | No errors |
| Browser walk `app-design-lists` (new) | 15 steps, all pass |
| Browser walks from before | `builder-smoke` 36 steps, `app-design-customers` 24, `app-design-pages` 12, `builder-u3` 9, all pass |

One new test reads the source of all 74 pages: each part and column a page lists for the builder must be marked in the page, and the other way round. It fails when someone adds a column and forgets the list.

## 4. How it is put together

**Change to the plan.** The design (section 12) said that all tables would move to one shared component with a column list, as in the pilot. Instead a page now **marks** its parts, columns and buttons at the place where it already draws them:

```tsx
<PagePart id="table">
  <TableHead column="phone">{t('suppliers.phone')}</TableHead>
  …
  <TableCell column="phone">{supplier.phone}</TableCell>
</PagePart>
```

Reasons: the tables did not have to be rewritten, their old tests pass without a change, and without a design a mark adds nothing to the page. Customers keeps its column list.

| Piece | Where (`frontend/src/`) |
|---|---|
| What a page offers the builder | `<page file>.design.ts` beside each page, in the short forms of `features/app-designs/parts.ts` |
| Marks for parts and items | `components/common/page-part.tsx`; `column` on `TableHead` and `TableCell` in `components/ui/table.tsx` |
| Pieces that mark themselves | `PageHeader` (title and buttons), `SectionTabs`, `InventoryTabs`, `StorefrontHeader`, `ListFilterBar`, and the headers of HR, marketing, content, reviews and accounting |
| Placing the marked parts in the design | `features/app-designs/framed-page.tsx`, `part-view.tsx` |
| Taking a page apart in the editor | `features/store-builder/app-parts-edit.ts`, `inspector/split-button.tsx` |
| Going to another page | `features/store-builder/app-page-list.tsx`, `features/app-designs/design-rows.ts` |
| The list on the server (generated) | `backend/app/Modules/Storefront/Domain/Builder/app-pages.json` |
| The rule "whole page or its parts, never both" | `BuilderDocumentSchema.php`, `AppPages.php` |

How it works: the page runs once, as always. A marked part is shown at its place in the design. What a page does not mark stays below the design, so nothing gets lost. A loading or error message belongs to the part that must be there.

### Giving another page its parts

1. Write `<page file>.design.ts` with `header`, `filters`, `columns` and the other short forms.
2. Mark the same ids in the page: `PagePart` around a block, `PageItem` around a button or filter, `column` on heading and cell.
3. Add the page to `registry.ts`, then write the server's list: `UPDATE_APP_PAGES=1 npx vitest run src/features/app-designs/manifest.test.ts`.
4. The old tests of the page must pass without a change.

To watch for: a form stays inside one part, a part id is drawn once at a time, and buttons that shall change places stand next to each other inside one `PageItems`.

**Cost:** 67 definitions with 1,669 lines in all, about 25 for each file. In the 74 page files 1,284 lines were replaced by 2,129, not counting indentation.

## 5. Size

Files loaded, gzip:

| | Before U4 | After |
|---|---:|---:|
| Admin, any page | 585.5 KB | 586.8 KB |
| A list page without a design, on top of that | | 0.2 KB more in the middle, 0.4 KB at most |
| Customers, on top | 45.4 KB | 41.7 KB |
| Page with a design, on top | 46.1 KB | 46.1 KB |
| Page builder, on top | 449.4 KB | 461.2 KB |
| Store's page list (`/storefront/pages`), on top | 250.3 KB | 185.2 KB |
| Store page | 491.8 KB | 491.8 KB |

The builder grew by the parts of 73 pages. The store's page list became smaller because its approval window is now loaded when it is opened.

## 6. Good to know, and limits

**Small differences between the starting design and the original page** (11 of 74 pages):

| Pages | Difference |
|---|---|
| Promotions, reviews, questions, content pages, blog, messages | The filters stand above the card of the list and the page numbers below it. On the original page both are inside the card |
| My leave | 8 px more space above the page numbers |
| Social posts | 8 px less space, only while there are no posts |
| Customers, catalog, expenses | None that can be seen (a text size without text) |

**What cannot be changed on these pages yet:**

- Windows and forms opened from a list, such as *New supplier*. They are a step of their own, U5b ([U5](08-u5-record-pages.md), section 9).
- Items inside a card, on pages that show cards and not a table (for example media). The media library and the answers of a form are one part each.
- Headings with live data in them, such as "Leave balance 2026".
- The two-line rows of products and web orders on a phone keep their form. The order of the columns applies inside it.

**What to know as a designer:**

- Some items show only at times: *Clear filters*, a column that needs a permission, the stock locations before a store is chosen. They are not on the canvas then. The list in the side panel always has them.
- A new design starts as one column of parts. To put parts side by side, add an *Inner row* or give the section more columns, and drag the parts in.
- A design is the same for everyone in the organization, and leaving something out is for looks only. The limits of [U1, section 6](04-u1-customers-pilot.md) still apply.

**Not in this step, as planned:** gift cards, layaways, supplier payments, users and roles are protected and follow in U8. The error log of the platform administrator cannot have a design ([U2, section 2](05-u2-all-pages.md)).

## 7. Update on a server

No migration, no new permission, no new setting. The usual cache steps and the frontend build.

**Rolling back:** the frontend before U4 cannot draw a design that is made of parts. It shows the original page then, and the person using it sees no error. This was checked with that build: 73 of the 74 designed pages showed the original, and Customers its design. Nothing is lost; the designs show again after the next update.

## 8. Still open from the design

Section 9 of the design also names headings for the 11 property groups and a read-only view of what a part is bound to and which rules apply. The page picker is done. The other two came with [U5](08-u5-record-pages.md).

## 9. Next

U5: the pages for creating, editing and viewing one record (32), and the dashboards (2). Built, see [U5](08-u5-record-pages.md).
