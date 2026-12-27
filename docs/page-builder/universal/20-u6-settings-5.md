# Step U6, last group: settings with protected content

Date: 2026-12-28. Status: built and tested, waiting for acceptance. With this group all 29 pages of U6 are done. The group before is in [the report before](19-u6-settings-4.md).

These pages hold what a shop cannot do without: who may sign in, where its data is sent, which devices may sell and how it is paid. So a design gives their pieces **other words, a help text, another place and another look. Nothing on them can be left out.**

## 1. What works now

| Page | Address | Parts |
|---|---|---|
| Organization | `/organization` | title, business profile, pricing and tax, receipts, buttons, security, alerts and reminders, AI assistant |
| Profile & security | `/profile` | title, language, password, two-factor sign-in, till PIN, devices, sign-in activity |
| Webhooks | `/settings/webhooks` | title and *Add endpoint*, endpoints, deliveries, checking a delivery |
| Tills | `/settings/tills` | title, this device, all tills |
| Payment methods | `/storefront/payments` | title, tabs, intro, the payment methods |

Inputs, switches, buttons, headings, intro texts and columns can get other words. Most inputs can get another help text; inputs, columns and some buttons can be moved. On *Profile & security* the cards stand in rows whose widths can be set for desktop, laptop and tablet.

Decisions taken in this group:

- **Protected means protected everywhere.** The editor refuses to delete or hide such a part or anything in it, and says why. The server refuses a design that hides an item, and does not publish one without the part or with the part hidden on a device. If such a design reached the page anyway, the page shows the item (or itself as it was built, when a part is missing).
- **All payment methods share one design.** Another name for *Name at checkout* applies to all of them. The title of a method, its switch and its save button name the method, so they stay the page's own.
- **What is live has no words to change:** the badges *On* and *Not set*, how many people use two-factor sign-in, the usage of the assistant, the address of the chosen endpoint, the result of the last test.
- **A button says which till it revokes** to a screen reader, whatever words a design gives it.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass | Yes: the five pages measured before and after in 29 states at 5 window sizes, 145 comparisons. Content and positions are the same |
| 2. Move, edit, hide, delete in the canvas; survives save, reload, publish | Items renamed and moved on every page, published and read again on the page. Hide and delete are refused, as intended for these pages |
| 3. Permissions | Those of the page, checked by the server as before |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | All five pages |
| 5. A failing design shows the original | All five pages; also `?original=1` |
| 6. Forms: same data, errors at the right field | Yes. What the server gets is compared without a design, with the starting design and with a changed design |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 warnings as before the step |
| Unit tests, whole frontend, no design | 5,386 tests: 5,382 pass, 4 skipped, none failed |
| Unit tests of these pages and of the AI pages, every page drawn by its starting design | 87 pass |
| The same with the starting design in reversed order | 86 pass, 1 fail: a test of *AI insights* that asserts the order of its segments, which this mode turns around. This step did not touch that page; the report of the [third report group](15-u6-reports-3.md) has the same line |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass |
| New tests `protected-settings-design.test.tsx` | 11 pass. Each design in them also tries to hide every item |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 42 tests, 3,025 assertions, pass. Five are new (`AppPageDesignsU6Test`): one per page, on what the server refuses |
| Browser walk `app-design-settings-5.mjs` (new) | 21 steps, pass |
| Older walks | `app-design-settings` 18 steps, `-settings-2` 23, `-settings-3` 20, `-settings-4` 13, `-pages` 12, `-forms` 12, `builder-smoke` 36: pass |
| Build | Passes. Size of the builder: editor 494.1 kB gzip (budget 385.3; over as before this step, then 492.7), canvas 447.1 kB (budget 463.6) |

**Found on the way:** the list the server checks designs against knew only `required`, not `protected`. No page had used `protected` for a part of its own, so nothing was wrong until now. The list now marks a protected part as required.

## 4. What changed in the code

| File | Change |
|---|---|
| `features/organization/pages/organization-page.tsx` and its cards, `features/ai/components/ai-settings-card.tsx`, `features/profile/pages/profile-page.tsx` and its cards, `features/webhooks/pages/webhooks-page.tsx`, `webhooks/components/deliveries-card.tsx`, `features/tills/pages/tills-page.tsx`, `features/online-payments/pages/payment-methods-page.tsx` | Parts and items marked |
| Five `*.design.ts` beside the pages (new) | The definitions |
| `features/app-designs/parts.ts` | `locked` and `lockedCard`: a protected part, and everything in it needed |
| `features/app-designs/manifest.ts` | A protected part is required for the server too |
| `features/app-designs/registry.ts`, `i18n/{en,bn}/app-designs.ts`, `backend/…/Domain/Builder/app-pages.json` (generated) | The pages |
| `features/app-designs/protected-settings-design.test.tsx`, `backend/…/Tests/Feature/AppPageDesignsU6Test.php` (new) | New tests |
| `.claude/skills/run-pos/scenarios/app-design-settings-5.mjs`, `settings-5-mock.mjs` (new) | The walk |

No database change, no new permission, no new endpoint, no new dependency. The server's rules for these settings are unchanged.

## 5. Limits

- **Windows opened from these pages keep their look:** two-factor setup, recovery codes, till PIN, the endpoint form, the signing secret, the confirmations.
- **Other words can mislead.** A design can call *Delete* something else; it cannot change what the button does. Who may publish page designs should be someone who may be trusted with that.
- The devices on *Profile & security* have an empty place beside them, as on the page as built. In the editor it shows as a free column where another part can be put.
- With a design, the two columns of *Profile & security* stand 16 px apart, where the page as built has 24.
- Saving was checked in the browser against a fake server that answers like the real one. The rules of the real server were read and are unchanged.

## 6. What comes next

U6 is complete: 29 of 29 pages. By the roadmap, U7 follows (saved styles for the admin), then U8 (the protected pages that work with money and stock, the POS screen last) and U9 (what is left of the store pages).

## 7. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
