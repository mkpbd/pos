# Step U6, second group: supplier performance, stock valuation, account ledger

Date: 2026-12-26. Status: built and tested, waiting for acceptance. This group follows the [report pages of HR](13-u6-reports-hr.md) in the same way: the pages are marked where they draw their parts, with no new base.

## 1. What works now

| Page | Address | Parts | Columns | Cannot be left out |
|---|---|---|---|---|
| Supplier performance | `/purchasing/supplier-performance` | title with *Export*, tabs, filters (from, to, branch), list, paging | 12 | the column *Supplier* |
| Stock valuation | `/inventory/valuation` | title with its buttons, tabs, filter (value on a date), list | 3 | the column *Store* |
| Account ledger | `/accounting/ledger` | title with *Transfer money* and *Export*, tabs, filters (account, from, to, branch), list | 7 | the filters as a block, in it the choice of the account, the column *Date* |

On each page a design can move the parts, hide the filters or the tabs, give filters and columns other words, set column widths, leave columns out and change their order.

- **Sorting on supplier performance goes on.** The words of a heading that sorts are its button, so a design can place, size or leave out such a column but not rename it. The column *Supplier*, which does not sort, can be renamed.
- **The row of totals of the valuation follows the columns.**
- **The opening and the closing line of the ledger follow the columns.** Their words stand under the columns before the figures; the figures stay under *Debit*, *Credit* and *Balance*. The column *Reconciled* is there only for a money account, as before.
- **On the canvas the ledger shows its first account**, so the table can be designed. On the page itself nothing is chosen until the person chooses, as before.
- **The period and branch of a supplier's own performance** (page of one supplier, part *Performance*) are the same filters. They are items of that part now too: from, to, branch.
- **Exports are the report's data, not its look.** They are made by the server and a design does not reach them.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass unchanged | Yes. No test was changed. With the starting design live, every title, label, input, button and cell stands where it stood (compared to the half pixel) |
| 2. Add, move, edit, hide, delete in the canvas; survives save, reload, publish | Checked on each page: a filter renamed and a column left out (supplier performance, valuation), a column left out (ledger); on the page of one supplier a filter renamed and one left out. Each published and read again on the page |
| 3. Search, filters, paging, export, permissions | Sorting, filters, paging and the export button work with a design live. A period filter that a design leaves out keeps its value: both days are still sent (checked on the supplier's page). Permissions are those of the page, as for every page design |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Desktop, tablet (820) and phone (390) for all three; dark and Bangla for the valuation |
| 5. A failing design shows the original | Yes, and `?original=1` too (valuation) |
| 6. Forms | The pages have none. *Transfer money* opens its own window, which this step did not touch |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 lines as before the step |
| Unit tests, whole frontend, no design | 5,288 tests: 5,284 pass, 4 skipped, 0 fail |
| Unit tests of the touched features and the page designs (46 files) | 487 pass |
| The same with every page drawn by its starting design | 486 pass, 1 fail: a test of the chart of accounts that looks for the tabs before the design has arrived. It fails the same way without this step's ledger line (checked) |
| The same with the starting design in reversed order | 485 pass, 2 fail: the one above, and a test of the batch trace page that asserts the order of the cells in a row, which this mode turns around. This step touched neither page |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 36 tests, 2,811 checks, pass |
| Browser walk `app-design-reports-2.mjs` | 16 steps, pass. Console: only the two answers of the broken design that the walk asks for |
| Older walks | All ten pass: `builder-smoke` 36, `app-design-customers` 24, `app-design-pages` 12, `builder-u3` 9, `app-design-lists` 15, `app-design-forms` 12, `app-design-windows` 19, `app-design-windows-g1` 32, `app-design-windows-g1b` 15, `app-design-reports` 16 steps |
| Build | Passes. Size of the builder: editor 484.7 kB gzip (budget 385.3, over as before this step), canvas 446.3 kB (budget 463.6) |

## 4. What changed in the code

| File | Change |
|---|---|
| `frontend/src/features/supplier-performance/pages/supplier-performance-page.tsx` | Parts and columns marked. The heading that sorts is the table's own heading with a button inside (it was a component of its own), so a design can place it |
| `frontend/src/features/supplier-performance/components/performance-filters.tsx` | Its three filters are items |
| `frontend/src/features/inventory/pages/stock-page.tsx` (valuation) | Filter, list and its row of totals marked |
| `frontend/src/features/accounting/pages/ledger-page.tsx` | Buttons, filters and columns marked; the opening and closing lines say which columns their words stand under; the first account on the canvas |
| `supplier-performance-page.design.ts`, `ledger-page.design.ts` (new), `stock-page.design.ts`, `supplier-page.design.ts` | The three definitions, and three items for the part *Performance* of a supplier's page |
| `frontend/src/features/app-designs/registry.ts` | Three lines |
| `backend/…/Domain/Builder/app-pages.json` | Made again from the registry |
| `.claude/skills/run-pos/scenarios/app-design-reports-2.mjs` (new) | The walk |

No database change, no new permission, no new endpoint, no new dependency.

## 5. Limits

- A column that sorts keeps its own words (see above).
- On a phone the ledger's opening and closing figures stand one column to the right of their headings. This is so without a design too and was so before this step: the column *Details* is not shown on a phone, and the two lines still count it. It is reported to the owner as its own fix.
- The window *Transfer money* has no design of its own yet.

## 6. Not in this group yet

U6 has 29 pages at "title and text only"; six are done. Next groups:

| Group | Pages |
|---|---|
| Other reports | the reports overview, one report, financial statements: done, [third group](15-u6-reports-3.md) |
| Settings made of cards with their own forms | purchasing, inventory, accounting (settings and mapping), HR, loyalty, tracking, product feeds, text messages |
| Settings of the store | store settings, theme, menus, homepage, shipping, assistant |
| Settings with protected content | organization, profile, webhooks, tills, payment methods: names, help and styles only, as the inventory says |

## 7. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
