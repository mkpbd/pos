/** GET /api/v1/store/bootstrap — see backend Storefront\Application\Queries\StorefrontBootstrap. */

import type { BootstrapBuilder, BuilderPage, ProductZoneKey } from './builder/types'
import type { ThemePresetKey } from './demos/presets'
import type { OrderAttribution } from './landing/attribution'

/**
 * B4: products per row on shop, category, brand and search listings. Desktop ≥ 1024 px, tablet
 * 768–1023 px, mobile < 768 px. Absent = DEFAULT_LISTING_COLUMNS (today's grid).
 */
export type ListingColumns = { desktop: 3 | 4 | 5; tablet: 2 | 3 | 4; mobile: 1 | 2 }

export type MediaRef = {
  id: string
  url: string
  srcset: string
  width: number
  height: number
  alt: string | null
  /** B11: focal point in percent for `object-position` (see ./focal.ts); null/absent = centre. */
  focal?: { x: number; y: number } | null
}

export type ThemeColors = {
  primary: string
  primary_foreground: string
  accent: string
  accent_foreground: string
  highlight: string
  sale: string
  heading: string
  text: string
  canvas: string
  surface: string
  border: string
  /*
   * B3 roles. null or absent = follow another role (themes from before B3): button → primary,
   * button_foreground → primary_foreground, link → accent; button_hover null = the automatic
   * hover (each button's brightness change).
   */
  button?: string | null
  button_foreground?: string | null
  button_hover?: string | null
  link?: string | null
}

/** B3 type scale; absent keys (themes from before B3) take TYPE_DEFAULTS (storefront/type-scale.ts). */
export type TypeScaleSettings = {
  /** Body text size in px (13–20). */
  body_size?: number
  /** Ratio between heading steps (1.1–1.5). */
  heading_scale?: number
  /** Body line height (1.3–1.9). */
  line_height?: number
  /** Heading weight (400–900); 700 keeps each heading's designed weight. */
  heading_weight?: number
  /** Heading sizes on phones (0.8–1). */
  mobile_scale?: number
  /** Extra heading letter spacing in em (−0.02–0.1). */
  letter_spacing?: number
}

/** B10: fonts with Bengali glyphs (each also draws Latin, or falls back to the Latin font of its stack). */
export type BanglaFontKey = 'hind-siliguri' | 'noto-sans-bengali' | 'anek-bangla' | 'tiro-bangla' | 'baloo-da-2'
/** B10: an uploaded font (`custom:<uuid>`, see ThemeFonts.custom). */
export type CustomFontKey = `custom:${string}`
export type HeadingFont = 'baloo' | 'poppins' | 'playfair' | 'jost' | 'system' | BanglaFontKey | CustomFontKey
export type BodyFont = 'poppins' | 'jost' | 'system' | BanglaFontKey | CustomFontKey
/** B10: a font for Bangla text (`typography.bangla_*_font`); null = the default (the main font when it is a Bangla font, else Hind Siliguri / Baloo Da 2). */
export type BanglaRoleFont = BanglaFontKey | CustomFontKey
/** B10: any font a theme can name. */
export type ThemeFontKey = HeadingFont | BodyFont

/** B10: an uploaded woff2 font as the theme payload exposes it (`theme.fonts.custom`). */
export type CustomFont = {
  /** `custom:<uuid>` — the key the typography names it by. */
  id: CustomFontKey
  name: string
  /** The CSS family the storefront declares it under (`sf-custom-…`). */
  family: string
  /** The woff2 file (served with a long cache). */
  url: string
  format?: 'woff2'
  weight_min: number
  weight_max: number
}

/**
 * B10 theme payload `fonts` (bootstrap, draft preview, canvas bootstrap): the fonts in effect —
 * `bangla_*` are never null (the chosen Bangla font, else the main font when it is a Bangla font,
 * else baloo-da-2 / hind-siliguri) — and the uploaded fonts those four roles use.
 */
export type ThemeFonts = {
  heading: ThemeFontKey
  body: ThemeFontKey
  bangla_heading: ThemeFontKey
  bangla_body: ThemeFontKey
  custom: CustomFont[]
}

/** B10 typography keys: Bangla fonts (null = default), line height 1.4–2.0 (default 1.7), size scale 0.9–1.2 (default 1). */
export type BanglaTypography = {
  bangla_heading_font?: BanglaRoleFont | null
  bangla_body_font?: BanglaRoleFont | null
  bangla_line_height?: number
  bangla_scale?: number
}
export type ButtonStyle = 'pill' | 'rounded' | 'square'

/* Theme presets and layout variants (T1, STOREFRONT_THEMES_PLAN §3.1): presentation only. */
/** The preset keys are listed once, in demos/presets.ts (B11: nine demo looks plus `default`). */
export type ThemePreset = ThemePresetKey
export type HeaderStyle = 'standard' | 'centered' | 'commerce'
export type FooterStyle = 'columns' | 'showcase' | 'widgets'
export type CardStyle = 'standard' | 'minimal' | 'commerce' | 'arched'
export type HeroStyle = 'full' | 'tiles' | 'sale'
export type HeadingCase = 'normal' | 'lowercase' | 'uppercase'
export type TopBar = 'none' | 'ticker' | 'utility'

/** The layout variants; absent keys (payloads from before T1) mean today's look. */
export type LayoutVariants = {
  header_style: HeaderStyle
  footer_style: FooterStyle
  card_style: CardStyle
  hero_style: HeroStyle
  heading_case: HeadingCase
  top_bar: TopBar
}

export type SocialNetwork = 'facebook' | 'instagram' | 'youtube' | 'tiktok' | 'x' | 'linkedin'

export type Announcement = {
  text: string
  link: string | null
  background: string
  foreground: string
}

/**
 * P1b: the product page layout (theme `layout.product`): gallery on the left or right, thumbnails
 * under the photo or in a strip beside it (desktop), the summary column sticking while the gallery
 * scrolls (desktop), and the details as tabs, an accordion or stacked sections. Absent or invalid
 * keys = DEFAULT_PRODUCT_LAYOUT (today's page).
 */
export type ProductLayout = {
  gallery: 'left' | 'right'
  thumbnails: 'bottom' | 'side'
  sticky_summary: boolean
  details: 'tabs' | 'accordion' | 'stacked'
}

/**
 * D1: the theme's dark mode — `off` (today's light store), `auto` (follows the shopper's device)
 * or `toggle` (follows the device, plus a sun / moon switch in the header, remembered per browser).
 */
export const DARK_MODES = ['off', 'auto', 'toggle'] as const
export type DarkMode = (typeof DARK_MODES)[number]

export type StorefrontTheme = {
  colors: ThemeColors
  typography: { heading_font: HeadingFont; body_font: BodyFont } & TypeScaleSettings & BanglaTypography
  /** B10: the fonts in effect and their uploaded fonts (absent before B10 = today's fonts). */
  fonts?: ThemeFonts | null
  shape: { button_style: ButtonStyle; card_radius: number }
  /** FW: `full_width` true = the content spans the screen (absent before FW = off). */
  /** SG1: `size_guide_width` — the size guide pop-up (absent = standard). */
  layout: { container_width: number; sticky_header: boolean; full_width?: boolean; size_guide_width?: 'standard' | 'wide' | 'full'; listing_columns?: ListingColumns; product?: Partial<ProductLayout> | null } & Partial<LayoutVariants>
  /** The preset the theme was last set from (absent before T1 = `default`). */
  preset?: ThemePreset
  logo: MediaRef | null
  /** L1: the header logo height (absent before L1 = the header style's own size). */
  logo_height?: LogoHeight | null
  /** D1: dark mode for shoppers (absent before D1 = `off`, today's light store). */
  dark_mode?: DarkMode
  favicon: MediaRef | null
  announcement: Announcement | null
  footer: {
    about: string | null
    copyright: string | null
    contact: { email: string | null; phone: string | null; address: string | null }
    social: Partial<Record<SocialNetwork, string>>
    payment_logos: MediaRef[]
  }
  custom_css: string | null
  /** B20: store-wide add-to-cart effects (absent / null = the defaults: bump, button feedback on). */
  effects?: ThemeEffects | null
}

/** L1: the header logo height in px on computers (≥ 1024 px) and on phones; null = the header style's own size. */
export type LogoHeight = { desktop: number | null; mobile: number | null }

/** B20 add-to-cart animation: the product picture flies to the cart, only the cart count bumps, or nothing. */
export type AddToCartEffect = 'fly' | 'bump' | 'none'
/** B20 theme group `effects` (defaults: `add_to_cart` bump, `button_feedback` true — a brief "Added" check on the button). */
export type ThemeEffects = { add_to_cart: AddToCartEffect; button_feedback: boolean }

export type MenuNode = {
  id: string
  label: string
  url: string
  open_in_new_tab: boolean
  is_mega: boolean
  mega_columns: number | null
  image: MediaRef | null
  children: MenuNode[]
}

export type MenuLocation = 'main' | 'mobile' | 'footer_1' | 'footer_2' | 'footer_3'

export type StorefrontMenu = { name: string; items: MenuNode[] }

export type StorefrontBootstrap = {
  store: {
    name: string
    description: string | null
    /** False when the organization's tax mode is exclusive: prices are shown "Excl. VAT" (tax is added at checkout). */
    prices_include_tax: boolean
    /** ISO 4217 code of the organization's base currency (e.g. "BDT"); amounts are shown without a symbol when absent. */
    currency?: string | null
    /** False when the owner asked search engines not to index the store (E12a); absent = true. */
    allow_indexing?: boolean
    /** E12b: the languages the store offers (["en"] or ["en","bn"]); absent = English only. */
    locales?: string[]
    /** E12b: the language of URLs without `?lang=` ("en" unless the owner chose Bangla). */
    default_locale?: string
    /** E12b: Bengali digits for amounts and numbers in Bangla. */
    bangla_digits?: boolean
    /** P2b: the share bar on product, campaign and blog pages; absent = on. */
    share_buttons?: boolean
    /** P2b: the store's WhatsApp number for wa.me — the international number in digits, no "+" ("8801712345678"); null = none. */
    whatsapp_number?: string | null
    /** P2b: "Order on WhatsApp" on product pages. Effective: false without a number; absent = off. */
    whatsapp_order_button?: boolean
    /** P2b: the floating WhatsApp chat button on every store page. Effective: false without a number; absent = off. */
    whatsapp_chat_button?: boolean
    /** B13: the store's IANA timezone (audience time rules; builder payloads carry their own `timezone` too). */
    timezone?: string | null
  }
  /** E12b: the language this payload was resolved in (`?lang=`, else the store default). */
  locale?: string
  /** SGP1: how many product groups the shop page has switched on (empty ones included); 0 / absent = none to ask for. */
  shop_groups?: number
  preview: boolean
  theme: StorefrontTheme
  menus: Partial<Record<MenuLocation, StorefrontMenu>>
  /** The live popup banner (E11); absent from older payloads. */
  popup?: StorePopup | null
  /** Store builder (B1): `home` = a published builder front page replaces the homepage sections; absent = false. */
  builder?: BootstrapBuilder
  /** P2a: the requesting host's entry page (`/p/eid-sale`): its `/` shows that page; null / absent = the front page. */
  entry_path?: string | null
  /** AI2b: the shopper support assistant; absent / null / `enabled: false` = no chat button. */
  assistant?: StoreAssistantBootstrap | null
  /** LC1a: the live chat with staff; absent on older servers. */
  live_chat?: StoreLiveChatBootstrap | null
  /** BD1a: the checkout's e-mail field and SMS-code check of the mobile number; absent = e-mail required, no check. */
  checkout?: {
    email: CheckoutEmailMode
    phone_verification: PhoneVerificationMode
    /** TH1: the address fields; absent (older server) = division required, postcode asked, area typed. */
    division?: CheckoutDivisionMode
    postcode?: CheckoutPostcodeMode
    area?: CheckoutAreaMode
    /**
     * CF3: in the store builder's canvas only — the editor adds the store's checkout field
     * settings, so the checkout preview shows them (the live checkout reads GET checkout/options).
     */
    notes?: 'optional' | 'hidden'
    field_labels?: CheckoutFieldLabels
    custom_fields?: CheckoutCustomField[]
  }
  /** BD1a: `phone_login` = shoppers can sign in with a code sent to their mobile (SMS gateway ready). */
  account?: { phone_login: boolean }
  /** BD1c: the store's ad pixels (public ids only); null / absent = none. Never loaded in a preview. */
  tracking?: { meta_pixel_id: string | null; ga4_measurement_id: string | null; tiktok_pixel_id: string | null } | null
}

/** AI2b: who a shopper is handed to when the assistant cannot help. */
export type AssistantHandoffType = 'whatsapp' | 'contact' | 'none'

/**
 * AI2b bootstrap `assistant`: `enabled` is the effective switch (the store's setting AND AI on for the
 * organization AND a provider configured). Never carries limits or usage.
 */
export type StoreAssistantBootstrap = {
  enabled: boolean
  /** The assistant's name (≤ 40 characters, "Shop assistant"). */
  name: string
  /** The greeting in the payload's language; null = the widget's own. */
  greeting: string | null
  handoff: AssistantHandoffType
  /** Where the hand-off goes: the contact page's path or the store's wa.me link; absent on older payloads. */
  handoff_url?: string | null
}

/** LC1a: `greeting` in the payload's language; null = the widget's own. */
/** LC1b: `open` / `opens_at` by the shop's opening hours; absent (older server) = always open. */
export type StoreLiveChatBootstrap = { enabled: boolean; greeting: string | null; away_message?: string | null; open?: boolean; opens_at?: string | null }

/** GET /api/v1/store/homepage — see backend Storefront\Application\Queries\StorefrontHomepage. */

export type StoreBanner = {
  id: string
  kicker: string | null
  title: string | null
  subtitle: string | null
  link_url: string | null
  button_label: string | null
  secondary_link_url: string | null
  secondary_button_label: string | null
  image: MediaRef
  mobile_image: MediaRef | null
  text_color: string
  text_position: 'left' | 'center' | 'right'
}

/** Only in previews: why a section would (not) show. */
export type SectionPreviewState = 'live' | 'disabled' | 'scheduled' | 'expired' | 'empty'

type SectionBase = { id: string; title: string | null; subtitle: string | null; state?: SectionPreviewState }

export type FeatureIconKey = 'truck' | 'shield-check' | 'credit-card' | 'headset' | 'gift' | 'rotate-ccw' | 'badge-percent' | 'clock' | 'leaf' | 'heart' | 'star' | 'store'

export type StoreSection =
  | (SectionBase & { type: 'hero_slider'; config: { autoplay_seconds: number; height: 'medium' | 'large'; width?: 'full' | 'boxed' }; banners: StoreBanner[] })
  | (SectionBase & { type: 'banner_grid'; config: { layout: '2-col' | '3-col' | '3-col-split' | '4-col' }; banners: StoreBanner[] })
  | (SectionBase & { type: 'rich_text'; config: { body_html: string; alignment: 'left' | 'center'; width: 'narrow' | 'wide'; background: string | null } })
  | (SectionBase & { type: 'features_strip'; config: { items: { icon: FeatureIconKey; title: string; text: string | null }[]; background: string | null } })
  | (SectionBase & {
      type: 'testimonials'
      config: { items: { quote: string; name: string; role: string | null; rating: number | null; avatar: MediaRef | null }[]; background: string | null }
    })
  | (SectionBase & { type: 'newsletter'; config: { text: string | null; button_label: string; image: MediaRef | null; background: string; foreground: string } })
  | (SectionBase & { type: 'product_carousel'; config: ProductSectionConfig; products: ProductCard[] })
  | (SectionBase & { type: 'product_grid'; config: ProductSectionConfig & { columns: 3 | 4 | 5 }; products: ProductCard[] })
  | (SectionBase & {
      type: 'product_tabs'
      config: { tabs: { label: string; source: Exclude<ProductSource, 'manual'>; category_id?: string | null }[]; limit: number }
      tabs: { label: string; products: ProductCard[] }[]
    })
  | (SectionBase & { type: 'category_strip'; config: { source: 'manual' | 'top_level'; limit: number }; categories: StripCategory[] })
  | (SectionBase & { type: 'brand_strip'; config: { source: 'manual' | 'all'; limit: number }; brands: StripBrand[] })
  | (SectionBase & {
      type: 'hot_deals'
      /** promotion_id null = every live countdown promotion (E8b). */
      config: { promotion_id: string | null; limit: number; view_all_url?: string | null }
      /** The earliest end among the promotions shown; the section hides itself when it passes. */
      ends_at: string | null
      products: ProductCard[]
    })
  | (SectionBase & { type: 'blog_posts'; config: { category_id: string | null; limit: number; view_all_url?: string | null }; posts: BlogPostRow[] })

export type ProductSource = 'manual' | 'featured' | 'new_arrivals' | 'best_sellers' | 'on_sale' | 'category'

export type ProductSectionConfig = { source: ProductSource; category_id?: string | null; limit: number; view_all_url?: string | null }

export type StripCategory = { slug: string; name: string; url: string; image: MediaRef | null; product_count: number }

export type StripBrand = { slug: string; name: string; url: string; logo: MediaRef | null }

export type StorefrontHomepage = { sections: StoreSection[]; preview: boolean }

export type FaqGroup = { group: string | null; items: { id: string; question: string; answer_html: string }[] }

/** GET /api/v1/store/pages/{slug} */
export type StorePage = {
  slug: string
  title: string
  template: 'default' | 'faq' | 'contact'
  body_html: string | null
  published_at: string | null
  seo_title: string | null
  seo_description: string | null
  updated_at: string | null
  faq?: FaqGroup[]
  /** B4: the page's published builder document (staff `?preview=draft`: the draft); null / absent = the CMS body. */
  builder?: BuilderPage | null
  /** RP CP1: the body is HTML code (sanitized by the server with the wider list); laid out at the store's width. */
  html_mode?: boolean
  /** RP CP2: the page's own CSS, scoped to the page by `[data-cms-page="<slug>"]{…}`. */
  custom_css?: string | null
}

export type ContactInput = { name: string; email: string; phone?: string; subject?: string; message: string; website?: string }

/* ---------------------------------------------------------------------------------------
 * Online catalog (E6) — GET /api/v1/store/products, /store/categories, /store/brands, /store/search/suggest
 * ------------------------------------------------------------------------------------- */

/** A product image as the catalog returns it (no renditions, no intrinsic size). */
export type CatalogImage = { url: string; alt: string | null }

export type NamedLink = { name: string; slug: string | null }

/* ---------------------------------------------------------------------------------------
 * Promotions (E8b) — automatic product offers on cards and product pages, coupons on the cart
 * ------------------------------------------------------------------------------------- */

export type PromotionType = 'percent' | 'fixed' | 'free_shipping'

/**
 * The automatic product promotion shown on a card or product page. The badge ("−10 %", "−৳20")
 * is formatted here from `type` + `value`; `price` is the promotional unit price of the variant
 * that gives the card's (product's) `price`. Coupon promotions are never shown this way.
 */
export type DisplayPromotion = {
  id: string
  name: string
  type: PromotionType
  /** Percent (0.01–100) or a fixed amount per unit, as a decimal string. */
  value: string
  ends_at: string | null
  /** A flash sale: show a countdown to `ends_at`. */
  show_countdown: boolean
  price: string
}

/** The common product card. Amounts are decimal strings, exactly as stored. */
export type ProductCard = {
  id: string
  slug: string
  name: string
  url: string
  image: CatalogImage | null
  hover_image: CatalogImage | null
  /** Lowest / highest price over the active variants (equal for one variant). */
  price: string
  price_max: string
  /** Compare-at of the variant that gives `price`, when on sale. */
  compare_at_price: string | null
  on_sale: boolean
  discount_percent: number | null
  in_stock: boolean
  is_new: boolean
  is_featured: boolean
  brand: NamedLink | null
  category: NamedLink | null
  variant_count: number
  /** The variant to add straight from the card; set when the product has exactly one active variant (E7). */
  default_variant_id: string | null
  short_description: string | null
  /** The live automatic product promotion (E8b); listing filters and sort keep the base price. */
  promotion: DisplayPromotion | null
  /** Approved reviews (E10b): average as a one-decimal string; null (or absent) without reviews. */
  rating?: { average: string; count: number } | null
  /** P1a: the photo option's colour chips (the card shows 5 + "+N"); null or absent when none. */
  swatches?: CardSwatches | null
  /** P1b: the owner's own labels (≤ 2, request language), after the automatic ones; [] or absent when none. */
  badges?: CustomBadge[]
}

/** SGP1: a product group above the full list of /shop ("Popular products", "New arrivals", a category, hand-picked). Never empty. */
export type ShopGroup = {
  id: string
  title: string
  subtitle: string | null
  /** The store page that lists the same products; null = none. */
  view_all_url: string | null
  products: ProductCard[]
}

/** P1b: the colour family of an owner's label; the storefront picks a text colour that keeps AA contrast. */
export type BadgeTone = 'sale' | 'new' | 'info' | 'dark'

/** P1b: an owner's label on the product's photo and cards ("Best seller", "Eid offer"), ≤ 24 characters. */
export type CustomBadge = { text: string; tone: BadgeTone }

/** P1b: the product video (YouTube or Vimeo), embedded from provider + id only after the shopper presses play. */
export type ProductVideo = { provider: 'youtube' | 'vimeo'; id: string; url: string }

/**
 * P1b: one delivery zone near the price. `method`: the zone's only method's name, null with several;
 * `fee` null = it depends on the method; `free_over` = the common free-delivery threshold, else null.
 */
export type DeliveryOption = { zone: string; method: string | null; min_days: number; max_days: number; fee: string | null; free_over: string | null }

/** P1b: the store's delivery estimate (store-level, same on every product); null when shipping is not set up. */
export type ProductDelivery = { options: DeliveryOption[]; cod_available: boolean }

/** P1b: the product page's builder zones, already resolved for the product (product → category → all products). */
export type ProductZones = Partial<Record<ProductZoneKey, BuilderPage | null>>

/** P1b: a published shopper question with the store's answer (GET /store/products/{slug}/questions). */
export type ProductQuestion = {
  id: string
  /** The asker's first name and initial ("Rina A."), "Customer" when blank. */
  name: string
  question: string
  answer: string | null
  asked_at: string
  answered_at: string | null
}

/** POST /store/products/{slug}/questions — `website` is the honeypot (empty for people). */
export type ProductQuestionInput = { name: string; email: string; question: string; website: string }

/** P1a: a card's colour chips (≤ 5) — the photo option's or a colour option's values, each with the photo the card swaps to. */
export type CardSwatches = {
  option: string
  values: { value: string; swatch_hex: string | null; image: CatalogImage | null }[]
  /** Values not listed ("+N"). */
  more: number
}

/** `rating` (E10b): average desc, then review count desc, unrated last. */
export type SortKey = 'featured' | 'popularity' | 'latest' | 'price_asc' | 'price_desc' | 'name' | 'rating'

export type AttributeDisplay = 'button' | 'swatch' | 'text'

export type ListingFacets = {
  categories: { slug: string; name: string; count: number }[]
  brands: { slug: string; name: string; count: number; selected: boolean }[]
  attributes: { slug: string; name: string; display: AttributeDisplay; values: { value: string; swatch_hex: string | null; count: number; selected: boolean }[] }[]
  price: { min: string | null; max: string | null } | null
  in_stock: { count: number }
  on_sale: { count: number }
}

/** `match` (SR1): with a search, `close` when nothing matched as typed and close spellings are shown. */
export type ListingContext = { category: { slug: string; name: string } | null; brand: { slug: string; name: string } | null; q: string | null; match?: 'exact' | 'close' | null }

export type ListingPagination = { current_page: number; per_page: number; total: number; last_page: number }

/** GET /store/products, normalised (see catalog/api.ts). */
export type ProductListing = {
  products: ProductCard[]
  pagination: ListingPagination
  facets: ListingFacets | null
  context: ListingContext | null
}

export type Breadcrumb = { name: string; url: string | null }

export type Seo = { title: string | null; description: string | null }

export type StoreCategory = {
  id: string
  slug: string
  name: string
  description_html: string | null
  image: MediaRef | null
  banner: MediaRef | null
  seo: Seo
  breadcrumbs: Breadcrumb[]
  children: { slug: string; name: string; image: MediaRef | null; product_count: number }[]
}

export type StoreBrand = { slug: string; name: string; description: string | null; logo: MediaRef | null; seo: Seo }

/**
 * How an option's values are drawn on the product page: `swatch` round colour chips, `image` round
 * photo chips (P1a: the value's first photo), `button` pills, `text` a select.
 */
export type OptionDisplay = AttributeDisplay | 'image'

export type ProductOptionValue = {
  value: string
  swatch_hex: string | null
  /** P1a: the value's first photo (a product image), null without photos; absent before P1a. */
  image?: (CatalogImage & { id: string }) | null
  /** P1a: ids from `images`, in order — the gallery shows them when this value is chosen (photo option only). */
  image_ids?: string[]
}

export type ProductOption = {
  name: string
  slug: string | null
  display: OptionDisplay
  values: ProductOptionValue[]
}

/** P1a: the size guide shown from the product page, in the request language (≤ 12 columns × 40 rows). */
export type SizeGuide = {
  title: string
  intro: string | null
  columns: { id: string; label: string }[]
  rows: { id: string; cells: Record<string, string> }[]
  note: string | null
  image: MediaRef | null
  /** SG2: how big it opens; null or absent = as the theme says. */
  window_size?: 'small' | 'medium' | 'large' | 'full' | null
}

export type ProductVariant = {
  id: string
  sku: string
  name: string
  option_values: Record<string, string>
  price: string
  compare_at_price: string | null
  on_sale: boolean
  discount_percent: number | null
  in_stock: boolean
  low_stock: boolean
  image_id: string | null
  /** P1a: the whole sellable quantity when 0 < qty ≤ the low-stock threshold (5), else null; absent before P1a. */
  stock_left?: number | null
  /** The unit price after the product's promotion (E8b); null when none applies to this variant. */
  promo_price: string | null
}

/** GET /store/products/{slug} */
export type ProductDetail = {
  id: string
  slug: string
  name: string
  url: string
  short_description: string | null
  description_html: string | null
  specifications: { label: string; value: string }[]
  brand: NamedLink | null
  category: NamedLink | null
  breadcrumbs: Breadcrumb[]
  images: (CatalogImage & { id: string })[]
  options: ProductOption[]
  /** P1a: the option whose values own photos (e.g. "Colour"); null or absent when none does. */
  photo_option?: string | null
  /** P1a: the product's (or its nearest category's) size guide; null or absent when none applies. */
  size_guide?: SizeGuide | null
  variants: ProductVariant[]
  price: string
  price_max: string
  on_sale: boolean
  in_stock: boolean
  is_new: boolean
  default_variant_id: string | null
  /** The live automatic product promotion (E8b); `price` is for the variant that gives `price`. */
  promotion: DisplayPromotion | null
  unit: string | null
  /** Sold in fractions (e.g. by weight). Not part of the E6 contract: integer quantities when absent. */
  allow_decimal?: boolean
  seo: Seo & { image_url: string | null }
  /** Approved reviews (E9): average as a one-decimal string ("4.5"); null without reviews. */
  rating?: { average: string; count: number } | null
  /** Staff preview only (?preview=1). */
  preview_state?: 'draft' | 'scheduled' | 'live' | 'expired'
  /** P1b: the product video, the gallery's last slide; null or absent when none. */
  video?: ProductVideo | null
  /** P1b: the owner's own labels on the photo (≤ 2); [] or absent when none. */
  badges?: CustomBadge[]
  /** P1b: delivery estimate and cash on delivery near the price; null or absent when shipping is not set up. */
  delivery?: ProductDelivery | null
  /** P1b: the product zones' payloads for this product. Absent (before P1b) = the bootstrap's store-wide `product.after`. */
  zones?: ProductZones | null
  /**
   * B22b: the product page layout built in the store builder — the most specific published
   * `product_layout` (product → category → all products; staff `?preview=draft`: the draft). Null or
   * absent = the classic product page (with its zones).
   */
  layout?: BuilderPage | null
  /** P1b: published questions; absent = the store has no questions & answers (no Questions tab). */
  questions_count?: number
}

/** GET /store/products/{slug}/related — `frequently_bought_source` (P1b): hand-picked, from co-purchases, or null when empty. */
export type RelatedProducts = { related: ProductCard[]; frequently_bought: ProductCard[]; frequently_bought_source?: 'manual' | 'automatic' | null }

/** GET /store/search/suggest */
export type SearchSuggestions = {
  products: { slug: string; name: string; url: string; image: CatalogImage | null; price: string }[]
  categories: { slug: string; name: string; url: string }[]
}

/* ---------------------------------------------------------------------------------------
 * Customer accounts, cart and wishlist (E7) — /api/v1/store/account/*, /store/cart, /store/wishlist, /store/geo/*
 * ------------------------------------------------------------------------------------- */

/** GET /store/account/me (null for guests) and the `customer` of sign-in responses. */
export type Customer = {
  id: string
  name: string
  /** BD1a: null for an account created by signing in with a mobile number (an e-mail can be added once). */
  email: string | null
  phone: string | null
  email_verified: boolean
  /** BD1a: the mobile number was confirmed with an SMS code. Absent (older payloads) = false. */
  phone_verified?: boolean
  /** BD1a: false for a phone-only account that never chose a password. Absent (older payloads) = true. */
  has_password?: boolean
  /** LOY2: loyalty points on the account; null while the shop's program is off (absent on older payloads). */
  loyalty?: CustomerLoyalty | null
}

export type CustomerLoyalty = {
  balance: number
  lifetime_earned: number
  point_value: string
  tier: { name: string; bonus_percent: number } | null
  next_tier: { name: string; points_needed: number } | null
  expiring: { points: number; by: string } | null
  expiry_months: number | null
}

/** How the guest cart was folded into the customer's cart on sign-in. */
export type CartMerge = { merged_lines: number; capped_lines: number }

/** POST /store/account/login and /register. */
export type SignInResult = { customer: Customer; merge: CartMerge | null }

/** BD1a: POST /store/account/otp/send and /store/checkout/phone/send (202) — seconds until a new code may be asked for, and the code's lifetime. */
export type PhoneCodeSent = { resend_after: number; expires_in: number }

/** BD1a: POST /store/account/otp/login — signed in, or a new shopper who still has to give a name. */
export type PhoneSignInResult = { status: 'signed_in'; customer: Customer; merge?: CartMerge | null } | { status: 'needs_profile'; phone: string }

/** BD1a: the e-mail field at checkout, and when the mobile number must be confirmed with an SMS code. */
export type CheckoutEmailMode = 'required' | 'optional' | 'hidden'

/** TH1: the division at checkout; without one the server takes the district's. */
export type CheckoutDivisionMode = 'required' | 'optional' | 'hidden'

export type CheckoutPostcodeMode = 'optional' | 'hidden'

/** TH1: `list` = the district's upazilas and thanas to choose from (or typed under "Other"); `text` = typed. */
export type CheckoutAreaMode = 'list' | 'text'
export type PhoneVerificationMode = 'off' | 'cod' | 'all'

/** CF2: the standard checkout fields whose names the store can change. */
export type CheckoutLabelField = 'name' | 'phone' | 'email' | 'recipient_name' | 'recipient_phone' | 'division' | 'district' | 'area' | 'postcode' | 'address_line' | 'notes'
/** CF2: the store's names for them, per language (missing = the standard name). */
export type CheckoutFieldLabels = Partial<Record<CheckoutLabelField, { en?: string; bn?: string }>>

/** CF1: a field of the store's own that the shopper fills in at checkout. */
export type CheckoutCustomField = {
  key: string
  label: string
  label_bn: string | null
  type: 'text' | 'textarea' | 'number' | 'date' | 'select'
  required: boolean
  /** The choices of a `select` (else empty). */
  options: string[]
}

export type GeoId = string | number

export type GeoDivision = { id: GeoId; name: string; name_bn: string | null }

export type GeoDistrict = { id: GeoId; division_id: GeoId; name: string; name_bn: string | null }

/** TH1: an upazila or city thana of a district. */
export type GeoThana = { id: GeoId; name: string; name_bn: string | null }

export type CustomerAddress = {
  id: string
  label: string | null
  recipient_name: string
  phone: string
  division: { id: GeoId; name: string }
  district: { id: GeoId; name: string }
  area: string
  address_line: string
  postcode: string | null
  is_default_shipping: boolean
  is_default_billing: boolean
}

export type AddressInput = {
  label: string | null
  recipient_name: string
  phone: string
  division_id: GeoId
  district_id: GeoId
  area: string
  address_line: string
  postcode: string | null
  is_default_shipping: boolean
  is_default_billing: boolean
}

export type CartLine = {
  id: string
  variant_id: string
  product: { slug: string; name: string; url: string; image: CatalogImage | null }
  variant_name: string | null
  option_values: Record<string, string>
  sku: string
  /** Decimal string ("2" or "1.500"). */
  quantity: string
  unit_price: string
  compare_at_price: string | null
  line_total: string
  purchasable: boolean
  in_stock: boolean
  /** Stock at the fulfilment store for tracked items; null = unlimited. */
  max_quantity: string | null
  exceeds_stock: boolean
  allow_decimal: boolean
  /** The discount on this line (E8b): its product discount plus its share of an order discount; `line_total` stays quantity × unit price. */
  discount_amount: string
  /** The product promotion applied to this line. */
  promotion: { id: string; name: string } | null
}

export type CartIssue = 'exceeds_stock' | 'unavailable' | (string & {})

/** Why a coupon was refused (422 COUPON_INVALID details.reason) or is not used any more (cart.coupon.reason). */
export type CouponReason = 'not_found' | 'not_started' | 'expired' | 'usage_limit_reached' | 'customer_limit_reached' | 'min_subtotal' | 'not_applicable' | 'better_offer' | (string & {})

/** The coupon on the cart (one per cart). `applied: false` — not used in the totals (a better offer applies, or it became invalid). */
export type CartCoupon = {
  code: string
  applied: boolean
  reason: CouponReason | null
  message: string | null
  promotion_name: string | null
}

export type CartPromotion = { id: string; name: string; kind: 'product' | 'order'; amount: string }

/** GET /store/cart — repriced by the server on every read. */
export type Cart = {
  id: string | null
  items: CartLine[]
  /** Sum of the purchasable lines' quantities, trimmed ("3", "1.5"). */
  item_count: string
  /** Before discounts. */
  subtotal: string
  discount_total: string
  tax_total: string
  total: string
  prices_include_tax: boolean
  currency: string | null
  issues: CartIssue[]
  promotions: CartPromotion[]
  /** The free-shipping promotion the cart qualifies for (delivery fee waived at checkout). */
  free_shipping: { id: string; name: string } | null
  coupon: CartCoupon | null
  /** UX1: the saving against the crossed-out prices plus the discounts. Absent from an older API. */
  savings_total?: string
  /** UX1: the nearest free-delivery threshold (`zones` [] = every zone, `remaining` "0.00" = reached); information, the checkout decides the fee. */
  free_delivery?: { zones: string[]; free_over: string; remaining: string; percent: number } | null
}

export type WishlistItem = { id: string; product: ProductCard; variant_id: string | null }

/** GET /store/wishlist (signed-in customers only). */
export type Wishlist = { items: WishlistItem[] }

/* ---------------------------------------------------------------------------------------
 * Checkout and orders (E8a) — /api/v1/store/checkout*, /store/shipping-methods, /store/orders/{number}
 * ------------------------------------------------------------------------------------- */

/** CT3: `on_account` = the order goes on what the customer owes the shop (offered to signed-in customers with a credit limit). */
export type PaymentMethodCode = 'cod' | 'bank_transfer' | 'on_account' | ManualPaymentMethodCode

/** BD1c: "Send Money" by bKash / Nagad / Rocket — the shopper pays from their phone, then sends the transaction ID. */
export type ManualPaymentMethodCode = 'bkash_manual' | 'nagad_manual' | 'rocket_manual'

/** The kind of the shop's receiving number (decides Send Money / Cash Out / Payment in the shopper's app). */
export type MobileAccountType = 'personal' | 'agent' | 'merchant'

/** A Send Money method with the shop's receiving number (public by design). */
export type ManualPaymentOption = {
  code: ManualPaymentMethodCode | (string & {})
  display_name: string
  account_number: string | null
  account_type: MobileAccountType | (string & {}) | null
  instructions: string | null
}

/** BD1c: the advance a cash-on-delivery order would need (delivery charge or a fixed amount), paid by Send Money. */
export type CodAdvance = { amount: string; methods: ManualPaymentOption[] }

/** The shopper's latest transaction ID for an order. */
export type PaymentClaim = {
  method: string
  transaction_id: string
  sender_phone: string
  status: 'submitted' | 'confirmed' | 'rejected' | (string & {})
  reject_reason: string | null
  submitted_at: string
}

/** What an order still owes by Send Money (`full` = the order, `advance` = a COD order's advance); null when nothing is due. */
export type PaymentDue = {
  amount: string
  currency: string | null
  purpose: 'full' | 'advance'
  expires_at: string | null
  methods: ManualPaymentOption[]
  claim: PaymentClaim | null
}

/** POST /store/orders/{number}/payment-claims — `token` (guest) or `phone` (track page); the signed-in owner sends neither. */
export type PaymentClaimInput = { method: string; sender_phone: string; transaction_id: string; token?: string; phone?: string }

/** GET /store/checkout/options */
export type CheckoutOptions = {
  available: boolean
  reason: null | 'no_fulfilment_store' | 'cart_empty' | (string & {})
  guest_checkout: boolean
  /** BD1c: Send Money methods also carry `instructions`, `account_number` and `account_type`. */
  payment_methods: { code: PaymentMethodCode; display_name: string; instructions_preview?: string | null; instructions?: string | null; account_number?: string | null; account_type?: MobileAccountType | (string & {}) | null }[]
  signed_in: boolean
  /** BD1a: the e-mail field; absent (older payloads) = required. */
  email_field?: CheckoutEmailMode
  /** BD1a: when the mobile number needs an SMS code; absent = off. */
  phone_verification?: PhoneVerificationMode
  /** BD1a: shoppers can sign in with a code sent to their mobile. */
  phone_login?: boolean
  /** BD3: false when the store has no fulfilment store for home delivery (pickup only); absent = true. */
  delivery_available?: boolean
  /** BD3: the stores the order can be collected from (click & collect); absent / empty = delivery only. */
  pickup_points?: PickupPoint[]
  /** CF1: the store's own fields; absent / empty = none. */
  custom_fields?: CheckoutCustomField[]
  /** CF2: the delivery note asked (`optional`) or left out (`hidden`); absent = optional. */
  notes_field?: 'optional' | 'hidden'
  /** CF2: the store's names for the standard fields; absent / empty = the standard names. */
  field_labels?: CheckoutFieldLabels
}

/** BD3: a store shoppers may collect an online order from, with its branch's address and phone. */
export type PickupPoint = {
  id: string
  store_id?: string
  name: string
  instructions: string | null
  branch: { name: string | null; address: string | null; phone: string | null }
}

/** BD3: how an order reaches the shopper — delivered to an address or collected at a pickup point. */
export type Fulfilment = 'delivery' | 'pickup'

/** A delivery method of the zone that serves a district. */
export type ShippingMethod = {
  id: string
  name: string
  description: string | null
  fee: string
  /** Delivery is free when the cart total reaches this amount. */
  free_over: string | null
  cod_allowed: boolean
  cod_fee: string
  eta_min_days: number
  eta_max_days: number
  /** BD2a: how `fee` is made up — the method's own fee, the area's change (may be negative) and the extra-weight charge. */
  base_fee?: string
  area_adjustment?: string
  weight_fee?: string
}

/** BD2a: GET /store/shipping/areas — the areas / thanas of a district the shopper chooses from. */
export type DeliveryArea = { id: string; name: string }

/** A promotion used by a priced order (checkout preview, placed order). */
export type AppliedPromotion = { name: string; kind: 'product' | 'order' | 'shipping'; amount: string }

/**
 * CT3: what a customer owes the shop and may still buy on credit. `held` = their orders on account
 * not delivered yet; `pay_by` = the earliest day something must be paid by.
 */
export type CustomerCredit = {
  outstanding: string
  held: string
  credit_limit: string
  available: string
  overdue: string
  pay_by: string | null
  credit_days: number
}

/** POST /store/checkout/preview — the cart repriced with delivery and COD fees. */
export type CheckoutPreview = {
  lines: CartLine[]
  subtotal: string
  /** Product and order discounts (E8b). */
  discount_total: string
  /** The delivery fee waived by a free-shipping promotion. */
  shipping_discount: string
  promotions: AppliedPromotion[]
  /** The coupon used in these totals; null when none (or when the cart's coupon is not applied). */
  coupon_code: string | null
  tax_total: string
  shipping_total: string
  cod_fee: string
  total: string
  currency: string | null
  prices_include_tax: boolean
  shipping_methods: ShippingMethod[]
  shipping_method_id: string | null
  /** BD3: `pickup` with the pickup point when one was sent; absent = delivery. */
  fulfilment?: Fulfilment
  pickup_point_id?: string | null
  payment_method: PaymentMethodCode | null
  issues: CartIssue[]
  /** BD1b: false when the given mobile number may not order with cash on delivery (it is then unusable here). Absent = available. */
  cod_available?: boolean
  /** BD1c: the advance a cash-on-delivery order needs (for the numbers given); null / absent = none. */
  cod_advance?: CodAdvance | null
  /** CT3: the shopper's credit and why this order does not fit it; null / absent = they cannot buy on account. */
  credit?: (CustomerCredit & { problem: 'overdue' | 'limit' | null }) | null
}

export type CheckoutAddressInput = {
  recipient_name: string
  phone: string
  /** TH1: left out when not chosen (the server takes the district's). */
  division_id?: GeoId
  district_id: GeoId
  area?: string
  /** BD2a: the chosen area of a district that has areas (then `area` is left out). */
  area_id?: string
  address_line: string
  postcode?: string
}

/** POST /store/checkout (with an Idempotency-Key header). */
export type PlaceOrderInput = {
  /** BD1a: `email` is left out when the store does not ask for it, or the shopper left the optional field empty. */
  contact: { name: string; email?: string; phone: string }
  shipping_address_id?: string
  address?: CheckoutAddressInput
  save_address?: boolean
  /** Required for a delivery order; left out (with the address) for a pickup order. */
  shipping_method_id?: string
  /** BD3: the pickup point of a click & collect order (then no address or delivery method). */
  pickup_point_id?: string
  payment_method: PaymentMethodCode
  notes?: string
  /** CF1: answers to the store's own fields, by key (empty ones left out). */
  custom_fields?: Record<string, string>
  /** CB3: answers to the inputs of its own the store put on its checkout design, by element id, with the published version filled in. */
  checkout_design?: { version: number | null; fields: Record<string, string | number | boolean | string[]> }
  expected_total: string
  /** P2a: the visitor's last campaign touch (UTM / short link) of the past 30 days; B15: `builder`, the page and section clicked toward a product. */
  attribution?: OrderAttribution
}

/** The pricing part of the place body; the preview tolerates partial input. */
export type CheckoutPreviewInput = {
  /** BD1b: the contact number (once it is a valid mobile), for `cod_available`. */
  contact?: { phone: string }
  shipping_address_id?: string
  address?: Partial<CheckoutAddressInput>
  shipping_method_id?: string
  /** BD3: a pickup point instead of an address. */
  pickup_point_id?: string
  payment_method?: PaymentMethodCode
}

/** BD1b: `pending_confirmation` = a cash-on-delivery order the shop will call about before sending it. */
export type OrderStatus = 'pending_confirmation' | 'pending_payment' | 'confirmed' | 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'failed' | (string & {})

/** GET /store/orders/{number}?token= — and the `order` of the placement response. */
export type OrderView = {
  number: string
  status: OrderStatus
  status_label: string
  /** BD1c: `partially_paid` = the advance of a cash-on-delivery order is paid. */
  payment_status: 'unpaid' | 'paid' | 'partially_paid' | (string & {})
  payment_method: PaymentMethodCode
  payment_method_label: string
  /** Bank transfer details while the order waits for the money; null otherwise. */
  payment_instructions: string | null
  placed_at: string
  expires_at: string | null
  contact: { name: string; email: string | null; phone: string }
  /** null for a pickup order (BD3). */
  shipping_address: { recipient_name: string; phone: string; division: string; district: string; area: string | null; address_line: string; postcode: string | null } | null
  /** BD3: `pickup` = collected at `pickup_point`; absent (older payloads) = delivery. */
  fulfilment?: Fulfilment | (string & {})
  pickup_point?: { id: string | null; name: string | null; instructions: string | null; branch: { name: string | null; address: string | null; phone: string | null } } | null
  shipping_method_name: string | null
  eta_min_days: number | null
  eta_max_days: number | null
  lines: {
    product_name: string
    variant_name: string | null
    sku: string
    image_url: string | null
    quantity: string
    unit_price: string
    line_total: string
    product_url: string | null
    /** Item discount plus the line's share of the order discount (E8b). */
    discount_amount: string
  }[]
  subtotal: string
  discount_total: string
  shipping_discount: string
  promotions: AppliedPromotion[]
  coupon_code: string | null
  tax_total: string
  shipping_total: string
  cod_fee: string
  total: string
  /** CT3: an order on account — what it adds to the customer's dues and when that must be paid (`due_date` once delivered); null / absent = paid another way. */
  on_account?: { amount: string; credit_days: number; due_date: string | null } | null
  currency: string | null
  prices_include_tax: boolean
  courier_name: string | null
  tracking_number: string | null
  history: { status: OrderStatus; label: string; at: string }[]
  /** BD1c: what is still owed by Send Money (with the latest transaction ID); null / absent = nothing. */
  payment_due?: PaymentDue | null
}

/** 201 of POST /store/checkout; the access token is only for guests (null for customers). */
export type PlacedOrder = { order: OrderView; access_token: string | null }

/* ---------------------------------------------------------------------------------------
 * Customer account area (E9) — /api/v1/store/account/orders*, /store/account/reviews*, /store/products/{slug}/reviews
 * ------------------------------------------------------------------------------------- */

/** The order-history tabs: `open` = pending payment, confirmed, processing or shipped. */
export type AccountOrderFilter = 'open' | 'delivered' | 'cancelled'

/** A row of GET /store/account/orders (newest first, 10 per page). */
export type AccountOrderRow = {
  number: string
  placed_at: string
  status: OrderStatus
  status_label: string
  payment_status: 'unpaid' | 'paid' | (string & {})
  payment_method?: PaymentMethodCode | (string & {})
  payment_method_label: string
  item_count: number | string
  total: string
  currency: string | null
  first_item: { name: string; image_url: string | null } | null
  /** BD3: a pickup order's `shipped` reads "ready for pickup". */
  fulfilment?: Fulfilment | (string & {})
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected' | (string & {})

/** The customer's review of an order line's product, as the order detail carries it. */
export type LineReview = { id: string; rating: number; status: ReviewStatus }

export type AccountOrderLine = OrderView['lines'][number] & {
  /** The order line's id — `order_line_id` of a return request (E10b). */
  id?: string
  /** The product to review (POST /store/account/reviews takes it). */
  product_id?: string | null
  review: LineReview | null
  /** A delivered line whose product the customer has not reviewed yet. */
  reviewable: boolean
  /** What can still be returned (E10b): ordered minus the quantity in open or completed returns. */
  returnable_quantity?: string | null
}

/** GET /store/account/orders/{number}: the order view plus what the customer may do with it. */
export type AccountOrder = Omit<OrderView, 'lines'> & {
  lines: AccountOrderLine[]
  can_cancel: boolean
  /** E10b: delivered, paid and within the store's return window. */
  returnable?: boolean
  /** E10b: the last moment a return can be requested (null when returns do not apply). */
  return_deadline?: string | null
  returns?: OrderReturnSummary[]
}

/* ---------------------------------------------------------------------------------------
 * Online returns (E10b) — /api/v1/store/account/orders/{number}/returns, /store/account/returns*
 * ------------------------------------------------------------------------------------- */

export type ReturnStatus = 'requested' | 'approved' | 'received' | 'refunded' | 'rejected' | 'cancelled' | (string & {})

export type ReturnReasonCode = 'damaged' | 'wrong_item' | 'not_as_described' | 'changed_mind' | 'other'

/** A returned line; the name fields may be absent where the order's own lines name it. */
export type OrderReturnLine = {
  order_line_id?: string | null
  product_name?: string | null
  variant_name?: string | null
  sku?: string | null
  quantity: string
  amount?: string | null
}

/** A return as the order detail lists it. */
export type OrderReturnSummary = {
  number: string
  status: ReturnStatus
  status_label: string
  lines: OrderReturnLine[]
  /** Computed by the server (proportional share of what was paid); final once refunded. */
  refund_amount: string | null
  /** CT3: a return of an order on account — `credited_total` of the refund came off what the customer owes, the rest was paid back. */
  on_account?: boolean
  credited_total?: string
  created_at: string
}

/** A row of GET /store/account/returns and the answer of create / cancel. */
export type AccountReturn = OrderReturnSummary & {
  order?: { number: string } | null
  order_number?: string | null
  reason_code?: ReturnReasonCode | (string & {}) | null
  reason_label?: string | null
  rejection_reason?: string | null
  refunded_at?: string | null
  currency?: string | null
}

export type ReturnRequestInput = {
  reason_code: ReturnReasonCode
  note?: string
  lines: { order_line_id: string; quantity: string }[]
}

export type ReorderSkipReason = 'unavailable' | 'out_of_stock' | 'limit' | (string & {})

/** POST /store/account/orders/{number}/reorder — today's prices. */
export type ReorderResult = {
  cart: Cart
  added: { variant_id: string; name: string; quantity: string | number }[]
  skipped: { name: string; reason: ReorderSkipReason }[]
}

/** A review of GET /store/account/reviews (any status) and of the create/update answers. */
export type MyReview = {
  id: string
  product_id?: string
  product: { id: string; name: string; slug: string | null; image_url?: string | null; image?: CatalogImage | null } | null
  rating: number
  title: string | null
  body: string
  status: ReviewStatus
  rejection_reason: string | null
  created_at: string
  updated_at?: string | null
}

export type ReviewInput = { product_id: string; rating: number; title: string | null; body: string }

/** An approved review on the product page; the author is "first name + last initial". */
export type PublicReview = { id: string; rating: number; title: string | null; body: string; author: string; created_at: string; verified: boolean }

export type RatingSummary = { average: string; count: number; distribution: Partial<Record<'1' | '2' | '3' | '4' | '5', number>> }

export type ReviewSort = 'newest' | 'highest' | 'lowest'

/** GET /store/products/{slug}/reviews, normalised (see reviews/api.ts). */
export type ProductReviews = { reviews: PublicReview[]; summary: RatingSummary; pagination: ListingPagination }

/* ---------------------------------------------------------------------------------------
 * Blog and popup (E11) — GET /api/v1/store/blog, /store/blog/categories, /store/blog/{slug}
 * ------------------------------------------------------------------------------------- */

/** A published post as the blog list (and the homepage teaser) returns it. */
export type BlogPostRow = {
  slug: string
  title: string
  excerpt: string | null
  cover: MediaRef | null
  category: { name: string; slug: string } | null
  /** The author's first name. */
  author: string | null
  published_at: string
  reading_minutes: number
}

/** GET /store/blog/categories — only categories with published posts. */
export type BlogCategory = { slug: string; name: string; description: string | null; post_count: number }

export type BlogPostLink = { slug: string; title: string }

/** GET /store/blog/{slug} — body_html is sanitized on save (ADR-009). */
export type BlogPostDetail = BlogPostRow & {
  body_html: string
  seo_title: string | null
  seo_description: string | null
  updated_at?: string | null
  prev: BlogPostLink | null
  next: BlogPostLink | null
  related: BlogPostRow[]
}

/** `category`: the filtered category (`meta.category`), also when it has no published posts yet. */
export type BlogListing = { posts: BlogPostRow[]; pagination: ListingPagination; category: Pick<BlogCategory, 'slug' | 'name' | 'description'> | null }

export type PopupFrequency = 'once_per_session' | 'once_per_day' | 'once_per_week'

/** The live popup banner (bootstrap `popup`), or null. */
export type StorePopup = {
  id: string
  title: string | null
  subtitle: string | null
  image: MediaRef | null
  mobile_image: MediaRef | null
  link_url: string | null
  button_label: string | null
  delay_seconds: number
  frequency: PopupFrequency
  /** Part of the "already seen" key, so an edited popup is shown again. */
  updated_at?: string | null
}
