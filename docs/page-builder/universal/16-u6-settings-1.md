# Step U6, fourth group: purchasing, inventory and accounting settings, account mapping

Date: 2026-12-26. Status: built and tested, waiting for acceptance. This is the first group of settings pages. Unlike the [report pages](15-u6-reports-3.md) before it, these pages have forms that save, so the main question was whether the saved data stays the same.

## 1. What works now

| Page | Address | Parts | Items | Can be left out |
|---|---|---|---|---|
| Purchasing settings | `/purchasing/settings` | title, tabs, *Approval limits*, *Branch limits* | headings and texts of the cards, the five inputs, *Save limits*, the four columns of the branches | *Inspect deliveries before adding stock*; headings and texts |
| Inventory settings | `/inventory/settings` | title, tabs, *Replenishment*, *Write-offs* | headings and texts, the seven inputs and the limit, both save buttons | *Central store*, *Forecast method*; headings and texts |
| Accounting settings | `/accounting/settings` | title, tabs, *Books*, *Period lock*, *Posting status* | headings and texts, all inputs and buttons, the four columns of the failures | month of the financial year, *Post documents dated from*, the columns *Attempts* and *Last attempt*, the date for *Re-post*; headings and texts, except the text that says through which day the books are locked |
| Account mapping | `/accounting/mapping` | title, tabs, six cards, the bar with the buttons | each purpose (*Cash in hand*, *Sales* …), the note, *Undo changes*, *Save mapping* | any purpose, the note; headings and texts |

Most inputs of the first three pages can get other words, a help text, another place, and another part of their row where they stand in a grid. An input whose own text below it says something live (the limit, the start of the year, who may change it) takes no other help text. The few that cannot be moved are in section 6.

Decisions taken in this group:

- **No card can be deleted or hidden.** Each of these settings can be changed in one place only. Cards can be moved, made wider or narrower, and styled.
- **An input the form does not accept empty cannot be left out**, as the design says: the limits, the tolerance, the numbers of days, the two trend bounds, the lock date. Two switches stay as well, because they control money: *Purchase orders need approval* and *Post journals automatically*.
- **A setting that is left out keeps its value.** The form starts from what is saved and sends all of it, as before. If the server refuses a value of an input that is left out, that input shows again with the message.
- **A purpose of the account mapping that is left out keeps its account**, and shows again when the server refuses it.
- **The shop's own expense categories cannot be moved or renamed in a design.** They are the shop's data. They stand below *Operating expenses*, as before.
- **Words with live data keep it.** The two limits name the shop's currency, so their words cannot be replaced.

## 2. What was added to the base

- **A part can have a greatest width of its own.** These cards are 48 rem wide (the mapping 56 rem) at the left of a page whose title and tabs take the full width. A new design starts with that width, and the designer can change it in the style panel (*Max width*).
- **A bar at the foot of the window stays there in a design too** (*Save mapping*).
- **The canvas ignores clicks nobody made.** A switch tells its form about a saved value with a "click" of its own when the page loads. The canvas took it for a click of the person, and the editor opened with that switch selected. Found by the browser walk; it could happen on every page with a switch.
- **Errors of three switches are shown.** If the server refused one of the switches of these pages, nothing said why. The message now stands at the switch. This is the only change without a design, and it shows only when there is such an error.

## 3. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass unchanged | Yes: 14 states of the four pages (also with errors, read only, and when loading fails) at 5 window sizes, measured before and after. All 70 have the same HTML and the same places. No old test was changed |
| 2. Add, move, edit, hide, delete in the canvas; survives save, reload, publish | Checked: inputs renamed, given a help text and a width, moved and left out; a column left out; cards moved; what is needed refuses to go. Each published and read again on the page. Adding other elements to a page is the same as on every page and was not walked again here |
| 3. Permissions | Those of the page. Checked: write-offs without the right to approve them, and the mapping for someone who may only look |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | All four pages |
| 5. A failing design shows the original | All four pages; also `?original=1` |
| 6. Forms: same data, errors at the right field | Yes. Each page saves the same work without a design, with the starting design and with a changed design; what the server gets is compared each time. Server errors show at their input, also at one that is left out |

With the starting design live, all pages stand exactly as without one at six window sizes (390 to 1920 px), with two exceptions: see section 6.

## 4. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 lines as before the step |
| Unit tests, whole frontend, no design | 5,296 tests: 5,292 pass, 4 skipped, none fails |
| Unit tests of the touched features and the page designs (52 files), every page drawn by its starting design | 560 pass, 1 fail: the test of the chart of accounts already named in the report of the second group |
| The same with the starting design in reversed order | 559 pass, 2 fail: the one above, and a test of the batch trace page that asserts the order of its table, which this mode turns around. This step did not touch that page |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 37 tests, 2,842 assertions, pass |
| Browser walk `app-design-settings.mjs` | 18 steps, pass |
| Older walks | `app-design-customers` 24 steps, `-pages` 12, `-lists` 15, `-forms` 12, `-windows` 19, `-windows-g1` 32, `-windows-g1b` 15, `-reports` 16, `-reports-2` 16, `-reports-3` 19, `builder-smoke`, `builder-u3`: pass. `-windows` failed once by half a pixel: it measured the unseen input under a switch, which gets its exact size a frame later. The walk now leaves that input out; the page was right |
| Build | Passes. Size of the builder: editor 486.2 kB gzip (budget 385.3; over as before this step, then 485.2), canvas 446.3 kB (budget 463.6) |

## 5. What changed in the code

| File | Change |
|---|---|
| `frontend/src/features/procurement/pages/purchasing-settings-page.tsx`, `components/approval-settings-card.tsx`, `components/branch-limits-card.tsx` | Parts and items marked |
| `frontend/src/features/supply-chain/pages/inventory-settings-page.tsx`, `components/replenishment-settings-card.tsx`; `frontend/src/features/inventory/components/write-off-settings-card.tsx` | The same |
| `frontend/src/features/accounting/pages/accounting-settings-page.tsx`, `account-mapping-page.tsx` | The same |
| Four `*.design.ts` beside the pages (new) | The definitions |
| `frontend/src/features/app-designs/define-page.ts`, `manifest.ts`, `registry.ts`, `app-design.css`; `frontend/src/features/store-builder/app-parts-edit.ts`; `backend/…/Domain/Builder/AppPages.php`, `app-pages.json` | Width of a part, the bar at the foot, the four pages |
| `frontend/src/storefront/builder/canvas/canvas-app.tsx` | Clicks nobody made |
| `app-parts-edit.test.ts`, `canvas.test.tsx`, `AppPageDesignsU5Test.php` | New tests; nothing taken away |
| `.claude/skills/run-pos/scenarios/app-design-settings.mjs` (new), `app-design-mock.mjs`, `app-design-windows.mjs` | The walk; its fake server knows the width and several branches; the correction named in section 4 |

No database change, no new permission, no new endpoint, no new dependency. The server's rules for these settings are unchanged.

## 6. Limits

- **Account mapping, read only, starting design:** 8 px more empty space at the very end of the page.
- **Account mapping, when loading fails, starting design:** the message stands 16 px higher.
- **On *Books*, the switch and the save button cannot be moved**, only the two inputs above them. The same holds for the save buttons of the other cards for the lock date, and for the date and button of *Re-post*.
- **The message at a list (a select box) is not read out together with the list by a screen reader.** This was so before this step and is so on every form with such a list; the message itself is visible.
- Saving was checked in the browser against a fake server that answers like the real one. The rules of the real server were read and are unchanged.

## 7. Not in this group yet

U6 has 29 pages at "title and text only"; 13 are done. Next groups:

| Group | Pages |
|---|---|
| Settings made of cards, second half | HR, loyalty, tracking, product feeds, text messages: done, see [the next report](17-u6-settings-2.md) |
| Settings of the store | store settings, theme, menus, homepage, shipping, assistant |
| Settings with protected content | organization, profile, webhooks, tills, payment methods: names, help and styles only, as the inventory says |

## 8. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
