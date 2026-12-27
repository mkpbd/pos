# Step U6, sixth group, second half: store settings and theme

Date: 2026-12-28. Status: built and tested, waiting for acceptance. This completes the settings of the online store. The first half is in [the report before](18-u6-settings-3.md).

## 1. What works now

| Page | Address | Parts | Can be left out |
|---|---|---|---|
| Store settings | `/storefront` | title, tabs and eleven cards: status, domains, store details, search engines, languages, sharing and WhatsApp, availability, checkout, reminders and e-mails, cash on delivery check, advance for cash on delivery | no card. Inside them: *Make primary*, *Remove* and *Opens on* of a domain; the description; the default language and Bengali digits; the switches for sharing and WhatsApp; what the checkout asks for; the names of its fields and the shop's own fields; the return window; the reminders and e-mails; two limits of the cash on delivery check; what the advance amounts to |
| Theme | `/storefront/theme` | title, tabs, the menu of the page, preset, state of the draft, palettes, colours, store palette, fonts, text sizes, buttons, branding, colours from the logo, page width, layout, dark mode, add to cart, product page, announcement, footer, the bar with *Save draft* and *Publish*, custom CSS | palettes, colours, store palette, fonts, text sizes, buttons, colours from the logo, product page and the menu; and most inputs of every card |

The two columns of *Store settings*, and *Announcement* beside *Footer* on *Theme*, are rows whose widths can be set for desktop, laptop and tablet.

Decisions taken in this group:

- **A card that is the only place for a setting stays.** Eight cards of *Theme* can go: seven have the same settings in the page builder's *Site styles*, and *Colours from the logo* only suggests colours.
- **What is left out keeps what is saved.** The whole theme is sent with every save, also the colours and inputs that are not shown. If the server refuses one of them, it shows with the message, together with the group it stands in.
- **What tells the state always shows:** whether the store is open, whether the draft is live, when it goes live, and the note that the advance needs a payment method.
- **The menu of *Theme* names only the cards the design has.** It stays in view at the top, and the bar with *Save draft* at the bottom, as before.
- **The title of a card on *Theme* stays**, because on a phone it is the button that opens the card. It can get other words.

## 2. The points of "done"

| Point | Result |
|---|---|
| 1. Same as before without a design; old tests pass | Yes: both pages measured before and after in 14 states at 5 window sizes, 70 comparisons. Content and positions are the same |
| 2. Move, edit, hide, delete in the canvas; survives save, reload, publish | Checked on both pages: items renamed, moved and left out, two cards of *Theme* deleted, what is needed refuses to go. Each published and read again on the page |
| 3. Permissions | Those of the page. Custom CSS still needs its own permission |
| 4. Desktop, tablet, phone; light and dark; English and Bangla | Both pages |
| 5. A failing design shows the original | Both pages; also `?original=1` |
| 6. Forms: same data, errors at the right field | Yes. What the server gets is compared without a design, with the starting design and with a changed design |

## 3. How it was checked

| Check | Result |
|---|---|
| Type check | 0 errors |
| Lint | Same 20 warnings as before the step |
| Unit tests, whole frontend, no design | 5,370 tests: 5,365 pass, 4 skipped, 1 failed. The failed one is about assemblies in *Inventory* (`sc9-assemblies.test.tsx`), which this step does not touch: under full load a button was not enabled yet when the test looked. Repeated alone three times, it passes |
| Unit tests of the store's admin pages, every page drawn by its starting design, and with that design in reversed order | 254 pass in both |
| Marks in the code against the definitions (`page-marks.test.ts`) | Pass |
| New tests `theme-design.test.tsx` | 4 pass |
| Server tests of the page designs (`--filter=AppPageDesign`), PostgreSQL | 37 tests, 2,924 assertions, pass |
| Browser walk `app-design-settings-4.mjs` (new) | 13 steps, pass |
| Older walks | `app-design-settings` 18 steps, `-settings-2` 23, `-settings-3` 20, `-pages` 12, `-forms` 12, and those of the store builder, which uses some of the same cards, `builder-smoke` 36 and `builder-u3` 9: pass |
| Build | Passes. Size of the builder: editor 492.7 kB gzip (budget 385.3; over as before this step, then 490.1), canvas 447.1 kB (budget 463.6) |

**Found on the way:** the server tests refused the first version of the theme's starting design, because the item for the network X was called `x` and an id needs two characters. The item is now `twitter`. The frontend's own check allowed one character; it now has the same rule as the server.

## 4. What changed in the code

| File | Change |
|---|---|
| `frontend/src/features/storefront/pages/{storefront-settings,theme}-page.tsx`, `storefront/components/{sharing-card,shopper-emails-card,cod-review-card,cod-advance-card,checkout-fields-panel,checkout-custom-fields}.tsx`, `storefront/theme/{global-styles,typography-fields,logo-colours,dark-mode-card,cart-effects-card,product-layout-card}.tsx` | Parts and items marked |
| `components/common/fold-card.tsx` | `FoldHead`: title and text of a card that opens on a phone, as items |
| Two `*.design.ts` beside the pages (new) | The definitions |
| `features/app-designs/registry.ts`, `i18n/{en,bn}/app-designs.ts`, `backend/…/Domain/Builder/app-pages.json` (generated) | The pages |
| `features/app-designs/manifest.test.ts` | Ids of two characters or more, as on the server |
| `storefront/pages/theme-design.test.tsx` (new) | New tests |
| `.claude/skills/run-pos/scenarios/app-design-settings-4.mjs`, `settings-4-mock.mjs` (new) | The walk |

No database change, no new permission, no new endpoint, no new dependency. The server's rules for these settings are unchanged.

## 5. Limits

- **Windows opened from these pages keep their look:** publish, history, the choice of a picture, the confirmations.
- The colour, font and size cards are also in the page builder's *Site styles*. A design of *Theme* does not change them there.
- With a design, the cards of *Theme* stand 24 px apart on a phone, where the page as built has 12. The distance can be set in the design.
- Saving was checked in the browser against a fake server that answers like the real one. The rules of the real server were read and are unchanged.

## 6. Not in this group yet

U6 has 29 pages at "title and text only"; 24 were done with this step. The last group is built since, see [its report](20-u6-settings-5.md):

| Group | Pages |
|---|---|
| Settings with protected content | organization, profile, webhooks, tills, payment methods: names, help and styles only, as the inventory says |

## 7. Update on a server

Code only: `git pull`, `php artisan optimize:clear` and `optimize`, reload PHP-FPM, build the frontend. No migration.
