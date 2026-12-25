import {
  BadgePercentIcon,
  BlocksIcon,
  TextCursorInputIcon,
  CalendarDaysIcon,
  FlowerIcon,
  TruckIcon,
  WalletIcon,
  CircleHelpIcon,
  CodeIcon,
  CopyrightIcon,
  CreditCardIcon,
  HeartIcon,
  LanguagesIcon,
  MailPlusIcon,
  MegaphoneIcon,
  MenuIcon,
  MessageSquareTextIcon,
  MousePointerClickIcon,
  PhoneIcon,
  PlayCircleIcon,
  SearchIcon,
  Share2Icon,
  ShoppingCartIcon,
  StarIcon,
  StoreIcon,
  TicketPercentIcon,
  TimerIcon,
  UserIcon,
  BadgeIcon,
  Columns2Icon,
  FileTextIcon,
  GalleryHorizontalIcon,
  HeadingIcon,
  ImageIcon,
  LayoutGridIcon,
  LayoutListIcon,
  LayoutTemplateIcon,
  MailIcon,
  MessageSquareQuoteIcon,
  MinusIcon,
  MoveVerticalIcon,
  NewspaperIcon,
  GlobeIcon,
  PanelTopIcon,
  PilcrowIcon,
  RectangleHorizontalIcon,
  ShapesIcon,
  SparklesIcon,
  SquareIcon,
  TagsIcon,
  ChevronsUpDownIcon,
  PanelsTopLeftIcon,
  BoxIcon,
  ListChecksIcon,
  QuoteIcon,
  InfoIcon,
  HashIcon,
  FootprintsIcon,
  ChartColumnIcon,
  ImagesIcon,
  GalleryHorizontalEndIcon,
  AwardIcon,
  LockIcon,
  ArrowUpDownIcon,
  SlidersHorizontalIcon,
  MapPinIcon,
  FolderOpenIcon,
  ScanSearchIcon,
  ShirtIcon,
  ShieldCheckIcon,
  HistoryIcon,
  TextQuoteIcon,
  BadgeDollarSignIcon,
  SquareSplitHorizontalIcon,
  TableIcon,
  ZapIcon,
  PackagePlusIcon,
  UsersIcon,
  MessageSquareHeartIcon,
  Grid3x3Icon,
  ClockIcon,
  ChartBarIcon,
  ClipboardListIcon,
  PartyPopperIcon,
  ReceiptIcon,
  ShoppingBagIcon,
  BookOpenTextIcon,
  GalleryThumbnailsIcon,
  WandSparklesIcon,
  BrushIcon,
  NavigationIcon,
  TypeIcon,
  TagIcon,
  AlignLeftIcon,
  ListIcon,
  PanelBottomIcon,
  type LucideIcon,
} from 'lucide-react'
import type { ElementGroup } from '@/storefront/builder/registry'
import { ctDynamic, elementName } from './builder-text'
import type { ElementsMetadata } from './inspector/types'

export { elementName } from './builder-text'

/** Icons and one-line explanations of the element catalogue (the server's registry has labels only). */
export const ELEMENT_ICONS: Record<string, LucideIcon> = {
  section: PanelTopIcon,
  /** B9: a global section reference (Layers). */
  global_section: GlobeIcon,
  column: SquareIcon,
  heading: HeadingIcon,
  text: PilcrowIcon,
  image: ImageIcon,
  button: RectangleHorizontalIcon,
  spacer: MoveVerticalIcon,
  divider: MinusIcon,
  inner_row: Columns2Icon,
  hero_slider: GalleryHorizontalIcon,
  banner_grid: LayoutGridIcon,
  rich_text: FileTextIcon,
  features_strip: SparklesIcon,
  testimonials: MessageSquareQuoteIcon,
  newsletter: MailIcon,
  product_carousel: GalleryHorizontalIcon,
  product_grid: LayoutGridIcon,
  product_tabs: LayoutListIcon,
  category_strip: ShapesIcon,
  brand_strip: TagsIcon,
  hot_deals: BadgePercentIcon,
  blog_posts: NewspaperIcon,
  video: PlayCircleIcon,
  icon: StarIcon,
  countdown: TimerIcon,
  discount: TicketPercentIcon,
  cta: MousePointerClickIcon,
  search_box: SearchIcon,
  promo_card: BadgeIcon,
  logo: StoreIcon,
  menu: MenuIcon,
  account_link: UserIcon,
  wishlist_link: HeartIcon,
  cart_icon: ShoppingCartIcon,
  language_switch: LanguagesIcon,
  announcement: MegaphoneIcon,
  social_icons: Share2Icon,
  payment_icons: CreditCardIcon,
  contact_block: PhoneIcon,
  copyright: CopyrightIcon,
  newsletter_form: MailPlusIcon,
  faq_list: CircleHelpIcon,
  contact_form: MessageSquareTextIcon,
  custom_html: CodeIcon,
  accordion: ChevronsUpDownIcon,
  tabs: PanelsTopLeftIcon,
  icon_box: BoxIcon,
  icon_list: ListChecksIcon,
  quote: QuoteIcon,
  notice: InfoIcon,
  counter: HashIcon,
  steps: FootprintsIcon,
  chart: ChartColumnIcon,
  gallery: ImagesIcon,
  image_carousel: GalleryHorizontalEndIcon,
  logo_carousel: AwardIcon,
  map: MapPinIcon,
  category_card: FolderOpenIcon,
  product_spotlight: ScanSearchIcon,
  shop_the_look: ShirtIcon,
  trust_badges: ShieldCheckIcon,
  recently_viewed: HistoryIcon,
  marquee: TextQuoteIcon,
  // B8a (TagsIcon, the backend's suggestion for the pricing table, is the brand strip's already).
  pricing_table: BadgeDollarSignIcon,
  before_after: SquareSplitHorizontalIcon,
  comparison_table: TableIcon,
  flash_sale_bar: ZapIcon,
  bundle: PackagePlusIcon,
  team: UsersIcon,
  review_wall: MessageSquareHeartIcon,
  photo_grid: Grid3x3Icon,
  store_hours: ClockIcon,
  progress_bars: ChartBarIcon,
  // B8b
  form: ClipboardListIcon,
  // P2a
  order_form: ShoppingBagIcon,
  // B17
  ornament: FlowerIcon,
  payment_badges: WalletIcon,
  delivery_promise: TruckIcon,
  bangla_date: CalendarDaysIcon,
  // B19
  scroll_story: BookOpenTextIcon,
  horizontal_gallery: GalleryThumbnailsIcon,
  // B20
  animated_icon: WandSparklesIcon,
  illustration: BrushIcon,
  // B22b: the product page's own blocks (product layouts only).
  product_breadcrumbs: NavigationIcon,
  product_gallery: ImagesIcon,
  product_title: TypeIcon,
  product_rating: StarIcon,
  product_price: TagIcon,
  product_short_description: AlignLeftIcon,
  product_buy: ShoppingCartIcon,
  product_wishlist: HeartIcon,
  product_meta: ListIcon,
  product_share: Share2Icon,
  product_details: PanelBottomIcon,
  product_related: LayoutGridIcon,
  product_frequently_bought: PackagePlusIcon,
  product_recently_viewed: HistoryIcon,
  // CB1–CB3: the checkout's own parts (its template only).
  checkout_contact: UserIcon,
  checkout_address: MapPinIcon,
  checkout_delivery: TruckIcon,
  checkout_payment: WalletIcon,
  checkout_extra: ClipboardListIcon,
  checkout_notes: MessageSquareTextIcon,
  checkout_summary: ShoppingBagIcon,
  checkout_submit: MousePointerClickIcon,
  checkout_field: TextCursorInputIcon,
  // OP1: the order page's own parts (its template only).
  order_heading: PartyPopperIcon,
  order_payment: WalletIcon,
  order_items: ShoppingBagIcon,
  order_totals: ReceiptIcon,
  order_address: MapPinIcon,
  order_delivery: TruckIcon,
  order_timeline: FootprintsIcon,
  // CP1: the cart page's own parts.
  cart_items: ShoppingCartIcon,
  cart_progress: TruckIcon,
  cart_coupon: TicketPercentIcon,
  cart_totals: ReceiptIcon,
  cart_checkout: LockIcon,
  // LP1: a listing page's own parts.
  listing_header: PanelTopIcon,
  listing_filters: SlidersHorizontalIcon,
  listing_toolbar: ArrowUpDownIcon,
  listing_products: LayoutGridIcon,
  // PP1: the blog post page's and the "page not found" page's own parts.
  post_header: HeadingIcon,
  post_cover: ImageIcon,
  post_content: FileTextIcon,
  post_share: Share2Icon,
  post_navigation: ChevronsUpDownIcon,
  post_related: NewspaperIcon,
  not_found_text: CircleHelpIcon,
  not_found_search: SearchIcon,
  not_found_links: MousePointerClickIcon,
  // U1: a part of an application page (its design only).
  app_part: BlocksIcon,
}

export function elementIcon(type: string): LucideIcon {
  return ELEMENT_ICONS[type] ?? LayoutTemplateIcon
}

/** Types with a one-line hint (BN3c: the texts are `builderChecks.hint.<type>`). */
const HINT_TYPES = [
  'heading', 'text', 'image', 'button', 'spacer', 'divider', 'inner_row', 'hero_slider', 'banner_grid', 'rich_text', 'features_strip', 'testimonials', 'newsletter',
  'product_carousel', 'product_grid', 'product_tabs', 'category_strip', 'brand_strip', 'hot_deals', 'blog_posts', 'video', 'icon', 'countdown', 'discount', 'cta',
  'search_box', 'promo_card', 'logo', 'menu', 'account_link', 'wishlist_link', 'cart_icon', 'language_switch', 'announcement', 'social_icons', 'payment_icons',
  'contact_block', 'copyright', 'newsletter_form', 'faq_list', 'contact_form', 'custom_html', 'accordion', 'tabs', 'icon_box', 'icon_list', 'quote', 'notice',
  'counter', 'steps', 'chart', 'gallery', 'image_carousel', 'logo_carousel', 'map', 'category_card', 'product_spotlight', 'shop_the_look', 'trust_badges',
  'recently_viewed', 'marquee', 'pricing_table', 'before_after', 'comparison_table', 'flash_sale_bar', 'bundle', 'team', 'review_wall', 'photo_grid', 'store_hours',
  'progress_bars', 'form', 'order_form', 'ornament', 'payment_badges', 'delivery_promise', 'bangla_date', 'scroll_story', 'horizontal_gallery', 'animated_icon',
  'illustration', 'product_breadcrumbs', 'product_gallery', 'product_title', 'product_rating', 'product_price', 'product_short_description', 'product_buy',
  'product_wishlist', 'product_meta', 'product_share', 'product_details', 'product_related', 'product_frequently_bought', 'product_recently_viewed',
  'checkout_contact', 'checkout_address', 'checkout_delivery', 'checkout_payment', 'checkout_extra', 'checkout_notes', 'checkout_summary', 'checkout_submit', 'checkout_field',
  'order_heading', 'order_payment', 'order_items', 'order_totals', 'order_address', 'order_delivery', 'order_timeline',
  'cart_items', 'cart_progress', 'cart_coupon', 'cart_totals', 'cart_checkout',
  'listing_header', 'listing_filters', 'listing_toolbar', 'listing_products',
  'post_header', 'post_cover', 'post_content', 'post_share', 'post_navigation', 'post_related', 'not_found_text', 'not_found_search', 'not_found_links',
  'app_part',
] as const

/** A record whose values are getters reading the admin dictionary when used (a language switch needs no reload). */
export function translatedRecord<T extends string>(keys: readonly T[], key: (k: T) => string): Record<T, string> {
  const record = {} as Record<T, string>
  for (const k of keys) Object.defineProperty(record, k, { get: () => ctDynamic(key(k)), enumerable: true })
  return record
}

/** One-line explanations of the element types, in the admin's language (BN3c). */
export const ELEMENT_HINTS: Record<string, string> = translatedRecord(HINT_TYPES, (type) => `hint.${type}`)

/** B4: the server may group the header / footer parts as `site`; B22b: `product`, the product page's own blocks (only in product layouts); CB1: `checkout`, the checkout's own parts (only on the checkout); OP1: `order`, the order page's (only there). */
export const GROUP_LABELS: Record<ElementGroup | 'site', string> = translatedRecord(['app', 'checkout', 'order', 'cart', 'listing', 'post', 'not_found', 'product', 'layout', 'content', 'commerce', 'marketing', 'site', 'media'] as const, (group) => `group.${group}`)

const localized = new WeakMap<ElementsMetadata, ElementsMetadata>()

/**
 * BN3c: the server's element registry with each type's `label` read in the admin's language (a
 * getter; English is the server's label as sent). The same object for the same metadata, so
 * memoised consumers don't re-render.
 */
export function localizeElements(metadata: ElementsMetadata): ElementsMetadata {
  let value = localized.get(metadata)
  if (!value) {
    value = {
      ...metadata,
      types: metadata.types.map((meta) => {
        const sent = meta.label
        const copy = { ...meta }
        Object.defineProperty(copy, 'label', { get: () => elementName(meta.type, sent), enumerable: true })
        return copy
      }),
    }
    localized.set(metadata, value)
  }
  return value
}

export const GROUP_ORDER: (ElementGroup | 'site')[] = ['app', 'checkout', 'order', 'cart', 'listing', 'post', 'not_found', 'layout', 'product', 'site', 'content', 'media', 'commerce', 'marketing']
