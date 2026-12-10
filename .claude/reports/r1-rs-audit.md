# R1 / RS audit — online store + page-builder renderer on phones (360/390/414, 768)

Code-only audit (no browser). Paths under `frontend/src/storefront/`.

## Real problems (fixed)

| # | file:line | problem | fix |
|---|-----------|---------|-----|
| 1 | sections/hero-slider.tsx:59 | Hero box is a fixed `h-[20rem]` / `h-[26rem]` on phones; the picture is `object-cover`, so a wide Canva banner (16:9, 3:1) with baked-in text is cut to a narrow middle strip on a 360 px phone. Same for the `sale` hero style (same component). | Below 768 px the box takes the shape of the picture phones get (phone picture, else the desktop one), clamped 4:5 … 3:1. Image-only slides `object-contain` on phones (whole picture always). Slides with overlay text keep `object-cover` and a minimum height = today's phone height, so text never overflows. Desktop heights unchanged. |
| 2 | sections/hero-slider.tsx:98 | Slider arrows/dots sit on top of the picture (bottom-4); on a short phone banner they cover the baked-in text. | On phones the controls sit in a strip under the picture; from 768 px unchanged (overlaid). |
| 3 | sections/hero-slider.tsx:177 | Hero tiles (`tiles` style) force `aspect-[4/3]` (or `16/7` for one tile) on phones with `object-cover` → text in the picture cut off. | Phones: the tile follows the shown picture's shape (clamped), whole picture; `md:` shapes unchanged. |
| 4 | sections/banner-grid.tsx:183,214 | Grid tiles are `aspect-[4/3]` + `min-h-56` (split layout: only `min-h-56`) with `object-cover` → portrait/wide phone banners cropped on 1-column phones. | Below 640 px (1 column) the tile follows the shown picture's shape (clamped); image-only tiles show the whole picture; tiles with overlay text keep `min-h-56`. `sm:`+ unchanged. |
| 5 | popup/popup-banner.tsx:39 | Popup picture `max-h-[50dvh] w-full object-cover`: a tall (4:5, 9:16) popup picture is cropped top/bottom on phones. | `object-contain` (whole picture inside the same max height). |
| 6 | sections/banner-content.tsx:25, popup/popup-banner.tsx:30 | Phone `<source>` has no `width`/`height` → the `<img>` reserves the desktop picture's shape until the phone picture loads (layout jump). | `width`/`height` of the phone picture on the `<source>`. |
| 7 | catalog/product-gallery.tsx:95 | Thumbnails are a 5-column grid that wraps into extra rows with many pictures (pushes the buy box down on phones); brief asks for a horizontal strip. | Below 768 px: one horizontally scrolling row (5 visible, same size as today); `md:` grid / side rail unchanged. |
| 8 | builder/page-renderer.tsx:330 | Builder image with a style height but no aspect: `<img>` is `h-auto` inside a fixed-height box → empty gap or bottom cut; the `fit` setting is ignored. | With a height (any device) the picture fills the box with its `fit` (cover/contain); without a height it stays `h-auto`. |
| 9 | builder/compile-styles.ts (compileElement) | A computer/tablet height on a picture element (image, gallery, carousel, before/after, photo grid, team, horizontal gallery, scroll story) also applies on phones: a 500 px-tall box at 360 px width → heavy crop; with an aspect ratio + height the box is ratio-wide (e.g. 889 px) → sideways scroll. | When there is no phone height, phones get `height:auto` (the box follows its aspect ratio / the picture). A phone height set in the builder still wins. |
| 10 | storefront.css (.b-col) | Element widths in px (`size.width: 600px`) exceed the column/screen on phones → sideways scroll. | `:where(.b-col) > [data-b] { max-width: 100% }` (zero-specificity wrapper, so a builder `max_width` still wins). |
| 11 | storefront.css (.sf-frame) | Last-resort guard for anything else wider than the screen. | `.sf-frame { overflow-x: clip }` (clip, not hidden: sticky header keeps working), together with 9/10. |

## Checked, fine (no change)

- Product cards (product-card, card variants, arched): fixed ratio box (`aspect-square`, `4/5`, `3/4`), `object-contain` default, `object-cover` only for card styles that choose it; 2 columns on phones (`listingGridClasses` mobile 1|2, product sections `grid-cols-2`). No stretching.
- Product main picture: `ProductImage` aspect-square contain; lightbox is full-screen `object-contain`.
- Builder gallery / image carousel / before-after / team / photo grid / scroll story: `aspect-ratio` box + `object-cover` or `h-auto`; no squash.
- Builder hero_slider / banner_grid elements render the store `HeroSlider` / `BannerGrid` → fixes 1–6 apply.
- Section backgrounds: `style.mobile.background` (phone picture) is compiled into the phone media query → used. Parallax / background-scroll layers inherit it.
- Ticker / marquee / logo strip / product rail: clipped or scroll containers.
- Size guide, compare table, chart tables: `overflow-x-auto`.
- Columns: tablet/mobile widths fall back to the wider device by design; the editor's layouts set `mobile: 100`. Not changed.

## Open (not done this phase)

- Builder `image` element and section/inner-row background **without** a separate phone picture prop: no phone picture exists for the image element (sections can use `style.mobile.background`). Adding props is out of scope (brief).
- Between 640–767 px the banner grid is 2 columns at 4:3 while the phone `<source>` is used (same as before).
- Background video poster (`section-layers.tsx:102`) has no phone variant.
