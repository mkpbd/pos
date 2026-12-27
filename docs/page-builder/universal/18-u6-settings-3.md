# Step U6, sixth group, first half: shipping zones, menus, homepage and assistant

Date: 2026-12-27. Status: built and tested, waiting for acceptance. This is the first half of the settings of the online store. *Store settings* and *Theme* are larger than these four pages together and get a step of their own. The group before is in [the report before](17-u6-settings-2.md).

## 1. What works now

| Page | Address | Parts | Items | Can be left out |
|---|---|---|---|---|
| Shipping, tab *Zones* | `/storefront/shipping` | title, tabs, the note with *New zone*, the zones | the note on districts without delivery, the buttons of a zone, the six columns of its methods, *Add method* | the note and *New zone*; *Areas* and *Delete* of a zone; the columns for cash on delivery, delivery time and status; *Add method* |
| Menus | `/storefront/menus` | title, tabs, the places, the chosen menu | *Create*, the menu's name and texts, *Rename*, whether the store shows it, *Delete*, *Add item*, *Undo*, *Discard*, *Save* | *Create*, the text, the switch, *Delete*, *Add item*, *Undo*, *Discard* |
| Homepage | `/storefront/homepage` | title, tabs, the card with the sections | *Preview*, *Add section*, the line on what the store shows now, the switch and the buttons of a section | *Preview*, *Add section*, the switch, *Move*, *Copy*, *Delete* |
| Assistant | `/storefront/assistant` | title, tabs, the note, *Settings*, the days, the figures, the chats | headings and texts, the six inputs, both dates and their reset, four figures, search, filter, seven columns | the parts for the note, the days, the figures and the chats; both greetings and the hand-over text; dates, figures, search, filter; five columns |

On the menus page the places and the menu stand side by side in a row that can be divided again: 25 to 75 to begin with, 35 to 65 on a laptop, one below the other on a tablet and a phone.

Decisions taken in this group:

- **What tells the state of the store always shows:** the districts nobody can order from, what the homepage shows now, whether a menu is shown, whether the assistant is on, and the note that AI is off.
- **What saves always stays:** *Save* of a menu and of the assistant, *Edit* of a zone, of a method and of a section.
- **One design for every zone, menu and section.** They are the shop's data: a design names what is in one, not one of them.
- **A greeting that is left out keeps what is saved** and is sent as it was. If the server refuses it, it shows again with the message and stays while it is being corrected.
- **Both greetings and the hand-over text take no other help text**, because theirs counts what is typed.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass | Yes: the four pages measured before and after in several states at 5 window sizes, 100 measurements in all. Content and positions are the same |
| 2. Move, edit, hide, delete in the canvas; survives save, reload, publish | Checked on all four pages: items renamed, moved and left out, a part deleted or moved, what is needed refuses to go. Each published and read again on the page |
| 3. Permissions | Those of the page |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | All four pages |
| 5. A failing design shows the original | All four pages; also `?original=1` |
| 6. Forms: same data, errors at the right field | Yes. What the server gets is compared without a design, with the starting design and with a changed design. A page dragged into a menu with a live design is sent as before |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 warnings as before the step |
| Unit tests, whole frontend, no design | 5,364 tests: 5,360 pass, 4 skipped, none fails |
| Unit tests of the store's admin pages, the assistant and shipping, every page drawn by its starting design | 187 pass |
| The same with the starting design in reversed order | 185 pass, 2 fail. The two assert the order of the columns of couriers and of pickup points, which this mode turns around. None fails with the starting design |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass |
| New tests `store-settings-design.test.tsx` | 5 pass. The one on a refused input fails when the correction it guards is taken out, as it should |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 37 tests, 2,914 assertions, pass |
| Browser walk `app-design-settings-3.mjs` (new) | 20 steps, pass |
| Older walks that share its helper | `app-design-settings` 18 steps, `app-design-settings-2` 23 steps: pass |
| Build | Passes. Size of the builder: editor 490.1 kB gzip (budget 385.3; over as before this step, then 489.1), canvas 447.1 kB (budget 463.6) |

## 4. What changed in the code

| File | Change |
|---|---|
| `frontend/src/features/shipping/pages/shipping-page.tsx`, `storefront/pages/{menus,homepage,assistant}-page.tsx`, `storefront/components/{menu-items-editor,menu-tree-editor}.tsx`, `storefront/assistant/{settings-card,summary,conversations}.tsx` | Parts and items marked |
| Four `*.design.ts` beside the pages (new) | The definitions |
| `features/app-designs/registry.ts`, `i18n/{en,bn}/app-designs.ts`, `backend/…/Domain/Builder/app-pages.json` (generated) | The pages |
| `storefront/pages/store-settings-design.test.tsx` (new) | New tests |
| `.claude/skills/run-pos/scenarios/app-design-settings-3.mjs`, `settings-3-mock.mjs` (new), `settings-walk.mjs` | The walk |

No database change, no new permission, no new endpoint, no new dependency. The server's rules for these settings are unchanged.

## 5. Limits

- **Windows opened from these pages keep their look:** a zone, a method, the areas of a zone, a new menu, a section of the homepage, one chat. They belong to the step for windows.
- The other two tabs of *Shipping*, couriers and pickup points, are pages of their own with designs of their own, from an earlier step.
- A button that is switched off on the canvas, such as *Undo* with nothing to undo, cannot be clicked there. It is chosen in the list of items beside the canvas.
- Saving was checked in the browser against a fake server that answers like the real one. The rules of the real server were read and are unchanged.

## 6. Not in this group yet

U6 has 29 pages at "title and text only"; 22 are done. Next groups:

| Group | Pages |
|---|---|
| Settings of the store, second half | store settings, theme: done, see [the next report](19-u6-settings-4.md) |
| Settings with protected content | organization, profile, webhooks, tills, payment methods: names, help and styles only, as the inventory says |

## 7. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
