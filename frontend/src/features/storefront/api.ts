import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { TranslationsInput, TranslationsMap } from '@/features/translations/translations'
import { api } from '@/lib/api/client'
import { translate } from '@/i18n/use-i18n'
import type { AdminMessageKey } from '@/i18n/types'
import type { AssistantSettingsInput } from '@/features/storefront/assistant/model'
import { THEME_PRESET_KEYS, type ThemePresetKey } from '@/storefront/demos/presets'
import { BANGLA_FONTS, BODY_FONT_KEYS, HEADING_FONT_KEYS } from '@/storefront/fonts'
import type { BanglaRoleFont, CheckoutFieldLabels, BanglaTypography, BodyFont, CustomFontKey, DarkMode, HeadingFont, LogoHeight, ThemeEffects, ThemeFonts } from '@/storefront/types'

/** BN3b: labels read in the admin's current language (`<prefix>.<key>`), enumerable like a plain record. */
export function adminLabels<K extends string>(prefix: string, keys: readonly K[]): Record<K, string> {
  const out = {} as Record<K, string>
  for (const key of keys) Object.defineProperty(out, key, { enumerable: true, get: () => translate(`${prefix}.${key}` as AdminMessageKey) })
  return out
}

export type StorefrontSettings = {
  is_enabled: boolean
  site_name: string
  meta_description: string | null
  /** Store whose stock decides web availability; null = tracked products show as out of stock. */
  fulfilment_store_id: string | null
  /** Shoppers may check out without an account (default on). */
  guest_checkout_enabled?: boolean
  /** Days after delivery in which customers may request a return (0 = returns off; E10b). */
  return_window_days?: number
  /** Search engines may index the store (default on; off = robots.txt "Disallow: /" and noindex on every page; E12a). */
  allow_indexing?: boolean
  /** Shoppers may switch the store to Bangla (default on; E12b). */
  bangla_enabled?: boolean
  /** Language for visitors who have not chosen one; must be an enabled language (E12b). */
  default_locale?: StoreLocale
  /** Amounts and numbers in Bengali digits (০১২…) when the store is in Bangla (default off; E12b). */
  bangla_digits?: boolean
  /** P2b: share buttons on product, campaign and blog pages (default on). */
  share_buttons?: boolean
  /** P2b: the shop's WhatsApp number as digits for wa.me ("8801712345678"); null = none. */
  whatsapp_number?: string | null
  /** P2b: "Order on WhatsApp" next to Buy now (default on; works once a number is set). */
  whatsapp_order_button?: boolean
  /** P2b: floating WhatsApp chat button on every store page (default on; works once a number is set). */
  whatsapp_chat_button?: boolean
  /** AI2b: the shopper support assistant (read with `readAssistantSettings`; off by default). */
  assistant?: unknown
  /** BD1a: the e-mail field at checkout (default optional). */
  checkout_email?: CheckoutEmailMode
  /** BD1a: confirm the shopper's mobile number with an SMS code (default off). */
  checkout_phone_verification?: CheckoutPhoneVerification
  /** TH1: the division field at checkout (default optional: worked out from the district). */
  checkout_division?: CheckoutDivisionMode
  /** TH1: the postcode field at checkout (default optional). */
  checkout_postcode?: CheckoutPostcodeMode
  /** TH1: area as a thana list of the district (default) or typed text. */
  checkout_area?: CheckoutAreaMode
  /** CF1: the store's own checkout fields (present when the server has them). */
  checkout_custom_fields?: CheckoutCustomField[]
  /** CF2: the delivery note at checkout (default optional). */
  checkout_notes?: CheckoutNotesMode
  /** CF2: the store's names for the standard checkout fields (present when the server has them). */
  checkout_field_labels?: CheckoutFieldLabels | null
  /** BD1a (read-only): SMS is on and can send order messages. */
  sms_ready?: boolean
  /** BD1a (read-only): SMS can send sign-in / checkout codes; needed for phone verification. */
  otp_ready?: boolean
  /** BD1b: hold cash-on-delivery orders for a call — none, only risky ones or all (default off). */
  cod_review?: CodReviewMode
  /** BD1b: with `risky`, numbers whose delivery success rate is below this % are held (0–100, default 70). */
  cod_review_min_success_rate?: number
  /** BD1b: with `risky`, also hold orders from numbers that have no delivered order yet (default off). */
  cod_review_new_numbers?: boolean
  /** BD1c: ask an advance delivery charge by Send Money on cash-on-delivery orders — none, only risky ones (the COD check rules) or all (default off). */
  cod_advance?: CodReviewMode
  /** BD1c: the advance is the order's delivery charge (+ COD fee) or a fixed amount (default `delivery`). */
  cod_advance_amount?: CodAdvanceAmount
  /** BD1c: the fixed advance (decimal string > 0) with `fixed`; null otherwise. */
  cod_advance_fixed?: string | null
  /** BD1c: hours the shopper has to pay the advance before the order is cancelled (1–168, default 24). */
  cod_advance_hold_hours?: number
  /** BD1c (read-only): at least one bKash / Nagad / Rocket Send Money method is on; otherwise no advance is asked. */
  cod_advance_ready?: boolean
  /** BD2b: remind signed-in shoppers of a cart they left (default off; present when the server has it). */
  cart_reminders?: boolean
  /** BD2b: hours after the cart's last change before the reminder goes (1–72, default 3). */
  cart_reminder_after_hours?: number
  /** BD2b: e-mail the shopper when the order is shipped / delivered (default on). */
  email_shipped?: boolean
  email_delivered?: boolean
  updated_at: string | null
}

/** BD2b: cart reminders sent in the last 30 days and how many of those shoppers ordered within 7 days. */
export type CartReminderSummary = { sent_30d: number; ordered_30d: number }

export type CodReviewMode = 'off' | 'risky' | 'all'
export type CodAdvanceAmount = 'delivery' | 'fixed'

export type StoreLocale = 'en' | 'bn'
export type CheckoutEmailMode = 'required' | 'optional' | 'hidden'
export type CheckoutPhoneVerification = 'off' | 'cod' | 'all'
export type CheckoutDivisionMode = 'required' | 'optional' | 'hidden'
export type CheckoutPostcodeMode = 'optional' | 'hidden'
export type CheckoutAreaMode = 'list' | 'text'
export type CheckoutNotesMode = 'optional' | 'hidden'
export type { CheckoutFieldLabels, CheckoutLabelField } from '@/storefront/types'
export type CheckoutCustomFieldType = 'text' | 'textarea' | 'number' | 'date' | 'select'
/** CF1: `key` is made by the server for a new field (left out) and kept across edits. */
export type CheckoutCustomField = { key?: string; label: string; label_bn: string | null; type: CheckoutCustomFieldType; required: boolean; options: string[] }

export type StorefrontDomain = {
  id: string
  host: string
  is_primary: boolean
  /** P2a: the page this host's `/` shows (e.g. `/p/eid-sale`); null = the home page. */
  entry_path?: string | null
  created_at: string | null
}

export const THEME_COLORS = ['primary', 'primary_foreground', 'accent', 'accent_foreground', 'highlight', 'sale', 'heading', 'text', 'canvas', 'surface', 'border'] as const
export type ThemeColor = (typeof THEME_COLORS)[number]
/**
 * B3 colour roles. null = follow another role (and the value of themes from before B3):
 * button → primary, button_foreground → primary_foreground, link → accent; button_hover null =
 * the automatic hover (each button's brightness change).
 */
export const THEME_ROLE_COLORS = ['button', 'button_foreground', 'button_hover', 'link'] as const
export type ThemeRoleColor = (typeof THEME_ROLE_COLORS)[number]
/** The store palette: up to eight named colours offered in every colour picker (B3). */
export const MAX_PALETTE_COLORS = 8
/** `hex`: `#rrggbb`, or `#rrggbbaa` for a see-through colour. */
export type PaletteEntry = { name: string; hex: string }
/** B3 type scale (storefront/type-scale.ts has the defaults and limits). */
export type ThemeTypeScale = { body_size: number; heading_scale: number; line_height: number; heading_weight: number; mobile_scale: number; letter_spacing: number }

/** B10: the built-in fonts (storefront/fonts.ts is the catalogue); uploaded fonts are `custom:<uuid>` on top. */
export const HEADING_FONTS = HEADING_FONT_KEYS
export const BODY_FONTS = BODY_FONT_KEYS
export { BANGLA_FONTS }
export type { BanglaRoleFont, BodyFont, CustomFontKey, HeadingFont, ThemeFonts }
/** B10 theme typography: fonts (built-in or `custom:<uuid>`), Bangla fonts (null = default) and Bangla spacing. */
export type ThemeTypography = { heading_font: HeadingFont; body_font: BodyFont } & Partial<ThemeTypeScale> & BanglaTypography
export const BUTTON_STYLES = ['pill', 'rounded', 'square'] as const

/* Theme presets and layout variants (T1); the first value of each list is today's look. */
/** B11: listed once in storefront/demos/presets.ts (`default` + the demo looks). */
export const THEME_PRESETS = THEME_PRESET_KEYS
export type { ThemePresetKey }
export const LAYOUT_OPTIONS = {
  header_style: ['standard', 'centered', 'commerce'],
  footer_style: ['columns', 'showcase', 'widgets'],
  card_style: ['standard', 'minimal', 'commerce', 'arched'],
  hero_style: ['full', 'tiles', 'sale'],
  heading_case: ['normal', 'lowercase', 'uppercase'],
  top_bar: ['none', 'ticker', 'utility'],
} as const
export type LayoutVariantKey = keyof typeof LAYOUT_OPTIONS
export type LayoutVariants = { [K in LayoutVariantKey]: (typeof LAYOUT_OPTIONS)[K][number] }
export const LAYOUT_VARIANT_KEYS = Object.keys(LAYOUT_OPTIONS) as LayoutVariantKey[]
export const SOCIAL_NETWORKS = ['facebook', 'instagram', 'youtube', 'tiktok', 'x', 'linkedin'] as const
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number]
export const MAX_PAYMENT_LOGOS = 10

/** The theme document exactly as the API stores it (backend Domain/ThemeSchema). */
export type ThemeDocument = {
  /** The B3 roles are absent in documents from before B3 (= null). */
  colors: Record<ThemeColor, string> & Partial<Record<ThemeRoleColor, string | null>>
  /** The type scale keys are absent in documents from before B3 (= the defaults). */
  typography: ThemeTypography
  /** Absent before B3 (= none). */
  palette?: PaletteEntry[]
  shape: { button_style: (typeof BUTTON_STYLES)[number]; card_radius: number }
  /** Absent only in documents from before T1 (read as today's look). */
  /** FW: `full_width` is absent before FW (= off: the content keeps `container_width`). */
  /** SG1: `size_guide_width` — the size guide pop-up on product pages; absent before SG1 (= standard). */
  layout: { container_width: number; sticky_header: boolean; full_width?: boolean; size_guide_width?: 'standard' | 'wide' | 'full' } & Partial<LayoutVariants>
  /** The preset the theme was last set from; absent before T1 (= `default`). */
  preset?: ThemePresetKey
  logo_media_id: string | null
  /** L1: absent before L1 (= the header style's own size). */
  logo_height?: LogoHeight | null
  /** D1: absent before D1 (= `off`). */
  dark_mode?: DarkMode
  favicon_media_id: string | null
  announcement: {
    enabled: boolean
    text: string | null
    link: string | null
    background: string
    foreground: string
    starts_at: string | null
    ends_at: string | null
    /** Bangla announcement text (E12b): `{bn: {text}}`. */
    translations?: TranslationsMap | TranslationsInput
  }
  footer: {
    about: string | null
    copyright: string | null
    contact: { email: string | null; phone: string | null; address: string | null }
    social: Record<SocialNetwork, string | null>
    payment_logo_media_ids: string[]
  }
  /** B20: store-wide add-to-cart effects; absent / null = the defaults (bump, button feedback on). */
  effects?: ThemeEffects | null
}

export type ThemeResponse = {
  settings: ThemeDocument
  /** Only returned to holders of storefront.custom_css. */
  custom_css: string | null
  has_custom_css: boolean
  updated_at: string | null
}

/** The theme document (the global styles panel edits its colours, palette, typography and shape). */
export type ThemeSettings = ThemeDocument

/** GET /storefront/theme/draft (B3): the theme draft, what is live, and the custom CSS (still saved immediately). */
export type ThemeDraft = {
  settings: ThemeDocument
  /** 0 before the first edit. */
  draft_revision: number
  has_unpublished_changes: boolean
  draft_updated_at?: string | null
  published: { version_id?: string; number: number; published_at: string | null } | null
  /** The store URL showing the draft to signed-in staff (`…?preview=draft`); null without a store domain. */
  preview_url?: string | null
  /** Only returned to holders of storefront.custom_css. */
  custom_css: string | null
  has_custom_css: boolean
  /** B10: the fonts in effect for the draft (Bangla fonts resolved) and the uploaded fonts it uses. */
  fonts?: ThemeFonts | null
}

/** A published theme version (GET /storefront/theme/versions). */
export type ThemeVersion = {
  id: string
  number: number
  note: string | null
  published_at: string | null
  created_by: { id: string; name: string | null } | null
  created_at: string | null
}

/** GET /storefront/theme/presets: a preset and the full theme it produces on a blank theme. */
export type ThemePreset = {
  key: ThemePresetKey
  name: string
  description: string
  theme: Pick<ThemeDocument, 'colors' | 'typography' | 'shape' | 'layout' | 'preset'>
}

export const MENU_LOCATIONS = ['main', 'mobile', 'footer_1', 'footer_2', 'footer_3'] as const
export type MenuLocation = (typeof MENU_LOCATIONS)[number]
export const MENU_LOCATION_LABELS: Record<MenuLocation, string> = adminLabels('storeAdmin.menuLocation', MENU_LOCATIONS)

export type MenuSummary = { id: string; name: string; location: MenuLocation; location_label: string; is_active: boolean; updated_at: string | null }

/** `blog` is the blog index (no target); `blog_category` and `blog_post` link one record (E11). */
export type MenuItemType = 'custom' | 'page' | 'category' | 'brand' | 'blog' | 'blog_category' | 'blog_post'

export type MenuItemNode = {
  id?: string
  type?: MenuItemType
  label: string
  /** Custom links only; page, category and brand items resolve their address on the storefront. */
  url: string | null
  /** The linked content page, category or brand (types "page", "category", "brand"). */
  target_id?: string | null
  open_in_new_tab: boolean
  is_visible: boolean
  is_mega: boolean
  mega_columns: number | null
  image_media_id: string | null
  /** Bangla label (E12b): `{bn: {label}}`. */
  translations?: TranslationsMap | TranslationsInput
  children: MenuItemNode[]
}

export type MenuDetail = MenuSummary & { items: MenuItemNode[] }

export type LinkTargetPage = { id: string; slug: string; title: string; status: 'draft' | 'published' }
/** A category or brand a menu item can link to; `url` is null while it has no visible web listing. */
export type LinkTargetTerm = { id: string; name: string; url: string | null }
/** A blog category a menu item can link to (E11). */
export type LinkTargetBlogCategory = { id: string; name: string; slug: string }
/** A blog post a menu item can link to; drafts and scheduled posts are listed but flagged (E11). */
export type LinkTargetBlogPost = { id: string; title: string; slug: string; status: 'draft' | 'published'; state?: 'draft' | 'scheduled' | 'published' }
export type LinkTargets = {
  pages: LinkTargetPage[]
  categories?: LinkTargetTerm[]
  brands?: LinkTargetTerm[]
  blog_categories?: LinkTargetBlogCategory[]
  blog_posts?: LinkTargetBlogPost[]
}

export const BANNER_PLACEMENTS = ['hero_slider', 'home_promo', 'popup'] as const
export type BannerPlacement = (typeof BANNER_PLACEMENTS)[number]
export const BANNER_PLACEMENT_LABELS: Record<BannerPlacement, string> = adminLabels('storeAdmin.placement', BANNER_PLACEMENTS)
/** Picture size and use of each banner placement, shown on the banner pages. */
export const BANNER_PLACEMENT_HINTS: Record<BannerPlacement, string> = adminLabels('storeAdmin.placementHint', BANNER_PLACEMENTS)
/** How often a visitor sees the popup banner (E11). */
export const POPUP_FREQUENCIES = ['once_per_session', 'once_per_day', 'once_per_week'] as const
export type PopupFrequency = (typeof POPUP_FREQUENCIES)[number]
export const POPUP_FREQUENCY_LABELS: Record<PopupFrequency, string> = adminLabels('storeAdmin.popupFrequency', POPUP_FREQUENCIES)
export const POPUP_DELAY = { min: 0, max: 60, default: 5 } as const
export type TextPosition = 'left' | 'center' | 'right'

export type Banner = {
  id: string
  placement: BannerPlacement
  name: string
  kicker: string | null
  title: string | null
  subtitle: string | null
  link_url: string | null
  button_label: string | null
  secondary_link_url: string | null
  secondary_button_label: string | null
  desktop_media_id: string
  mobile_media_id: string | null
  text_color: string
  text_position: TextPosition
  starts_at: string | null
  ends_at: string | null
  is_active: boolean
  /** Popup placement only (E11): seconds before it opens (0–60) and how often a visitor sees it; null elsewhere. */
  popup_delay_seconds?: number | null
  popup_frequency?: PopupFrequency | null
  /** Active and inside its schedule right now. */
  is_live: boolean
  state: 'live' | 'inactive' | 'scheduled' | 'ended'
  sort_order: number
  updated_at: string | null
  /** Bangla texts (E12b): kicker, title, subtitle, button_label, secondary_button_label. */
  translations?: TranslationsMap
}

export type BannerInput = Omit<Banner, 'id' | 'is_live' | 'state' | 'sort_order' | 'updated_at' | 'translations'> & { translations?: TranslationsInput }

export const SECTION_TYPES = [
  'hero_slider', 'banner_grid', 'rich_text', 'features_strip', 'testimonials', 'newsletter',
  'product_carousel', 'product_grid', 'product_tabs', 'category_strip', 'brand_strip', 'hot_deals', 'blog_posts',
] as const
export type SectionType = (typeof SECTION_TYPES)[number]
export type SectionState = 'live' | 'disabled' | 'scheduled' | 'expired'

export const BANNER_GRID_LAYOUTS = ['2-col', '3-col', '3-col-split', '4-col'] as const
export type BannerGridLayout = (typeof BANNER_GRID_LAYOUTS)[number]
export const FEATURE_ICONS = ['truck', 'shield-check', 'credit-card', 'headset', 'gift', 'rotate-ccw', 'badge-percent', 'clock', 'leaf', 'heart', 'star', 'store'] as const
export type FeatureIcon = (typeof FEATURE_ICONS)[number]

export type FeatureItem = { icon: FeatureIcon; title: string; text: string | null }
export type TestimonialItem = { quote: string; name: string; role: string | null; rating: number | null; avatar_media_id: string | null }

export const PRODUCT_SOURCES = ['manual', 'featured', 'new_arrivals', 'best_sellers', 'on_sale', 'category'] as const
export type ProductSource = (typeof PRODUCT_SOURCES)[number]
export type TabSource = Exclude<ProductSource, 'manual'>
export type ProductTab = { label: string; source: TabSource; category_id: string | null }

/** Section configs exactly as the API stores them (backend Domain/SectionType). */
export type SectionConfigs = {
  /** `width`: absent = as wide as the screen. */
  hero_slider: { autoplay_seconds: number; height: 'medium' | 'large'; width?: 'full' | 'boxed' }
  banner_grid: { layout: BannerGridLayout }
  rich_text: { body_html: string; alignment: 'left' | 'center'; width: 'narrow' | 'wide'; background: string | null }
  features_strip: { items: FeatureItem[]; background: string | null }
  testimonials: { items: TestimonialItem[]; background: string | null }
  newsletter: { text: string | null; button_label: string; image_media_id: string | null; background: string; foreground: string }
  product_carousel: { source: ProductSource; category_id: string | null; limit: number; view_all_url: string | null }
  product_grid: { source: ProductSource; category_id: string | null; limit: number; columns: 3 | 4 | 5; view_all_url: string | null }
  product_tabs: { tabs: ProductTab[]; limit: number }
  category_strip: { source: 'manual' | 'top_level'; limit: number }
  brand_strip: { source: 'manual' | 'all'; limit: number }
  /** Flash-sale products (E8b): one countdown promotion, or every live one when `promotion_id` is null. */
  hot_deals: { promotion_id: string | null; limit: number; view_all_url: string | null }
  /** Latest blog posts (E11): one category or all (`category_id` null); 3–12 posts. */
  blog_posts: { category_id: string | null; limit: number; view_all_url: string | null }
}
export type AnySectionConfig = SectionConfigs[SectionType]

/** The store page a section stands on: the homepage, or (SGP1) the shop page, where sections are its product groups. */
export type SectionPlacement = 'home' | 'shop'

export type HomepageSection = {
  id: string
  placement?: SectionPlacement
  type: SectionType
  type_label: string
  title: string | null
  subtitle: string | null
  config: AnySectionConfig
  banner_ids: string[]
  /** Hand-picked products, categories or brands of a manual product/category/brand section, in order. */
  item_ids?: string[]
  /** The same records with their names, when the API includes them. */
  items?: SectionItemRef[]
  is_enabled: boolean
  starts_at: string | null
  ends_at: string | null
  state: SectionState
  sort_order: number
  updated_at: string | null
  /** Bangla texts (E12b): title, subtitle, and the type's texts (rich text `body_html`; newsletter `text`, `button_label`). */
  translations?: TranslationsMap
}

export type SectionItemRef = { id: string; name: string; image_url?: string | null }

export type SectionTypeInfo = {
  type: SectionType
  label: string
  description: string
  banner_placement: BannerPlacement | null
  items: { min: number; max: number } | null
  defaults: AnySectionConfig
}

export type SectionInput = {
  /** Only when it is made, and only for the shop page (absent = the homepage). */
  placement?: SectionPlacement
  type?: SectionType
  title: string | null
  subtitle: string | null
  config: AnySectionConfig
  banner_ids?: string[]
  item_ids?: string[]
  is_enabled: boolean
  starts_at: string | null
  ends_at: string | null
  translations?: TranslationsInput
}

export const storefrontKeys = {
  all: ['storefront'] as const,
  settings: ['storefront', 'settings'] as const,
  domains: ['storefront', 'domains'] as const,
  theme: ['storefront', 'theme'] as const,
  themePresets: ['storefront', 'theme', 'presets'] as const,
  themeDraft: ['storefront', 'theme', 'draft'] as const,
  themeVersions: ['storefront', 'theme', 'versions'] as const,
  fonts: ['storefront', 'fonts'] as const,
  menus: ['storefront', 'menus'] as const,
  menu: (id: string) => ['storefront', 'menus', id] as const,
  linkTargets: ['storefront', 'link-targets'] as const,
  banners: ['storefront', 'banners'] as const,
  sections: ['storefront', 'homepage-sections'] as const,
  sectionTypes: ['storefront', 'homepage-sections', 'types'] as const,
  shopGroups: ['storefront', 'shop-groups'] as const,
}

export function useStorefrontSettingsQuery(enabled = true) {
  return useQuery({
    queryKey: storefrontKeys.settings,
    enabled,
    queryFn: ({ signal }) => api.get<StorefrontSettings>('/storefront/settings', { signal }).then((r) => r.data),
  })
}

export function useSaveStorefrontSettingsMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (
      input: Partial<
        Pick<
          StorefrontSettings,
          | 'is_enabled'
          | 'site_name'
          | 'meta_description'
          | 'fulfilment_store_id'
          | 'guest_checkout_enabled'
          | 'return_window_days'
          | 'allow_indexing'
          | 'bangla_enabled'
          | 'default_locale'
          | 'bangla_digits'
          | 'share_buttons'
          | 'whatsapp_number'
          | 'whatsapp_order_button'
          | 'whatsapp_chat_button'
          | 'checkout_email'
          | 'checkout_phone_verification'
          | 'checkout_division'
          | 'checkout_postcode'
          | 'checkout_area'
          | 'checkout_custom_fields'
          | 'checkout_notes'
          | 'checkout_field_labels'
          | 'cod_review'
          | 'cod_review_min_success_rate'
          | 'cod_review_new_numbers'
          | 'cod_advance'
          | 'cod_advance_amount'
          | 'cod_advance_fixed'
          | 'cod_advance_hold_hours'
          | 'cart_reminders'
          | 'cart_reminder_after_hours'
          | 'email_shipped'
          | 'email_delivered'
        >
      > & { assistant?: AssistantSettingsInput },
    ) =>
      api.patch<StorefrontSettings>('/storefront/settings', input).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(storefrontKeys.settings, data)
      // SGP1: the first save of a store also creates its standard product groups.
      void queryClient.invalidateQueries({ queryKey: storefrontKeys.shopGroups })
    },
  })
}

export function useCartReminderSummaryQuery(enabled: boolean) {
  return useQuery({
    queryKey: ['storefront', 'cart-reminders', 'summary'] as const,
    queryFn: ({ signal }) => api.get<CartReminderSummary>('/storefront/cart-reminders/summary', { signal }).then((r) => r.data),
    enabled,
    retry: false,
  })
}

export function useStorefrontDomainsQuery() {
  return useQuery({
    queryKey: storefrontKeys.domains,
    queryFn: ({ signal }) => api.get<StorefrontDomain[]>('/storefront/domains', { signal }).then((r) => r.data),
  })
}

export function useAddDomainMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (host: string) => api.post<StorefrontDomain>('/storefront/domains', { host }).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: storefrontKeys.domains }),
  })
}

export function useMakeDomainPrimaryMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.patch<StorefrontDomain>(`/storefront/domains/${id}`, { is_primary: true }).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: storefrontKeys.domains }),
  })
}

/** P2a: which page a domain opens on (`null` = the home page). */
export function useSetDomainEntryPathMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, entryPath }: { id: string; entryPath: string | null }) => api.patch<StorefrontDomain>(`/storefront/domains/${id}`, { entry_path: entryPath }).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: storefrontKeys.domains }),
  })
}

export function useRemoveDomainMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/storefront/domains/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: storefrontKeys.domains }),
  })
}

export function useThemeQuery(enabled = true) {
  return useQuery({
    enabled,
    queryKey: storefrontKeys.theme,
    queryFn: ({ signal }) => api.get<ThemeResponse>('/storefront/theme', { signal }).then((r) => r.data),
  })
}

export function useThemePresetsQuery() {
  return useQuery({
    queryKey: storefrontKeys.themePresets,
    queryFn: ({ signal }) => api.get<ThemePreset[]>('/storefront/theme/presets', { signal }).then((r) => r.data),
    staleTime: Infinity,
  })
}

/*
 * Theme draft and publish (B3, plan §10 decision 4): edits go to a draft; the live store changes
 * only on publish. Every call answers with the draft payload, which replaces the cached one.
 */

export function useThemeDraftQuery(enabled = true) {
  return useQuery({
    enabled,
    queryKey: storefrontKeys.themeDraft,
    queryFn: ({ signal }) => api.get<ThemeDraft>('/storefront/theme/draft', { signal }).then((r) => r.data),
    // The editor owns the draft once loaded; a background refetch must not replace unsaved edits.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export function fetchThemeDraft() {
  return api.get<ThemeDraft>('/storefront/theme/draft').then((r) => r.data)
}

function isThemeDraft(data: unknown): data is ThemeDraft {
  return !!data && typeof data === 'object' && 'settings' in data && 'draft_revision' in data
}

/** Takes a draft call's answer: the draft payload replaces the cached one (anything else refetches it). */
function useDraftResult() {
  const queryClient = useQueryClient()
  return (data: unknown) => {
    void queryClient.invalidateQueries({ queryKey: storefrontKeys.theme, exact: true })
    if (isThemeDraft(data)) queryClient.setQueryData(storefrontKeys.themeDraft, data)
    else void queryClient.invalidateQueries({ queryKey: storefrontKeys.themeDraft })
  }
}

/** PUT /storefront/theme/draft; a stale `revision` fails with 409 DRAFT_CONFLICT. */
export function useSaveThemeDraftMutation() {
  const onResult = useDraftResult()
  return useMutation({
    mutationFn: (input: { revision: number; settings: ThemeDocument }) => api.put<ThemeDraft>('/storefront/theme/draft', input).then((r) => r.data),
    onSuccess: onResult,
  })
}

/** Publishes the saved draft (needs storefront.publish). */
export function usePublishThemeMutation() {
  const onResult = useDraftResult()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (note: string | null) => api.post<ThemeDraft>('/storefront/theme/publish', note ? { note } : {}).then((r) => r.data),
    onSuccess: (data) => {
      onResult(data)
      void queryClient.invalidateQueries({ queryKey: storefrontKeys.themeVersions })
    },
  })
}

/** Throws the draft away: it becomes the live theme again. */
export function useDiscardThemeDraftMutation() {
  const onResult = useDraftResult()
  return useMutation({
    mutationFn: () => api.post<ThemeDraft>('/storefront/theme/discard').then((r) => r.data),
    onSuccess: onResult,
  })
}

export function useThemeVersionsQuery(enabled: boolean) {
  return useQuery({
    queryKey: storefrontKeys.themeVersions,
    queryFn: ({ signal }) => api.get<ThemeVersion[]>('/storefront/theme/versions', { signal }).then((r) => r.data),
    enabled,
    staleTime: 0,
  })
}

/** Copies a published version into the draft (the store changes only on publish). */
export function useRestoreThemeVersionMutation() {
  const onResult = useDraftResult()
  return useMutation({
    mutationFn: (versionId: string) => api.post<ThemeDraft>(`/storefront/theme/versions/${encodeURIComponent(versionId)}/restore`).then((r) => r.data),
    onSuccess: onResult,
  })
}

/** Merges a preset over the draft (colours, fonts, shape, layout; logo, announcement and footer stay). Not live until published. */
export function useApplyThemePresetMutation() {
  const onResult = useDraftResult()
  return useMutation({
    mutationFn: (preset: ThemePresetKey) => api.post<ThemeDraft>(`/storefront/theme/presets/${preset}/apply`).then((r) => r.data),
    onSuccess: onResult,
  })
}

/** Custom CSS is saved straight to the live store (not part of the draft). */
export function useSaveCustomCssMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (css: string | null) => api.put<ThemeResponse>('/storefront/theme/custom-css', { custom_css: css }).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(storefrontKeys.theme, data)
      queryClient.setQueryData<ThemeDraft>(storefrontKeys.themeDraft, (draft) => (draft ? { ...draft, custom_css: data.custom_css, has_custom_css: data.has_custom_css } : draft))
    },
  })
}

export function useMenusQuery() {
  return useQuery({
    queryKey: storefrontKeys.menus,
    queryFn: ({ signal }) => api.get<MenuSummary[]>('/storefront/menus', { signal }).then((r) => r.data),
  })
}

export function useMenuQuery(id: string | null) {
  return useQuery({
    queryKey: storefrontKeys.menu(id ?? ''),
    queryFn: ({ signal }) => api.get<MenuDetail>(`/storefront/menus/${id}`, { signal }).then((r) => r.data),
    enabled: id !== null,
  })
}

export function useSaveMenuMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: { name?: string; location?: MenuLocation; is_active?: boolean } }) =>
      (id ? api.patch<MenuDetail>(`/storefront/menus/${id}`, input) : api.post<MenuDetail>('/storefront/menus', input)).then((r) => r.data),
    onSuccess: (menu) => {
      queryClient.setQueryData(storefrontKeys.menu(menu.id), menu)
      return queryClient.invalidateQueries({ queryKey: storefrontKeys.menus, exact: true })
    },
  })
}

export function useReplaceMenuItemsMutation(id: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (items: MenuItemNode[]) => api.put<MenuDetail>(`/storefront/menus/${id}/items`, { items }).then((r) => r.data),
    onSuccess: (menu) => queryClient.setQueryData(storefrontKeys.menu(menu.id), menu),
  })
}

export function useDeleteMenuMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/storefront/menus/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: storefrontKeys.menus, exact: true }),
  })
}

export function useLinkTargetsQuery(enabled = true) {
  return useQuery({
    enabled,
    queryKey: storefrontKeys.linkTargets,
    queryFn: ({ signal }) => api.get<LinkTargets>('/storefront/link-targets', { signal }).then((r) => r.data),
    staleTime: 60_000,
  })
}

export function useBannersQuery() {
  return useQuery({
    queryKey: storefrontKeys.banners,
    queryFn: ({ signal }) => api.get<Banner[]>('/storefront/banners', { signal }).then((r) => r.data),
  })
}

export function useSaveBannerMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: Partial<BannerInput> }) =>
      (id ? api.patch<Banner>(`/storefront/banners/${id}`, input) : api.post<Banner>('/storefront/banners', input)).then((r) => r.data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: storefrontKeys.banners }),
  })
}

export function useDeleteBannerMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/storefront/banners/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: storefrontKeys.banners }),
  })
}

export function useReorderBannersMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { placement: BannerPlacement; ids: string[] }) => api.put<Banner[]>('/storefront/banners/order', input).then((r) => r.data),
    onSuccess: (banners) => queryClient.setQueryData(storefrontKeys.banners, banners),
  })
}

export function useSectionTypesQuery() {
  return useQuery({
    queryKey: storefrontKeys.sectionTypes,
    queryFn: ({ signal }) => api.get<SectionTypeInfo[]>('/storefront/homepage-sections/types', { signal }).then((r) => r.data),
    staleTime: Infinity,
  })
}

const sectionsKey = (placement: SectionPlacement) => (placement === 'shop' ? storefrontKeys.shopGroups : storefrontKeys.sections)

/** The list of either page (only the one that is open is asked for again). */
function refreshSections(queryClient: QueryClient) {
  return Promise.all([sectionsKey('home'), sectionsKey('shop')].map((queryKey) => queryClient.invalidateQueries({ queryKey, exact: true })))
}

export function useSectionsQuery(placement: SectionPlacement = 'home') {
  return useQuery({
    queryKey: sectionsKey(placement),
    queryFn: ({ signal }) => api.get<HomepageSection[]>('/storefront/homepage-sections', { signal, ...(placement === 'shop' && { query: { placement } }) }).then((r) => r.data),
  })
}

export function useSaveSectionMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: Partial<SectionInput> }) =>
      (id ? api.patch<HomepageSection>(`/storefront/homepage-sections/${id}`, input) : api.post<HomepageSection>('/storefront/homepage-sections', input)).then((r) => r.data),
    onSuccess: () => refreshSections(queryClient),
  })
}

export function useDuplicateSectionMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.post<HomepageSection>(`/storefront/homepage-sections/${id}/duplicate`).then((r) => r.data),
    onSuccess: () => refreshSections(queryClient),
  })
}

export function useDeleteSectionMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/storefront/homepage-sections/${id}`),
    onSuccess: () => refreshSections(queryClient),
  })
}

export function useReorderSectionsMutation(placement: SectionPlacement = 'home') {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (ids: string[]) => api.put<HomepageSection[]>('/storefront/homepage-sections/order', { ids, ...(placement === 'shop' && { placement }) }).then((r) => r.data),
    onSuccess: (sections) => queryClient.setQueryData(sectionsKey(placement), sections),
  })
}

/* ----------------------------------------------------------------------------------------------
 * B10: uploaded fonts (GET/POST /storefront/fonts, DELETE /storefront/fonts/{id})
 * -------------------------------------------------------------------------------------------- */

/** Where an uploaded font is used: the live theme and / or the theme draft. */
export type FontUsage = 'live_theme' | 'theme_draft'
/** The typography roles that name it. */
export type FontRole = 'heading' | 'body' | 'bangla_heading' | 'bangla_body'

/** An uploaded woff2 font of the store. */
export type StoreFont = {
  id: string
  /** `custom:<uuid>`: what the theme typography names it by. */
  key: CustomFontKey
  name: string
  /** The CSS family it is declared under. */
  family: string
  url: string
  format: 'woff2'
  weight_min: number
  weight_max: number
  /** Bytes. */
  size: number
  used_by: FontUsage[]
  roles: FontRole[]
  created_at: string | null
}

export type StoreFontList = { fonts: StoreFont[]; limit: number; max_bytes: number }

/** Upload limits (the server's): woff2 only, 500 KB, four per store, names up to 60 characters. */
export const FONT_LIMITS = { files: 4, maxBytes: 512_000, nameMax: 60 } as const

export function useStoreFonts(enabled = true) {
  return useQuery({
    queryKey: storefrontKeys.fonts,
    queryFn: ({ signal }) => api.get<StoreFontList>('/storefront/fonts', { signal }).then((r) => r.data),
    enabled,
  })
}

/** After an upload or delete: the font list and the theme draft (its `fonts`) are stale. */
function useFontsChanged() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: storefrontKeys.fonts }), queryClient.invalidateQueries({ queryKey: storefrontKeys.themeDraft })])
}

export type FontUploadInput = { file: File; name: string; weight_min?: number; weight_max?: number }

export function useUploadFontMutation() {
  const changed = useFontsChanged()
  return useMutation({
    mutationFn: ({ file, name, weight_min, weight_max }: FontUploadInput) => {
      const body = new FormData()
      body.append('file', file)
      body.append('name', name)
      if (weight_min !== undefined) body.append('weight_min', String(weight_min))
      if (weight_max !== undefined) body.append('weight_max', String(weight_max))
      return api.post<StoreFont>('/storefront/fonts', body).then((r) => r.data)
    },
    onSuccess: () => changed(),
  })
}

export function useDeleteFontMutation() {
  const changed = useFontsChanged()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/storefront/fonts/${encodeURIComponent(id)}`),
    onSuccess: () => changed(),
  })
}
