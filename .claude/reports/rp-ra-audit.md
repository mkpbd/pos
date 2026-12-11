# RP / RA audit — page-builder content on phones (layout, text, spacing, elements)

Code-only audit (no browser). Paths under `frontend/src/storefront/` unless noted. R1 fixes (picture heights, `max-width:100%` on elements, `.sf-frame` clip) are not repeated.

## Automatic phone rules (only where the owner left the Phone value empty; desktop / tablet output unchanged)

| Rule | Phone result | Where |
|---|---|---|
| Column width | No `width.mobile` → `flex:0 1 100%` (columns stack). Not in the header's phone layout (`PhoneHeaderCtx` → `keepPhoneColumns`), whose row stays a row. No rule when the wider width is already 100. | builder/compile-styles.ts `phoneColumnWidth`, `compileColumns` |
| Text size | Wider size (tablet ?? desktop) in px / rem / em (×16) above 28 px → `max(28px, round(size × 0.7))`. ≤ 28 px, vw, % untouched. 64px → 45px, 4rem → 45px, 30px → 28px. | `phoneFontSize` |
| Padding / margin per side | Wider value above 32 px (absolute) → `max(32px, round(|v| × 0.5))`, sign kept. 80px → 40px, -80px → -40px, 40px → 32px. %, vh, vw untouched. | `phoneSpacing` |
| Section / inner-row min height | Wider px/rem/em value above 600 px and no background picture / video / moving background → `min-height:min(<value>, 100svh)` (never taller than the phone screen; browsers without svh keep the value). | `phoneAutoDeclarations` |

Why `max(threshold, …)` and not `max(16px, …)`: a floor below the threshold would make a 33 px value end up smaller on phones (17 px) than a 32 px one (32 px). With the floor at the threshold a bigger value never gets smaller than a smaller one.

## Real problems (fixed)

| # | file:line | problem | fix |
|---|---|---|---|
| 1 | builder/compile-styles.ts (compileColumns) | A column without a phone width kept its desktop / tablet width: a 4-column row stayed 4 tiny columns at 360 px. | Phones get the full row unless a phone width is set (rule above). |
| 2 | builder/page-renderer.tsx `imageSizes`, `Columns` | Phone `sizes` followed the tablet width (a 25 % column asked for a 25vw picture on phones → blurry once stacked). | Column context carries the phone width that applies (`shownWidths`); `imageSizes` phone fallback 100. |
| 3 | features/store-builder/inspector/style-model.ts `widthAt`, column-resize.ts, arrange.ts, editor.tsx | Editor maths (drag handles, typed width, Same width) assumed phones inherit the tablet width. | `widthAt(…, phoneStacks)`: phone default 100 (origin default); header context keeps the old fallback (`phone-stacks.ts`). |
| 4 | features/store-builder/inspector/content-forms.tsx `ColumnInfo`, style-tab.tsx `ColumnWidthField` | Showed the phone width as "(as tablet)". | "100 % (full width on phones, auto)" and the hint "Full width on phones (auto): …" (en + bn). |
| 5 | builder/compile-styles.ts (styleDeclarations) | 64 px headings / 96 px section padding set on desktop applied unchanged on phones. | Text and spacing rules above. |
| 6 | builder/elements/b6-media.tsx:91 (gallery), b8a-people.tsx:30 (team, photo grid) | Phone column count fell back to the desktop count: a 4-across team (names, roles) at 360 px. | Phones: owner's phone count, else at most 2 (gallery, team) / 3 (photo grid); `sizes` follow. Editor phone choice reads "Auto: n on phones" (form-kit `DeviceColumnsField phoneMax`, b6-forms gallery). |
| 7 | storefront.css (.b-col) | A long word / URL in a heading or text could push the page wider than the phone. | `:where(.b-col) { overflow-wrap: break-word; }` (break-word, not anywhere: tables and rows keep their min sizes). |
| 8 | builder/elements/b6-media.tsx:275 (carousel dots), :166 (pause button) | 24 px / 36 px tap targets. | `pointer-coarse:size-10` (40 px on touch screens; desktop look unchanged). |
| 9 | builder/elements/site.tsx:246 (social icons, plain) | A 24 px plain icon is the whole tap target. | `pointer-coarse:min-h-10 min-w-10`. |
| 10 | builder/elements/b6-shop.tsx:294 (shop the look close) | 32 px close button. | `pointer-coarse:size-10`. |

## Checked, fine (no change)

- Pricing (`b8a-selling.tsx` PLAN_GRID): one column below `md`.
- Counters (`b6-content.tsx:368`): `repeat(auto-fit, minmax(9rem, 1fr))` → 2 per row at 360 px.
- Tabs (`b6-content.tsx:120`): tab row wraps (`flex-wrap`), vertical tabs stack below `md`; tabs `min-h-11`.
- Icon box / icon list: flex, wraps; text links in lists are inline (target-size exempt).
- Steps, trust badges, spotlight, promo card, recently viewed, flash sale, review wall, delivery promise: mobile-first grids (`sm:` / `md:` / `lg:` columns).
- Forms / order form: one column, two only from `sm` / container `@lg`; checkboxes inside `min-h-11` labels.
- Countdown: inline style wraps; boxes stacked.
- Comparison table (`b8a-selling.tsx:313`), chart data table: inside `overflow-x-auto` regions; store hours table is 2 columns, `max-w-md`.
- Marquee `whitespace-nowrap`, logo carousel: inside clipped strips by design.
- Text effects (`.b-te-word` nowrap): single words, `.b-te` has `max-width:100%`.
- Scroll story: sticky layout only on desktop (`storyLayout`), stacked on phones; its dots exist only in the sticky layout.
- Horizontal gallery: swipe row on phones, items `min(var(--b-hg-w), 80cqw)`.
- Before / after: 44 px handle. Image carousel arrows 40 px.
- Wrapped store sections (hero slider, banner grid, product grid / carousel, features strip, testimonials…): store components, mobile-first (R1 audit).
- Product listing (b14): its own phone column count (default 2).
- Page-check speed (`features/store-builder/page-check-speed.ts:156`): already sizes phone pictures for a full-width 390 px phone — agrees with stacking.

## Open / not done

- Section min height with a background picture / video / moving background is kept on phones (a hero needs its height); vh values are untouched.
- `em` sizes are converted with 16 px; inside a parent with a bigger font the phone size is a little smaller than 70 %.
- Fixed `size.width` / `size.height` of non-picture elements are not scaled on phones (R1's `max-width:100%` keeps them inside the column).
- Letter spacing and line height are not scaled.
