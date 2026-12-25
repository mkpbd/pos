# Step U5b, group 1b: the windows of a category and a brand on the store

Date: 2026-12-26. Status: built and tested, waiting for acceptance. Follows the [first group](10-u5b-windows-group-1.md); the [pilot](09-u5b-windows.md) says how a window gets a design and what the rules are.

## 1. What works now

Two more windows can have a design of their own. Both are opened by the pencil in a row of *Online store → Catalogue*.

| Window | Opened from | Items | Cannot be left out |
|---|---|---|---|
| Category on the store | Categories on the store | title and text; 9 in the form; 2 buttons | *Visible on the store*, the button that saves |
| Brand on the store | Brands on the store | title and text; 8 in the form; 2 buttons | *Visible on the store*, the button that saves |

The form holds more than inputs: the pictures (image and banner of a category, logo of a brand), the *Write with AI* button, the description (a text editor for a category) and the Bangla block. Each is one item that can be moved, hidden and styled. The inputs *Web address*, *SEO title* and *Meta description*, the switch and the pictures can also get other words; the help text below *Web address* and the counters are live and have none.

The title names the category or brand, so a design has no words for it.

*Design a window of this page* shows the window open with the first category or brand of the list. A list with no rows has nothing to show; the window then stays shut on the canvas.

The design is fetched while the page is open, so the window opens with its inputs at once.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass unchanged | Yes. The tests of the online catalog were not changed and pass. Positions of all pieces of the window are equal on the page, on the canvas and with the starting design live |
| 2. Add, move, edit, hide, delete in the canvas; survives save, reload, publish | Checked for the category: other words for an input, an item left out, published, read again on the page |
| 3. Search, filters, paging, export, permissions | The windows have none of the first four. The page's own permission decides, as for every window (server test) |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Desktop, tablet (820) and phone (390) for both; dark and Bangla for the category |
| 5. A failing design shows the original | Yes, and `?original=1` too (category) |
| 6. Server errors at the right field; the data sent is the same | The existing tests "saves a listing" and "edits a brand listing and shows field errors from the server" pass with a design drawn. In the browser the body of `PUT` is equal with and without a design, also after an input was renamed and an item left out |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 lines as before the step |
| Unit tests, whole frontend, no design | 5,273 tests: 5,269 pass, 4 skipped, 0 fail (the folder also held the unfinished Customers page of another session) |
| Unit tests of the online catalog and the page designs with every page and window drawn by its starting design, in both orders | 316 pass each |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass for both windows |
| Server test `AppPageDesignsU5bTest`, PostgreSQL | 7 tests, 223 checks, pass. The new one: definition, route and permissions of the page, starting design and its order, publish, an empty `PUT` asks only for what cannot be left out, `auth/me` lists both |
| Browser walk `app-design-windows-g1b.mjs` | 10 steps, pass. Console: only refused media requests of the mock |
| Older walks | All eight pass: `builder-smoke` 36, `app-design-customers` 24, `app-design-pages` 12, `builder-u3` 9, `app-design-lists` 15, `app-design-forms` 12, `app-design-windows` 19, `app-design-windows-g1` 32 steps |
| Build | Passes. Size of the builder: editor 484.1 kB gzip (budget 385.3, over as before this step, where it was 483.5), canvas 446.1 kB (budget 463.6) |

## 4. What changed in the code

| File | Change |
|---|---|
| `frontend/src/features/online-catalog/pages/web-taxonomy-pages.tsx` | The shared piece `CommonFields` is taken apart into four pieces that mark themselves (`VisibleField`, `SlugField`, `SeoTitleField`, `SeoDescriptionField`), so each form lists its items in its own order. Both forms are marked; the buttons stand in the window's foot with `form=`; the page opens the window on the canvas |
| `…/web-taxonomy-pages.design.ts` | The definitions `webCategoryWindowParts` and `webBrandWindowParts` |
| `frontend/src/features/app-designs/windows.ts`, `page-marks.test.ts` | The two windows |
| `frontend/src/test/page-marks.ts` | The reader of marks learned two things: a window inside the window being read (the picture picker) is not part of it; a piece that marks itself keeps its place in the row |
| `backend/…/Domain/Builder/app-pages.json` | Made again from the registry (two entries more) |
| `backend/…/Tests/Feature/AppPageDesignsU5bTest.php` | One test more |
| `.claude/skills/run-pos/scenarios/app-design-windows-g1b.mjs`, `app-design-mock.mjs` | The walk; the mock can turn AI on (`backend.ai`) |

No database change, no new permission, no new endpoint, no new dependency.

## 5. Good to know, and limits

- *Write with AI* is drawn only where AI is on and the user may manage the catalog. Where it is not drawn, its item in the editor has nothing to show; the design keeps its place.
- The picker of a picture is a window of its own inside this one. It has no design.
- A window taller than the screen scrolls, as before. The canvas shows it whole.
- The look was compared by the position and size of every title, label, input and button, not by pixels of pictures.
- The mock of the walk refuses the media requests of the picture inputs (`GET /media`, `GET /media/folders`); pictures themselves were not chosen in the walk.

## 6. Not in this group yet

| Window | Why not yet |
|---|---|
| Coupons: usage limit | Prepared, not in this step: it sits on the page of one promotion and its form was wrapped around title and buttons |
| Coupons: generated codes | No form: it shows the codes just made, and only then |
| Label pickers, bulk edit of products, AI writer | No plain form: a picker, a choice of actions, a tool |
| Stock adjustment, receive payment, store credit | Stock and money: with the protected pages in U8 |
| The rest of Customers | After the work on the Customers page (CU1) has landed |

## 7. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
