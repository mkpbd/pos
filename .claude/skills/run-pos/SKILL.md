---
name: run-pos
description: Run, start, drive and screenshot the POS app (React admin SPA in frontend/, Laravel API in backend/). Use when asked to run the app, open the store builder / page builder in a real browser, take a screenshot of the admin UI, check a UI change in the running app, or start and smoke-test the backend API server.
---

# Run the POS app

The admin SPA (`frontend/`) is driven in real Chromium by
`.claude/skills/run-pos/driver.mjs`. The driver starts Vite if needed, adds a fake backend
through Playwright routes, runs one scenario file, and saves screenshots. No Laravel or
database is needed. The API (`backend/`) is checked separately with `php artisan serve` + `curl`.

All paths are relative to the repo root (`D:\Learning\pos`). Verified on Windows 11, Git Bash + PowerShell.

## Prerequisites

- `frontend/node_modules` installed. It includes `@playwright/test` and its Chromium. The repo
  root has **no** `node_modules`; the driver loads Playwright from `frontend/`.
- PHP 8.4 for the backend. Laragon ships 8.3 too, and 8.3 comes first on PATH, so put 8.4 in front:
  `export PATH="/c/laragon/bin/php/php-8.4.16-nts-Win32-vs17-x64:$PATH"`.

## Run the admin SPA (agent path)

```bash
node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/builder-right-click.mjs
```

Output, about 12 s on a cold start:

```
[driver] starting Vite on 5173…
[shot] C:\Users\PC\AppData\Local\Temp\pos-run-shots\01-editor.png
group menu: Move up | Move down | Duplicate all | … | Delete all (2) Del
[shot] …\02-group-menu.png
saved draft: heading, text, button, heading, button
[shot] …\03-after-duplicate.png
single menu: Text: Baked by hand since 1998. actions
[shot] …\04-single-menu.png
[driver] scenario passed
```

**Look at the PNGs** (Read tool). Exit 0 means the scenario passed. Exit 1 means it failed,
with the error and a `fail.png`. Browser console errors are printed at the end.

### Page-builder smoke: run before each page-builder commit

```bash
node .claude/skills/run-pos/driver.mjs .claude/skills/run-pos/scenarios/builder-smoke.mjs
```

It takes about 1.5 min and runs 36 steps:

1. **Layout checks that jsdom can't see:**
   - The floating toolbar must not sit on another item: heading, text, button, the top heading on tablet, on mobile and with a long heading, the text format bar, after Duplicate all, after Ctrl+D on a section, a new Divider under the heading (clear of the heading's words), and a new Image (empty, then with a tall picture).
   - Right-click menus must show every item in full; the ⋯ menus of the toolbar, the group toolbar, the Layers rows and the top bar must show each item's words on one line.
   - The top bar's unavailable buttons (Preview and the phone preview: the mock page has no address) keep their names and say why; no tab stop there lacks a name.
   - A laptop window (1366 × 768, reloaded): no toolbar of the first section's items covers another item's words.
   - A tablet-sized window (820 × 1180, reloaded) opens with the left panel closed and a canvas at least 380 px wide; Layers opens the panel.
2. **The editor walk:** library search (by name, a Bangla name and an everyday word), add by click, add by drag, inspector edit, undo / redo, editing the text on the page (Esc keeps it, Ctrl+Z takes it back), Alt+↑ moving the selected text one place (a plain ↓ only selects; Ctrl+Z takes it back), the button's Link field searched by a word (Enter picks the first match; Ctrl+Z takes it back), Paste style greyed out with its reason (one item and a group), Ctrl+K in the text for a link, Style tab, the three devices, an item set off on phones (still on the canvas in Mobile view, faded and tagged), layers (Ctrl+D on a section; a press and drag from a row's edge, off its grip, selects no words and moves nothing), the command box (its code already fetched; typing straight after Ctrl+K lands in it), the `?` sheet and the publish dialog.
3. **The panels that need more of the backend:** insert a template, add an Image right after the heading was on the Style tab (it opens on Content; its empty box on the page says "Choose a picture" and a click on it opens the picker) and pick a picture from the media library (folder filter included), add an Inner row (its empty columns say "Drag an element here, or click one in Add"; Ctrl+Z takes it off), open version history (save a named copy, compare version 2 with the draft, restore it), then open the page list (`/admin/storefront/pages`).

Every step runs even when an earlier one failed. The output has one `ok` / `FAIL <step>: <reason>` line per step, then a `saved draft:` line and the API calls only the catch-all answered. Each failed step gets a `fail-<step>.png`, and the run exits 1 with the list of failed steps.

It was checked against the old bugs:
- Without the menu's `w-max`, it fails with `menu items cut off`.
- With the toolbar placed without the item boxes (`toolbarPosition(..., [])`), it fails 5 steps, for example `toolbar (425,90 356×32) covers text`.
- With a mock restore that leaves the draft as it was, it fails `version-history`.
- With the format bar always above on the left (before R10), it fails `format bar (425,67) covers heading`.
- Without R7's own-corner spot, it fails the tablet, mobile and long-heading steps, for example `toolbar (439,98 356×32) covers text`.
- Without R12's spot above on the right, it fails `add-by-click` with `Divider toolbar (425,65) covers the heading's words`.
- Without R13's closed start in a tablet window, it fails `tablet-window`.
- Without R14's idle fetch of the command box, it fails `command-box` with `the command box code was not fetched before the first Ctrl+K`.
- Without R15's marking on the canvas, it fails `device-hidden` (the text is not visible in Mobile view).
- Without R16's Ctrl+K in the text, it fails `link-key` (the link box never takes the focus).
- Without R17's search words in the Add panel, it fails `add-search` ("ছবি" finds nothing).
- Without R18's spot below on the right, it fails `laptop-window` with `toolbar of item 1 (406,82) covers the words of item 2`.
- Without R19's Alt+arrows in the editor, it fails `alt-move` (the text keeps its place).
- Without R21's search in the Link field, it fails `link-search` (no search box takes the focus).
- Without R23's fresh-item tab, it fails `image-from-media-library` (the new Image opens on Style).
- Without R22's reasons, it fails `paste-style-reason` (Paste style is greyed out with nothing under its name).
- Without R24's canvas hints (the old `canvas-app.tsx`), it fails `image-from-media-library` and `empty-column-hint`.
- Without R25's `select-none` on the Layers tree, it fails `layers-no-text-select` with `words selected in Layers`.
- Without R20's `w-max` on the ⋯ menus, it fails `menus-one-line` with `toolbar ⋯: items on more than one line: Computers and tablets only | Select the column | Paste after this Ctrl+V`.

Environment variables:

| Var | Default | Effect |
|---|---|---|
| `PORT` | 5173 | If Vite already answers there, it is reused and left running. Otherwise the driver starts it and tree-kills it at the end. |
| `SHOTS` | `<os tmp>/pos-run-shots` | Screenshot folder. |
| `HEADED=1` | off | Show the browser window. |

### Writing a scenario

A scenario is an ES module that gets `{ page, canvas, shot, expect, mod, base }`:

```js
import { DOC_ID, elementTypes, mockBuilder } from '../builder-mock.mjs'
export default async ({ page, canvas, shot, expect, mod }) => {
  const backend = await mockBuilder(page)            // install mocks BEFORE goto
  await page.goto(`/admin/storefront/builder/${DOC_ID}`)
  await expect(canvas.getByRole('heading', { name: 'Fresh sweets every morning' })).toBeVisible({ timeout: 30_000 })
  // ... click / right-click / type; backend.content = what the editor saved
  await shot('my-step')
}
```

- `canvas` is the builder's page iframe (`[data-testid="builder-canvas"]`). Page elements live
  there; toolbars, menus and the inspector live on `page`.
- `mod` is `Control`, or `Meta` on macOS, for Ctrl/Cmd+click multi-select.
- `builder-mock.mjs` is a fake backend for the store builder, a port of
  `frontend/e2e/store-builder-b12a.spec.ts`, `store-builder.spec.ts` and `store-builder-b11.spec.ts`. It has:
  - two pages: "Sweets" (heading, text, button) and "Eid offers";
  - two section templates: "Welcome hero" and "Call-to-action band";
  - a media library of two pictures, one in the folder "Shop front". `/favicon.svg` stands in for the files;
  - version history: "Sweets" has version 2 live ("Eid sale": heading "Sweets for Eid", button "Shop the Eid box"), version 1 and a saved copy. Render, compare (text changes, added, removed), restore, save a named copy, rename and delete answer from that list.

  The object it returns holds the backend state:
  - `content`: the saved draft;
  - `instantiated`: the templates inserted;
  - `versions`, `restored`: the version list and the ids restored;
  - `unmocked`: calls only the catch-all answered, with an empty list. Look there first when a panel shows nothing.
- `app-design-mock.mjs` is a fake backend for the page builder on the admin's own pages (U1), signed in
  as someone without any right to the online store; what the server would refuse is answered 403 and
  listed in `backend.refused`. `scenarios/app-design-customers.mjs` walks the Customers pilot from
  "Design this page" to "Reset to original" (24 steps, about 30 s). `scenarios/app-design-pages.mjs`
  (U2, 12 steps) does it for a page designed as a whole and one of a single record, with the options
  `target`, `also` and `answers` of the mock. `scenarios/app-design-lists.mjs` (U4, 15 steps) takes
  Suppliers apart, designs its columns, buttons and filters, and goes to another page and back; designs
  of other pages are in `backend.others`. `scenarios/app-design-windows.mjs` (U5b, 19 steps) designs the
  two windows of Customers: the window open on the canvas, the same look and the same data sent with
  the published design, errors at inputs. `scenarios/app-design-windows-g1.mjs` (32 steps, about 2 min)
  does the same for the windows of suppliers, the catalog and reviews, and checks that a window's design
  is fetched before the window opens (the dev server's strict mode makes that request twice).
  `scenarios/app-design-windows-g1b.mjs` (15 steps) does it for the windows of a category and a brand on the
  store, whose record is loaded inside the window, and for the usage limit of a coupon code on the page of
  one promotion (`promotion-mock.mjs`); `backend.ai = true` turns AI on.
  `scenarios/app-design-reports.mjs` (U6, 16 steps) designs three report pages of HR: columns, the row of
  totals, rows that open, and the download with a design live. `scenarios/app-design-reports-2.mjs` (U6,
  16 steps) does the same for supplier performance, stock valuation and the account ledger: sorting, the
  row of totals, the opening and closing lines, and the period filters on the page of one supplier.
  `scenarios/app-design-reports-3.mjs` (U6, 19 steps) does the reports overview, one report and the financial
  statements: groups and blocks named, moved and left out, a search, the export, the warnings.
  `scenarios/app-design-settings.mjs` (U6, 18 steps) does the settings of purchasing, inventory and accounting
  and the account mapping: what each form sends with and without a design, and the server's errors at their
  inputs; `ONLY=purchasing` (or `inventory`, `accounting`, `mapping`) runs one page, all four at once take
  40 s. `scenarios/app-design-settings-2.mjs` (U6, 23 steps) does the same for HR with the window of a leave
  type, loyalty, tracking, product feeds and text messages (`ONLY=hr`, `loyalty`, `tracking`, `feeds`, `sms`).
  `scenarios/app-design-settings-3.mjs` (U6, 20 steps) does it for shipping zones, menus, homepage and assistant
  (`ONLY=shipping`, `menus`, `homepage`, `assistant`), with a page dragged into a menu while a design is live.
  `scenarios/app-design-settings-4.mjs` (U6, 13 steps) does it for store settings and theme (`ONLY=store`,
  `theme`): the menu and the bar with Save in view, a left-out colour refused by the server, cards on a phone.
  `scenarios/app-design-settings-5.mjs` (U6, 21 steps) does it for organization, profile, webhooks, tills and
  payment methods (`ONLY=org`, `profile`, `webhooks`, `tills`, `pay`), where nothing can be left out.
  All five use `settings-walk.mjs`: a new settings page is one entry there. Run them with `builder-smoke.mjs` and `builder-u3.mjs`
  (U3: names, locks, laptop, reset, 9 steps, about 25 s, on the store mock) before each page builder
  commit. Run at most six at a time, and the settings walks by `ONLY`: with more, a browser tab can run
  out of memory (`Page crashed`).
- `scenarios/app-design-accounting.mjs` (U8, 22 steps; `ONLY=journal`, `opening`, `rec`, `account`, `transfer`, `reverse`, all six
  at once take a minute) does it for the accounting pages and windows that post to the ledger, on `accounting-mock.mjs`:
  a new page is an entry in `PAGES`, a new window one in `WINDOWS`.
- `scenarios/app-styles.mjs` (U7, 13 steps; `ONLY=choose`, `worn`, `looks`) walks the styles of the whole admin.
  `backend.styles` of the mock is what `GET /auth/me` gives as published styles.
- For other admin screens, copy the routes you need from the `frontend/e2e/*.spec.ts` that
  covers them. Most specs carry their own `mock…(page)` helper.
- Keep one-off scenarios outside the repo, for example in the session scratchpad, and import
  the mock by absolute `file:///D:/Learning/pos/.claude/skills/run-pos/builder-mock.mjs` URL.

## Run the backend API (smoke)

```bash
cd backend && export PATH="/c/laragon/bin/php/php-8.4.16-nts-Win32-vs17-x64:$PATH"
(php artisan serve --host=127.0.0.1 --port=8010 > /tmp/pos-serve.log 2>&1 &)
sleep 8
curl -s -o /dev/null -w "up:%{http_code}\n" http://127.0.0.1:8010/up                              # 200
curl -s -H "Accept: application/json" http://127.0.0.1:8010/api/v1/auth/me                         # 401 UNAUTHENTICATED envelope
```

Stop it from PowerShell. Killing the `php -S` listener also ends `artisan serve`:

```powershell
Get-NetTCPConnection -LocalPort 8010 -State Listen | % { Stop-Process -Id $_.OwningProcess -Confirm:$false }
```

It uses the `pos` DB from `backend/.env`. Never print that file. Don't run `migrate:fresh` or
seeders against `pos` to get data for the UI; use the mocked driver instead.

## Run (human path)

`cd frontend && npm run dev` serves http://localhost:5173/admin. It proxies `/api` and
`/sanctum` to `VITE_BACKEND_ORIGIN` (default `http://127.0.0.1:8000`), so a real login needs
the backend on 8000.

## Tests

- Unit (vitest): run from `D:\` in **PowerShell**. From a lowercase `d:\` cwd every file fails
  on the drive-letter case. `cd D:\Learning\pos\frontend; npx vitest run src/features/store-builder/pb3-node-menu.test.tsx`
- `npm run typecheck`, `npm run lint` (oxlint, not eslint) in `frontend/`.
- Playwright e2e: `npx playwright test e2e/<file>.spec.ts --project=desktop-chromium` in
  `frontend/`. A spec must sit under `frontend/e2e/` (the `testDir`). Only run e2e when the
  user asks.

## Gotchas

- **Easy mode / guided tour covers the editor** for a first-time builder user (B21). The driver
  seeds `localStorage['pos.builder.commands.recent'] = '[]'` through an init script, which marks a
  returning user. Without it, clicks land on the tour. `playwright.config.ts` does the same
  through `storageState`.
- **The builder is desktop-only.** Use a viewport of at least 1600×1000; the driver sets it.
  Specs skip `mobile-chromium` for it.
- **Mock route order:** Playwright tries the most recently added route first. Add the
  `**/api/v1/**` catch-all first and specific routes after it, or the catch-all answers
  everything with an empty list.
- **Root has no `node_modules`.** `import '@playwright/test'` from a script outside `frontend/`
  fails. The driver uses `createRequire(frontend/package.json)`.
- **Stopping Vite on Windows:** `spawn(..., {shell:true})` gives cmd → npm → node. Killing the
  child pid leaves Vite listening; use `taskkill /pid <pid> /T /F` (the driver does).
- **`artisan serve` needs about 5 s** before it answers; an earlier `curl` gets `000`.
- **Right-click menus opened from the canvas** (`node-context-menu`) open from a 0-px anchor. The
  shared shadcn `DropdownMenuContent` takes its trigger's width, so the menu needs `w-max`, or it
  collapses to 128 px and clips its shortcuts. This was fixed in 105a2498 and was found only by
  looking at a screenshot; jsdom tests can't see it.
- `git push` from PowerShell fails with "Cannot prompt because user interactivity has been
  disabled"; from Git Bash it works.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `SyntaxError … Unexpected token` / `No tests found` from Playwright | A hand-assembled spec cut a function in half. Build scenarios on the driver instead of splicing spec files. |
| `curl` → `000` right after `artisan serve` | Wait about 8 s, then retry. |
| `FAIL add-by-drag` once, the next runs pass | The drag sometimes lands before the drop zone is ready. Seen 1 in about 10 runs. Re-run before looking for a bug. |
| `FAIL image-from-media-library: locator.boundingBox: Timeout` once, the next run passes | The canvas redrew between counting the items and measuring one. Seen once (R12). Re-run before looking for a bug. |
| Driver exits 1 with `toBeVisible … builder-canvas` | Check `fail.png`: usually a missing mock route (the catch-all returned `[]`) or a wrong name in the locator. |
