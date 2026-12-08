# Page builder: how to make it easier (read-only analysis, 2026-12-05, branch phase-8-ai)

Method: I traced the code for 7 journeys. Nothing was run and no files were changed except this report. Paths are relative to `frontend/src/` unless they start with `backend/`.

## 1. Verdict

- Getting started is already strong: demo looks with "Use and publish now", the 4-question wizard, the tour, Easy mode, page check, undo and versions.
- What is still hard is the work after the first day:
  - **Wrong language.** The editor opens editing English even for a Bangla-default shop.
  - **Two kinds of hero.** On the hero sliders that every look uses, the picture and headline behave differently from the rest of the page.
  - **Hidden or separate parts.** Colours, fonts and the header are published apart from the page, and the header is not shown on the page canvas.
  - **No f-commerce links.** The link picker has no WhatsApp, call, Messenger or "jump to the order form".
  - **No phone editing.** The editor cannot be opened below 768 px at all.
- Easy mode trims only the Style and Advanced tabs. The Add panel (about 70 tiles) and the Content forms are the same as in full mode.
- **Docs are out of date.** Contrary to the brief, CHANGELOG and the plan doc, the editor's own text *is* translated:
  - `i18n/bn/builder-*.ts` hold about 99% Bangla (for example 666 of 672 lines in builder-editor), with BN3c tests such as `editor-bangla.test.tsx`;
  - this landed undocumented in commit c30e865 "update";
  - the CHANGELOG still says "the page-builder editor stays English" (CHANGELOG.md:26, :236).

## 2. Friction by journey (with evidence)

**J1 First visit → published home page.**
- Look → *Use and publish now* takes 3–4 clicks. The wizard takes about 8 clicks to a draft, plus 2 to publish. Both are good.
- **Risk:** a look publishes its demo texts unchecked, including made-up customer quotes. `site-default.json` and `site-grocery.json` each have a testimonials section with 3 quotes.
- No page check catches leftover sample text. The page-check codes in `page-check*.ts` have nothing for sample text, and neither does `backend/.../BuilderPageCheck.php`.

**J2 Hero picture / headline; brand colours.**
- **19 templates build their hero from `hero_slider` (banner records)**, including every look's hero. These cannot be edited on the page:
  - no inline text, because `SECTION_TRANSLATABLE_CONFIG` has no hero (`storefront/builder/registry.ts:65`);
  - double-click finds no text or picture target, so nothing happens (`canvas/use-canvas-editing.ts:137-160`);
  - a dropped photo goes to the **section background** behind the banner (`canvas/file-targets.ts:112-116`, which replaces only `image` and gallery types).
- The real path is: select → banner row *Edit* → banner dialog → title and picture (desktop and mobile) → Save → Publish. That is about 7–9 clicks, compared with 2 for a hero built from heading + image.
- **Colours and fonts** are reachable only from:
  - the bottom of *Page settings*, which shows when nothing is selected (`inspector/inspector.tsx:247-258`);
  - Ctrl+K;
  - a page-check fix.
- They are then published with a separate *Publish site styles* (`site-styles.tsx`). The page's publish dialog does not mention unpublished styles (`dialogs.tsx:145-205`).

**J3 Product section for one category; reorder.**
- The steps are: Add (about 70 tiles, `add-panel.tsx`; no Easy filter) → Product grid → *Products* dropdown → "Category" → *Category* dropdown → type a title → type the "View all" address by hand (`features/storefront/components/catalog-section-fields.tsx:141-156`; it is a raw `Input`, not the link picker). That is about 8 steps.
- The fields are a 2-column grid (`sm:grid-cols-2`) inside the 320 px inspector, so they are cramped.
- Reordering is fine (mini toolbar, Layers, drag).

**J4 Phones.**
- The editor opens in desktop view (`store.ts:185`). At 1280 px the canvas is about 628 px wide: 1280 minus rail 44, panel `w-72` and inspector `w-80` (`editor.tsx:1757`, `:1928`). The desktop frame is therefore drawn at about 0.49×.
- Easy mode writes to every device (`easy/easy-controls.tsx` EasyDeviceNote).
- "Show on phone / computer" and the show-from / until schedule sit in the Advanced tab, which Easy mode hides (`inspector/inspector.tsx:381`, `inspector/advanced-tab.tsx:43-92`).

**J5 Eid landing with order form.**
- The new-landing dialog and templates are good, and phones get a sticky "Order now" bar (`storefront/landing/order-now.tsx`).
- A button **cannot be pointed at the order form or a section**:
  - the link picker offers store / pages / categories / brands / blog only (`inspector/fields.tsx:43-66`);
  - the backend accepts only `/path` or http(s) links, so no `#anchor` and no `tel:` (`backend/app/Modules/Storefront/Domain/LinkTarget.php`).
- No WhatsApp or Messenger link either, although the store's `whatsapp_number` is in the bootstrap (`backend/.../StorefrontBootstrap.php:191`).
- When the campaign ends, nothing warns that the countdown is over.

**J6 Fix a mistake, publish or schedule.**
- Undo, history, versions, compare, page check and publish later all exist and are solid.
- **Gap:** one Publish does not cover the page's dependencies (site styles, a header that was just edited).

**J7 Daily small edits.**
- Hiding a section is 2 clicks (mini toolbar). Changing a text is select → *Edit text* / double-click → Publish.
- **But:**
  - below 768 px there is a "use a bigger screen" notice instead of the editor (`pages/editor-page.tsx:16-50`);
  - the announcement / offer bar lives in the header, a separate document that the page canvas does not draw (`canvas/canvas-app.tsx:422-441`; the `page` case has no header or footer). Owners won't find it from the home page.

**Cross-cutting.**
- **Words**
  - **English defaults:** new elements default to English text: "Your heading", "Write something.", "Shop now" (`inspector/create-element.ts:30-32`, `registry.ts:89,103`).
  - **Templates link to pages that may not exist:** `/pages/about-us` (7 links in 8+ templates) and `/pages/contact`, `/pages/faq`. The wizard prunes broken links (`BuildPageWizard.php:486`) but template insert does not (`TemplateReferences.php`).
  - **Tour wording:** the tour says "Click any heading … and type". Editing actually needs double-click, Enter or *Edit text* (`easy/tour-steps.ts:25`).
  - **Tour content:** one of 6 tour steps is "Motion"; colours and fonts are not in the tour (`easy/tour-steps.ts:35`).
  - **Bangla words:** the tour uses অংশ / উপাদান while the UI uses সেকশন (184×), এলিমেন্ট (51×) and গ্লোবাল (59×).
- **Language**
  - The edit language always starts as English (`store.ts:186`). The switch is inside the View menu (`toolbar.tsx:268`).
  - The store's `default_locale` is ignored by the builder.
  - Bangla text sits in a secondary "বাংলা" box under the English fields (`inspector/fields.tsx:286`).
  - There is no "N texts have no Bangla" check and no page-wide translate. AI translate exists only per element or section (`inspector/ai-writer-model.ts:21`).
- **Templates**
  - 24 `bd-*` and 40 section templates have no picture; they show sketch thumbnails.
  - Insert is blind: there is no preview first (`templates/templates-panel.tsx`).
- **Hard-coded English**
  - The command box (`command-box.tsx:17,100-101`).
  - Canvas fallback strings (`canvas/canvas-app.tsx:369,444`).

## 3. Ranked recommendations (impact ÷ effort)

### Quick wins (S)

1. **Edit in the shop's main language.**
   - **Change:** when `bangla_enabled` and `default_locale = bn`, start `editLocale` as `bn`. Put an "Editing: বাংলা | English" chip in the toolbar instead of the View menu.
   - **Why:** stops "I changed it but my shop still shows the old text".
   - **Files:** `store.ts`, `editor.tsx`, `toolbar.tsx`.
   - **Backend:** none.
2. **f-commerce links in the link picker.**
   - **Change:**
     - add "WhatsApp chat" (wa.me from `whatsapp_number`), "Facebook / Messenger" (from footer social), "Call us" (`tel:`), "Cart", "Checkout", "Order form on this page" and "A section on this page" (anchors);
     - make the Eid / order templates' top button point at the order form.
   - **Why:** Bangladeshi buyers order by WhatsApp or phone.
   - **Files:** `inspector/fields.tsx`, `LinkTarget.php` + tests, templates.
   - **Backend:** yes, small (allow `tel:` and `#anchor`).
3. **Product grid in one go.**
   - **Change:**
     - one "Which products" select: Best sellers / New / On sale / each category / Hand-picked;
     - picking a category fills an empty title and the "View all" link;
     - replace the raw "View all" input with `LinkField`;
     - one column in the inspector.
   - **Files:** `features/storefront/components/catalog-section-fields.tsx`.
   - **Backend:** none.
4. **Page check: "Sample text left" and "Countdown has ended".**
   - **Change:**
     - flag default placeholder texts and unchanged template quotes;
     - flag a countdown `ends_at` that has passed, with fixes "Edit" / "Hide section";
     - show a warning in the publish summary.
   - **Why:** protects trust; no fake reviews go live.
   - **Files:** `page-check.ts` (pure) + texts.
   - **Backend:** none.
5. **Defaults in the editing language.**
   - **Change:** with Bangla editing, new elements get Bangla defaults ("আপনার শিরোনাম", "এখনই কিনুন").
   - **Files:** `inspector/create-element.ts`.
   - **Backend:** none.
6. **Colours & fonts button.**
   - **Change:** a palette item in the rail or toolbar opens Site styles.
   - **Why:** "how do I change my colours" is currently hidden.
   - **Files:** `editor.tsx`, `left-rail.tsx`.
   - **Backend:** none.
7. **Easy mode opens sensibly at 1280–1366 px.**
   - **Change:** open in phone view at 1:1 (most buyers use phones), and open the left panel on Sections (templates) instead of the element grid.
   - **Files:** `store.ts`, `editor.tsx`.
   - **Backend:** none.
8. **Tour and tips wording.**
   - **Change:**
     - step 2: "Double-click (or press Edit text)…";
     - replace the Motion step with "Your colours & fonts";
     - one Bangla glossary for section / element / global (or call "global section" "সব পাতায় একই অংশ").
   - **Files:** `easy/tour-steps.ts`, `i18n/bn/builder-*.ts`, `i18n/GLOSSARY.md`.
   - **Backend:** none.
9. **Template links that exist.**
   - **Change:** on template insert, re-point links to missing pages to `/shop` (reuse the wizard's `brokenLink`).
   - **Files:** `backend/.../Templates/TemplateReferences.php` or the apply action, plus tests.
   - **Backend:** yes, small.
10. **Leftover English and docs.**
    - **Change:**
      - translate the command box and canvas fallbacks;
      - record BN3c in CHANGELOG and STORE_BUILDER_PLAN;
      - offer an in-editor admin-language switch (today the editor follows the back-office language only).
    - **Backend:** none.

### Next phase (M)

11. **Hero banners behave like pictures.**
    - **Change:**
      - a drop on a hero slider or banner grid replaces that banner's picture (copy-on-write through the existing `editPageBanner`);
      - double-click opens the banner form;
      - show its headline as an editable field in the Content tab.
    - **Files:** `canvas/file-targets.ts`, `canvas/use-canvas-editing.ts`, `use-file-drop.ts`, `inspector/wrapped-form.tsx`.
    - **Backend:** none or small.
12. **Publish everything this page needs.**
    - **Change:** the publish dialog lists "Also publish: colours & fonts (changed) · Header (changed)" as ticked boxes, and publishes them in order.
    - **Files:** `dialogs.tsx`, `editor.tsx`, `publishing-api.ts`.
    - **Backend:** optional. An atomic multi-publish endpoint could reuse publish-all.
13. **Header and footer around the page.**
    - **Change:** draw the store header and footer dimmed and read-only on page canvases, with an "Edit header" chip that opens the header document. The offer bar is then findable.
    - **Files:** `canvas/canvas-app.tsx`, `canvas/protocol.ts`, `editor.tsx`.
    - **Backend:** maybe. It needs the header and footer content in the canvas payload.
14. **Easy mode really easy.**
    - **Change:**
      - **Add panel:** show about 30 everyday elements, with a "Show all" link. Hide custom HTML, chart, scroll story, illustration, animated icon, inner row, spacer and map.
      - **Advanced Content groups:** collapse them.
      - **Mini toolbar:** add *Hide on phones / computers* and *Show until…*.
    - **Files:** `add-panel.tsx`, `mini-toolbar.tsx`, `inspector/inspector.tsx`, `easy/ease-store.ts`.
    - **Backend:** none.
15. **Bangla completeness check + "Translate the whole page".**
    - **Change:** a page-check item "N texts have no Bangla" whose fix runs the existing AI translate section by section, as one undo step.
    - **Files:** `page-check.ts`, `inspector/ai-writer*`, `editor.tsx`.
    - **Backend:** none; the AI endpoint exists, though cost and limits need a look.
16. **See templates before inserting.**
    - **Change:** real thumbnails for the 64 picture-less templates (screenshots generated by a script), or a ghost preview on the canvas when hovering.
    - **Files:** `templates/template-thumbnail.tsx`, `backend/resources/builder-templates` assets.
    - **Backend:** assets only.
17. **Roomier shell at 1280–1366 px.**
    - **Change:** auto-hide the left panel after an insert. The inspector can collapse into a narrow strip or overlay. A "focus" key hides both panels.
    - **Files:** `editor.tsx`, `left-rail.tsx`.
    - **Backend:** none.

### Bigger bets (L)

18. **Quick edit from a phone (below 768 px).**
    - **Change:** a simple list of the page's sections, each with show/hide and its texts, Bangla included. Picture replace from the camera or gallery, and Publish.
    - **Why:** owners live on their phones, and today the editor is blocked there.
    - **How:** reuse the inspector fields and the existing save / publish API.
    - **Files:** a new `pages/quick-edit*`, the `editor-page.tsx` route.
    - **Backend:** none.
19. **Bangla-first editing model.**
    - **Change:** for Bangla-default shops the inspector's main fields edit Bangla, and English becomes the optional box. Inline edit, AI and the page check follow.
    - **Files:** `inspector/fields.tsx`, `inline-edit.ts`, forms, `validate.ts`.
    - **Backend:** review the base-locale rules.

## 4. Suggested phases

- **B24a "Speak the shop's language" (S, about 1 phase).** Items 1, 2, 3, 5, 6, 7, 8, 10.
  - Backend: `LinkTarget` (`tel:`, `#anchor`).
  - Tests: link picker, locale default, catalog fields, Bangla leftovers.
- **B24b "Catch mistakes, publish everything" (S+M).** Items 4, 9, 12, 13, 15.
  - Backend: template link re-pointing, plus an optional multi-publish.
- **B24c "Easy mode, really" (M).** Items 11, 14, 16, 17.
- **B24d "Edit from your phone" (L).** Item 18. Item 19 can follow as B24e once B24a's locale default has been used for a while.

Not changed: no code was edited and no tests were run. Evidence comes from reading the code, so step counts are estimates.
