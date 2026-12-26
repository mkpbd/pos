# Step U6, first group: the three report pages of HR

Date: 2026-12-26. Status: built and tested, waiting for acceptance. U6 brings the settings and report pages from "title and text only" to pages with parts and items, as [U4](07-u4-list-pages.md) did for lists and [U5](08-u5-record-pages.md) for record pages. It needs no new base: the pages are marked where they draw their parts.

## 1. What works now

| Page | Address | Parts | Columns | Cannot be left out |
|---|---|---|---|---|
| Attendance: month summary | `/hr/attendance/summary` | title with the *Download CSV* button, tabs, filters (branch, month), list | 14 | the column *Employee* |
| Late and absence | `/hr/attendance/late` | title, tabs, filters (branch, month), list | 8 | the column *Employee* |
| Sales commission | `/hr/commission` | title, tabs, filters (branch, month), list | 7 | the column *Employee* |

On each page a design can move the parts, hide the filters or the tabs, give the filters and columns other words, set column widths, leave columns out and change their order.

- **The row of totals of the commission page follows the columns.** A column left out leaves the row of totals too, and every total stays under its own column.
- **The days of one employee** on the late and absence page open inside the table as before. They are not columns of the list and have no items of their own.
- **The download is the report's data, not its look.** *Download CSV* gives every column under its own name, also when the design hides or renames columns. This is the rule of U4 for exports.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass unchanged | Yes. No test was changed. With the starting design live, every title, label, input, button and cell stands where it stood (compared to the half pixel) |
| 2. Add, move, edit, hide, delete in the canvas; survives save, reload, publish | Checked: a column renamed and one left out on the summary, one left out on commission; published and read again on the page |
| 3. Search, filters, paging, export, permissions | Filters and the download work with a design live. The pages have no search and no paging. Permissions are those of the page, as for every page design |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Desktop, tablet (820) and phone (390) for all three; dark and Bangla for the summary |
| 5. A failing design shows the original | Yes, and `?original=1` too (summary) |
| 6. Forms | The pages have none |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 lines as before the step |
| Unit tests, whole frontend, no design | 5,285 tests: 5,281 pass, 4 skipped, 0 fail (the run also held the change to the store's hero slider of the same day) |
| Unit tests of HR and the page designs with every page drawn by its starting design | 326 pass |
| The same with the starting design in reversed order | 322 pass, 4 fail. All four assert the order of the cells in a row, which this mode turns around: two on the pages of this step, two on *My payslips*, which this step did not touch |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 36 tests, 2,805 checks, pass |
| Browser walk `app-design-reports.mjs` | 16 steps, pass. Console: only the two answers of the broken design that the walk asks for |
| Older walks | All nine pass: `builder-smoke` 36, `app-design-customers` 24, `app-design-pages` 12, `builder-u3` 9, `app-design-lists` 15, `app-design-forms` 12, `app-design-windows` 19, `app-design-windows-g1` 32, `app-design-windows-g1b` 15 steps |
| Build | Passes. Size of the builder: editor 484.5 kB gzip (budget 385.3, over as before this step), canvas 446.3 kB (budget 463.6) |

## 4. What changed in the code

| File | Change |
|---|---|
| `frontend/src/features/hr/pages/attendance-summary-page.tsx`, `late-absence-page.tsx`, `commission-page.tsx` | Parts, filter items and columns are marked. Nothing else changed |
| `frontend/src/features/hr/pages/report-pages.design.ts` (new) | The three definitions |
| `frontend/src/features/app-designs/registry.ts` | Three lines |
| `backend/…/Domain/Builder/app-pages.json` | Made again from the registry |
| `.claude/skills/run-pos/scenarios/app-design-reports.mjs` (new) | The walk |

No database change, no new permission, no new endpoint, no new dependency.

## 5. Not in this group yet

U6 has 29 pages at "title and text only" in the inventory's types *Settings* (20) and *Reports* (9); three are done here. Next groups, smallest risk first:

| Group | Pages |
|---|---|
| Other reports | ledger, stock valuation and supplier performance are done: [second group](14-u6-reports-2.md). The reports overview, one report and the financial statements: [third group](15-u6-reports-3.md) |
| Settings made of cards with their own forms | purchasing, inventory, accounting (settings and mapping), HR, loyalty, tracking, product feeds, text messages |
| Settings of the store | store settings, theme, menus, homepage, shipping, assistant |
| Settings with protected content | organization, profile, webhooks, tills, payment methods: names, help and styles only, as the inventory says |

## 6. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
