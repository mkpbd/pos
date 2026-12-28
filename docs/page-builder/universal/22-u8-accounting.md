# Step U8, first module: accounting

Date: 2026-12-28. Status: built and tested. The step before is [U7](21-u7-admin-styles.md).

U8 opens the pages that work with money and stock to the page builder, one module at a time. Accounting is first: three pages and three windows that post to the ledger. As on the [protected settings of U6](20-u6-settings-5.md), a design gives their pieces **other words, a help text, another place and another look. Nothing on them can be left out.**

## 1. What works now

| Page or window | Address | Parts |
|---|---|---|
| New journal | `/accounting/journals/new` | title, tabs, note, details, journal lines, balance, buttons |
| Opening balances | `/accounting/opening-balances` | title, tabs, the balances in force, details, balances, balancing preview, buttons |
| One bank reconciliation | `/accounting/reconciliations/…` | title with *Delete draft*, *Save*, *Finish* and *Undo*, tabs, back, state, figures, bank statement, buttons for ticking, lines |
| Window: account, new and edit | from the chart of accounts | title, form, buttons |
| Window: transfer money | from the chart of accounts and from a ledger | title, form, buttons |
| Window: reverse a journal | from one journal | title, form, buttons |

Inputs, buttons, columns and figures can get other words and another order; inputs can get a help text.

Decisions taken in this step:

- **The transfer window has one design**, wherever it is opened from.
- **What is live has no words to change:** whether the journal balances, where the difference of the opening balances goes, why a reconciliation cannot be finished yet, which journal is reversed.
- **A design changes no rule.** An unbalanced journal cannot be posted and a reconciliation with a difference cannot be finished, whatever the buttons are called.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass | Yes: the three pages measured before and after at 5 window sizes, 100 comparisons, content and positions the same. The windows for an account and a transfer are the same too; the one for a reversal has one more element around its form, with the same size and place |
| 2. Move, edit, hide, delete in the canvas; survives save, reload, publish | Items renamed on every page and window, and moved on *New journal* and the reconciliation; published and read again. Hide and delete are refused, as intended here |
| 3. Permissions | Those of the page, checked by the server as before. Who may only look sees no buttons and no boxes to tick, also with a design |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | All six. The dark look of the windows was looked at without a design only |
| 5. A failing design shows the original | All six; also `?original=1` |
| 6. Forms: same data, errors at the right field | Yes. What the server gets is compared without a design, with the starting design and with a changed design |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 warnings as before the step |
| Unit tests, whole frontend, no design | 5,433 tests: 5,429 pass, 4 skipped, none failed |
| Unit tests of accounting, every page drawn by its starting design | 59 of 60 pass. One looks for the tabs in the moment before the design has loaded |
| The same with the starting design in reversed order | 58 of 60 pass: the same one, and one that takes the first two lists of the transfer window by their position, which this mode turns around |
| New tests `protected-accounting-design.test.tsx` | 17 pass. Each design in them also tries to hide every item |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 49 tests, 3,214 assertions, pass. Seven are new (`AppPageDesignsU8AccountingTest`): one per page and window on what the server refuses, one on designs made before this step |
| New browser walk `app-design-accounting.mjs` | 22 steps, pass |
| Older walks of the page builder | Settings 1 to 5, pages, lists, forms, windows (three), customers, reports 3, `builder-smoke` and `builder-u3`: pass |
| Build | Passes. Size of the builder: editor 495.6 kB gzip (budget 385.3; over as before this step, then 494.4), canvas 446.9 kB (budget 463.6) |

**Found and corrected on the way:**

- On the editor's canvas the windows for an account and for a transfer stood open but empty: their form was only made after a button was pressed.
- When the server refused the date of a reversal, a passing message said so, but not the date field. It now says so there as well. This is the only change to the pages without a design.

## 4. What changed in the code

| File | Change |
|---|---|
| `features/accounting/pages/{journal-pages,opening-balances-page,reconcile-pages,transfer-dialog,accounts-page}.tsx` | Parts, items and windows marked |
| `journal-pages.design.ts`, `reconcile-pages.design.ts`, `opening-balances-page.design.ts` (new), `accounting-windows.design.ts` (new) | The definitions |
| `features/app-designs/parts.ts` | `kept`: makes any part protected and everything in it needed; `locked` uses it |
| `features/app-designs/{registry,windows}.ts`, `i18n/{en,bn}/app-designs.ts`, `backend/…/Domain/Builder/app-pages.json` (generated) | The pages and windows |
| `features/app-designs/protected-accounting-design.test.tsx`, `backend/…/Tests/Feature/AppPageDesignsU8AccountingTest.php` (new) | New tests |
| `.claude/skills/run-pos/scenarios/app-design-accounting.mjs`, `accounting-mock.mjs` (new) | The walk |

No database change, no new permission, no new endpoint, no new dependency. The server's rules for posting are unchanged.

## 5. Limits

- The questions before something is deleted or undone keep their look.
- *Start reconciliation* on the list of reconciliations stays one part, as built in U4.
- Saving was checked in the browser against a fake server that answers like the real one. The rules of the real server are unchanged and covered by its own tests.

## 6. What comes next

29 protected pages are left, each module as a step of its own:

| Module | Pages |
|---|---|
| Inventory | 6 |
| Purchasing | 7 |
| HR | 3 |
| Web orders and web return | 4 |
| Sale return, layaways, gift cards, product labels, COD remittance, cash register session | 6 |
| Users and roles | 2 |
| Point of sale, last | 1 |

## 7. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
