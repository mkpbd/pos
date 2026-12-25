/*
 * Element types of the builder, mirroring the backend ElementRegistry (GET
 * /storefront/builder/elements): group, label, translatable props, prop defaults and whether the
 * type holds columns. The editor (B2) reads the server's copy; the storefront uses this one to
 * know which types it can draw.
 */

import { CHECKOUT_PART_TYPES, isCheckoutPartType, standardPartFields, type CheckoutPartType } from './templates/checkout-parts'
import { CART_PART_DEFAULTS, CART_PART_TEXT_LIMITS, CART_PART_TYPES, isCartPartType, type CartPartType } from './templates/cart-parts'
import { isListingPartType, LISTING_PART_DEFAULTS, LISTING_PART_TEMPLATES, LISTING_PART_TYPES, type ListingPartType } from './templates/listing-parts'
import { isPagePartType, PAGE_PART_DEFAULTS, PAGE_PART_TEXT_LIMITS, PAGE_PART_TYPES, pagePartGroup, pagePartTemplate, type PagePartType } from './templates/page-parts'
import { isOrderPartType, ORDER_PART_TEXT_LIMITS, ORDER_PART_TYPES, standardOrderFields, type OrderPartType } from './templates/order-parts'
import { APP_PART_TYPE } from './app/app-parts'
import { isWrappedSectionType, NODE_ID, WRAPPED_SECTION_TYPES } from './node-types'
import type { DocumentContext, ElementType, FormField, FormFieldKind, ProductPageElement, WrappedSectionType } from './types'
import { TEMPLATE_CORE_ELEMENT, type StoreTemplateKey } from './templates/types'

export { isWrappedSectionType, NODE_ID, WRAPPED_SECTION_TYPES }

/** B4: `site` = header / footer parts (logo, menu, account, cart, social icons, …). B6: `media` (gallery, carousels, map). */
export type ElementGroup = 'layout' | 'content' | 'media' | 'commerce' | 'marketing' | 'site' | 'product' | 'checkout' | 'order' | 'cart' | 'listing' | 'post' | 'not_found' | 'app'

export type ElementMeta = {
  type: ElementType
  group: ElementGroup
  label: string
  /**
   * Props (and, for wrapped sections, config fields) that can be translated per locale. A nested
   * prop is named with a dot (`primary.label` of a call to action).
   */
  translatable: readonly string[]
  /** Props after normalize when nothing was set. */
  props: Readonly<Record<string, unknown>>
  children: 'columns' | null
  /** B4: the document contexts the type may be used in. */
  allowed_in: readonly DocumentContext[]
}

type BaseMeta = Omit<ElementMeta, 'allowed_in'>

/** The homepage section config defaults (backend SectionType::defaults). */
const SECTION_CONFIG_DEFAULTS: Record<WrappedSectionType, Record<string, unknown>> = {
  hero_slider: { autoplay_seconds: 6, height: 'large' },
  banner_grid: { layout: '3-col' },
  rich_text: { body_html: '', alignment: 'left', width: 'narrow', background: null },
  features_strip: { items: [], background: null },
  testimonials: { items: [], background: null },
  newsletter: { text: null, button_label: 'Subscribe', image_media_id: null, background: '#c2410c', foreground: '#ffffff' },
  product_carousel: { source: 'featured', category_id: null, limit: 8, view_all_url: null },
  product_grid: { source: 'featured', category_id: null, limit: 8, columns: 4, view_all_url: null },
  product_tabs: { tabs: [], limit: 8 },
  category_strip: { source: 'top_level', limit: 8 },
  brand_strip: { source: 'all', limit: 12 },
  hot_deals: { promotion_id: null, limit: 8, view_all_url: null },
  blog_posts: { category_id: null, limit: 3, view_all_url: '/blog' },
}

/** Translatable config fields per section type (backend SectionType::translatableConfigFields). */
const SECTION_TRANSLATABLE_CONFIG: Partial<Record<WrappedSectionType, readonly string[]>> = {
  rich_text: ['body_html'],
  newsletter: ['text', 'button_label'],
}

const SECTION_META: Record<WrappedSectionType, { group: ElementGroup; label: string }> = {
  hero_slider: { group: 'marketing', label: 'Hero slider' },
  banner_grid: { group: 'marketing', label: 'Banner grid' },
  rich_text: { group: 'content', label: 'Text block' },
  features_strip: { group: 'marketing', label: 'Features strip' },
  testimonials: { group: 'marketing', label: 'Testimonials' },
  newsletter: { group: 'marketing', label: 'Newsletter sign-up' },
  product_carousel: { group: 'commerce', label: 'Product carousel' },
  product_grid: { group: 'commerce', label: 'Product grid' },
  product_tabs: { group: 'commerce', label: 'Product tabs' },
  category_strip: { group: 'commerce', label: 'Category strip' },
  brand_strip: { group: 'commerce', label: 'Brand strip' },
  hot_deals: { group: 'marketing', label: 'Hot deals' },
  blog_posts: { group: 'content', label: 'Blog posts' },
}

const BASIC: BaseMeta[] = [
  { type: 'heading', group: 'content', label: 'Heading', translatable: ['text', 'text_effect.words.*'], props: { text: 'Heading', level: 2, link: null }, children: null },
  { type: 'text', group: 'content', label: 'Text', translatable: ['html', 'text_effect.words.*'], props: { html: '<p>Write something here.</p>' }, children: null },
  {
    type: 'image',
    group: 'content',
    label: 'Image',
    translatable: ['alt'],
    props: { media_id: null, alt: '', link: null, aspect: 'auto', fit: 'cover' },
    children: null,
  },
  {
    type: 'button',
    group: 'content',
    label: 'Button',
    translatable: ['label'],
    props: { label: 'Shop now', link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false },
    children: null,
  },
  { type: 'spacer', group: 'layout', label: 'Spacer', translatable: [], props: {}, children: null },
  {
    type: 'divider',
    group: 'layout',
    label: 'Divider',
    translatable: [],
    props: { line: 'solid', thickness: 1, width: 100, color: 'theme:border', align: 'center' },
    children: null,
  },
  { type: 'inner_row', group: 'layout', label: 'Inner row', translatable: [], props: {}, children: 'columns' },
]

/**
 * B4 elements (contract §2). Defaults are what normalize keeps when nothing was set; a video
 * (url) and a promo card (product) are invalid until set up, a countdown until it has an end or a
 * promotion, a discount until it has a promotion, a menu until it has a menu.
 */
const B4: BaseMeta[] = [
  {
    type: 'video',
    group: 'content',
    label: 'Video',
    translatable: ['title'],
    props: { url: '', provider: 'youtube', video_id: '', title: '', aspect: '16:9', autoplay: false, start: 0 },
    children: null,
  },
  { type: 'icon', group: 'content', label: 'Icon', translatable: ['label'], props: { name: 'star', size: 32, color: null, label: '', link: null }, children: null },
  {
    type: 'countdown',
    group: 'marketing',
    label: 'Countdown',
    translatable: ['title', 'expired_text'],
    props: { source: 'date', ends_at: null, promotion_id: null, title: '', expired_text: '', style: 'boxes' },
    children: null,
  },
  {
    type: 'discount',
    group: 'marketing',
    label: 'Discount',
    translatable: ['title', 'text', 'button_label'],
    props: { promotion_id: null, title: '', text: '', show_code: true, button_label: 'Shop now', link: { url: '/shop' } },
    children: null,
  },
  {
    type: 'cta',
    group: 'marketing',
    label: 'Call to action',
    translatable: ['title', 'text', 'primary.label', 'secondary.label', 'text_effect.words.*'],
    props: { title: 'Ready when you are', text: '', primary: { label: 'Shop now', link: { url: '/shop' } }, secondary: null, align: 'center' },
    children: null,
  },
  {
    type: 'search_box',
    group: 'commerce',
    label: 'Search box',
    translatable: ['placeholder', 'button_label'],
    props: { placeholder: 'Search products', button_label: '' },
    children: null,
  },
  {
    type: 'promo_card',
    group: 'commerce',
    label: 'Promoted product',
    translatable: ['badge', 'title', 'text', 'button_label'],
    props: { product_id: null, badge: '', title: null, text: '', button_label: 'Shop now' },
    children: null,
  },
  { type: 'logo', group: 'site', label: 'Logo', translatable: [], props: { height: 48, link: { url: '/' } }, children: null },
  { type: 'menu', group: 'site', label: 'Menu', translatable: [], props: { menu_id: null, layout: 'horizontal', show_children: 'dropdown' }, children: null },
  { type: 'account_link', group: 'site', label: 'Account', translatable: [], props: { show_label: false }, children: null },
  { type: 'wishlist_link', group: 'site', label: 'Wishlist', translatable: [], props: { show_label: false }, children: null },
  { type: 'cart_icon', group: 'site', label: 'Cart', translatable: [], props: { show_count: true, show_total: false }, children: null },
  { type: 'language_switch', group: 'site', label: 'Language switch', translatable: [], props: { style: 'links' }, children: null },
  { type: 'announcement', group: 'site', label: 'Announcement', translatable: [], props: {}, children: null },
  { type: 'social_icons', group: 'site', label: 'Social icons', translatable: [], props: { size: 24, style: 'plain', color: null }, children: null },
  { type: 'payment_icons', group: 'site', label: 'Payment icons', translatable: [], props: { height: 24 }, children: null },
  {
    type: 'contact_block',
    group: 'site',
    label: 'Contact details',
    translatable: [],
    props: { show_phone: true, show_email: true, show_address: true, layout: 'stacked' },
    children: null,
  },
  { type: 'copyright', group: 'site', label: 'Copyright', translatable: ['text'], props: { text: null }, children: null },
  {
    type: 'newsletter_form',
    group: 'marketing',
    label: 'Newsletter form',
    translatable: ['title', 'text', 'button_label'],
    props: { title: 'Join our newsletter', text: '', button_label: 'Subscribe', layout: 'inline' },
    children: null,
  },
  { type: 'faq_list', group: 'content', label: 'FAQ list', translatable: ['title'], props: { title: null, style: 'accordion' }, children: null },
  { type: 'contact_form', group: 'content', label: 'Contact form', translatable: ['title'], props: { title: null, show_details: true }, children: null },
  { type: 'custom_html', group: 'content', label: 'Custom HTML', translatable: [], props: { html: '' }, children: null },
]

/**
 * B6 elements (contract §1). Item lists hold sample items where the element needs them to be
 * valid; elements that need a reference or an upload (gallery and carousel images, logos, the
 * category, the product, the shop-the-look image, the map address) are invalid until set up.
 * Translatable item fields are spelled `<list>.*.<field>` (stored as `<list>.<item_id>.<field>`);
 * chart labels `labels.*` (stored as `labels.<index>`).
 */
const B6: BaseMeta[] = [
  {
    type: 'accordion',
    group: 'content',
    label: 'Accordion',
    translatable: ['items.*.title', 'items.*.html'],
    props: { items: [{ id: 'item-1', title: 'A question shoppers ask', html: '<p>The answer.</p>' }], open_first: true, allow_multiple: false, style: 'boxed' },
    children: null,
  },
  {
    type: 'tabs',
    group: 'content',
    label: 'Tabs',
    translatable: ['items.*.title', 'items.*.html'],
    props: {
      items: [
        { id: 'tab-1', title: 'Details', html: '<p>Write something here.</p>' },
        { id: 'tab-2', title: 'Delivery', html: '<p>Write something here.</p>' },
      ],
      layout: 'horizontal',
    },
    children: null,
  },
  {
    type: 'icon_box',
    group: 'content',
    label: 'Icon box',
    translatable: ['title', 'text'],
    props: { icon: 'truck', title: 'Fast delivery', text: '', link: null, layout: 'top', icon_style: 'circle' },
    children: null,
  },
  {
    type: 'icon_list',
    group: 'content',
    label: 'Icon list',
    translatable: ['items.*.text'],
    props: { items: [{ id: 'item-1', icon: 'check', text: 'Fresh every day', link: null }], layout: 'vertical' },
    children: null,
  },
  { type: 'quote', group: 'content', label: 'Quote', translatable: ['text', 'author', 'role'], props: { text: 'Write the quote here.', author: '', role: '', style: 'card' }, children: null },
  { type: 'notice', group: 'content', label: 'Notice', translatable: ['title', 'text'], props: { tone: 'info', title: '', text: 'Write the notice here.', show_icon: true }, children: null },
  {
    type: 'counter',
    group: 'content',
    label: 'Counter',
    translatable: ['items.*.suffix', 'items.*.label'],
    props: { items: [{ id: 'item-1', value: 100, prefix: '', suffix: '+', label: 'Happy customers' }], animate: true },
    children: null,
  },
  {
    type: 'steps',
    group: 'content',
    label: 'Steps',
    translatable: ['items.*.title', 'items.*.text'],
    props: {
      items: [
        { id: 'step-1', title: 'Choose', text: '', icon: null },
        { id: 'step-2', title: 'Order', text: '', icon: null },
        { id: 'step-3', title: 'Enjoy', text: '', icon: null },
      ],
      layout: 'horizontal',
      numbered: true,
    },
    children: null,
  },
  {
    type: 'chart',
    group: 'content',
    label: 'Chart',
    translatable: ['title', 'description', 'labels.*', 'series.*.name'],
    props: {
      kind: 'column',
      title: '',
      description: '',
      labels: ['Jan', 'Feb', 'Mar'],
      series: [{ id: 'series-1', name: 'Sales', values: [10, 20, 30] }],
      unit: '',
      unit_position: 'after',
      y_starts_at_zero: true,
      show_values: 'none',
      show_legend: true,
      show_table: false,
      height: 320,
      data_source: 'manual',
      source_product_id: null,
    },
    children: null,
  },
  {
    type: 'gallery',
    group: 'media',
    label: 'Gallery',
    translatable: ['images.*.alt', 'images.*.caption'],
    props: { images: [], columns: { base: 3 }, aspect: 'square', lightbox: true, gap: 'md' },
    children: null,
  },
  {
    type: 'image_carousel',
    group: 'media',
    label: 'Image carousel',
    translatable: ['images.*.alt', 'images.*.caption'],
    props: { images: [], autoplay: 0, show_dots: true, show_arrows: true, aspect: '16:9' },
    children: null,
  },
  { type: 'logo_carousel', group: 'media', label: 'Logo carousel', translatable: ['logos.*.alt'], props: { logos: [], grayscale: true, speed: 'normal' }, children: null },
  { type: 'map', group: 'media', label: 'Map', translatable: ['query', 'title'], props: { query: '', title: '', height: 360, zoom: 15 }, children: null },
  {
    type: 'category_card',
    group: 'commerce',
    label: 'Category card',
    translatable: ['title', 'button_label'],
    props: { category_id: null, media_id: null, title: null, button_label: 'Shop now', layout: 'overlay' },
    children: null,
  },
  {
    type: 'product_spotlight',
    group: 'commerce',
    label: 'Product spotlight',
    translatable: ['badge'],
    props: { product_id: null, layout: 'image-left', show_description: true, badge: '' },
    children: null,
  },
  { type: 'shop_the_look', group: 'commerce', label: 'Shop the look', translatable: ['alt', 'title'], props: { media_id: null, alt: '', title: '', hotspots: [] }, children: null },
  {
    type: 'trust_badges',
    group: 'commerce',
    label: 'Trust badges',
    translatable: ['items.*.title', 'items.*.text'],
    props: {
      items: [
        { id: 'item-1', icon: 'truck', title: 'Fast delivery', text: '' },
        { id: 'item-2', icon: 'shield-check', title: 'Secure payment', text: '' },
        { id: 'item-3', icon: 'rotate-ccw', title: 'Easy returns', text: '' },
      ],
      style: 'row',
    },
    children: null,
  },
  { type: 'recently_viewed', group: 'commerce', label: 'Recently viewed', translatable: ['title'], props: { title: 'Recently viewed', limit: 8 }, children: null },
  {
    type: 'marquee',
    group: 'marketing',
    label: 'Marquee',
    translatable: ['items.*.text'],
    props: { items: [{ id: 'item-1', text: 'Free delivery on every order' }], speed: 'normal', direction: 'left', separator: 'dot' },
    children: null,
  },
]

/**
 * B8a elements (contract §1): selling blocks, trust & people, progress bars. Elements that need a
 * reference or an upload (before / after images, bundle products, photo grid images, a review
 * wall's product) are invalid until set up; the others hold sample content. Nested list fields
 * are spelled with one `*` per list (`plans.*.features.*.text`).
 */
const SAMPLE_WEEK = (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((day) => ({ day, closed: false, open: '10:00', close: '21:00' }))

const B8A: BaseMeta[] = [
  {
    type: 'pricing_table',
    group: 'commerce',
    label: 'Pricing table',
    translatable: ['plans.*.name', 'plans.*.price_text', 'plans.*.period', 'plans.*.description', 'plans.*.features.*.text', 'plans.*.button.label', 'plans.*.badge'],
    props: {
      plans: [
        {
          id: 'plan-1',
          name: 'Basic',
          price: null,
          price_text: 'Free',
          period: '',
          description: '',
          features: [{ id: 'feature-1', text: 'Feature', included: true }],
          button: null,
          highlighted: false,
          badge: '',
        },
        {
          id: 'plan-2',
          name: 'Plus',
          price: '500.00',
          price_text: '',
          period: '/month',
          description: '',
          features: [{ id: 'feature-1', text: 'Feature', included: true }],
          button: { label: 'Choose', url: '/shop' },
          highlighted: true,
          badge: 'Popular',
        },
      ],
    },
    children: null,
  },
  {
    type: 'before_after',
    group: 'media',
    label: 'Before / after',
    translatable: ['before.alt', 'after.alt', 'before_label', 'after_label'],
    props: { before: { media_id: null, alt: '' }, after: { media_id: null, alt: '' }, before_label: 'Before', after_label: 'After', start: 50, orientation: 'horizontal', aspect: '4:3' },
    children: null,
  },
  {
    type: 'comparison_table',
    group: 'commerce',
    label: 'Comparison table',
    translatable: ['columns.*.title', 'rows.*.label', 'rows.*.cells.*.text'],
    props: {
      columns: [
        { id: 'col-1', title: 'Ours', product_id: null, highlighted: true },
        { id: 'col-2', title: 'Others', product_id: null, highlighted: false },
      ],
      rows: [{ id: 'row-1', label: 'Free delivery', cells: { 'col-1': { kind: 'yes', text: '' }, 'col-2': { kind: 'no', text: '' } } }],
      show_prices: true,
      show_buttons: true,
    },
    children: null,
  },
  {
    type: 'flash_sale_bar',
    group: 'marketing',
    label: 'Flash sale bar',
    translatable: ['title', 'text', 'button.label'],
    props: { promotion_id: null, title: 'Flash sale', text: '', show_products: true, product_limit: 4, style: 'bar', button: null },
    children: null,
  },
  {
    type: 'bundle',
    group: 'commerce',
    label: 'Bundle',
    translatable: ['title', 'text', 'button_label'],
    props: { items: [], title: 'Frequently bought together', text: '', button_label: 'Add all to cart' },
    children: null,
  },
  {
    type: 'team',
    group: 'content',
    label: 'Team',
    translatable: ['members.*.role', 'members.*.bio'],
    props: { members: [{ id: 'member-1', media_id: null, name: 'Name', role: '', bio: '', links: [] }], columns: { base: 3 }, style: 'card' },
    children: null,
  },
  {
    type: 'review_wall',
    group: 'marketing',
    label: 'Review wall',
    translatable: ['title'],
    props: { source: 'latest', product_id: null, min_rating: 4, limit: 6, layout: 'grid', show_product: true, show_summary: true, title: 'What our customers say' },
    children: null,
  },
  {
    type: 'photo_grid',
    group: 'media',
    label: 'Photo grid',
    translatable: ['images.*.alt', 'profile.label'],
    props: { images: [], columns: { base: 4 }, gap: 'sm', profile: null, hover: 'overlay' },
    children: null,
  },
  {
    type: 'store_hours',
    group: 'content',
    label: 'Store hours',
    translatable: ['title', 'note'],
    props: { days: SAMPLE_WEEK, title: 'Opening hours', note: '', show_open_now: true, highlight_today: true, week_starts: 'sat' },
    children: null,
  },
  {
    type: 'progress_bars',
    group: 'content',
    label: 'Progress bars',
    translatable: ['items.*.label'],
    props: { items: [{ id: 'item-1', label: 'Happy customers', value: 90 }], style: 'bar', show_value: true, animate: true },
    children: null,
  },
]

/*
 * B8b: the form element (contract §2). The default is the server's (ElementRegistry::defaults):
 * a small contact form (name, e-mail as the reply-to address, message).
 */

/** Field kinds that need options (2–20). */
export const FORM_CHOICE_KINDS: readonly FormFieldKind[] = ['select', 'radio', 'checkboxes']

const FORM_FIELD_DEFAULTS = { placeholder: '', help: '', options: [], min: null, max: null, max_length: null, reply_to: false }

/** A new field of a form (the editor's field kind picker): every key set, valid once it has a label (and options for choice kinds). */
export function formFieldDefaults(id: string, kind: FormFieldKind, label = ''): FormField {
  return {
    id,
    kind,
    label,
    ...FORM_FIELD_DEFAULTS,
    required: false,
    options: FORM_CHOICE_KINDS.includes(kind)
      ? [
          { id: 'option-1', label: 'Option 1' },
          { id: 'option-2', label: 'Option 2' },
        ]
      : [],
  }
}

const B8B: BaseMeta[] = [
  {
    type: 'form',
    group: 'content',
    label: 'Form',
    translatable: ['title', 'text', 'submit_label', 'success_message', 'consent.text', 'fields.*.label', 'fields.*.placeholder', 'fields.*.help', 'fields.*.options.*.label'],
    props: {
      title: 'Get in touch',
      text: '',
      fields: [
        { id: 'f_name', kind: 'text', label: 'Your name', ...FORM_FIELD_DEFAULTS, required: true },
        { id: 'f_email', kind: 'email', label: 'E-mail', ...FORM_FIELD_DEFAULTS, required: true, reply_to: true },
        { id: 'f_message', kind: 'textarea', label: 'Message', ...FORM_FIELD_DEFAULTS, required: true },
      ],
      submit_label: 'Send',
      success_message: 'Thank you! We will get back to you soon.',
      consent: null,
      notify_email: null,
      layout: 'stacked',
    },
    children: null,
  },
]

/**
 * P2a: the one-product order form (cash on delivery straight from a landing page). Invalid until
 * a product is chosen; the editor's setup dialog asks for it.
 */
const P2A: BaseMeta[] = [
  {
    type: 'order_form',
    group: 'commerce',
    label: 'Order form',
    translatable: ['title', 'text', 'button_label', 'success_message', 'upsell.label'],
    props: {
      product_id: null,
      title: 'Order now',
      text: '',
      show_variants: true,
      quantity: { default: 1, max: 10 },
      fields: { email: 'optional', note: 'optional' },
      payment: 'cod_only',
      button_label: 'Confirm order',
      success_message: 'Thank you! We will call you soon to confirm your order.',
      upsell: null,
      layout: 'stacked',
    },
    children: null,
  },
]

/**
 * B17 (contract §1): festival decoration and Bangladesh trust blocks. Payment badges and the
 * delivery promise read the store's checkout methods / shipping zones (`data[id]`); the Bangla
 * date reads the store time zone and computes today in the browser.
 */
const B17: BaseMeta[] = [
  {
    type: 'ornament',
    group: 'media',
    label: 'Ornament',
    translatable: [],
    props: { name: 'sparkle', color: 'theme:primary', secondary_color: null, size: 96, align: 'center', flip: 'none', opacity: 100, repeat: false },
    children: null,
  },
  {
    type: 'payment_badges',
    group: 'commerce',
    label: 'Payment badges',
    translatable: ['title', 'note'],
    props: { title: 'How you can pay', show_store_methods: true, wallets: [], note: '', style: 'chips', align: 'left', accent_color: null },
    children: null,
  },
  {
    type: 'delivery_promise',
    group: 'commerce',
    label: 'Delivery promise',
    translatable: ['title'],
    props: { title: 'Delivery', zones: 'all', show_price: true, show_cod: true, show_free_over: true, layout: 'cards', accent_color: null },
    children: null,
  },
  {
    type: 'bangla_date',
    group: 'content',
    label: 'Bangla date',
    translatable: ['prefix'],
    props: { prefix: '', show_gregorian: false, show_hijri: false, style: 'plain', align: 'left' },
    children: null,
  },
]

/**
 * B14 (contract §2, §3): live text from the page and the store page templates' main parts.
 * `product_listing` also works on normal pages (scope all / categories / brands / on sale / new).
 */
const B14: BaseMeta[] = [
  {
    type: 'dynamic_text',
    group: 'content',
    label: 'Text from this page',
    translatable: ['prefix', 'suffix', 'fallback'],
    props: { field: 'store.name', tag: 'p', prefix: '', suffix: '', fallback: '', format: 'default' },
    children: null,
  },
  {
    type: 'product_listing',
    group: 'commerce',
    label: 'Product listing',
    translatable: [],
    props: {
      scope: 'all',
      category_ids: [],
      brand_ids: [],
      filters: { price: true, brand: true, category: true, attributes: true, availability: true, on_sale: true },
      filter_layout: 'sidebar',
      sort_default: 'featured',
      per_page: 24,
      columns: { desktop: 3, tablet: 3, mobile: 2 },
      show_count: true,
      pagination: 'pages',
      // CAT1: the page's own header (listing templates) and the toolbar's parts.
      show_breadcrumbs: false,
      show_banner: false,
      show_heading: false,
      description: 'none',
      subcategories: 'none',
      show_sort: true,
      show_per_page: true,
      show_view: true,
    },
    children: null,
  },
  {
    type: 'blog_post_body',
    group: 'content',
    label: 'Blog post',
    translatable: [],
    props: { show_cover: true, show_meta: true, show_share: true, show_related: true },
    children: null,
  },
  {
    type: 'order_summary',
    group: 'commerce',
    label: 'Order summary',
    translatable: [],
    props: { show_timeline: true, show_items: true, show_address: true, show_delivery: true },
    children: null,
  },
  {
    type: 'not_found_message',
    group: 'content',
    label: 'Page not found message',
    translatable: ['heading', 'text'],
    props: { heading: '', text: '', show_search: true, show_links: true },
    children: null,
  },
  // B23c: the cart and checkout templates' main parts (layout only).
  {
    type: 'cart_body',
    group: 'commerce',
    label: 'Cart',
    translatable: [],
    props: { summary_position: 'right', sticky_summary: true, show_coupon: true, show_continue: true },
    children: null,
  },
  {
    type: 'checkout_body',
    group: 'commerce',
    label: 'Checkout form',
    translatable: ['trust_text'],
    props: {
      summary_position: 'right',
      sticky_summary: true,
      delivery_style: 'cards',
      payment_style: 'cards',
      section_style: 'filled',
      show_icons: false,
      accent_color: null,
      // CX2.
      show_steps: true,
      show_coupon: true,
      show_edit_cart: true,
      show_trust: true,
      trust_text: '',
      notes_open: false,
      mobile_bar: true,
      // CF3.
      card_radius: 'theme',
      card_shadow: false,
      card_color: null,
      input_style: 'outlined',
      label_style: 'above',
    },
    children: null,
  },
]

/**
 * B19 (contract §1): scroll stories — a sticky picture beside steps that change it, and a
 * horizontal gallery pinned to the scroll on desktop (a swipe row elsewhere).
 */
const B19: BaseMeta[] = [
  {
    type: 'scroll_story',
    group: 'media',
    label: 'Scroll story',
    translatable: ['steps.*.alt', 'steps.*.kicker', 'steps.*.heading', 'steps.*.text', 'steps.*.link.label'],
    // As inserted (the backend's defaults): pictures are chosen afterwards.
    props: {
      steps: [
        { id: 's1', media_id: null, alt: '', kicker: 'Step 1', heading: 'Where it begins', text: 'Tell shoppers how your products start their journey.', link: null },
        { id: 's2', media_id: null, alt: '', kicker: 'Step 2', heading: 'How it is made', text: 'Show the care that goes into every piece.', link: null },
        { id: 's3', media_id: null, alt: '', kicker: 'Step 3', heading: 'On its way to you', text: 'Explain how it is packed and delivered.', link: null },
      ],
      media_side: 'left',
      media_ratio: 'portrait',
      transition: 'fade',
      progress_dots: true,
    },
    children: null,
  },
  {
    type: 'horizontal_gallery',
    group: 'media',
    label: 'Horizontal gallery',
    translatable: ['items.*.alt', 'items.*.caption'],
    props: {
      source: 'images',
      items: [
        { id: 'i1', media_id: null, alt: '', caption: '', link: null },
        { id: 'i2', media_id: null, alt: '', caption: '', link: null },
      ],
      product_ids: [],
      card_width: 'medium',
      pin: true,
      show_progress: true,
    },
    children: null,
  },
]

/**
 * B20 (contract §1): animated graphics — an original animated line icon (drawn, popping, bouncing,
 * … on view, hover or in a loop) and an original animated illustration. Drawings load lazily.
 */
const B20: BaseMeta[] = [
  {
    type: 'animated_icon',
    group: 'media',
    label: 'Animated icon',
    translatable: ['label'],
    props: { name: 'delivery_truck', animation: 'draw', trigger: 'view', size: 64, stroke: 2, color_role: 'primary', background: 'none', label: '' },
    children: null,
  },
  {
    type: 'illustration',
    group: 'media',
    label: 'Illustration',
    translatable: ['alt'],
    props: { name: 'delivery_scene', play: 'view', size: 'medium', align: 'center', palette: 'theme', alt: '' },
    children: null,
  },
]

const PART_HEADING = { title: '', show_title: true, show_number: true, box: 'filled' }
const PART_INPUTS = { input_style: 'outlined', label_style: 'above' }
const PART_OPTIONS = { ...PART_HEADING, option_style: 'cards', show_icons: false, accent_color: null }
const PART_FIELD_TEXTS = ['title', 'fields.*.label', 'fields.*.placeholder', 'fields.*.help']

/**
 * CB1–CB3: the checkout's own parts, only in the checkout's template (instead of `checkout_body`),
 * and the store's own inputs (../elements/checkout.tsx).
 */
const CHECKOUT_PARTS: BaseMeta[] = [
  { type: 'checkout_contact', group: 'checkout', label: 'Contact details', translatable: PART_FIELD_TEXTS, props: { ...PART_HEADING, ...PART_INPUTS, fields: standardPartFields('checkout_contact') }, children: null },
  { type: 'checkout_address', group: 'checkout', label: 'Delivery address', translatable: PART_FIELD_TEXTS, props: { ...PART_HEADING, ...PART_INPUTS, fields: standardPartFields('checkout_address') }, children: null },
  { type: 'checkout_delivery', group: 'checkout', label: 'Delivery method', translatable: ['title'], props: PART_OPTIONS, children: null },
  { type: 'checkout_payment', group: 'checkout', label: 'Payment method', translatable: ['title'], props: PART_OPTIONS, children: null },
  { type: 'checkout_extra', group: 'checkout', label: 'More details', translatable: ['title'], props: { ...PART_HEADING, ...PART_INPUTS }, children: null },
  { type: 'checkout_notes', group: 'checkout', label: 'Order note', translatable: ['title'], props: { ...PART_HEADING, ...PART_INPUTS, open: false }, children: null },
  {
    type: 'checkout_summary',
    group: 'checkout',
    label: 'Checkout summary',
    translatable: ['title'],
    props: { title: '', show_title: true, box: 'filled', sticky: true, phone_first: true, show_coupon: true, show_edit_cart: true },
    children: null,
  },
  {
    type: 'checkout_submit',
    group: 'checkout',
    label: 'Place order button',
    translatable: ['label', 'trust_text'],
    props: { label: '', box: 'filled', button_size: 'md', button_align: 'full', button_color: null, button_text_color: null, show_trust: true, trust_text: '', mobile_bar: true },
    children: null,
  },
  {
    type: 'checkout_field',
    group: 'checkout',
    label: 'Input field',
    translatable: ['label', 'placeholder', 'help', 'options.*.label'],
    props: {
      kind: 'text',
      label: 'Your question',
      placeholder: '',
      help: '',
      required: false,
      options: [],
      min: null,
      max: null,
      max_length: null,
      min_length: null,
      searchable: false,
      default_value: '',
      read_only: false,
      place: '',
      width: 'full',
      phone_width: 'full',
      ...PART_INPUTS,
    },
    children: null,
  },
]

/**
 * B22b (contract §1.3): the product page's own blocks, only in product layouts (context `product`).
 * They draw the product of the page they sit on (../elements/product.tsx); `product_buy` at most once.
 */
const ORDER_CARD = { title: '', show_title: true, box: 'filled' }

/** OP1: the order page's own parts, only in its template (instead of `order_summary`; ../elements/order.tsx). */
const ORDER_PARTS: BaseMeta[] = (
  [
    ['order_heading', 'Thank-you heading', { align: 'left', later_title: '', box: 'none' }],
    ['order_payment', 'How to pay', ORDER_CARD],
    ['order_items', 'Ordered products', { ...ORDER_CARD, show_image: true, show_variant: true, show_sku: true, show_quantity: true }],
    ['order_totals', 'Order total', { ...ORDER_CARD, subtotal_label: '', tax_label: '', delivery_label: '', total_label: '' }],
    ['order_address', 'Delivery address', { ...ORDER_CARD, pickup_title: '' }],
    ['order_delivery', 'Delivery and payment', ORDER_CARD],
    ['order_timeline', 'Order progress', { ...ORDER_CARD, show_dates: true, newest_first: false, accent_color: null }],
  ] as const
).map(([type, label, props]) => ({ type, group: 'order', label, translatable: Object.keys(ORDER_PART_TEXT_LIMITS[type]), props: { ...props, fields: standardOrderFields(type) }, children: null }))

/** CP1: the cart page's own parts, only in its template (instead of `cart_body`; ../elements/cart.tsx). */
const CART_PART_LABELS: Record<CartPartType, string> = {
  cart_items: 'Products in the cart',
  cart_progress: 'Free delivery progress',
  cart_coupon: 'Coupon box',
  cart_totals: 'Cart total',
  cart_checkout: 'Checkout button',
}
const CART_PARTS: BaseMeta[] = CART_PART_TYPES.map((type) => ({ type, group: 'cart', label: CART_PART_LABELS[type], translatable: Object.keys(CART_PART_TEXT_LIMITS[type]), props: { ...CART_PART_DEFAULTS[type] }, children: null }))

/** LP1: a listing page's own parts, only in the shop, category, brand and search templates (instead of `product_listing`; ../elements/listing.tsx). */
const LISTING_PART_LABELS: Record<ListingPartType, string> = {
  listing_header: 'Page header',
  listing_filters: 'Filters',
  listing_toolbar: 'Sort and count bar',
  listing_products: 'Products',
}
const LISTING_PARTS: BaseMeta[] = LISTING_PART_TYPES.map((type) => ({ type, group: 'listing', label: LISTING_PART_LABELS[type], translatable: [], props: structuredClone(LISTING_PART_DEFAULTS[type]), children: null }))

/** PP1: the blog post page's and the "page not found" page's own parts, only in their templates (instead of `blog_post_body` / `not_found_message`; ./elements/page-parts.tsx). */
const PAGE_PART_LABELS: Record<PagePartType, string> = {
  post_header: 'Post title and details',
  post_cover: 'Cover picture',
  post_content: 'Post text',
  post_share: 'Share buttons',
  post_navigation: 'Category and next posts',
  post_related: 'Related posts',
  not_found_text: 'Heading and message',
  not_found_search: 'Search for products',
  not_found_links: 'Buttons to the shop and home',
}
const PAGE_PARTS: BaseMeta[] = PAGE_PART_TYPES.map((type) => ({ type, group: pagePartGroup(type), label: PAGE_PART_LABELS[type], translatable: Object.keys(PAGE_PART_TEXT_LIMITS[type]), props: { ...PAGE_PART_DEFAULTS[type] }, children: null }))

/** U1: a block of an application page, only in that page's own design (./app/app-part.tsx). */
const APP_PART: BaseMeta = { type: APP_PART_TYPE, group: 'app', label: 'Part of this page', translatable: ['fields.*.label', 'fields.*.help'], props: { part: '', fields: [] }, children: null }

/** U1: what else an application page's design may hold (backend ElementRegistry::APP_ELEMENTS): nothing of the store. */
const APP_ELEMENTS: ReadonlySet<ElementType> = new Set(['heading', 'text', 'image', 'button', 'icon', 'divider', 'spacer', 'inner_row', 'icon_box', 'icon_list', 'notice', 'accordion', 'tabs'])

const PRODUCT_PAGE: BaseMeta[] = [
  { type: 'product_breadcrumbs', group: 'product', label: 'Breadcrumbs', translatable: [], props: {}, children: null },
  { type: 'product_gallery', group: 'product', label: 'Product photos', translatable: [], props: { thumbnails: 'bottom', zoom: true, badges: true }, children: null },
  { type: 'product_title', group: 'product', label: 'Product name', translatable: [], props: { tag: 'h1' }, children: null },
  { type: 'product_rating', group: 'product', label: 'Rating', translatable: [], props: { show_count: true }, children: null },
  { type: 'product_price', group: 'product', label: 'Price', translatable: [], props: { show_savings: true }, children: null },
  { type: 'product_short_description', group: 'product', label: 'Short description', translatable: [], props: {}, children: null },
  { type: 'product_buy', group: 'product', label: 'Buy', translatable: [], props: { show_quantity: true, show_whatsapp: true, full_width_button: false }, children: null },
  { type: 'product_wishlist', group: 'product', label: 'Wishlist', translatable: [], props: {}, children: null },
  { type: 'product_meta', group: 'product', label: 'Product info', translatable: [], props: { fields: ['sku', 'category'] }, children: null },
  { type: 'product_share', group: 'product', label: 'Share', translatable: [], props: {}, children: null },
  {
    type: 'product_details',
    group: 'product',
    label: 'Details',
    translatable: [],
    props: { layout: 'tabs', sections: ['description', 'specifications', 'reviews', 'questions'] },
    children: null,
  },
  { type: 'product_related', group: 'product', label: 'Related products', translatable: ['title'], props: { title: null }, children: null },
  { type: 'product_frequently_bought', group: 'product', label: 'Frequently bought together', translatable: [], props: {}, children: null },
  { type: 'product_recently_viewed', group: 'product', label: 'Recently viewed', translatable: ['title'], props: { title: null }, children: null },
]

const ALL: readonly DocumentContext[] =['page', 'cms', 'header', 'footer', 'zone']
const PAGES: readonly DocumentContext[] = ['page', 'cms', 'zone']
/** B8b: what may sit in a popup (contract §1): simple content, offers and forms; never shop grids, sliders, charts, maps or site parts. */
const IN_POPUP = (contexts: readonly DocumentContext[]): readonly DocumentContext[] => [...contexts, 'popup']

/** Where each type may be used (contract §1 page / header / footer sets; `faq_list` and `contact_form` on CMS pages only). */
const ALLOWED_IN: Record<ElementType, readonly DocumentContext[]> = {
  heading: IN_POPUP(ALL),
  text: IN_POPUP(ALL),
  image: IN_POPUP(ALL),
  button: IN_POPUP(ALL),
  spacer: IN_POPUP(ALL),
  divider: IN_POPUP(ALL),
  inner_row: IN_POPUP(ALL),
  ...(Object.fromEntries(WRAPPED_SECTION_TYPES.map((type) => [type, PAGES])) as Record<WrappedSectionType, readonly DocumentContext[]>),
  video: IN_POPUP(PAGES),
  icon: IN_POPUP(ALL),
  countdown: IN_POPUP(PAGES),
  discount: IN_POPUP(PAGES),
  cta: IN_POPUP(PAGES),
  search_box: ['page', 'cms', 'zone', 'header'],
  promo_card: PAGES,
  logo: ['header', 'footer'],
  menu: ['header', 'footer'],
  account_link: ['header'],
  wishlist_link: ['header'],
  cart_icon: ['header'],
  language_switch: ['header', 'footer'],
  announcement: ['header'],
  social_icons: IN_POPUP(ALL),
  payment_icons: ['page', 'cms', 'zone', 'footer', 'popup'],
  contact_block: ALL,
  copyright: ['footer'],
  newsletter_form: ['page', 'cms', 'zone', 'footer', 'popup'],
  faq_list: ['cms'],
  contact_form: ['cms'],
  custom_html: IN_POPUP(ALL),
  accordion: ['page', 'cms', 'zone', 'footer'],
  tabs: PAGES,
  icon_box: ['page', 'cms', 'zone', 'footer'],
  icon_list: IN_POPUP(ALL),
  quote: PAGES,
  notice: IN_POPUP(PAGES),
  counter: PAGES,
  steps: PAGES,
  chart: PAGES,
  gallery: PAGES,
  image_carousel: PAGES,
  logo_carousel: ['page', 'cms', 'zone', 'footer'],
  map: ['page', 'cms', 'zone', 'footer'],
  category_card: PAGES,
  product_spotlight: PAGES,
  shop_the_look: PAGES,
  // B17: also in popups.
  trust_badges: ['page', 'cms', 'zone', 'footer', 'popup'],
  recently_viewed: PAGES,
  marquee: IN_POPUP(ALL),
  pricing_table: PAGES,
  before_after: PAGES,
  comparison_table: PAGES,
  flash_sale_bar: PAGES,
  bundle: PAGES,
  team: PAGES,
  review_wall: PAGES,
  photo_grid: PAGES,
  store_hours: ['page', 'cms', 'zone', 'footer'],
  progress_bars: PAGES,
  form: IN_POPUP(PAGES),
  order_form: PAGES,
  ornament: IN_POPUP(ALL),
  payment_badges: ['page', 'cms', 'zone', 'footer'],
  delivery_promise: ['page', 'cms', 'zone', 'footer'],
  bangla_date: IN_POPUP(ALL),
  // B14: the main parts belong to their templates (TEMPLATE_CORE_ELEMENT); the listing also on normal pages; live text everywhere a page goes.
  dynamic_text: ['page', 'cms', 'template'],
  product_listing: ['page', 'cms', 'template'],
  blog_post_body: ['template'],
  order_summary: ['template'],
  not_found_message: ['template'],
  cart_body: ['template'],
  checkout_body: ['template'],
  // B19: page-like documents (and store page templates, added by withTemplate).
  scroll_story: PAGES,
  horizontal_gallery: PAGES,
  // B20: the animated icon wherever the icon goes; illustrations in page-like documents and popups.
  animated_icon: IN_POPUP(ALL),
  illustration: IN_POPUP(PAGES),
  // CB1: the checkout's own parts, in its template only (isAllowedInTemplate).
  ...(Object.fromEntries(CHECKOUT_PART_TYPES.map((type) => [type, ['template'] as readonly DocumentContext[]])) as Record<CheckoutPartType, readonly DocumentContext[]>),
  // OP1: the order page's own parts, in its template only (isAllowedInTemplate).
  ...(Object.fromEntries(ORDER_PART_TYPES.map((type) => [type, ['template'] as readonly DocumentContext[]])) as Record<OrderPartType, readonly DocumentContext[]>),
  ...(Object.fromEntries(CART_PART_TYPES.map((type) => [type, ['template'] as readonly DocumentContext[]])) as Record<CartPartType, readonly DocumentContext[]>),
  ...(Object.fromEntries(LISTING_PART_TYPES.map((type) => [type, ['template'] as readonly DocumentContext[]])) as Record<ListingPartType, readonly DocumentContext[]>),
  ...(Object.fromEntries(PAGE_PART_TYPES.map((type) => [type, ['template'] as readonly DocumentContext[]])) as Record<PagePartType, readonly DocumentContext[]>),
  app_part: ['app'],
  // B22b: the product page's own blocks, in product layouts only.
  ...(Object.fromEntries(PRODUCT_PAGE.map((meta) => [meta.type, ['product'] as readonly DocumentContext[]])) as Record<ProductPageElement['type'], readonly DocumentContext[]>),
}

/** B14: a store page template holds everything a page may (plus its own elements). B22b: a product layout everything a zone may. */
function withTemplate(contexts: readonly DocumentContext[]): readonly DocumentContext[] {
  const withPage = contexts.includes('page') && !contexts.includes('template') ? [...contexts, 'template' as const] : contexts
  return withPage.includes('zone') && !withPage.includes('product') ? [...withPage, 'product'] : withPage
}

export const ELEMENT_REGISTRY: readonly ElementMeta[] = [
  ...BASIC,
  ...WRAPPED_SECTION_TYPES.map(
    (type): BaseMeta => ({
      type,
      ...SECTION_META[type],
      translatable: ['title', 'subtitle', ...(SECTION_TRANSLATABLE_CONFIG[type] ?? [])],
      props: { title: null, subtitle: null, config: SECTION_CONFIG_DEFAULTS[type], items: [] },
      children: null,
    }),
  ),
  ...B4,
  ...B6,
  ...B8A,
  ...B8B,
  ...P2A,
  ...B17,
  ...B14,
  ...B19,
  ...B20,
  ...PRODUCT_PAGE,
  ...CHECKOUT_PARTS,
  ...ORDER_PARTS,
  ...CART_PARTS,
  ...LISTING_PARTS,
  ...PAGE_PARTS,
  APP_PART,
].map((meta) => ({ ...meta, allowed_in: APP_ELEMENTS.has(meta.type) ? [...withTemplate(ALLOWED_IN[meta.type]), 'app'] : withTemplate(ALLOWED_IN[meta.type]) }))

/** B22b: the product page block types (group `product`). */
export const PRODUCT_ELEMENT_TYPES = PRODUCT_PAGE.map((meta) => meta.type) as readonly ProductPageElement['type'][]

/** Whether a type may be used in a document of this context (the server answers 422 otherwise). */
export function isAllowedIn(type: string, context: DocumentContext): boolean {
  return elementMeta(type)?.allowed_in.includes(context) ?? false
}

/** The document context of a builder document key: `home` / `landing:*` → page, `cms:*`, `header`, `footer`, `zone:*`, B8b `popup:*`, B14 `template:*`, B22b `product_layout` / `product_layout@…` → product, U1 `app:*`. */
export function documentContext(key: string): DocumentContext {
  if (key === 'header' || key === 'footer') return key
  if (key === 'product_layout' || key.startsWith('product_layout@')) return 'product'
  if (key.startsWith('cms:')) return 'cms'
  if (key.startsWith('zone:')) return 'zone'
  if (key.startsWith('popup:')) return 'popup'
  if (key.startsWith('template:')) return 'template'
  if (key.startsWith('app:')) return 'app'
  return 'page'
}

/**
 * B14: whether a type may sit in this store page template: a template's main part only in its own
 * templates (the listing in shop / category / brand / search), CB1: the checkout's parts only on
 * the checkout, OP1: the order page's only there, everything else as in any template.
 */
export function isAllowedInTemplate(type: string, template: StoreTemplateKey): boolean {
  if (!isAllowedIn(type, 'template')) return false
  if (isCheckoutPartType(type)) return template === 'checkout'
  if (isOrderPartType(type)) return template === 'order'
  if (isCartPartType(type)) return template === 'cart'
  if (isListingPartType(type)) return (LISTING_PART_TEMPLATES as readonly string[]).includes(template)
  if (isPagePartType(type)) return pagePartTemplate(type) === template
  const cores = Object.entries(TEMPLATE_CORE_ELEMENT) as [StoreTemplateKey, string][]
  if (!cores.some(([, core]) => core === type)) return true
  return TEMPLATE_CORE_ELEMENT[template] === type
}

const BY_TYPE = new Map<string, ElementMeta>(ELEMENT_REGISTRY.map((meta) => [meta.type, meta]))

export function elementMeta(type: string): ElementMeta | undefined {
  return BY_TYPE.get(type)
}

/**
 * A registry translatable pattern against a stored translation key: `items.*.title` matches
 * `items.item-1.title`, `labels.*` matches `labels.0`, a plain name only itself.
 */
export function matchesTranslatable(pattern: string, key: string): boolean {
  const a = pattern.split('.')
  const b = key.split('.')
  return a.length === b.length && a.every((part, i) => (part === '*' ? /^[A-Za-z0-9_-]{1,32}$/.test(b[i]!) : part === b[i]))
}

/** Whether a stored translation key (`title`, `primary.label`, `items.item-1.title`, …) is translatable for this type. */
export function isTranslatableKey(type: string, key: string): boolean {
  return (elementMeta(type)?.translatable ?? []).some((pattern) => matchesTranslatable(pattern, key))
}

/** Document limits (contract §1). */
export const BUILDER_LIMITS = {
  sections: 60,
  nodes: 400,
  bytes: 256 * 1024,
  columnsPerRow: 6,
  elementsPerColumn: 40,
} as const
