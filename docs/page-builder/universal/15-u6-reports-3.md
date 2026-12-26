# Step U6, third group: reports overview, one report, financial statements

Date: 2026-12-26. Status: built and tested, waiting for acceptance. This group follows the [second group](14-u6-reports-2.md) in the same way: the pages are marked where they draw their parts, with no new base. With it, all nine pages of the inventory's type *Reports* are done.

## 1. What works now

| Page | Address | Parts | Items | Cannot be left out |
|---|---|---|---|---|
| Reports overview | `/reports` | title, search, groups | the search box; the groups Sales, Inventory, Purchasing, Finance, Customers | the part with the groups |
| One report | `/reports/:reportKey` | way back, title with *Export*, filters, note, balance check, stock aging, chart, figures, paging | the way back, *Export*, the two notes, rows per page | filters, balance check, figures, paging |
| Financial statements | `/accounting/statements` | title with *Export* and *Print*, tabs, list of statements, filters, view, the statement | the six statements, nine filters, level of detail, *Hide zero accounts* | filters, the statement; in the list *Statement of financial position*; the dates of a comparison the person chooses |

Decisions taken in this group:

- **Overview: the groups are items, the reports in them are not.** Which reports a person sees comes from the server and their permissions. A group can be renamed, moved and left out. A search still finds a report in a group that is left out.
- **One report: one design for every report.** The filters and columns of a report come from the server and differ by report, so they are not items. A design moves, styles or leaves out whole blocks. A design for one certain report is not possible; it would need a new base.
- **One report: the filters stay**, because some reports do not run without a choice (a store, a month). **The balance check stays**, because it is the warning that the books do not balance.
- **Statements: the names in the list cannot be changed**, only their order and which ones show. The name is also the title on the sheet and in the download.
- **Statements: the sheet is one part.** It is a printed document with a fixed form; a design can place it, not change what is in it.
- **Exports are the report's data, not its look**, as in the groups before.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass unchanged | Yes for the look: 13 states of the three pages at 5 window sizes, measured before and after, all 65 the same to the half pixel. All frontend tests pass unchanged. One server test was changed: it used the page of one report as its example of a page in one piece, and that page now has parts |
| 2. Add, move, edit, hide, delete in the canvas; survives save, reload, publish | Checked: a group renamed, one moved, one left out, the search box renamed; the way back and *Rows per page* renamed, the chart taken off; a statement left out, a filter and *Print* renamed. Each published and read again on the page |
| 3. Search, filters, paging, export, permissions | Search, sorting, rows per page, the view of a statement and the choice of another one work with a design live. The export asks the server for the same as before. Permissions are those of the page |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Desktop, tablet (820) and phone (390) for all three; dark and Bangla for the overview |
| 5. A failing design shows the original | Yes (overview); `?original=1` on all three |
| 6. Forms | The pages have none |

With the starting design live, the overview is the same as without a design at every size, and so is one report from tablet size up. On the overview and the statements there are 8 px more empty space at the very end of the page. Section 5 has the other differences.

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 lines as before the step |
| Unit tests, whole frontend, no design | 5,291 tests: 5,287 pass, 4 skipped, 0 fail |
| Unit tests of the touched features and the page designs (41 files) | 453 pass |
| The same with every page drawn by its starting design | 452 pass, 1 fail: the test of the chart of accounts already named in the report of the second group |
| The same with the starting design in reversed order | 451 pass, 2 fail: the one above, and a test of *AI insights* that asserts the order of its segments, which this mode turns around. This step did not touch that page |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 36 tests, 2,822 checks, pass |
| Browser walk `app-design-reports-3.mjs` | 19 steps, pass. Console: only the two answers of the broken design that the walk asks for |
| Older walks | All eleven pass: `builder-smoke` 36, `app-design-customers` 24, `app-design-pages` 12, `builder-u3` 9, `app-design-lists` 15, `app-design-forms` 12, `app-design-windows` 19, `app-design-windows-g1` 32, `app-design-windows-g1b` 15, `app-design-reports` 16, `app-design-reports-2` 16 steps |
| Build | Passes. Size of the builder: editor 485.2 kB gzip (budget 385.3; over as before this step, then 484.7), canvas 446.3 kB (budget 463.6) |

## 4. What changed in the code

| File | Change |
|---|---|
| `frontend/src/features/reports/pages/reports-page.tsx`, `report-page.tsx`, `frontend/src/features/accounting/pages/financial-reports-page.tsx` | Parts and items marked. On one report the page numbers keep their side when *Rows per page* is left out |
| `reports-page.design.ts`, `report-page.design.ts`, `financial-reports-page.design.ts` (new) | The three definitions; the statements page has a row of two columns |
| `frontend/src/features/app-designs/registry.ts`, `i18n/en` and `i18n/bn` `app-designs.ts` | Three pages, one layout, seven names |
| `frontend/src/test/page-marks.ts` (test helper) | Follows a function that is called where it stands |
| `backend/…/Domain/Builder/app-pages.json` | Made again from the registry |
| `backend/…/Tests/Feature/AppPageDesignsU2Test.php` | See point 1 above |
| `frontend/src/features/accounting/pages/ledger-page.design.ts` | Correction to the second group: its filters are now a part that cannot be deleted. Before, a design could delete the whole block and with it the choice of the account |
| `.claude/skills/run-pos/scenarios/app-design-reports-3.mjs` (new) | The walk |

The tables, filters and charts of a report (`features/reports/components`) are unchanged. No database change, no new permission, no new endpoint, no new dependency.

## 5. Limits

- **Statements, starting design on a wide window.** The page gives its list of statements a fixed 224 px; a design's column is a share of the width (25 %). At 1280 px and 1024 px pieces stand at most 5 px to the side of where the page has them. At 1600 px it is up to 85 px and at 1920 px up to 165 px. On tablet and phone there is no difference. Nothing moves up or down. The designer can change the share.
- **One report, starting design on a phone.** The page has 16 px between its first blocks on a phone and 24 px on larger screens; a design has one number, 24 px. The page is 24 px longer on a phone.
- **Printing a statement gives a blank page, with or without a design.** This was so before this step. A rule for receipts in `index.css` hides everything on paper except receipts, and the statement is not one. Measured in the browser: the printed file is empty. With that rule out of the way, the sheet prints the same with and without a design. It is reported to the owner as its own fix.

## 6. Not in this group yet

U6 has 29 pages at "title and text only"; nine are done. Next groups:

| Group | Pages |
|---|---|
| Settings made of cards with their own forms | purchasing, inventory, accounting (settings and mapping): done since, see [the fourth group](16-u6-settings-1.md); HR, loyalty, tracking, product feeds, text messages |
| Settings of the store | store settings, theme, menus, homepage, shipping, assistant |
| Settings with protected content | organization, profile, webhooks, tills, payment methods: names, help and styles only, as the inventory says |

## 7. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
