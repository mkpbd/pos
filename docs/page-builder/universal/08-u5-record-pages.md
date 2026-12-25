# Step U5: pages for creating, editing and viewing one record, and the dashboards

Date: 2026-12-25. Status: built and tested, waiting for acceptance. Based on the [technical design](03-technical-design.md), section 13, and the [list pages](07-u4-list-pages.md).

## 1. What works now

**33 more pages** of the admin can be designed part by part, 107 in all.

| Group | Pages | |
|---|---|---:|
| Purchasing and suppliers | New order, order, new requisition, requisition, new RFQ, RFQ, goods receipt, purchase return, supplier | 9 |
| Products and imports | New product, product, online store page of a product, new import, import | 5 |
| Sales | Sale, sales return, new promotion, promotion, COD remittance | 5 |
| Content | New blog post, blog post, new content page, content page | 4 |
| Stock | Batch, adjustment, transfer request, assembly | 4 |
| Marketing | Campaign results, newsletter campaign | 2 |
| Accounting and staff | Journal entry, employee | 2 |
| Dashboards | Dashboard, AI insights | 2 |

| On these pages | What can be done |
|---|---|
| **Parts of a form or record** (details, prices, lines, publishing and so on) | Move, put side by side, own style for each device. Parts the page can do without can be taken off and put back |
| **Inputs** | Own name and own help text in English and Bangla, move, leave out, take the whole row, half, a third or two thirds of it |
| **Facts of a record** (supplier, date, total and so on) | Own name, move, leave out, width in the row |
| **Headings of cards** and the text below them | Own words, leave out |
| **Columns, buttons, tabs** | As on the list pages |

Together these are 238 parts with 1,194 items: 301 inputs and facts with a width in the row, 132 of them with a help text, and 215 columns.

A new design starts with the columns the page has. On 16 of the pages parts stand side by side from the start, and below each other on a phone.

**What a page needs stays.** 141 parts and 318 items cannot be hidden or deleted: inputs the server asks for, buttons that approve, receive, pay or post, the state of a record, warnings about money and stock, the lines. The editor says why, and the server refuses to publish without them.

**A form sends the same data as before.** An input that is left out keeps its value. If the server finds a mistake in it, the input shows again with its message, also on a device its part is hidden on.

**The page keeps the design it was opened with.** If a design is published or taken off meanwhile, or the language is changed, typed text stays. Up to now a change of the language could open the original page and lose it.

### The 11 groups of the brief

This closes section 9 of the design. The three tabs stay, and the groups are headings inside them:

| Group in the brief | Where |
|---|---|
| Content | *Content* tab: words, help text, order, what is left out |
| Data Binding, Validation | *Content* tab, **Data and rules** (new, to read only): the page and address the data comes from, whether the page can do without the part, the items it needs |
| Layout | *Content* tab: width of an input or column. *Style* tab: Size, and Layout on sections, columns and rows |
| Style | *Style* tab: Background, Colour, Effects (how see-through a part is) |
| Typography | *Style* tab: Text |
| Spacing | *Style* tab: Spacing |
| Border and Shadow | *Style* tab: Border & corners. The shadow stands under Effects, for buttons and pictures under Shadow |
| Behavior | *Style* tab: While pressed, Can't be used. What a button does is the page's and cannot be changed |
| Responsive | The device buttons above the canvas; *Advanced* tab: Show on |
| Advanced | *Advanced* tab |

## 2. The points of "done"

| Point | Result | How it was checked |
|---|---|---|
| 1. Same page without a design | Yes | Old tests pass unchanged. The HTML of all 33 pages, in 119 states and 58 further tabs, was compared with the build before U5 at two sizes: the same, except one more wrapper on the product pages and one space on the content pages |
| 2. Add, move, edit, hide, delete; survive save, reload, publish | Yes | On all 33 pages with a design that turns every order round, and with the smallest design a page allows (97 parts taken off, 543 items left out). Both went through the server's own save and publish and were then opened. Editing by hand on the canvas is what the walk `app-design-forms` and the editor's tests do |
| 3. Search, filters, paging, export, permissions | Yes | 1,089 buttons and links pressed on the original and on the designed page: the same address, window and request each time. As cashier and as floor manager the designed pages show what the originals show |
| 4. Computer, tablet, phone; light and dark; English and Bangla | Yes | Compared at three sizes, one of them dark and in Bangla |
| 5. A failing design shows the original | Yes | Tests, and a server error in the browser |
| 6. Forms: errors at the right input, same data sent | Yes | The same typing on original and designed page: 618 inputs, 38 submit buttons, 301 error messages. The same data was sent and each message stood at the same input, also with every order turned round |

## 3. How it was checked

**In a real browser, on a real backend with demo data** (a test database of its own):

| Check | Result |
|---|---|
| Page without a design against the build before U5, at 1440 and 390 px | 119 views and 58 further tabs: the same HTML, except the product pages (one more wrapper around the bar) and the content pages (one space) |
| Starting design against the original page: place, size, colour and text of 7,623 items at 1440 px, 7,352 at 390 px, 7,590 at 820 px (dark, Bangla) | Of 118 views, 100, 103 and 104 are identical to the pixel. The others are explained in section 6 |
| The same typing into every form, on original and designed page | 119 views, 618 inputs, 38 submit buttons, 301 error messages, 18 requests: the same data and the same messages at the same inputs |
| The same with a design that turns every order round | The same data and messages |
| The smallest design a page allows: 97 parts taken off, 543 items left out | Every form still saves. An input that is left out comes back with its message when the server refuses it |
| Every button and link pressed, on original and designed page | 1,089 pressed, 235 windows, 141 requests: all the same |
| What a starting design leaves of a page: state badges, warnings, messages, headings, names for screen readers | 119 views, nothing missing, nothing left below the design |
| The same with the smallest design | Only what the page can do without is gone. No control without a name, no table without headings, nothing left below the design, no page wider than the window |
| Signed in as floor manager and as cashier | 118 and 119 views: designed pages show what the original shows. Closed pages stay closed |
| Every page on the editor's canvas, each item clicked | 33 editors, 238 parts, 882 clicks: each picked its item. Only the editor's own requests were sent |
| Single points: a part hidden on a phone comes back with an error in it and stays while it is corrected; the section menu of the product page leads only to what shows; the bar of the product page stays in sight; a card alone in its column is as high as its row and keeps a height of its own; a switched-off button, text box or switch can be picked on the canvas | All right, at 1440 and 390 px |
| A design of U5 on the build before U5 (rolling back) | 54 views show the original page, nothing missing |

**Automatic tests:**

| Suite | Result |
|---|---|
| Backend, Storefront and Authentication, on PostgreSQL | 1,087 passed |
| Frontend, all | 5,204 passed, 4 skipped (as before). One test of the store builder's right-click menu failed in the full run and passes alone; it does not touch this step |
| The tests of the 33 pages once more on their starting design, and with every order turned round (972 tests each) | 970 and 965 pass. The 2 and 7 that fail are right to fail: they test the order itself, look for a `<form>` around a button, or do not wait for the page |
| Type check, code style, build | No errors |
| Browser walk `app-design-forms` (new) | 12 steps, all pass |
| Browser walks from before | `builder-smoke` 36 steps, `app-design-customers` 24, `app-design-pages` 12, `builder-u3` 9, `app-design-lists` 15, all pass |

The test that reads the pages' sources now covers these 33 pages too. A second one sends the 17 forms empty to the server and checks that every input the server then asks for is one a design cannot leave out.

The fixes of the last round were read once more by a second reader. A larger review by several readers was cut short when the computer restarted and was not repeated.

## 4. How it is put together

Pages mark their parts and items where they draw them, as since U4. New for forms and records:

| Piece | Where (`frontend/src/`) |
|---|---|
| An input as an item: own words, help text, place, width | `name` on `FormField` (`components/common/form-field.tsx`) |
| A form, a fieldset, a tab or columns whose parts stand apart on the page | `PageForm`, `PageFieldset`, `PagePanel`, `PageLayout` in `components/common/page-part.tsx` |
| A row of inputs or facts that a design can put in another order | `PageFields` in the same file |
| Heading of a card and the text below it | `components/common/card-head.tsx` |
| Short forms for a page's list: `fields`, `values`, `card`, `row`, `needed`, `wordless`, `inPlace` | `features/app-designs/parts.ts` |
| Columns side by side at the start | `layout` in `<page file>.design.ts` |
| Width of an input in its row | `features/app-designs/field-grid.ts` |
| *Data and rules* | `features/store-builder/inspector/app-part-form.tsx` |
| The list on the server (generated) | `backend/app/Modules/Storefront/Domain/Builder/app-pages.json` |

How it works: the page runs once, as always, with its own state, checks and requests. Its parts are only shown at other places. They all belong to the same form, so *Save* sends everything, wherever a part stands.

### What to mark as needed

The rule all 33 pages follow:

1. An input the server or the form's own check asks for, if it can be empty or wrong. One that always has a valid value (a switch, a choice with a preset) may be left out: it sends that value.
2. What approves, rejects, receives, refunds, pays, cancels, posts, stops, starts or records something, and is found nowhere else.
3. The state of a record, warnings about money or stock, and the days that figures are for.
4. The main list or the lines, at least one column of every table, and what a tab shows while its button stays.

An item that owners could leave out in a released version stays that way. A saved design may have done so, and the server refuses to save a design that hides something needed.

Everything else is the owner's choice. `AppPageDesignsU5Test` sends the 17 forms empty to the server and compares the answers with these marks.

### Testing a page with a design

`DESIGNED=1 npx vitest run <tests of the page>` runs the page's own tests on its starting design, `DESIGNED=reversed` with every order turned round. No test has to be written for it.

## 5. Size

Files loaded, gzip:

| | Before U5 | U5 alone | Now |
|---|---:|---:|---:|
| Admin, any page | 586.8 KB | 589.9 KB | 591.4 KB |
| Customers, on top | 41.7 KB | 41.7 KB | 41.7 KB |
| Page with a design, on top | 46.1 KB | 46.2 KB | 46.7 KB |
| Page builder, on top | 461.2 KB | 476.1 KB | 481.4 KB |
| Store page | 491.8 KB | 492.6 KB | 497.4 KB |

"U5 alone" was measured before the last fixes and before the store's listing and cart steps (LP1, CP2, PP1) came into the same branch. "Now" holds all of them.

The project's own check `npm run check:builder-bundle` says the editor is over its budget: 481.4 KB against 385.3 KB. It was over before this work began (436.4 KB before U1). The budget needs a decision: raise it on purpose, or load the parts of admin pages only when an admin page is edited.

## 6. Good to know, and limits

**One change without a design.** After a failed save, the product editor now scrolls to the first input that is wrong. Before, it always stopped at the name.

**Small differences between the starting design and the original page:**

| Pages | Difference |
|---|---|
| Content pages, blog, promotions | The narrow column at the side has a width in per cent, not a fixed one: 8 to 24 px more or less |
| New RFQ (draft) | Wider: 72 rem in place of 64 |
| Pages with two cards below each other in one column | 8 px more between them. RFQ also on tablet and phone |
| New requisition and requisition on tablet and phone | The original card is wider than the window. In the design it fits |
| Pages with two cards side by side, when only one of them shows | It takes the whole row |
| Product pages | The bar with *Save* has one more wrapper around it; it looks and works the same |
| Promotions | The name of the group of inputs for screen readers ("Promotion details") is not read out: the inputs stand in their own parts |

**What cannot be changed yet:**

- Windows and forms opened from a page, such as *New supplier* or *Add product*. The U4 report said they come with U5. They are a step of their own now, **U5b** (section 9).
- The columns of the editors for lines (products of an order, of a requisition and so on). Each editor is one item.
- Headings with live data in them, such as the number of an order.
- Column names in CSV files and on printed papers stay the page's own.

**What to know as a designer:**

- A page of one record needs a record on the canvas. Items that show only in another state (for example *Approve*) are not on the canvas then. The list in the side panel always has them. Steps 2 and 3 of *New import* never show there.
- **A part that a later update adds** to a page does not appear in a design made before. It waits in the Add panel under *Parts of this page*, and the original page has it. New items inside a part do appear, at their normal place. The design's promise "new features are never hidden by an old design" holds for items only.
- Blog posts: when the category of a post was deleted and the design leaves *Category* out, the input does not come back by itself. Open the original page (`?original=1`) to choose another.
- On the canvas *AI insights* loads the figures of all its tabs at once.
- A part the page needs stays as an empty card when every item in it is left out (the details of a sale or a return, the status of an import). It shows on the canvas, so it can be filled again.
- The table by day on *Campaign results* is closed on the canvas, as on the page. Its columns can be chosen in the side panel.
- A part that is hidden on a phone and shows again because of a mistake in it is not in the product page's section menu. The page scrolls to the mistake by itself.
- The limits of [U1, section 6](04-u1-customers-pilot.md) still apply.

## 7. Update on a server

No migration, no new permission, no new setting. Backend and frontend together, then the usual cache steps and the frontend build.

**Rolling back:** the frontend before U5 cannot draw a design of these 33 pages that is made of parts. It shows the original page then. Nothing is lost; the designs show again after the next update.

## 8. Found on the way

These faults are older than this step and were not changed. All were tried in a browser on the original pages. Each can be a small task of its own:

| Where | What happens |
|---|---|
| Promotion that has been used: *Delete*, then *Deactivate* | It is switched off on the server, but the form still shows it as active. The next *Save* switches the offer on again for shoppers |
| New product with a specification typed in | Its store page is hidden. Without a specification every new product gets a page that shows (WEB1) |
| Product page: a picture is added, or a price in the list of variants is saved | Unsaved text in *Online store* is lost without a word |
| Blog post, content page, promotion, newsletter campaign, online store page of a product, draft requisition, draft RFQ | If the page loads its data again and that fails (for example after a break in the network), an error stands in place of the form and typed text is lost. Product and purchase order keep it |
| Content page editor | The lists for status and layout have no name for screen readers |
| Lists such as *Tax* with an error | They are not marked as wrong for screen readers; the message is there |
| Draft purchase order on a phone | The page is 53 to 66 px wider than the window: *Cancel draft* in the row of buttons does not go to the next line |

## 9. Next

- **U5b:** windows and forms opened from a page. About 100 files hold such a window, so the step should be cut into groups by module, as the list pages were. The way it works and the pilot (Customers) are built, see [U5b](09-u5b-windows.md).
- **U6:** settings, reports and other pages (26).
