# Step U7: styles for the whole admin

Date: 2026-12-28. Status: built and tested, waiting for acceptance. The step before is [U6](20-u6-settings-5.md).

Until now a design changed one page. This step gives the admin one look of its own: **colours, corners, font, and the looks of buttons, fields, cards and tables, on every page, in light and dark.**

## 1. What works now

*Page designs → Admin styles* (`/page-designs/styles`). Whoever may edit page designs can open it; whoever may publish them can publish it.

| Group | Choices |
|---|---|
| Colours, for the light and the dark look apart | Main colour, top bar, menu, page background, cards and windows, headings, text, lines. Each one may stay *Automatic* |
| Font | Plus Jakarta Sans (as built), Poppins, Jost, Hind Siliguri, Noto Sans Bengali, Anek Bangla, or the font of the device |
| Corners | 0, 2, 4 (as built), 6, 8, 12 or 16 px |
| Buttons | Main button filled, soft or outlined; shape as the corners, square or round |
| Fields | Outlined, filled, or a line below |
| Cards | Shadow, a line around, or flat; titles in capitals or normal |
| Tables | Lines, striped or grid; rows normal, low or high; headings tinted or plain |

- **The page wears the choice at once**, only in the window of the person who chooses. Save keeps a draft; publish shows it to everyone. There are versions to go back to, *Drop changes*, and *Use the look as built*.
- **Words on a coloured ground, soft tints, hover colours and lines are worked out** from the colours chosen.
- **A colour that makes words hard to read is not used.** The field says so, the page does not show it, and the server refuses to publish it. The limit is the 4.5 : 1 of WCAG AA for headings and text, on the page and on cards.
- **Published styles are also worn by the page designs:** the canvas of the editor and the swatches of its colour fields use them.

Decisions taken:

- **Only fixed choices, no CSS and no free text.** The server checks each value against a list.
- **Red, green, amber and blue stay.** They tell what something means (*Paid*, *Low stock*, *Delete*).
- **Paper does not change.** The styles hold for screens; invoices, receipts and labels print as before.
- **The store does not change.** Its look is the *Theme* of the store.
- **`?original=1` shows the admin as built,** as it does for page designs. So a bad choice can always be undone. The sign-in pages keep the look as built too.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without styles; old tests pass | Yes: seven pages compared before and after, light and dark, at two widths and with hover and focus: 108 looks, about 9,000 elements, 19 properties each. The only difference is the new *Admin styles* button on *Page designs* |
| 2. Choose, save, reload, publish, restore | Yes |
| 3. Permissions | `app_design.manage` to edit, `app_design.publish` to publish, checked by the server. No new permission |
| 4. Desktop and phone; light and dark; English and Bangla | Yes, screenshots looked at |
| 5. A failing part shows the original | A value the server or the page does not know falls back to the look as built, each on its own |
| 6. One organization cannot see or change another's styles | Tested |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 warnings as before the step |
| Unit tests, whole frontend | 5,410 tests: 5,406 pass, 4 skipped. One failed in the first run (two new Bangla texts used Bengali digits, the admin uses Latin ones); corrected, then that file and the ones around it were run again and pass |
| New unit tests (`features/admin-styles`) | 24, pass. One takes twelve colours, from white to black, each as main colour, top bar and menu, on three grounds in both looks, and checks that words, links and marks can be read |
| New server tests (`AppStylesU7Test`), PostgreSQL | 21 tests, 167 assertions, pass |
| Server tests of page designs and store theme, and of the module Authentication | 42, 32 (with the 21 new ones) and 112, pass |
| New browser walk `app-styles.mjs` | 13 steps, pass: choosing, both looks, an unreadable colour, publish, a phone, a list, forms and settings wearing the styles, paper, Bangla, the canvas, windows, point of sale |
| All older walks of the page builder | Pass |
| Build | Passes. Size of the builder: editor 494.4 kB gzip (budget 385.3; over as before this step, then 494.1), canvas 446.9 kB (budget 463.6) |

## 4. What changed in the code

| File | Change |
|---|---|
| `backend/…/Storefront/Domain/Builder/AppStyleSchema.php` (new) | The choices, their checks, the readability rule |
| `backend/…/Application/Builder/ManageAppStyles.php`, `Presentation/Http/Controllers/AppStylesController.php` (new) | Draft, publish, discard, versions, restore |
| `backend/…/Infrastructure/Models/BuilderDocument.php`, `Presentation/Routes/api.php` | The kind `app_styles`; the addresses `/app-styles` |
| `Shared/…/AppDesigns.php`, `AppPageDesigns.php`, `Authentication/…/CurrentUserResource.php` | `app_styles` in `GET /auth/me` |
| `frontend/src/features/admin-styles/` (new) | The screen, and `compile.ts`, which turns the choices into colours and lengths |
| `frontend/src/index.css`, `components/ui/{button,input,textarea,select,input-group,card,table}.tsx` | Looks read from variables; their values are those of the look as built |
| `app/layouts/{app-layout,branch-switcher}.tsx` | Words of the top bar follow its colour, so it may be light |
| `features/auth/components/route-guards.tsx`, `features/app-designs/canvas/app-canvas.tsx` | Put the styles on the page and on the canvas |
| `features/store-builder/app-document.ts`, `editor-page.tsx`, `inspector/fields.tsx` | Colour swatches of the editor follow the styles |

**Database:** no new table, column or script. The styles are one row per organization in `builder_documents` (kind and key `app_styles`), made when someone first saves. The newest 50 versions are kept.

**Speed:** no extra request. The styles come with the session, about half a kilobyte, and only if they differ from the look as built.

## 5. Limits

- Some older tables and fields are written without the shared components (about 22 tables, most of them inside the page builder itself). They follow colours, corners and font, but not the looks for fields and tables.
- Lists with search that open from a button look like buttons, not like fields.
- An open window shows newly published styles after its next load of the session, usually when the page is loaded again.
- No publishing at a set time, no height setting for buttons and fields, and no uploaded fonts.
- The browser checks used a fake server that answers like the real one; the real server is covered by its own tests.

## 6. What comes next

U8: the protected pages that work with money and stock (37), one module at a time, the point of sale last. Then U9, what is left of the store pages.

## 7. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration and no permission sync.
Going back: the earlier code ignores the row of kind `app_styles`; nothing has to be deleted.
