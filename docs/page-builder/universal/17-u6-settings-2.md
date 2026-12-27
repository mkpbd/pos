# Step U6, fifth group: settings of HR, loyalty, tracking, product feeds and text messages

Date: 2026-12-27. Status: built and tested, waiting for acceptance. This is the second half of the settings pages made of cards; the first half is in [the report before](16-u6-settings-1.md). The window of a leave type came along, because it can only be opened from the HR settings. The browser walk also found two older faults in windows with a design; both are corrected (section 2).

## 1. What works now

| Page | Address | Parts | Items | Can be left out |
|---|---|---|---|---|
| HR settings | `/hr/settings` | title, tabs, *Working rules*, *Weekly off per branch*, *Leave types*, *Payroll* | headings, all inputs and switches, the save buttons, the five columns of the leave types | *Weekly off days*; the columns *Days per year*, *Carry forward* and *Status*; headings |
| Loyalty program | `/loyalty` | title, *Program rules*, *Tiers*, the save button, the note | headings and texts, all inputs, the example, the three inputs of a tier, *Add tier* | *Points expire after*, the example, the note; headings and texts |
| Tracking & pixels | `/marketing/tracking` | title, tabs, the note, *Meta pixel*, *Google Analytics 4*, *TikTok pixel*, *Your own tracking code*, the buttons | headings and texts, all inputs, *Send test event*, the last event | the note; every input of the Meta card, the test, the last event; both boxes for code; headings and texts |
| Product feeds | `/marketing/feeds` | title, tabs, the note, one card for each of the three channels | headings and texts, the switch, the address, other versions, the numbers, *Make a new address*, the steps | the note, other versions, the numbers, the steps; headings and texts |
| SMS | `/settings/sms` | title, *Messages of this month*, *Gateway*, *Send a test SMS*, *Message templates*, *Message log* | headings and texts, every setting of the gateway, each of the twelve texts, five filters, six columns | the parts *Messages of this month*, *Send a test SMS* and *Message log*; optional settings of the gateway; any text; all filters; four columns |
| Window *Leave type: new and edit* | opened from HR settings | title, form, buttons | the eight inputs and switches, *Cancel*, *Save* | *Days per year*, *Carry forward*, the three switches |

Decisions taken in this group:

- **No card with settings can be deleted.** Each of these settings can be changed in one place only.
- **Everything a salary is worked out with stays**, and so does *A second person must approve payroll*.
- **What makes a feed private stays:** its switch, its address and *Make a new address*, with the text that the old address stops working.
- **The warning about pasted code always shows**, and so does the note about who may change the code.
- **A setting that is left out keeps what is saved.** The same holds for a message text: it is still sent to customers as it was saved. If the server refuses it, it shows again with the message. A text that nobody should get must be switched off, not left out.
- **Words with live data keep it:** the two loyalty inputs that name the shop's currency, the example, whether a feed is on, whether messages can be sent.

## 2. Two older faults, found here and corrected

Both concern a window with a published design that stands on a page with a published design. Such a pair was possible since the first windows (U5b), but no walk had tried it.

- **The styles of the page reached the window, and the other way round.** Both designs have a part called `p-header`, and both used the same style scope. Here the page's space below its title made the window 8 px higher; a colour or "hide on phone" would have crossed over as well. Each design now has a scope of its own.
- **The editor of a window took the page behind it for the window.** The outline, and scrolling to what is selected, went to the first part of that name, which was the one on the page behind. That page is now drawn with other names on the canvas.

Also new, without a design too: if the server refuses one of the switches of *Payroll*, of a leave type or of the loyalty program, the message stands at the switch. Before, nothing said why saving failed.

## 3. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass | Yes: the five pages measured before and after at 5 window sizes, also with errors, read only and when loading fails. Everything stands at the same place. The tests of the tracking page were changed: they looked for inputs inside the form element, and a design may put them outside it. They now check that the input belongs to that form |
| 2. Move, edit, hide, delete in the canvas; survives save, reload, publish | Checked on all five pages and the window: inputs renamed, given a help text, moved and left out; columns left out; cards moved; parts deleted; what is needed refuses to go. Each published and read again on the page |
| 3. Permissions | Those of the page; the window takes those of the HR settings |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | All five pages. The window on a desktop, light, English only |
| 5. A failing design shows the original | All five pages; also `?original=1` |
| 6. Forms: same data, errors at the right field | Yes. Each page saves the same work without a design, with the starting design and with a changed design; what the server gets is compared each time |

## 4. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 warnings as before the step |
| Unit tests, whole frontend, no design | 5,355 tests: 5,351 pass, 4 skipped, none fails |
| Unit tests of HR, loyalty, marketing and text messages, every page drawn by its starting design | 183 pass |
| The same with the starting design in reversed order | 178 pass, 5 fail. The five assert the order of a table, or take the first "Sat" on the page, which this mode turns around. None fails with the starting design |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass |
| The two new tests of section 2, with the corrections taken out | Both fail, as they should |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 37 tests, 2,903 assertions, pass. One test used the loyalty page as its example of a page that is not split into parts; it now uses gift cards |
| Browser walk `app-design-settings-2.mjs` (new) | 23 steps, pass |
| Older walks | `app-design-settings` 18 steps, `-customers` 24, `-pages` 12, `-lists` 15, `-forms` 12, `-windows` 19, `-windows-g1` 32, `-windows-g1b` 15, `-reports` 16, `-reports-2` 16, `-reports-3` 19: pass. Also `builder-smoke` and `builder-u3` |
| Build | Passes. Size of the builder: editor 489.1 kB gzip (budget 385.3; over as before this step, then 487.1), canvas 447.1 kB (budget 463.6) |

## 5. What changed in the code

| File | Change |
|---|---|
| `frontend/src/features/hr/pages/hr-settings-page.tsx`, `loyalty/pages/loyalty-page.tsx`, `marketing/pages/tracking-page.tsx`, `marketing/pages/feeds-page.tsx`, `marketing/components/feed-card.tsx`, `sms/pages/sms-page.tsx` and its four cards | Parts and items marked |
| Five `*.design.ts` beside the pages (new), `features/hr/components/hr-windows.design.ts` | The definitions |
| `features/app-designs/registry.ts`, `windows.ts`, `i18n/{en,bn}/app-designs.ts`, `backend/…/Domain/Builder/app-pages.json` (generated) | The pages and the window |
| `storefront/builder/app/app-page-renderer.tsx`, `storefront/builder/compile-styles.ts`, `features/app-designs/app-page.tsx` | The corrections of section 2 |
| `components/common/card-head.tsx` | A card's heading can be a real heading for screen readers, as on the SMS page before |
| `hr-pages`, `hr-payroll`, `hr-windows`, `loy2-upgrades`, `tracking-page`, `sms-design` (new), `app-page-renderer`, `compile-styles`, `app-canvas` tests; `AppPageDesignsU5bHrTest.php`, `AppPageDesignsU2Test.php` | New tests, and the changes named in sections 3 and 4 |
| `.claude/skills/run-pos/scenarios/app-design-settings-2.mjs`, `settings-2-mock.mjs`, `settings-walk.mjs` (new) | The walk. What it shares with the walk of the first half moved to `settings-walk.mjs` |

No database change, no new permission, no new endpoint, no new dependency. The server's rules for these settings are unchanged.

## 6. Limits

- The rows of tiers, of branches and of extra parameters are the shop's data: a design names what is in a row, not one row.
- Inputs in a row of their own (the address of a feed with its *Copy* button, a tier's three inputs) cannot be moved within it.
- On the canvas a window of a leave type is always the one for a new type.
- Saving was checked in the browser against a fake server that answers like the real one. The rules of the real server were read and are unchanged.

## 7. Not in this group yet

U6 has 29 pages at "title and text only"; 18 are done. Next groups:

| Group | Pages |
|---|---|
| Settings of the store | menus, homepage, shipping, assistant: done, see [the next report](18-u6-settings-3.md); store settings and theme: done, see [the report after it](19-u6-settings-4.md) |
| Settings with protected content | organization, profile, webhooks, tills, payment methods: names, help and styles only, as the inventory says |

## 8. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
