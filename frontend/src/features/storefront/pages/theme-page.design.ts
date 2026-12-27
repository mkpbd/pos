import { fields, header, inPlace, needed, part, row, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'
import type { AppFieldDefinition } from '@/features/app-designs/define-page'

/** A card of the page (`FoldHead`). On a phone its title opens and closes it, so the title stays. */
const fold = (label: AppFieldDefinition['label'], entries: Parameters<typeof part>[1] = {}, more?: Parameters<typeof part>[2]) =>
  part(label, { title: needed('appDesigns.field.heading', { fixed: true }), intro: inPlace('appDesigns.field.intro'), ...entries }, more)

/**
 * /storefront/theme. What the page builder's “Site styles” has too (colours, fonts, sizes, buttons,
 * product page) can be left out; the other cards are the only place for their settings, so they stay.
 * What is left out keeps what is saved, and comes back when it is refused.
 */
export const themeParts: PageParts = {
  header: header(),
  // 16 px above the menu, where the rest of the page has 24.
  tabs: tabs(undefined, { gap: 0 }),
  // The page's menu: it stays in view, and names the cards the design has.
  sections: part('storeTheme.sections'),
  // It also says that the theme loads, or that it could not.
  preset: fold('storeTheme.preset.title', {
    view_store: inPlace('storeTheme.preset.viewStore'),
    apply: needed('storeTheme.preset.apply', { fixed: true }),
  }, { required: true }),
  status: part('storeTheme.status.label', {
    state: needed('appDesigns.theme.state', { words: false, fixed: true }),
    note: inPlace('appDesigns.theme.liveNote', { words: false }),
    schedule: needed('appDesigns.theme.schedule', { words: false, fixed: true }),
  }, { required: true }),
  palettes: fold('storeTheme.palettes.title'),
  colours: fold('storeTheme.colours.title', {
    primary: 'storeTheme.color.primary',
    accent: 'storeTheme.color.accent',
    canvas: 'storeTheme.color.canvas',
    surface: 'storeTheme.color.surface',
    text: 'storeTheme.color.text',
    heading: 'storeTheme.color.heading',
    button: 'storeTheme.color.button',
    button_foreground: 'storeTheme.color.button_foreground',
    button_hover: 'storeTheme.color.button_hover',
    border: 'storeTheme.color.border',
    link: 'storeTheme.color.link',
    sale: 'storeTheme.color.sale',
    highlight: 'storeTheme.color.highlight',
    on_coloured: inPlace('storeTheme.colours.onColoured'),
    primary_foreground: inPlace('storeTheme.color.primary_foreground'),
    accent_foreground: inPlace('storeTheme.color.accent_foreground'),
    readability: inPlace('storeTheme.contrast.title'),
  }),
  store_palette: fold('storeTheme.storePalette.title', { add_colour: inPlace('storeTheme.storePalette.add') }),
  fonts: fold('storeTheme.fonts.title', {
    heading_font: 'storeTheme.font.heading',
    body_font: 'storeTheme.font.body',
    bangla: inPlace('storeTheme.font.bangla', { help: true }),
    bangla_heading_font: inPlace('storeTheme.font.banglaHeading'),
    bangla_body_font: inPlace('storeTheme.font.banglaBody'),
    bangla_line_height: inPlace('storeTheme.font.banglaLine'),
    bangla_scale: inPlace('storeTheme.font.banglaSize'),
    preview: inPlace('storeTheme.font.preview'),
    own_fonts: inPlace('storeTheme.fonts.own', { words: false }),
  }),
  sizes: fold('storeTheme.sizes.title', {
    reset: inPlace('storeTheme.sizes.reset'),
    body_size: 'storeTheme.sizes.body',
    heading_scale: 'storeTheme.sizes.scale',
    line_height: 'storeTheme.sizes.lineHeight',
    mobile_scale: 'storeTheme.sizes.mobile',
    letter_spacing: 'storeTheme.sizes.spacing',
    heading_weight: 'storeTheme.sizes.weight',
    preview: inPlace('storeTheme.preview.label', { words: false }),
  }),
  buttons: fold('storeTheme.buttons.title', {
    button_style: 'storeTheme.buttons.shape',
    card_radius: 'storeTheme.buttons.radius',
  }),
  logo: fold('storeTheme.branding.title', {
    ...fields({
      logo_media_id: { label: 'storeTheme.branding.logo', help: undefined },
      favicon_media_id: { label: 'storeTheme.branding.favicon', help: undefined },
      logo_height: 'storeTheme.branding.logoSize',
    }),
    reset_height: inPlace('storeTheme.branding.logoSizeReset'),
  }, { required: true }),
  logo_colours: fold('storeTheme.logoCard.title', {
    get_colours: needed('storeTheme.logo.get', { fixed: true }),
    // It asks for a logo while there is none.
    another: inPlace('storeTheme.logo.another', { words: false }),
    use_colours: needed('storeTheme.logo.use', { fixed: true }),
  }),
  width: fold('storeTheme.width.title', fields({
    full_width: 'storeTheme.width.full',
    sticky_header: { label: 'storeTheme.width.sticky', help: undefined },
    // Its help text says when it is not used.
    container_width: needed('storeTheme.width.content', { help: undefined }),
    size_guide_width: 'storeTheme.width.sizeGuide',
  }), { required: true }),
  layout: fold('storeTheme.layout.title', fields({
    top_bar: 'storeTheme.layout.top_bar',
    header_style: 'storeTheme.layout.header_style',
    hero_style: 'storeTheme.layout.hero_style',
    card_style: 'storeTheme.layout.card_style',
    footer_style: 'storeTheme.layout.footer_style',
    heading_case: 'storeTheme.layout.heading_case',
  }), { required: true }),
  dark_mode: fold('storeTheme.darkMode.title', fields({
    mode: needed('storeTheme.darkMode.label', { help: undefined }),
    preview: { label: 'storeTheme.darkMode.preview', help: undefined },
  }), { required: true }),
  effects: fold('storeTheme.cart.title', {
    add_to_cart: needed('storeTheme.cart.animation'),
    button_feedback: { label: 'storeTheme.cart.feedback', help: true },
    preview: inPlace('storeTheme.actions.preview', { words: false }),
    play: inPlace('storeTheme.cart.play'),
  }, { required: true }),
  product: fold('storeTheme.product.title', {
    reset: inPlace('storeTheme.product.reset'),
    gallery: 'storeTheme.product.photos',
    thumbnails: { label: 'storeTheme.product.small', help: true },
    sticky_summary: { label: 'storeTheme.product.sticky', help: true },
    details: 'storeTheme.product.details',
    preview: inPlace('storeTheme.actions.preview'),
  }),
  announcement: fold('storeTheme.announcement.title', fields({
    announcement_enabled: needed('storeTheme.announcement.show', { help: undefined }),
    // Its help text says that it is not shown now.
    announcement_text: needed('storeTheme.announcement.text', { help: undefined }),
    announcement_translations: wordless('appDesigns.field.translations', { help: undefined }),
    announcement_link: 'storeTheme.announcement.link',
    announcement_background: { label: 'storeTheme.announcement.background', help: undefined },
    announcement_foreground: { label: 'storeTheme.announcement.foreground', help: undefined },
    readability: wordless('storeTheme.announcement.contrast', { help: undefined }),
    announcement_starts_at: 'storeTheme.announcement.from',
    announcement_ends_at: 'storeTheme.announcement.until',
  }), { required: true }),
  footer: fold('storeTheme.footer.title', fields({
    footer_about: 'storeTheme.footer.about',
    footer_copyright: 'storeTheme.footer.copyright',
    footer_email: 'storeTheme.footer.email',
    footer_phone: 'storeTheme.footer.phone',
    footer_address: 'storeTheme.footer.address',
    facebook: 'appDesigns.theme.facebook',
    instagram: 'appDesigns.theme.instagram',
    youtube: 'appDesigns.theme.youtube',
    tiktok: 'appDesigns.theme.tiktok',
    twitter: 'appDesigns.theme.x',
    linkedin: 'appDesigns.theme.linkedin',
    payment_logos: { label: 'storeTheme.footer.paymentLogos', help: undefined },
  }), { required: true }),
  actions: part('appDesigns.theme.actions', {
    state: inPlace('appDesigns.theme.saved', { words: false }),
    history: 'storeTheme.actions.history',
    discard: 'storeTheme.actions.discard',
    preview: 'storeTheme.actions.preview',
    save: needed('storeTheme.actions.save'),
    publish: needed('storeTheme.actions.publish'),
  }, { required: true }),
  // It is saved by itself, straight to the live store.
  css: fold('storeTheme.css.title', {
    custom_css: needed('appDesigns.theme.css', { fixed: true }),
    save_css: needed('storeTheme.css.save', { fixed: true }),
  }, { required: true }),
}

export const themeLayout: PageLayout = { rows: [row('laptop', [50, 'announcement'], [50, 'footer'])] }
