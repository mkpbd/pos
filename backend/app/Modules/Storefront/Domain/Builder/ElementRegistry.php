<?php

namespace App\Modules\Storefront\Domain\Builder;

use App\Modules\Shared\Domain\VideoUrl;
use App\Modules\Storefront\Domain\Builder\Wizard\WizardOptions;
use App\Modules\Storefront\Domain\SectionType;
use App\Modules\Storefront\Domain\ThemeSchema;

/**
 * The store builder's element types (B1, plan §5): their group, label, props defaults,
 * translatable props and allowed children. Layout and content elements are defined here;
 * every homepage SectionType is also an element ("wrapped section") with props
 * `{title, subtitle, config, items}` and the section type's config rules, so it keeps its
 * storefront component and data source. The storefront mirrors this in `builder/registry.ts`.
 */
final class ElementRegistry
{
    /** B4: `site` holds the header / footer parts (logo, menu, cart, …); B6: `media` the galleries, carousels and map. */
    public const GROUPS = ['layout', 'content', 'media', 'commerce', 'marketing', 'site', 'product'];

    /** Elements defined by the builder itself (not homepage section types). */
    public const BASIC = ['heading', 'text', 'image', 'button', 'spacer', 'divider', 'inner_row'];

    /** B4 elements (contract §2), defined by the builder itself too. */
    public const B4 = [
        'video', 'icon', 'countdown', 'discount', 'cta', 'search_box', 'promo_card',
        'logo', 'menu', 'account_link', 'wishlist_link', 'cart_icon', 'language_switch', 'announcement',
        'social_icons', 'payment_icons', 'contact_block', 'copyright', 'newsletter_form',
        'faq_list', 'contact_form', 'custom_html',
    ];

    /** B6 elements (content blocks, media, shop-focused, motion and the chart), defined by the builder too. */
    public const B6 = [
        'accordion', 'tabs', 'icon_box', 'icon_list', 'quote', 'notice', 'counter', 'steps', 'chart',
        'gallery', 'image_carousel', 'logo_carousel', 'map',
        'category_card', 'product_spotlight', 'shop_the_look', 'trust_badges', 'recently_viewed',
        'marquee',
    ];

    /** B8a elements (selling blocks, trust & people, visualization), defined by the builder too. */
    public const B8A = [
        'pricing_table', 'before_after', 'comparison_table', 'flash_sale_bar', 'bundle',
        'team', 'review_wall', 'photo_grid', 'store_hours',
        'progress_bars',
    ];

    /** B8b: the form builder element (pages, content pages, shop areas and popups). */
    public const B8B = ['form'];

    /** P2a: the one-product order form of landing pages (pages, content pages and shop areas). */
    public const P2A = ['order_form'];

    /**
     * B17: festival decoration and Bangladesh trust blocks — a drawn ornament, how the store
     * takes payment, its delivery promise (both from the real checkout / shipping setup) and
     * today's date in the Bangla calendar. (`trust_badges`, B6, gained links and two more items.)
     */
    public const B17 = ['ornament', 'payment_badges', 'delivery_promise', 'bangla_date'];

    /**
     * B14: store page templates — text from the page (`dynamic_text`) and the main parts of the
     * store pages (the product listing, a blog post's body, the order summary, the 404 message).
     */
    public const B14 = ['dynamic_text', 'product_listing', 'blog_post_body', 'order_summary', 'not_found_message', 'cart_body', 'checkout_body'];

    /**
     * B19: scroll stories — a story told in steps beside a sticky picture, and a gallery that
     * moves sideways while the page scrolls (pictures, or products shown with their cards).
     */
    public const B19 = ['scroll_story', 'horizontal_gallery'];

    /**
     * B20: animated graphics — a line icon that draws / moves (original inline SVGs in the
     * storefront) and a small animated illustration scene.
     */
    public const B20 = ['animated_icon', 'illustration'];

    /**
     * B22b: the product page's own blocks (group `product`, context `product` only), each showing
     * what the product detail API returns (ProductElementProps).
     */
    public const PRODUCT = [
        'product_breadcrumbs', 'product_gallery', 'product_title', 'product_rating', 'product_price',
        'product_short_description', 'product_buy', 'product_wishlist', 'product_meta', 'product_share',
        'product_details', 'product_related', 'product_frequently_bought', 'product_recently_viewed',
    ];

    /**
     * CB1: the checkout's own parts (group `checkout`, the checkout template only), each one block
     * of the standard checkout that can be moved, styled and arranged on its own instead of the
     * whole form in one piece (`checkout_body`). A design holds one or the other
     * (BuilderDocumentSchema::mainParts). CB3: `checkout_field` — an input of the store's own.
     */
    public const CHECKOUT = [
        'checkout_contact', 'checkout_address', 'checkout_delivery', 'checkout_payment',
        'checkout_extra', 'checkout_notes', 'checkout_summary', 'checkout_submit', 'checkout_field',
    ];

    /** CB1: the parts without which nobody can order; a design made of parts needs each, shown to everyone. */
    public const CHECKOUT_REQUIRED = [
        'checkout_contact', 'checkout_address', 'checkout_delivery', 'checkout_payment', 'checkout_summary', 'checkout_submit',
    ];

    /** CB1: the box around a part — as CHECKOUT_SECTION_STYLES, or none at all. */
    public const CHECKOUT_PART_BOXES = ['filled', 'outlined', 'plain', 'none'];

    public const CHECKOUT_BUTTON_SIZES = ['sm', 'md', 'lg'];

    public const CHECKOUT_BUTTON_ALIGNS = ['full', 'left', 'center', 'right'];

    /** CB2: the standard fields of the contact and address parts with their starting widths, in their starting order. */
    public const CHECKOUT_PART_FIELDS = [
        'checkout_contact' => ['name' => 'full', 'email' => 'half', 'phone' => 'half'],
        'checkout_address' => ['division' => 'half', 'district' => 'half', 'area' => 'half', 'postcode' => 'half', 'address_line' => 'full'],
    ];

    /** CB2: the standard fields a design may leave out (an order can be placed without them). */
    public const CHECKOUT_OPTIONAL_FIELDS = ['email', 'division', 'postcode'];

    public const CHECKOUT_FIELD_WIDTHS = ['full', 'half', 'third', 'two_thirds'];

    public const CHECKOUT_FIELD_PHONE_WIDTHS = ['full', 'half'];

    /**
     * CB4: where an own checkout input stands: by itself (''), or inside a checkout part's box, at
     * its start or end or after one of its standard fields. A part is on a page once, so the place
     * says whose box it is.
     */
    public const CHECKOUT_FIELD_PLACES = [
        '', 'contact_start', 'name', 'email', 'phone', 'contact_end',
        'address_start', 'division', 'district', 'area', 'postcode', 'address_line', 'address_end',
        'delivery', 'payment', 'submit',
    ];

    /** CB3: what the store's own input asks for: the form builder's kinds, a time and a value sent unseen; CB4: `label`, words between the inputs that ask nothing. No files, no passwords. */
    public const CHECKOUT_FIELD_KINDS = [...self::FORM_FIELD_KINDS, 'time', 'hidden', 'label'];

    /** CB3: the kinds that may start with a value. */
    public const CHECKOUT_FIELD_DEFAULT_KINDS = ['text', 'textarea', 'number', 'select', 'radio', 'hidden'];

    public const CHECKOUT_FIELD_DEFAULT_MAX = 255;

    /** CB3: the most inputs of its own one checkout design holds. */
    public const CHECKOUT_FIELDS_MAX = 20;

    /**
     * OP1: the order page's own parts (group `order`, the order template only), each one block of
     * the standard order page, instead of the whole of it in one piece (`order_summary`). A design
     * holds one or the other (BuilderDocumentSchema::mainParts).
     */
    public const ORDER = ['order_heading', 'order_payment', 'order_items', 'order_totals', 'order_address', 'order_delivery', 'order_timeline'];

    /** OP1: without it a shopper who still has to pay could not; a design made of parts needs it. It draws nothing for the other orders. */
    public const ORDER_REQUIRED = ['order_payment'];

    /** OP1: what each part shows, in its starting order (its `fields`; other ids are lines of the store's own). */
    public const ORDER_PART_FIELDS = [
        'order_heading' => ['placed', 'title', 'text', 'status', 'date', 'call', 'account'],
        'order_payment' => ['pay'],
        'order_items' => ['items'],
        'order_totals' => ['totals'],
        'order_address' => ['name', 'address_line', 'area', 'division', 'phone'],
        'order_delivery' => ['method', 'courier', 'payment', 'contact'],
        'order_timeline' => ['steps'],
    ];

    /** OP1: all their part is for: they can't be left out of it (the part can be deleted). */
    public const ORDER_FIXED_FIELDS = ['pay', 'items', 'totals', 'steps'];

    /** OP1: the most lines of text of its own one part holds. */
    public const ORDER_LINES_MAX = 10;

    public const ORDER_ALIGNS = ['left', 'center'];

    /**
     * CP1: the cart page's own parts (group `cart`, the cart template only), each one block of
     * the standard cart page, instead of the whole of it in one piece (`cart_body`). A design
     * holds one or the other (BuilderDocumentSchema::mainParts).
     */
    public const CART = ['cart_items', 'cart_progress', 'cart_coupon', 'cart_totals', 'cart_checkout'];

    /** CP1: the products in the cart (with its empty and loading states) and the way on to the checkout: a cart made of parts needs both. */
    public const CART_REQUIRED = ['cart_items', 'cart_checkout'];

    /**
     * LP1: the parts of a listing page (group `listing`; the shop, category, brand and search
     * templates only), each one block of the store's listing, instead of the whole of it in one
     * piece (`product_listing`). A design holds one or the other (BuilderDocumentSchema::mainParts).
     */
    public const LISTING = ['listing_header', 'listing_filters', 'listing_toolbar', 'listing_products'];

    /** LP1: the products themselves (with their loading, empty and "nothing found" states and the pages): a listing made of parts needs them. */
    public const LISTING_REQUIRED = ['listing_products'];

    /**
     * PP1: the parts of the blog post page (group `post`, only in `template:blog_post`), each one
     * block of the standard post page, instead of the whole of it in one piece (`blog_post_body`).
     */
    public const POST = ['post_header', 'post_cover', 'post_content', 'post_share', 'post_navigation', 'post_related'];

    /** PP1: the post's own text: a post page made of parts needs it. */
    public const POST_REQUIRED = ['post_content'];

    /**
     * PP1: the parts of the "page not found" page (group `not_found`, only in `template:not_found`),
     * instead of the whole message in one piece (`not_found_message`).
     */
    public const NOT_FOUND = ['not_found_text', 'not_found_search', 'not_found_links'];

    /** PP1: what says the page was not found (the page's main heading). */
    public const NOT_FOUND_REQUIRED = ['not_found_text'];

    /** CB1, OP1, CP1, LP1, PP1: the store page templates that can be made of parts instead of their one main part. */
    public const TEMPLATE_PARTS = [
        'checkout' => self::CHECKOUT, 'order' => self::ORDER, 'cart' => self::CART,
        'shop' => self::LISTING, 'category' => self::LISTING, 'brand' => self::LISTING, 'search' => self::LISTING,
        'blog_post' => self::POST, 'not_found' => self::NOT_FOUND,
    ];

    public const TEMPLATE_REQUIRED_PARTS = [
        'checkout' => self::CHECKOUT_REQUIRED, 'order' => self::ORDER_REQUIRED, 'cart' => self::CART_REQUIRED,
        'shop' => self::LISTING_REQUIRED, 'category' => self::LISTING_REQUIRED, 'brand' => self::LISTING_REQUIRED, 'search' => self::LISTING_REQUIRED,
        'blog_post' => self::POST_REQUIRED, 'not_found' => self::NOT_FOUND_REQUIRED,
    ];

    /**
     * U1: a part of an application (admin) page — its table, filters, buttons — placed by a design of
     * that page (AppElementProps; AppPages has the pages and their parts). Only there.
     */
    public const APP = ['app_part'];

    /**
     * U1: the elements a design of an application page may hold besides the page's own parts: plain
     * content — no custom HTML, forms, embeds or anything that reads store data. The context `app`
     * is not one of CONTEXTS: templates, global sections and copies stay with the store.
     */
    public const APP_ELEMENTS = [
        'heading', 'text', 'image', 'button', 'icon', 'divider', 'spacer', 'inner_row',
        'icon_box', 'icon_list', 'notice', 'accordion', 'tabs',
    ];

    public const PRODUCT_GALLERY_THUMBNAILS = ['bottom', 'left', 'none'];

    public const PRODUCT_TITLE_TAGS = ['h1', 'h2'];

    public const PRODUCT_META_FIELDS = ['sku', 'category', 'brand', 'stock'];

    public const PRODUCT_DETAILS_LAYOUTS = ['tabs', 'accordion', 'stacked'];

    public const PRODUCT_DETAILS_SECTIONS = ['description', 'specifications', 'reviews', 'questions'];

    /**
     * B20: the animated icon set by group (`key` => [en label, bn label, icons]); every icon has
     * en + bn search keywords (ANIMATED_ICON_KEYWORDS). The storefront draws each one
     * (`builder/graphics/icons`).
     */
    public const ANIMATED_ICON_GROUPS = [
        'delivery' => ['Delivery', 'ডেলিভারি', ['delivery_truck', 'delivery_van', 'rickshaw_van', 'motorbike_delivery', 'parcel', 'parcel_open', 'location_pin', 'map']],
        'payment' => ['Payment', 'পেমেন্ট', ['cash_on_delivery', 'mobile_wallet', 'card_payment', 'secure_payment', 'shield_check']],
        'returns' => ['Returns & trust', 'রিটার্ন ও আস্থা', ['return_box', 'refund', 'exchange', 'warranty', 'quality_badge', 'check_circle']],
        'offers' => ['Offers', 'অফার', ['sale_tag', 'percent', 'coupon', 'flash', 'gift', 'fire']],
        'time' => ['Time', 'সময়', ['clock', 'calendar', 'hourglass']],
        'contact' => ['Contact', 'যোগাযোগ', ['phone', 'chat', 'whatsapp_bubble', 'mail', 'headset']],
        'shopping' => ['Shopping', 'কেনাকাটা', ['store', 'shopping_bag', 'cart', 'basket']],
        'praise' => ['Love & praise', 'ভালোবাসা ও প্রশংসা', ['star', 'heart', 'thumbs_up', 'smile', 'users', 'trophy', 'sparkle', 'rocket']],
        'nature' => ['Natural & handmade', 'প্রাকৃতিক ও হাতে তৈরি', ['leaf', 'organic', 'handmade']],
    ];

    /** B20: search words of each animated icon (en, bn) for the editor's icon picker. */
    public const ANIMATED_ICON_KEYWORDS = [
        'delivery_truck' => [['delivery', 'truck', 'shipping', 'fast'], ['ডেলিভারি', 'ট্রাক', 'পরিবহন', 'দ্রুত']],
        'delivery_van' => [['delivery', 'van', 'shipping', 'courier'], ['ডেলিভারি', 'ভ্যান', 'কুরিয়ার']],
        'rickshaw_van' => [['rickshaw', 'van', 'local delivery', 'cycle'], ['রিকশা', 'ভ্যান', 'স্থানীয় ডেলিভারি']],
        'motorbike_delivery' => [['motorbike', 'bike', 'rider', 'express'], ['মোটরবাইক', 'বাইক', 'রাইডার', 'এক্সপ্রেস']],
        'parcel' => [['parcel', 'box', 'package', 'order'], ['পার্সেল', 'বাক্স', 'প্যাকেট', 'অর্ডার']],
        'parcel_open' => [['open box', 'unboxing', 'package', 'received'], ['খোলা বাক্স', 'আনবক্সিং', 'প্যাকেট']],
        'location_pin' => [['location', 'pin', 'address', 'place'], ['লোকেশন', 'ঠিকানা', 'জায়গা']],
        'map' => [['map', 'area', 'route', 'coverage'], ['ম্যাপ', 'মানচিত্র', 'এলাকা', 'পথ']],
        'cash_on_delivery' => [['cash on delivery', 'cod', 'cash', 'money'], ['ক্যাশ অন ডেলিভারি', 'নগদ', 'টাকা']],
        'mobile_wallet' => [['mobile wallet', 'mobile banking', 'phone payment'], ['মোবাইল ওয়ালেট', 'মোবাইল ব্যাংকিং', 'মোবাইল পেমেন্ট']],
        'card_payment' => [['card', 'credit card', 'debit card', 'payment'], ['কার্ড', 'ক্রেডিট কার্ড', 'ডেবিট কার্ড', 'পেমেন্ট']],
        'secure_payment' => [['secure', 'lock', 'safe payment', 'checkout'], ['নিরাপদ', 'তালা', 'নিরাপদ পেমেন্ট']],
        'shield_check' => [['shield', 'protected', 'safe', 'guarantee'], ['ঢাল', 'সুরক্ষিত', 'নিরাপদ', 'গ্যারান্টি']],
        'return_box' => [['return', 'easy returns', 'send back'], ['রিটার্ন', 'সহজ রিটার্ন', 'ফেরত']],
        'refund' => [['refund', 'money back', 'repay'], ['রিফান্ড', 'টাকা ফেরত']],
        'exchange' => [['exchange', 'swap', 'replace'], ['এক্সচেঞ্জ', 'বদল', 'পরিবর্তন']],
        'warranty' => [['warranty', 'guarantee', 'cover'], ['ওয়ারেন্টি', 'গ্যারান্টি']],
        'quality_badge' => [['quality', 'badge', 'genuine', 'original'], ['মান', 'ব্যাজ', 'আসল', 'অরিজিনাল']],
        'check_circle' => [['check', 'done', 'verified', 'ok'], ['টিক', 'সম্পন্ন', 'যাচাইকৃত']],
        'sale_tag' => [['sale', 'tag', 'price', 'discount'], ['সেল', 'ট্যাগ', 'দাম', 'ছাড়']],
        'percent' => [['percent', 'discount', 'off', 'deal'], ['শতাংশ', 'ছাড়', 'ডিল']],
        'coupon' => [['coupon', 'voucher', 'code', 'promo'], ['কুপন', 'ভাউচার', 'কোড', 'প্রোমো']],
        'flash' => [['flash', 'lightning', 'flash sale', 'quick'], ['ফ্ল্যাশ', 'বিদ্যুৎ', 'ফ্ল্যাশ সেল', 'দ্রুত']],
        'gift' => [['gift', 'present', 'surprise', 'free'], ['উপহার', 'গিফট', 'চমক', 'ফ্রি']],
        'fire' => [['fire', 'hot', 'trending', 'popular'], ['আগুন', 'হট', 'জনপ্রিয়', 'ট্রেন্ডিং']],
        'clock' => [['clock', 'time', 'hours', 'on time'], ['ঘড়ি', 'সময়', 'সময়মতো']],
        'calendar' => [['calendar', 'date', 'schedule', 'day'], ['ক্যালেন্ডার', 'তারিখ', 'দিন']],
        'hourglass' => [['hourglass', 'limited time', 'countdown', 'wait'], ['বালিঘড়ি', 'সীমিত সময়', 'কাউন্টডাউন']],
        'phone' => [['phone', 'call', 'hotline', 'contact'], ['ফোন', 'কল', 'হটলাইন', 'যোগাযোগ']],
        'chat' => [['chat', 'message', 'talk', 'support'], ['চ্যাট', 'মেসেজ', 'কথা', 'সাপোর্ট']],
        'whatsapp_bubble' => [['message', 'chat', 'phone message', 'text us'], ['মেসেজ', 'চ্যাট', 'ফোনে মেসেজ']],
        'mail' => [['mail', 'email', 'letter', 'newsletter'], ['মেইল', 'ইমেইল', 'চিঠি']],
        'headset' => [['headset', 'support', 'help', 'customer care'], ['হেডসেট', 'সাপোর্ট', 'সাহায্য', 'কাস্টমার কেয়ার']],
        'store' => [['store', 'shop', 'outlet', 'market'], ['দোকান', 'স্টোর', 'শপ', 'বাজার']],
        'shopping_bag' => [['bag', 'shopping', 'buy', 'purchase'], ['ব্যাগ', 'শপিং', 'কেনা']],
        'cart' => [['cart', 'trolley', 'add to cart', 'buy'], ['কার্ট', 'ট্রলি', 'কিনুন']],
        'basket' => [['basket', 'grocery', 'fresh', 'market'], ['ঝুড়ি', 'বাজার', 'মুদি', 'তাজা']],
        'star' => [['star', 'rating', 'favourite', 'best'], ['তারা', 'রেটিং', 'প্রিয়', 'সেরা']],
        'heart' => [['heart', 'love', 'like', 'wishlist'], ['হৃদয়', 'ভালোবাসা', 'পছন্দ']],
        'thumbs_up' => [['thumbs up', 'like', 'approve', 'good'], ['লাইক', 'ভালো', 'সমর্থন']],
        'smile' => [['smile', 'happy', 'satisfied', 'customer'], ['হাসি', 'খুশি', 'সন্তুষ্ট']],
        'users' => [['users', 'people', 'community', 'customers'], ['মানুষ', 'কমিউনিটি', 'গ্রাহক']],
        'trophy' => [['trophy', 'award', 'winner', 'best seller'], ['ট্রফি', 'পুরস্কার', 'বিজয়ী', 'বেস্ট সেলার']],
        'sparkle' => [['sparkle', 'new', 'shine', 'special'], ['ঝলক', 'নতুন', 'বিশেষ']],
        'rocket' => [['rocket', 'launch', 'fast', 'new arrival'], ['রকেট', 'লঞ্চ', 'দ্রুত', 'নতুন']],
        'leaf' => [['leaf', 'natural', 'green', 'eco'], ['পাতা', 'প্রাকৃতিক', 'সবুজ', 'পরিবেশবান্ধব']],
        'organic' => [['organic', 'natural', 'chemical free', 'pure'], ['অর্গানিক', 'জৈব', 'খাঁটি', 'রাসায়নিকমুক্ত']],
        'handmade' => [['handmade', 'craft', 'artisan', 'made by hand'], ['হাতে তৈরি', 'কারুশিল্প', 'হস্তশিল্প']],
    ];

    public const ANIMATED_ICON_ANIMATIONS = ['draw', 'pop', 'bounce', 'spin', 'pulse', 'wiggle', 'float', 'none'];

    /** B20: when an animated icon plays — once on view, on hover / focus of its link or button, or looping. */
    public const ANIMATED_ICON_TRIGGERS = ['view', 'hover', 'loop'];

    /** B20: theme colour roles of an icon, or `custom` (then `color` holds `#rrggbb`). */
    public const ANIMATED_ICON_COLOR_ROLES = ['primary', 'accent', 'secondary', 'text', 'custom'];

    public const ANIMATED_ICON_BACKGROUNDS = ['none', 'circle', 'square', 'soft'];

    /** B20: an animated icon's size (px) and line weight (px in the 48-unit drawing). */
    public const ANIMATED_ICON_SIZE = [24, 160];

    public const ANIMATED_ICON_STROKE = [1, 3];

    /** B20: the illustrations (original animated SVG scenes), with their names (en, bn). */
    public const ILLUSTRATIONS = [
        'delivery_scene' => ['Delivery on its way', 'ডেলিভারি পথে'],
        'shopping_bag_pop' => ['Shopping bag', 'শপিং ব্যাগ'],
        'sale_tag_swing' => ['Swinging sale tag', 'দোলানো সেল ট্যাগ'],
        'gift_unwrap' => ['Gift opening', 'উপহার খোলা'],
        'phone_order' => ['Order by phone', 'ফোনে অর্ডার'],
        'parcel_journey' => ['Parcel journey', 'পার্সেলের যাত্রা'],
        'happy_shopper' => ['Happy shopper', 'খুশি ক্রেতা'],
        'eid_lanterns' => ['Eid lanterns', 'ঈদের লণ্ঠন'],
    ];

    public const ILLUSTRATION_PLAYS = ['view', 'loop', 'hover'];

    public const ILLUSTRATION_SIZES = ['small', 'medium', 'large'];

    public const ILLUSTRATION_PALETTES = ['theme', 'mono'];

    /** B20: more looping animated icons than this on one page is too much (page check ICON_LOOP_MANY). */
    public const ICON_LOOP_WARN = 6;

    /** B14: the store pages a template (`template:<key>`, kind page, context `template`) designs. */
    public const TEMPLATES = ['shop', 'category', 'brand', 'search', 'blog_post', 'order', 'not_found', 'cart', 'checkout'];

    /** B14: the element each store page template holds exactly once (its main part). */
    public const TEMPLATE_CORE = [
        'shop' => 'product_listing', 'category' => 'product_listing', 'brand' => 'product_listing', 'search' => 'product_listing',
        'blog_post' => 'blog_post_body', 'order' => 'order_summary', 'not_found' => 'not_found_message',
        // B23c.
        'cart' => 'cart_body', 'checkout' => 'checkout_body',
    ];

    /**
     * B23c: the store pages that take money (cart, checkout) — their templates hold no custom
     * HTML, embeds (video, map, background video), forms, global sections or A/B tests
     * (BuilderDocumentSchema::safePageErrors), and their main part shows to everyone.
     */
    public const SAFE_TEMPLATES = ['cart', 'checkout'];

    /** B23c: the elements the cart and checkout templates never hold (code, embeds, forms). */
    public const SAFE_TEMPLATE_BLOCKED = [
        'custom_html', 'video', 'map', 'form', 'order_form', 'newsletter_form', 'newsletter', 'contact_form', 'faq_list',
    ];

    /** B23c: where the cart / checkout summary sits on wide screens. */
    public const SUMMARY_POSITIONS = ['right', 'left'];

    /** How the checkout draws its delivery and payment choices: cards, cards side by side, one box with lines. */
    public const CHECKOUT_OPTION_STYLES = ['cards', 'grid', 'list'];

    /** The boxes around the checkout's parts. */
    public const CHECKOUT_SECTION_STYLES = ['filled', 'outlined', 'plain'];

    /** CF3: the corners of those boxes — the theme's card corners, square, slightly or very round. */
    public const CHECKOUT_CARD_RADII = ['theme', 'none', 'small', 'large'];

    /** CF3: the checkout's input boxes — a framed box, a shaded box without a frame, or a line under. */
    public const CHECKOUT_INPUT_STYLES = ['outlined', 'filled', 'underline'];

    /** CF3: where a field's name goes — above its box, or inside it (no name above; still read out). */
    public const CHECKOUT_LABEL_STYLES = ['above', 'inside'];

    /** B14: the templates showing a product listing of their own (product_listing scope `current`). */
    public const LISTING_TEMPLATES = ['shop', 'category', 'brand', 'search'];

    /** B14: the store's own fields, on every page (dynamic_text). */
    public const STORE_FIELDS = ['store.name', 'store.phone', 'store.email', 'store.address'];

    /** B14: the page context fields of each store page template besides `store.*` (dynamic_text). */
    public const TEMPLATE_FIELDS = [
        'shop' => [],
        'category' => ['category.name', 'category.description', 'category.product_count'],
        'brand' => ['brand.name', 'brand.description', 'brand.product_count'],
        'search' => ['search.query', 'search.result_count'],
        'blog_post' => ['post.title', 'post.excerpt', 'post.author', 'post.published_at', 'post.reading_time', 'post.category'],
        'order' => ['order.number', 'order.status', 'order.total', 'order.placed_at', 'order.customer_first_name', 'order.payment_method', 'order.delivery_eta'],
        'not_found' => [],
        'cart' => [],
        'checkout' => [],
    ];

    public const DYNAMIC_TEXT_TAGS = ['p', 'h1', 'h2', 'h3', 'span'];

    public const DYNAMIC_TEXT_FORMATS = ['default', 'money', 'number', 'date'];

    /** B14: `current` = the template's own listing; the others on normal pages. */
    public const LISTING_SCOPES = ['current', 'all', 'categories', 'brands', 'on_sale', 'new_arrivals'];

    public const LISTING_FILTERS = ['price', 'brand', 'category', 'attributes', 'availability', 'on_sale'];

    public const LISTING_FILTER_LAYOUTS = ['sidebar', 'top', 'drawer'];

    /** B14: the listing API's sort keys (OnlineCatalog CatalogSort). */
    public const LISTING_SORTS = ['featured', 'popularity', 'latest', 'price_asc', 'price_desc', 'name', 'rating'];

    /** B14: the listing API's page sizes. */
    public const LISTING_PER_PAGE = [12, 24, 36, 48];

    /** B14: products per row (the theme's `listing_columns` choices). */
    public const LISTING_COLUMNS = ['desktop' => [3, 4, 5], 'tablet' => [2, 3, 4], 'mobile' => [1, 2]];

    public const LISTING_PAGINATIONS = ['pages', 'load_more'];

    /** CAT1: the page's description above a listing template's products (`short` = the first lines with "Read more"). */
    public const LISTING_DESCRIPTIONS = ['none', 'short', 'full'];

    /** CAT1: the links to a category's subcategories above its products. */
    public const LISTING_SUBCATEGORIES = ['none', 'chips', 'tiles'];

    /** B14: a listing of chosen categories or brands names 1–20 of them. */
    public const LISTING_IDS = [1, 20];

    /** B17: the built-in ornament drawings (original simple SVGs in the storefront). */
    public const ORNAMENT_NAMES = [
        'crescent_star', 'lantern', 'mosque_dome', 'alpona_border', 'alpona_round', 'kash_flower', 'dhak', 'diya',
        'shapla', 'flag_ribbon', 'shaheed_minar', 'snowflake', 'gift_box', 'confetti', 'sparkle', 'sale_tag',
    ];

    /** B17: border drawings that may repeat across the width. */
    public const ORNAMENT_REPEATABLE = ['alpona_border', 'flag_ribbon'];

    public const ORNAMENT_FLIPS = ['none', 'horizontal', 'vertical', 'both'];

    /** B17: an ornament's size (px; the height of border drawings) and opacity (percent). */
    public const ORNAMENT_SIZE = [16, 480];

    public const ORNAMENT_OPACITY = [10, 100];

    /** B17: mobile wallets a payment badges block may name (text badges, never brand artwork). */
    public const PAYMENT_WALLETS = ['bkash', 'nagad', 'rocket', 'upay'];

    /** B17: wallet names by language (`en` is also the fallback). */
    public const PAYMENT_WALLET_NAMES = [
        'bkash' => ['en' => 'bKash', 'bn' => 'বিকাশ'],
        'nagad' => ['en' => 'Nagad', 'bn' => 'নগদ'],
        'rocket' => ['en' => 'Rocket', 'bn' => 'রকেট'],
        'upay' => ['en' => 'Upay', 'bn' => 'উপায়'],
    ];

    public const PAYMENT_BADGE_STYLES = ['chips', 'list', 'cards'];

    public const DELIVERY_LAYOUTS = ['cards', 'list', 'bar'];

    /** B17: a delivery promise lists `all` zones or 1–12 chosen ones. */
    public const DELIVERY_ZONES = [1, 12];

    public const BANGLA_DATE_STYLES = ['plain', 'badge', 'card'];

    /** P2a: whether the order form asks for an e-mail address / a note. */
    public const ORDER_FORM_EMAIL = ['hidden', 'optional', 'required'];

    public const ORDER_FORM_NOTE = ['hidden', 'optional'];

    /** P2a: `cod_only` — cash on delivery only; `store_methods` — the store's enabled methods. */
    public const ORDER_FORM_PAYMENT = ['cod_only', 'store_methods'];

    /** P2a: the order form's preselected quantity and its largest quantity. */
    public const ORDER_FORM_QUANTITY_DEFAULT = [1, 10];

    public const ORDER_FORM_QUANTITY_MAX = [1, 20];

    /**
     * B4: the document contexts an element can be placed in: home / landing pages, CMS pages
     * (`cms:<uuid>`), the store header and footer, and the shop / product zones. B8b: popups and
     * bars (`popup:<uuid>`). B14: store page templates (`template:<key>`; BuilderDocumentSchema
     * validates in `template:<key>` for the template's own rules).
     */
    public const CONTEXTS = ['page', 'cms', 'header', 'footer', 'zone', 'popup', 'template', 'product'];

    /**
     * B8b: the elements a popup or bar may hold (basics, calls to action, offers, the newsletter
     * and the form — no shop grids, sliders, charts, maps or header / footer parts).
     */
    public const POPUP_ELEMENTS = [
        'heading', 'text', 'image', 'button', 'icon', 'divider', 'spacer', 'inner_row',
        'cta', 'discount', 'countdown', 'newsletter_form', 'notice', 'icon_list', 'marquee',
        'video', 'social_icons', 'payment_icons', 'custom_html', 'form',
        // B17: festival bars.
        'ornament', 'trust_badges', 'bangla_date',
        // B14: the store's name, phone… in a bar.
        'dynamic_text',
        // B20: animated graphics.
        'animated_icon', 'illustration',
    ];

    /** B8b: a button's optional action (`link` is the default and is not stored). */
    public const BUTTON_ACTIONS = ['link', 'dismiss'];

    /** B8b: form field kinds (no file uploads). */
    public const FORM_FIELD_KINDS = ['text', 'email', 'phone', 'textarea', 'number', 'select', 'radio', 'checkbox', 'checkboxes', 'date'];

    /** B8b: field kinds with options. */
    public const FORM_CHOICE_KINDS = ['select', 'radio', 'checkboxes'];

    public const FORM_LAYOUTS = ['stacked', 'two_columns'];

    /** B8b: a text / textarea field's maximum length (and the default when not set). */
    public const FORM_MAX_LENGTH = [1, 2000];

    public const FORM_DEFAULT_MAX_LENGTH = ['text' => 255, 'textarea' => 2000];

    /** B8b: a number field's min / max bounds (absolute), at most 2 decimals. */
    public const FORM_NUMBER_BOUND = 1000000000;

    /** B8b: text limits of the form element's fields, options and consent. */
    public const B8B_TEXT_LIMITS = [
        'form.fields.label' => 80, 'form.fields.placeholder' => 80, 'form.fields.help' => 160,
        'form.fields.options.label' => 60, 'form.consent.text' => 300, 'form.notify_email' => 254,
    ];

    /**
     * B4: elements whose render payload carries `data[id]` (besides the wrapped sections); in a
     * published payload such an element without data is left out.
     */
    public const DATA_TYPES = [
        'countdown', 'discount', 'promo_card', 'menu', 'faq_list', 'category_card', 'product_spotlight', 'shop_the_look',
        // B8a.
        'comparison_table', 'flash_sale_bar', 'bundle', 'review_wall', 'store_hours',
        // P2a.
        'order_form',
        // B17.
        'payment_badges', 'delivery_promise', 'bangla_date',
    ];

    /**
     * B4: elements the canvas resolver accepts besides wrapped sections (contact_form resolves
     * to no data; B8a: a chart has data only with a store `data_source`).
     */
    public const RESOLVABLE = [...self::DATA_TYPES, 'contact_form', 'chart', 'product_listing', 'horizontal_gallery'];

    /**
     * B4: the storefront icon set (icon element `name`): the features-strip icons plus contact and
     * social glyphs. The storefront mirrors it (`builder/icons.tsx` ICON_NAMES).
     */
    public const ICONS = [
        ...SectionType::FEATURE_ICONS,
        'phone', 'mail', 'map-pin', 'instagram', 'facebook', 'youtube', 'check', 'sparkles',
    ];

    public const VIDEO_ASPECTS = ['16:9', '4:3', '1:1', '9:16'];

    public const VIDEO_PROVIDERS = VideoUrl::PROVIDERS;

    /** Start offset of a video, seconds. */
    public const VIDEO_START = [0, 86400];

    public const VIDEO_URL_MAX = VideoUrl::MAX_LENGTH;

    public const ICON_SIZE = [16, 128];

    public const COUNTDOWN_SOURCES = ['date', 'promotion'];

    public const COUNTDOWN_STYLES = ['boxes', 'inline'];

    public const ALIGNS = ['left', 'center', 'right'];

    public const LOGO_HEIGHT = [24, 160];

    /** LW: optional logo width in px (null = from the height and the picture's shape). */
    public const LOGO_WIDTH = [40, 600];

    public const MENU_LAYOUTS = ['horizontal', 'vertical'];

    /** How a menu element shows sub-items, per document context. */
    public const MENU_CHILDREN = ['header' => ['none', 'dropdown', 'mega'], 'footer' => ['none', 'list']];

    public const LANGUAGE_SWITCH_STYLES = ['links', 'select'];

    public const SOCIAL_ICON_SIZE = [16, 48];

    public const SOCIAL_ICON_STYLES = ['plain', 'circle', 'square'];

    public const PAYMENT_ICON_HEIGHT = [16, 48];

    public const BLOCK_LAYOUTS = ['stacked', 'inline'];

    public const FAQ_STYLES = ['accordion', 'list'];

    public const CUSTOM_HTML_MAX = 20000;

    /**
     * B6: the length of every repeatable list (min, max): `<element>.<list prop>`.
     */
    public const LIST_LIMITS = [
        'accordion.items' => [1, 20],
        'tabs.items' => [2, 8],
        'icon_list.items' => [1, 20],
        'counter.items' => [1, 6],
        'steps.items' => [2, 8],
        'chart.labels' => [1, 24],
        'chart.series' => [1, 6],
        'gallery.images' => [1, 30],
        'image_carousel.images' => [1, 20],
        'logo_carousel.logos' => [2, 24],
        'shop_the_look.hotspots' => [1, 8],
        // B17: up to 8 (was 6).
        'trust_badges.items' => [1, 8],
        'marquee.items' => [1, 10],
        // B8a (nested lists: `<element>.<list>.<nested list>`).
        'pricing_table.plans' => [1, 4],
        'pricing_table.plans.features' => [0, 12],
        'comparison_table.columns' => [2, 4],
        'comparison_table.rows' => [1, 20],
        'bundle.items' => [2, 4],
        'team.members' => [1, 12],
        'team.members.links' => [0, 5],
        'photo_grid.images' => [3, 24],
        'store_hours.days' => [7, 7],
        'progress_bars.items' => [1, 10],
        // B8b.
        'form.fields' => [1, 20],
        'form.fields.options' => [2, 20],
        // CB2 (standard fields missing from the list are added, so it always ends up whole), CB3.
        'checkout_contact.fields' => [0, 3],
        'checkout_address.fields' => [0, 5],
        'checkout_field.options' => [2, 20],
        // OP1: the standard entries (one missing is added) and ORDER_LINES_MAX lines of the store's own.
        'order_heading.fields' => [0, 17],
        'order_payment.fields' => [0, 11],
        'order_items.fields' => [0, 11],
        'order_totals.fields' => [0, 11],
        'order_address.fields' => [0, 15],
        'order_delivery.fields' => [0, 14],
        'order_timeline.fields' => [0, 11],
        // U1.
        'app_part.fields' => [0, 60],
        // B19 (`horizontal_gallery.product_ids` is a list of product ids, no item ids).
        'scroll_story.steps' => [2, 6],
        'horizontal_gallery.items' => [2, 12],
        'horizontal_gallery.product_ids' => [2, 12],
    ];

    /** B19: text limits of the B19 elements' list item fields (translatable ones are in LIST_TRANSLATABLE / NESTED_LIST_TRANSLATABLE too). */
    public const B19_TEXT_LIMITS = [
        'scroll_story.steps.alt' => 200, 'scroll_story.steps.kicker' => 60, 'scroll_story.steps.heading' => 120,
        'scroll_story.steps.text' => 600, 'scroll_story.steps.link.label' => 40,
        'horizontal_gallery.items.alt' => 200, 'horizontal_gallery.items.caption' => 120,
    ];

    public const SCROLL_STORY_MEDIA_SIDES = ['left', 'right'];

    public const SCROLL_STORY_MEDIA_RATIOS = ['square', 'portrait', 'landscape'];

    public const SCROLL_STORY_TRANSITIONS = ['fade', 'slide', 'zoom'];

    /** B19: what a horizontal gallery shows — its own pictures (`items`) or chosen products (`product_ids`). */
    public const HORIZONTAL_GALLERY_SOURCES = ['images', 'products'];

    public const HORIZONTAL_GALLERY_CARD_WIDTHS = ['small', 'medium', 'large'];

    /** B19: a pinned gallery with more entries than this makes a long, tiring scroll (page check). */
    public const HORIZONTAL_GALLERY_PIN_WARN = 8;

    /**
     * B19: slow zoom and pan of pictures (Ken Burns, `props.ken_burns` + `ken_burns_direction`,
     * kept only when set; a hero slider's at its props' top level).
     */
    public const KEN_BURNS_ELEMENTS = ['image', 'image_carousel', 'hero_slider'];

    public const KEN_BURNS = ['none', 'slow', 'normal'];

    public const KEN_BURNS_DIRECTIONS = ['alternate', 'in', 'out'];

    /**
     * B8a: text limits of the B8a elements' list item fields and nested props
     * (`<element>.<path>`, characters; translatable ones are in TRANSLATABLE /
     * LIST_TRANSLATABLE / NESTED_LIST_TRANSLATABLE too).
     */
    public const B8A_TEXT_LIMITS = [
        'pricing_table.plans.name' => 60, 'pricing_table.plans.price_text' => 24, 'pricing_table.plans.period' => 24,
        'pricing_table.plans.description' => 200, 'pricing_table.plans.badge' => 24, 'pricing_table.plans.button.label' => 30,
        'pricing_table.plans.features.text' => 120,
        'before_after.before.alt' => 200, 'before_after.after.alt' => 200,
        'comparison_table.columns.title' => 60, 'comparison_table.rows.label' => 80, 'comparison_table.rows.cells.text' => 60,
        'flash_sale_bar.button.label' => 30,
        'team.members.name' => 80, 'team.members.role' => 80, 'team.members.bio' => 300, 'team.members.links.url' => 255,
        'photo_grid.images.alt' => 200, 'photo_grid.profile.label' => 60,
        'progress_bars.items.label' => 60,
    ];

    /**
     * B8a: translatable fields in nested lists or in objects inside list items, as patterns
     * where `*` stands for an item id (or, in `cells`, a column id): the stored key replaces it
     * (`plans.p1.features.f2.text`, `rows.r1.cells.c2.text`, `plans.p1.button.label`).
     */
    public const NESTED_LIST_TRANSLATABLE = [
        'pricing_table' => ['plans.*.button.label' => 30, 'plans.*.features.*.text' => 120],
        'comparison_table' => ['rows.*.cells.*.text' => 60],
        // B8b.
        'form' => ['fields.*.options.*.label' => 60],
        // B19.
        'scroll_story' => ['steps.*.link.label' => 40],
    ];

    /**
     * B6: text limits of the B6 elements' item fields and other texts that are not translatable
     * (`<element>.<list>.<field>` / `<element>.<prop>`, characters).
     */
    public const B6_TEXT_LIMITS = [
        'accordion.items.title' => 120, 'accordion.items.html' => 5000,
        'tabs.items.title' => 60, 'tabs.items.html' => 8000,
        'icon_list.items.text' => 160,
        'counter.items.prefix' => 4, 'counter.items.suffix' => 8, 'counter.items.label' => 60,
        'steps.items.title' => 80, 'steps.items.text' => 300,
        'chart.labels' => 40, 'chart.series.name' => 40, 'chart.unit' => 8,
        'gallery.images.alt' => 200, 'gallery.images.caption' => 200,
        'image_carousel.images.alt' => 200, 'image_carousel.images.caption' => 200,
        'logo_carousel.logos.alt' => 200,
        'trust_badges.items.title' => 60, 'trust_badges.items.text' => 120,
        'marquee.items.text' => 120,
    ];

    /**
     * B6: translatable fields of list items, per element and list prop, with their maximum length.
     * Translation keys are `<list>.<item id>.<field>` (e.g. `items.i2.title`, `images.g3.alt`,
     * `series.s1.name`); a key of an item that no longer exists is dropped on save.
     */
    public const LIST_TRANSLATABLE = [
        'accordion' => ['items' => ['title' => 120, 'html' => 5000]],
        'tabs' => ['items' => ['title' => 60, 'html' => 8000]],
        'icon_list' => ['items' => ['text' => 160]],
        'counter' => ['items' => ['suffix' => 8, 'label' => 60]],
        'steps' => ['items' => ['title' => 80, 'text' => 300]],
        'chart' => ['series' => ['name' => 40]],
        'gallery' => ['images' => ['alt' => 200, 'caption' => 200]],
        'image_carousel' => ['images' => ['alt' => 200, 'caption' => 200]],
        'logo_carousel' => ['logos' => ['alt' => 200]],
        'trust_badges' => ['items' => ['title' => 60, 'text' => 120]],
        'marquee' => ['items' => ['text' => 120]],
        // B8a.
        'pricing_table' => ['plans' => ['name' => 60, 'price_text' => 24, 'period' => 24, 'description' => 200, 'badge' => 24]],
        'comparison_table' => ['columns' => ['title' => 60], 'rows' => ['label' => 80]],
        'team' => ['members' => ['role' => 80, 'bio' => 300]],
        'photo_grid' => ['images' => ['alt' => 200]],
        'progress_bars' => ['items' => ['label' => 60]],
        // B8b.
        'form' => ['fields' => ['label' => 80, 'placeholder' => 80, 'help' => 160]],
        // B19.
        'scroll_story' => ['steps' => ['alt' => 200, 'kicker' => 60, 'heading' => 120, 'text' => 600]],
        'horizontal_gallery' => ['items' => ['alt' => 200, 'caption' => 120]],
        // CB2: the standard fields' own names, examples and help; CB3: a choice's options.
        'checkout_contact' => ['fields' => ['label' => 60, 'placeholder' => 80, 'help' => 160]],
        'checkout_address' => ['fields' => ['label' => 60, 'placeholder' => 80, 'help' => 160]],
        'checkout_field' => ['options' => ['label' => 80]],
        // OP1: an entry's own words, or a line of the store's own.
        'order_heading' => ['fields' => ['label' => 300]],
        'order_payment' => ['fields' => ['label' => 300]],
        'order_items' => ['fields' => ['label' => 300]],
        'order_totals' => ['fields' => ['label' => 300]],
        'order_address' => ['fields' => ['label' => 300]],
        'order_delivery' => ['fields' => ['label' => 300]],
        'order_timeline' => ['fields' => ['label' => 300]],
        // U1: the own words of a column, an input or a button; U5: an input's help text.
        'app_part' => ['fields' => ['label' => AppElementProps::LABEL_MAX, 'help' => AppElementProps::HELP_MAX]],
    ];

    /**
     * B6: translatable lists of plain strings (no ids): keys are `<list>.<index>` (e.g. a chart's
     * category names `labels.0`, `labels.1`, …).
     */
    public const STRING_LIST_TRANSLATABLE = ['chart' => ['labels' => 40]];

    /** B6: rich text inside list items (sanitized with the HtmlSanitizer on save, translations too). */
    public const HTML_ITEM_PROPS = ['accordion' => ['items' => ['html']], 'tabs' => ['items' => ['html']]];

    public const ACCORDION_STYLES = ['plain', 'boxed'];

    public const TABS_LAYOUTS = ['horizontal', 'vertical'];

    public const ICON_BOX_LAYOUTS = ['top', 'left'];

    public const ICON_STYLES = ['plain', 'circle', 'square'];

    public const ICON_LIST_LAYOUTS = ['vertical', 'inline'];

    public const QUOTE_STYLES = ['plain', 'card', 'large'];

    public const NOTICE_TONES = ['info', 'success', 'warning', 'promo'];

    /** A counter's value: 0 … 1 000 000 000, at most 2 decimals. */
    public const COUNTER_VALUE = [0, 1000000000];

    public const STEPS_LAYOUTS = ['horizontal', 'vertical'];

    /** B8a: `stacked-column` and `stacked-bar` added. */
    public const CHART_KINDS = ['bar', 'column', 'line', 'area', 'pie', 'donut', 'stacked-column', 'stacked-bar'];

    /** B8a: stacked kinds take 2–6 series of non-negative values. */
    public const CHART_STACKED_KINDS = ['stacked-column', 'stacked-bar'];

    public const CHART_STACKED_SERIES = [2, 6];

    /**
     * B8a: where a chart's numbers come from — typed in (`manual`), or public-safe counts from
     * the store (rendered from `data[id]`, never sales, revenue, order or customer numbers).
     */
    public const CHART_DATA_SOURCES = ['manual', 'store.products_per_category', 'store.rating_breakdown'];

    /** B8a: a products-per-category chart shows at most this many categories (pie / donut: CHART_PIE_LABELS). */
    public const CHART_STORE_CATEGORIES = 12;

    /** Pie and donut charts: exactly one series and at most this many labels. */
    public const CHART_PIE_LABELS = 8;

    /** Largest absolute chart value. */
    public const CHART_VALUE_MAX = 1000000000000;

    public const CHART_UNIT_POSITIONS = ['before', 'after'];

    public const CHART_SHOW_VALUES = ['none', 'last', 'all-small'];

    public const CHART_HEIGHT = [200, 600];

    public const GALLERY_ASPECTS = ['square', '4:3', '3:4', '16:9', 'auto'];

    public const GALLERY_COLUMNS = ['base' => [2, 6], 'tablet' => [1, 6], 'mobile' => [1, 6]];

    public const GALLERY_GAPS = ['sm', 'md', 'lg'];

    /** Image carousel autoplay, seconds (0 = off). */
    public const CAROUSEL_AUTOPLAY = [0, 15];

    public const SPEEDS = ['slow', 'normal', 'fast'];

    public const MAP_HEIGHT = [200, 600];

    public const MAP_ZOOM = [3, 20];

    public const CATEGORY_CARD_LAYOUTS = ['overlay', 'below'];

    public const SPOTLIGHT_LAYOUTS = ['image-left', 'image-right'];

    public const TRUST_BADGE_STYLES = ['row', 'grid'];

    public const RECENTLY_VIEWED_LIMIT = [4, 12];

    public const MARQUEE_DIRECTIONS = ['left', 'right'];

    public const MARQUEE_SEPARATORS = ['dot', 'star', 'leaf', 'none'];

    /** B8a: a price (NUMERIC string, ≥ 0, at most 12 digits and 2 decimals). */
    public const MONEY_PATTERN = '^\d{1,12}(\.\d{1,2})?$';

    public const BEFORE_AFTER_ORIENTATIONS = ['horizontal', 'vertical'];

    public const BEFORE_AFTER_ASPECTS = ['1:1', '4:3', '3:2', '16:9'];

    /** B8a: the before / after handle's start position, percent. */
    public const BEFORE_AFTER_START = [0, 100];

    public const COMPARISON_CELL_KINDS = ['yes', 'no', 'text'];

    public const FLASH_SALE_STYLES = ['bar', 'card'];

    public const FLASH_SALE_PRODUCT_LIMIT = [2, 8];

    public const TEAM_COLUMNS = ['base' => [2, 4], 'tablet' => [1, 4], 'mobile' => [1, 4]];

    public const TEAM_STYLES = ['card', 'plain', 'circle'];

    /** B8a: a team member's links (email: `mailto:`; website: http(s); the others: https only). */
    public const TEAM_LINK_KINDS = ['facebook', 'instagram', 'linkedin', 'x', 'youtube', 'tiktok', 'website', 'email'];

    public const REVIEW_SOURCES = ['latest', 'top_rated', 'product'];

    public const REVIEW_LAYOUTS = ['grid', 'carousel'];

    public const REVIEW_MIN_RATING = [1, 5];

    public const REVIEW_LIMIT = [3, 12];

    /** B8a: a review's body in a review wall, characters (cut with an ellipsis). */
    public const REVIEW_BODY_MAX = 600;

    public const PHOTO_GRID_COLUMNS = ['base' => [3, 6], 'tablet' => [1, 6], 'mobile' => [1, 6]];

    public const PHOTO_GRID_GAPS = ['none', 'sm', 'md'];

    public const PHOTO_GRID_HOVERS = ['none', 'zoom', 'overlay'];

    /** B8a: store hours days, always stored in this order. */
    public const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

    public const WEEK_STARTS = ['sat', 'sun', 'mon'];

    /** B8a: an opening or closing time. */
    public const TIME_PATTERN = '^([01]\d|2[0-3]):[0-5]\d$';

    public const PROGRESS_STYLES = ['bar', 'ring'];

    /**
     * B4: translatable props of the B4 elements with their maximum length (the base prop has the
     * same limit). `cta`'s button labels are nested props (see TRANSLATION_PATHS).
     */
    public const TRANSLATABLE = [
        'video' => ['title' => 200],
        'icon' => ['label' => 120],
        'countdown' => ['title' => 120, 'expired_text' => 200],
        'discount' => ['title' => 120, 'text' => 400, 'button_label' => 60],
        'cta' => ['title' => 120, 'text' => 400, 'primary.label' => 60, 'secondary.label' => 60],
        'search_box' => ['placeholder' => 80, 'button_label' => 30],
        'promo_card' => ['badge' => 24, 'title' => 120, 'text' => 200, 'button_label' => 30],
        'copyright' => ['text' => 200],
        'newsletter_form' => ['title' => 120, 'text' => 300, 'button_label' => 40],
        'faq_list' => ['title' => 120],
        'contact_form' => ['title' => 120],
        // B6 (list items: LIST_TRANSLATABLE, chart labels: STRING_LIST_TRANSLATABLE).
        'icon_box' => ['title' => 120, 'text' => 400],
        'quote' => ['text' => 600, 'author' => 80, 'role' => 80],
        'notice' => ['title' => 120, 'text' => 400],
        'chart' => ['title' => 120, 'description' => 300],
        'map' => ['query' => 200, 'title' => 120],
        'category_card' => ['title' => 120, 'button_label' => 30],
        'product_spotlight' => ['badge' => 24],
        'shop_the_look' => ['alt' => 200, 'title' => 120],
        'recently_viewed' => ['title' => 120],
        // B8a (list items: LIST_TRANSLATABLE / NESTED_LIST_TRANSLATABLE; nested props: TRANSLATION_PATHS).
        'before_after' => ['before_label' => 24, 'after_label' => 24, 'before.alt' => 200, 'after.alt' => 200],
        'flash_sale_bar' => ['title' => 80, 'text' => 160, 'button.label' => 30],
        'bundle' => ['title' => 80, 'text' => 200, 'button_label' => 30],
        'review_wall' => ['title' => 120],
        'photo_grid' => ['profile.label' => 60],
        'store_hours' => ['title' => 80, 'note' => 200],
        // B8b (fields: LIST_TRANSLATABLE, options: NESTED_LIST_TRANSLATABLE).
        'form' => ['title' => 120, 'text' => 400, 'submit_label' => 30, 'success_message' => 300, 'consent.text' => 300],
        // P2a (`upsell.label` is a nested prop, see TRANSLATION_PATHS).
        'order_form' => ['title' => 120, 'text' => 400, 'button_label' => 60, 'success_message' => 400, 'upsell.label' => 120],
        // B17.
        'payment_badges' => ['title' => 80, 'note' => 200],
        'delivery_promise' => ['title' => 80],
        'bangla_date' => ['prefix' => 60],
        // B14.
        'dynamic_text' => ['prefix' => 80, 'suffix' => 80, 'fallback' => 200],
        'not_found_message' => ['heading' => 120, 'text' => 400],
        // CX2: the line under the checkout's order button ('' = the standard words).
        'checkout_body' => ['trust_text' => 160],
        // CB1: the checkout parts' own headings and the order button ('' = the standard words).
        'checkout_contact' => ['title' => 80],
        'checkout_address' => ['title' => 80],
        'checkout_delivery' => ['title' => 80],
        'checkout_payment' => ['title' => 80],
        'checkout_extra' => ['title' => 80],
        'checkout_notes' => ['title' => 80],
        'checkout_summary' => ['title' => 80],
        'checkout_submit' => ['label' => 60, 'trust_text' => 160],
        // CB3 (options: LIST_TRANSLATABLE).
        'checkout_field' => ['label' => 80, 'placeholder' => 80, 'help' => 160],
        // OP1: the order parts' own headings and words ('' = the standard ones).
        'order_heading' => ['later_title' => 120],
        'order_payment' => ['title' => 80],
        'order_items' => ['title' => 80],
        'order_totals' => ['title' => 80, 'subtotal_label' => 40, 'tax_label' => 40, 'delivery_label' => 40, 'total_label' => 40],
        'order_address' => ['title' => 80, 'pickup_title' => 80],
        'order_delivery' => ['title' => 80],
        'order_timeline' => ['title' => 80],
        // CP1: the cart parts' own words ('' = the standard ones).
        'cart_items' => ['empty_text' => 120, 'empty_button' => 40],
        'cart_totals' => ['title' => 80],
        'cart_checkout' => ['label' => 60, 'continue_label' => 60],
        // PP1: the blog post's and the "page not found" page's parts' own words ('' = the standard ones).
        'post_related' => ['title' => 80],
        'not_found_text' => ['heading' => 120, 'text' => 400],
        'not_found_links' => ['shop_label' => 40, 'home_label' => 40],
        // B20: an icon's accessible name and an illustration's description ('' = decorative).
        'animated_icon' => ['label' => 80],
        'illustration' => ['alt' => 200],
        // B22b: the product page rails' own titles ('' = the store's standard title).
        'product_related' => ['title' => 120],
        'product_recently_viewed' => ['title' => 120],
    ];

    /** Translatable fields stored in a nested prop (dot keys in `translations`): field => [prop, key]. */
    public const TRANSLATION_PATHS = [
        'cta' => ['primary.label' => ['primary', 'label'], 'secondary.label' => ['secondary', 'label']],
        // B8a.
        'before_after' => ['before.alt' => ['before', 'alt'], 'after.alt' => ['after', 'alt']],
        'flash_sale_bar' => ['button.label' => ['button', 'label']],
        'photo_grid' => ['profile.label' => ['profile', 'label']],
        // B8b.
        'form' => ['consent.text' => ['consent', 'text']],
        // P2a.
        'order_form' => ['upsell.label' => ['upsell', 'label']],
    ];

    public const HEADING_LEVELS = [1, 6];

    public const IMAGE_ASPECTS = ['auto', '1:1', '4:3', '3:2', '16:9', '3:4'];

    public const IMAGE_FITS = ['cover', 'contain'];

    public const BUTTON_VARIANTS = ['primary', 'accent', 'outline', 'link'];

    public const BUTTON_SIZES = ['sm', 'md', 'lg'];

    public const DIVIDER_LINES = ['solid', 'dashed', 'dotted'];

    public const DIVIDER_ALIGNS = ['left', 'center', 'right'];

    public const DIVIDER_THICKNESS = [1, 10];

    public const DIVIDER_WIDTH = [10, 100];

    /**
     * B18: elements with an optional text effect (`props.text_effect`); a call to action's applies
     * to its title. Field the effect animates, per type.
     */
    public const TEXT_EFFECT_ELEMENTS = ['heading' => 'text', 'text' => 'html', 'cta' => 'title'];

    public const TEXT_EFFECT_TYPES = ['none', 'typewriter', 'rotate_words', 'reveal_words', 'reveal_letters', 'gradient_shimmer', 'highlight_draw', 'underline_draw'];

    public const TEXT_EFFECT_SPEEDS = ['slow', 'normal', 'fast'];

    /** B18: theme colour roles of the highlight / underline / shimmer. */
    public const TEXT_EFFECT_COLOR_ROLES = ['primary', 'accent', 'secondary'];

    /** B18: rotating words — 1 to 6, each at most 40 characters (translated as `text_effect.words.<index>`). */
    public const TEXT_EFFECT_WORDS = [1, 6];

    public const TEXT_EFFECT_WORD_MAX = 40;

    /** B18: letter-by-letter reveal only for short texts (characters). */
    public const TEXT_EFFECT_REVEAL_LETTERS_MAX = 80;

    /** B18: how often a typewriter / rotating words effect runs (null = until paused). */
    public const TEXT_EFFECT_CYCLES = [1, 5];

    /** B18: the text effects that may repeat (`cycles`). */
    public const TEXT_EFFECT_CYCLING = ['typewriter', 'rotate_words'];

    public const TEXT_EFFECT_TOO_LONG = 'TEXT_EFFECT_TOO_LONG';

    /** B18: product listing elements with an optional card hover effect (`props.card_hover`). */
    public const CARD_HOVER_ELEMENTS = ['product_grid', 'product_carousel', 'product_tabs', 'product_listing', 'listing_products', 'category_card', 'product_spotlight', 'shop_the_look'];

    public const CARD_HOVER_EFFECTS = ['none', 'lift', 'zoom_image', 'tilt_3d', 'glare', 'second_image'];

    /** B18: the elements whose cards have a second image to show on hover (product cards). */
    public const CARD_HOVER_SECOND_IMAGE = ['product_grid', 'product_carousel', 'product_tabs', 'product_listing', 'listing_products'];

    /** Text limits of the basic elements' props (characters). */
    public const TEXT_LIMITS = ['heading.text' => 200, 'text.html' => 20000, 'button.label' => 60, 'image.alt' => 200];

    /** Props holding rich text (sanitized with the HtmlSanitizer on save; B4: custom HTML too). */
    public const HTML_PROPS = ['text' => ['html'], 'rich_text' => ['body_html'], 'custom_html' => ['html']];

    /**
     * @return list<string>
     */
    public static function types(): array
    {
        return [...self::BASIC, ...array_map(fn (SectionType $t) => $t->value, SectionType::cases()), ...self::B4, ...self::B6, ...self::B8A, ...self::B8B, ...self::P2A, ...self::B17, ...self::B14, ...self::B19, ...self::B20, ...self::PRODUCT, ...self::CHECKOUT, ...self::ORDER, ...self::CART, ...self::LISTING, ...self::POST, ...self::NOT_FOUND, ...self::APP];
    }

    public static function exists(mixed $type): bool
    {
        return is_string($type) && in_array($type, self::types(), true);
    }

    /**
     * The homepage section type an element wraps, or null for basic and B4 elements.
     */
    public static function sectionType(string $type): ?SectionType
    {
        return in_array($type, self::BASIC, true) || in_array($type, self::B4, true) || in_array($type, self::B6, true) || in_array($type, self::B8A, true) || in_array($type, self::B8B, true)
            || in_array($type, self::P2A, true) || in_array($type, self::B17, true) || in_array($type, self::B14, true)
            || in_array($type, self::B19, true) || in_array($type, self::B20, true) || in_array($type, self::PRODUCT, true)
            || in_array($type, self::CHECKOUT, true) || in_array($type, self::ORDER, true) || in_array($type, self::CART, true) || in_array($type, self::LISTING, true) || in_array($type, self::POST, true) || in_array($type, self::NOT_FOUND, true) || in_array($type, self::APP, true)
            ? null
            : SectionType::tryFrom($type);
    }

    /**
     * B4: whether the element has `data[id]` in a render payload (wrapped sections and DATA_TYPES).
     */
    public static function hasData(string $type): bool
    {
        return in_array($type, self::DATA_TYPES, true) || self::sectionType($type) !== null;
    }

    /**
     * B8a: whether an element with these (normalized) props gets `data[id]` from
     * BuilderElementData: the DATA_TYPES, and a chart with a store `data_source`.
     *
     * @param  array<string, mixed>  $props
     */
    public static function needsData(string $type, array $props): bool
    {
        return in_array($type, self::DATA_TYPES, true)
            || ($type === 'chart' && ($props['data_source'] ?? 'manual') !== 'manual')
            // B14: a listing of chosen categories or brands gets their slugs.
            || ($type === 'product_listing' && in_array($props['scope'] ?? null, ['categories', 'brands'], true))
            // B19: a horizontal gallery of products gets their cards.
            || ($type === 'horizontal_gallery' && ($props['source'] ?? null) === 'products');
    }

    /**
     * B4: the document contexts the element may be used in (contract §1: page set, header set,
     * footer set; FAQ list and contact form on CMS pages only).
     *
     * @return list<string>
     */
    public static function allowedIn(string $type): array
    {
        // B22b: the product page's own blocks only in its layout.
        if (in_array($type, self::PRODUCT, true)) {
            return ['product'];
        }
        // CB1, OP1, CP1, LP1, PP1: a store page's own parts only in store page templates (and there only their own).
        if (in_array($type, self::CHECKOUT, true) || in_array($type, self::ORDER, true) || in_array($type, self::CART, true) || in_array($type, self::LISTING, true)
            || in_array($type, self::POST, true) || in_array($type, self::NOT_FOUND, true)) {
            return ['template'];
        }
        // U1: a part of an application page only in the design of that page.
        if (in_array($type, self::APP, true)) {
            return ['app'];
        }
        $contexts = match ($type) {
            'inner_row', 'heading', 'text', 'button', 'icon', 'image', 'divider', 'spacer',
            'social_icons', 'contact_block', 'custom_html', 'icon_list', 'marquee',
            // B17 (both also in popups).
            'ornament', 'bangla_date',
            // B20: wherever an icon may be (the illustration: pages, content pages, shop areas).
            'animated_icon' => ['page', 'cms', 'header', 'footer', 'zone'],
            'payment_badges', 'delivery_promise' => ['page', 'cms', 'zone', 'footer'],
            'search_box' => ['page', 'cms', 'zone', 'header'],
            'payment_icons', 'newsletter_form',
            'accordion', 'icon_box', 'logo_carousel', 'map', 'trust_badges', 'store_hours' => ['page', 'cms', 'zone', 'footer'],
            'logo', 'menu', 'language_switch' => ['header', 'footer'],
            'account_link', 'wishlist_link', 'cart_icon', 'announcement' => ['header'],
            'copyright' => ['footer'],
            'faq_list', 'contact_form' => ['cms'],
            // B14: text from the page anywhere; the store pages' main parts in their templates
            // (the product listing also on pages and content pages).
            'dynamic_text' => ['page', 'cms', 'header', 'footer', 'zone'],
            'product_listing' => ['page', 'cms'],
            'blog_post_body', 'order_summary', 'not_found_message', 'cart_body', 'checkout_body' => [],
            // Wrapped sections, the other B4 page elements and (B8b) the form.
            default => ['page', 'cms', 'zone'],
        };
        // B14: store page templates take whatever a page takes, plus their main parts.
        if (in_array('page', $contexts, true) || in_array($type, ['blog_post_body', 'order_summary', 'not_found_message', 'cart_body', 'checkout_body'], true)) {
            $contexts[] = 'template';
        }
        // B22b: the product page layout takes whatever a shop area takes.
        if (in_array('zone', $contexts, true)) {
            $contexts[] = 'product';
        }
        // U1: application pages take a fixed set of elements too.
        if (in_array($type, self::APP_ELEMENTS, true)) {
            $contexts[] = 'app';
        }

        // B8b: popups and bars take a fixed set of elements.
        return in_array($type, self::POPUP_ELEMENTS, true) ? [...$contexts, 'popup'] : $contexts;
    }

    public static function group(string $type): string
    {
        if (in_array($type, self::PRODUCT, true)) {
            return 'product';
        }
        if (in_array($type, self::CHECKOUT, true)) {
            return 'checkout';
        }
        if (in_array($type, self::ORDER, true)) {
            return 'order';
        }
        if (in_array($type, self::CART, true)) {
            return 'cart';
        }
        if (in_array($type, self::LISTING, true)) {
            return 'listing';
        }
        if (in_array($type, self::POST, true)) {
            return 'post';
        }
        if (in_array($type, self::NOT_FOUND, true)) {
            return 'not_found';
        }
        if (in_array($type, self::APP, true)) {
            return 'app';
        }

        return match ($type) {
            'spacer', 'divider', 'inner_row' => 'layout',
            'heading', 'text', 'image', 'button', 'rich_text', 'blog_posts',
            'video', 'icon', 'cta', 'custom_html', 'faq_list', 'contact_form',
            'accordion', 'tabs', 'icon_box', 'icon_list', 'quote', 'notice', 'counter', 'steps', 'chart',
            'team', 'store_hours', 'progress_bars', 'form', 'bangla_date',
            'dynamic_text', 'blog_post_body', 'not_found_message' => 'content',
            'product_listing', 'order_summary', 'cart_body', 'checkout_body' => 'commerce',
            'gallery', 'image_carousel', 'logo_carousel', 'map', 'before_after', 'photo_grid', 'ornament',
            'scroll_story', 'horizontal_gallery', 'animated_icon', 'illustration' => 'media',
            'product_carousel', 'product_grid', 'product_tabs', 'category_strip', 'brand_strip', 'search_box', 'promo_card',
            'category_card', 'product_spotlight', 'shop_the_look', 'trust_badges', 'recently_viewed',
            'pricing_table', 'comparison_table', 'bundle', 'order_form', 'payment_badges', 'delivery_promise' => 'commerce',
            'logo', 'menu', 'account_link', 'wishlist_link', 'cart_icon', 'language_switch', 'announcement',
            'social_icons', 'payment_icons', 'contact_block', 'copyright' => 'site',
            default => 'marketing',
        };
    }

    public static function label(string $type): string
    {
        return match ($type) {
            'app_part' => 'Part of this page',
            'heading' => 'Heading',
            'text' => 'Text',
            'image' => 'Image',
            'button' => 'Button',
            'spacer' => 'Spacer',
            'divider' => 'Divider',
            'inner_row' => 'Inner row',
            'video' => 'Video',
            'icon' => 'Icon',
            'countdown' => 'Countdown',
            'discount' => 'Discount',
            'cta' => 'Call to action',
            'search_box' => 'Search box',
            'promo_card' => 'Promoted product',
            'logo' => 'Logo',
            'menu' => 'Menu',
            'account_link' => 'Account',
            'wishlist_link' => 'Wishlist',
            'cart_icon' => 'Cart',
            'language_switch' => 'Language switch',
            'announcement' => 'Announcement',
            'social_icons' => 'Social icons',
            'payment_icons' => 'Payment icons',
            'contact_block' => 'Contact details',
            'copyright' => 'Copyright',
            'newsletter_form' => 'Newsletter form',
            'faq_list' => 'FAQ list',
            'contact_form' => 'Contact form',
            'custom_html' => 'Custom HTML',
            'accordion' => 'Accordion',
            'tabs' => 'Tabs',
            'icon_box' => 'Icon box',
            'icon_list' => 'Icon list',
            'quote' => 'Quote',
            'notice' => 'Notice',
            'counter' => 'Counters',
            'steps' => 'Steps',
            'chart' => 'Chart',
            'gallery' => 'Gallery',
            'image_carousel' => 'Image carousel',
            'logo_carousel' => 'Logo carousel',
            'map' => 'Map',
            'category_card' => 'Category card',
            'product_spotlight' => 'Product spotlight',
            'shop_the_look' => 'Shop the look',
            'trust_badges' => 'Trust badges',
            'recently_viewed' => 'Recently viewed',
            'marquee' => 'Scrolling text',
            'pricing_table' => 'Pricing table',
            'before_after' => 'Before / after',
            'comparison_table' => 'Comparison table',
            'flash_sale_bar' => 'Flash sale bar',
            'bundle' => 'Bundle',
            'team' => 'Team',
            'review_wall' => 'Review wall',
            'photo_grid' => 'Photo grid',
            'store_hours' => 'Store hours',
            'progress_bars' => 'Progress bars',
            'form' => 'Form',
            'order_form' => 'Order form',
            'ornament' => 'Ornament',
            'payment_badges' => 'How you can pay',
            'delivery_promise' => 'Delivery promise',
            'bangla_date' => 'Bangla date',
            'dynamic_text' => 'Text from this page',
            'product_listing' => 'Product listing',
            'blog_post_body' => 'Blog post',
            'order_summary' => 'Order summary',
            'not_found_message' => 'Page not found message',
            'cart_body' => 'Cart',
            'checkout_body' => 'Checkout form',
            // CB1.
            'checkout_contact' => 'Contact details',
            'checkout_address' => 'Delivery address',
            'checkout_delivery' => 'Delivery method',
            'checkout_payment' => 'Payment method',
            'checkout_extra' => 'More details',
            'checkout_notes' => 'Order note',
            'checkout_summary' => 'Checkout summary',
            'checkout_submit' => 'Place order button',
            'checkout_field' => 'Input field',
            // OP1.
            'order_heading' => 'Thank-you heading',
            'order_payment' => 'How to pay',
            'order_items' => 'Ordered products',
            'order_totals' => 'Order total',
            'order_address' => 'Delivery address',
            'order_delivery' => 'Delivery and payment',
            'order_timeline' => 'Order progress',
            // CP1.
            'cart_items' => 'Products in the cart',
            'cart_progress' => 'Free delivery progress',
            'cart_coupon' => 'Coupon box',
            'cart_totals' => 'Cart total',
            'cart_checkout' => 'Checkout button',
            // LP1.
            'listing_header' => 'Page header',
            'listing_filters' => 'Filters',
            'listing_toolbar' => 'Sort and count bar',
            'listing_products' => 'Products',
            // PP1.
            'post_header' => 'Post title and details',
            'post_cover' => 'Cover picture',
            'post_content' => 'Post text',
            'post_share' => 'Share buttons',
            'post_navigation' => 'Category and next posts',
            'post_related' => 'Related posts',
            'not_found_text' => 'Heading and message',
            'not_found_search' => 'Search for products',
            'not_found_links' => 'Buttons to the shop and home',
            'scroll_story' => 'Scroll story',
            'horizontal_gallery' => 'Horizontal gallery',
            'animated_icon' => 'Animated icon',
            'illustration' => 'Illustration',
            // B22b.
            'product_breadcrumbs' => 'Breadcrumbs',
            'product_gallery' => 'Product photos',
            'product_title' => 'Product name',
            'product_rating' => 'Rating',
            'product_price' => 'Price',
            'product_short_description' => 'Short description',
            'product_buy' => 'Buy',
            'product_wishlist' => 'Wishlist button',
            'product_meta' => 'Product facts',
            'product_share' => 'Share',
            'product_details' => 'Description & reviews',
            'product_related' => 'Related products',
            'product_frequently_bought' => 'Frequently bought together',
            'product_recently_viewed' => 'Recently viewed products',
            default => SectionType::from($type)->label(),
        };
    }

    /**
     * B20: every animated icon name, in group order.
     *
     * @return list<string>
     */
    public static function animatedIconNames(): array
    {
        return array_merge(...array_map(fn (array $group) => $group[2], array_values(self::ANIMATED_ICON_GROUPS)));
    }

    /**
     * B4: `{provider, video_id}` of a supported video URL — YouTube `youtube.com/watch?v=`,
     * `youtu.be/`, `youtube.com/shorts/` (id 6–20 of `[A-Za-z0-9_-]`) or Vimeo `vimeo.com/<digits>`
     * — or null. P1b: the rule lives in Shared (`VideoUrl`), also used by product listings.
     *
     * @return array{provider: string, video_id: string}|null
     */
    public static function parseVideoUrl(mixed $url): ?array
    {
        return VideoUrl::parse($url);
    }

    /**
     * Child collection of the element (`columns` for an inner row), or null.
     */
    public static function children(string $type): ?string
    {
        return $type === 'inner_row' ? 'columns' : null;
    }

    /**
     * Translatable props with their maximum length.
     *
     * @return array<string, int>
     */
    public static function translatable(string $type): array
    {
        if (isset(self::TRANSLATABLE[$type])) {
            return self::TRANSLATABLE[$type];
        }
        $sectionType = self::sectionType($type);
        if ($sectionType === null) {
            $result = [];
            foreach (self::TEXT_LIMITS as $key => $max) {
                [$element, $prop] = explode('.', $key);
                if ($element === $type) {
                    $result[$prop] = $max;
                }
            }

            return $result;
        }

        $result = [];
        foreach ($sectionType->translatable() as $field => $rules) {
            $max = 255;
            foreach ($rules as $rule) {
                if (is_string($rule) && str_starts_with($rule, 'max:')) {
                    $max = (int) substr($rule, 4);
                }
            }
            $result[$field] = $max;
        }

        return $result;
    }

    /**
     * B6: the translatable fields of an element as stored — translatable() plus, for elements
     * with repeatable lists, one dot key per item and field of the (normalized) props:
     * `<list>.<item id>.<field>` (`items.i2.title`), and `<list>.<index>` for string lists
     * (`labels.0`). Field => maximum length.
     *
     * @param  array<string, mixed>  $props  normalized
     * @return array<string, int>
     */
    public static function translationFields(string $type, array $props): array
    {
        $fields = self::translatable($type);
        foreach (self::LIST_TRANSLATABLE[$type] ?? [] as $list => $itemFields) {
            foreach (is_array($props[$list] ?? null) ? $props[$list] : [] as $item) {
                if (! is_array($item) || ! is_string($item['id'] ?? null)) {
                    continue;
                }
                foreach ($itemFields as $field => $max) {
                    $fields["{$list}.{$item['id']}.{$field}"] = $max;
                }
            }
        }
        foreach (self::STRING_LIST_TRANSLATABLE[$type] ?? [] as $list => $max) {
            foreach (array_keys(is_array($props[$list] ?? null) ? $props[$list] : []) as $index) {
                $fields["{$list}.{$index}"] = $max;
            }
        }
        // B8a: nested lists and objects inside list items.
        foreach (self::nestedTargets($type, $props) as $key => ['max' => $max]) {
            $fields[$key] = $max;
        }
        // B18: rotating words of a text effect (`text_effect.words.<index>`).
        if (isset(self::TEXT_EFFECT_ELEMENTS[$type]) && is_array($props['text_effect']['words'] ?? null)) {
            foreach (array_keys($props['text_effect']['words']) as $index) {
                $fields["text_effect.words.{$index}"] = self::TEXT_EFFECT_WORD_MAX;
            }
        }

        return $fields;
    }

    /**
     * B8a: the stored keys of NESTED_LIST_TRANSLATABLE fields that exist in these props, with
     * where each points (`[list, index, …, field]`) and its maximum length.
     *
     * @param  array<string, mixed>  $props
     * @return array<string, array{path: list<string|int>, max: int}>
     */
    public static function nestedTargets(string $type, array $props): array
    {
        $result = [];
        foreach (self::NESTED_LIST_TRANSLATABLE[$type] ?? [] as $pattern => $max) {
            $expand = function (array $segments, mixed $value, array $key, array $path) use (&$expand, &$result, $max): void {
                if ($segments === []) {
                    return;
                }
                $segment = array_shift($segments);
                if (! is_array($value)) {
                    return;
                }
                if ($segment !== '*') {
                    if (! array_key_exists($segment, $value)) {
                        return;
                    }
                    if ($segments === []) {
                        if (is_string($value[$segment])) {
                            $result[implode('.', [...$key, $segment])] = ['path' => [...$path, $segment], 'max' => $max];
                        }

                        return;
                    }
                    $expand($segments, $value[$segment], [...$key, $segment], [...$path, $segment]);

                    return;
                }
                // A list of items with ids, or a map keyed by id (comparison cells).
                foreach ($value as $index => $item) {
                    $id = array_is_list($value) ? (is_array($item) && is_string($item['id'] ?? null) ? $item['id'] : null) : (string) $index;
                    if ($id !== null && $id !== '') {
                        $expand($segments, $item, [...$key, $id], [...$path, $index]);
                    }
                }
            };
            $expand(explode('.', $pattern), $props, [], []);
        }

        return $result;
    }

    /**
     * B6: the translatable fields of a type for the editor — translatable() plus the list
     * patterns `<list>.*.<field>` and `<list>.*`.
     *
     * @return list<string>
     */
    public static function translatablePatterns(string $type): array
    {
        $patterns = array_keys(self::translatable($type));
        foreach (self::LIST_TRANSLATABLE[$type] ?? [] as $list => $itemFields) {
            foreach (array_keys($itemFields) as $field) {
                $patterns[] = "{$list}.*.{$field}";
            }
        }
        foreach (array_keys(self::STRING_LIST_TRANSLATABLE[$type] ?? []) as $list) {
            $patterns[] = "{$list}.*";
        }
        // B8a.
        array_push($patterns, ...array_keys(self::NESTED_LIST_TRANSLATABLE[$type] ?? []));
        // B18.
        if (isset(self::TEXT_EFFECT_ELEMENTS[$type])) {
            $patterns[] = 'text_effect.words.*';
        }

        return $patterns;
    }

    /**
     * B6: where a translation key of an element points in its props: `[prop]`, `[prop, key]`
     * (B4 nested props), `[list, index, field]` (list items by id) or `[list, index]` (string
     * lists); null when the key names nothing in these props.
     *
     * @param  array<string, mixed>  $props
     * @return list<string|int>|null
     */
    public static function translationTarget(string $type, string $field, array $props): ?array
    {
        if (isset(self::TRANSLATION_PATHS[$type][$field])) {
            return self::TRANSLATION_PATHS[$type][$field];
        }
        $parts = explode('.', $field);
        if (count($parts) === 1) {
            return [$field];
        }
        $list = $parts[0];
        // B18: a rotating word of the text effect.
        if (count($parts) === 3 && $list === 'text_effect' && $parts[1] === 'words' && isset(self::TEXT_EFFECT_ELEMENTS[$type])) {
            return ctype_digit($parts[2]) && is_string($props['text_effect']['words'][(int) $parts[2]] ?? null) ? ['text_effect', 'words', (int) $parts[2]] : null;
        }
        if (count($parts) === 3 && isset(self::LIST_TRANSLATABLE[$type][$list][$parts[2]]) && is_array($props[$list] ?? null)) {
            foreach ($props[$list] as $index => $item) {
                if (is_array($item) && ($item['id'] ?? null) === $parts[1]) {
                    return [$list, $index, $parts[2]];
                }
            }

            return null;
        }
        if (count($parts) === 2 && isset(self::STRING_LIST_TRANSLATABLE[$type][$list]) && ctype_digit($parts[1]) && array_key_exists((int) $parts[1], is_array($props[$list] ?? null) ? $props[$list] : [])) {
            return [$list, (int) $parts[1]];
        }
        if (isset(self::NESTED_LIST_TRANSLATABLE[$type])) {
            return self::nestedTargets($type, $props)[$field]['path'] ?? null;
        }

        return null;
    }

    /**
     * B6: media ids an element's (normalized) props use — images of image, gallery and carousel
     * elements, the category card's own image and the shop-the-look photo.
     *
     * @param  array<string, mixed>  $props
     * @return list<string>
     */
    public static function mediaIds(string $type, array $props): array
    {
        $ids = match ($type) {
            // RP: an image's optional phone picture.
            'image' => [$props['media_id'] ?? null, $props['mobile_media_id'] ?? null],
            'category_card', 'shop_the_look' => [$props['media_id'] ?? null],
            'gallery', 'image_carousel' => array_column(is_array($props['images'] ?? null) ? $props['images'] : [], 'media_id'),
            'logo_carousel' => array_column(is_array($props['logos'] ?? null) ? $props['logos'] : [], 'media_id'),
            // B8a: before / after photos, team portraits and the photo grid.
            'before_after' => [$props['before']['media_id'] ?? null, $props['after']['media_id'] ?? null],
            'team' => array_column(is_array($props['members'] ?? null) ? $props['members'] : [], 'media_id'),
            'photo_grid' => array_column(is_array($props['images'] ?? null) ? $props['images'] : [], 'media_id'),
            // B19: story step pictures and gallery pictures.
            'scroll_story' => array_column(is_array($props['steps'] ?? null) ? $props['steps'] : [], 'media_id'),
            'horizontal_gallery' => array_column(is_array($props['items'] ?? null) ? $props['items'] : [], 'media_id'),
            default => [],
        };

        return array_values(array_unique(array_filter($ids, 'is_string')));
    }

    /**
     * The props a new element starts with (every key normalize keeps).
     *
     * @return array<string, mixed>
     */
    public static function defaults(string $type): array
    {
        return match ($type) {
            // U1 (a part is placed from the page's own list, never blank).
            'app_part' => ['part' => '', 'fields' => []],
            'heading' => ['text' => 'Heading', 'level' => 2, 'link' => null],
            'text' => ['html' => '<p>Write something here.</p>'],
            'image' => ['media_id' => null, 'alt' => '', 'link' => null, 'aspect' => 'auto', 'fit' => 'cover'],
            'button' => ['label' => 'Shop now', 'link' => ['url' => '/shop'], 'variant' => 'primary', 'size' => 'md', 'full_width' => false],
            'spacer', 'inner_row' => [],
            'divider' => ['line' => 'solid', 'thickness' => 1, 'width' => 100, 'color' => 'theme:border', 'align' => 'center'],
            // B4. Video, countdown, discount, promoted product, menu and custom HTML need content
            // before they are valid (the editor's setup dialog).
            'video' => ['url' => '', 'provider' => 'youtube', 'video_id' => '', 'title' => '', 'aspect' => '16:9', 'autoplay' => false, 'start' => 0],
            'icon' => ['name' => 'star', 'size' => 32, 'color' => null, 'label' => '', 'link' => null],
            'countdown' => ['source' => 'date', 'ends_at' => null, 'promotion_id' => null, 'title' => '', 'expired_text' => '', 'style' => 'boxes'],
            'discount' => ['promotion_id' => null, 'title' => '', 'text' => '', 'show_code' => true, 'button_label' => 'Shop now', 'link' => ['url' => '/shop']],
            'cta' => [
                'title' => 'Ready when you are',
                'text' => '',
                'primary' => ['label' => 'Shop now', 'link' => ['url' => '/shop']],
                'secondary' => null,
                'align' => 'center',
            ],
            'search_box' => ['placeholder' => 'Search products', 'button_label' => ''],
            'promo_card' => ['product_id' => null, 'badge' => '', 'title' => null, 'text' => '', 'button_label' => 'Shop now'],
            'logo' => ['height' => 48, 'link' => ['url' => '/']],
            'menu' => ['menu_id' => null, 'layout' => 'horizontal', 'show_children' => 'dropdown'],
            'account_link', 'wishlist_link' => ['show_label' => false],
            'cart_icon' => ['show_count' => true, 'show_total' => false],
            'language_switch' => ['style' => 'links'],
            'announcement' => [],
            'social_icons' => ['size' => 24, 'style' => 'plain', 'color' => null],
            'payment_icons' => ['height' => 24],
            'contact_block' => ['show_phone' => true, 'show_email' => true, 'show_address' => true, 'layout' => 'stacked'],
            'copyright' => ['text' => null],
            'newsletter_form' => ['title' => 'Join our newsletter', 'text' => '', 'button_label' => 'Subscribe', 'layout' => 'inline'],
            'faq_list' => ['title' => null, 'style' => 'accordion'],
            'contact_form' => ['title' => null, 'show_details' => true],
            'custom_html' => ['html' => ''],
            // B6. Chart, gallery, carousels, map, category card, product spotlight and shop the
            // look need content before they are valid (the editor's setup dialog).
            'accordion' => [
                'items' => [
                    ['id' => 'i1', 'title' => 'How long does delivery take?', 'html' => '<p>Most orders arrive within 2 to 3 days.</p>'],
                    ['id' => 'i2', 'title' => 'Can I return an item?', 'html' => '<p>Yes, within 7 days of delivery.</p>'],
                ],
                'open_first' => true,
                'allow_multiple' => false,
                'style' => 'boxed',
            ],
            'tabs' => [
                'items' => [
                    ['id' => 'i1', 'title' => 'Details', 'html' => '<p>Tell your customers what makes it special.</p>'],
                    ['id' => 'i2', 'title' => 'Delivery', 'html' => '<p>Explain how and when orders arrive.</p>'],
                ],
                'layout' => 'horizontal',
            ],
            'icon_box' => ['icon' => 'star', 'title' => 'Why customers love us', 'text' => '', 'link' => null, 'layout' => 'top', 'icon_style' => 'circle'],
            'icon_list' => [
                'items' => [
                    ['id' => 'i1', 'icon' => 'check', 'text' => 'Free delivery on larger orders', 'link' => null],
                    ['id' => 'i2', 'icon' => 'check', 'text' => 'Easy returns', 'link' => null],
                    ['id' => 'i3', 'icon' => 'check', 'text' => 'Secure payment', 'link' => null],
                ],
                'layout' => 'vertical',
            ],
            'quote' => ['text' => 'Great products and fast delivery.', 'author' => 'A happy customer', 'role' => '', 'style' => 'card'],
            'notice' => ['tone' => 'info', 'title' => 'Good to know', 'text' => '', 'show_icon' => true],
            'counter' => [
                'items' => [
                    ['id' => 'i1', 'value' => 1200, 'prefix' => '', 'suffix' => '+', 'label' => 'Happy customers'],
                    ['id' => 'i2', 'value' => 350, 'prefix' => '', 'suffix' => '+', 'label' => 'Products'],
                    ['id' => 'i3', 'value' => 4.9, 'prefix' => '', 'suffix' => '/5', 'label' => 'Average rating'],
                ],
                'animate' => true,
            ],
            'steps' => [
                'items' => [
                    ['id' => 'i1', 'title' => 'Choose', 'text' => 'Pick what you like from the shop.', 'icon' => null],
                    ['id' => 'i2', 'title' => 'Order', 'text' => 'Pay online or on delivery.', 'icon' => null],
                    ['id' => 'i3', 'title' => 'Enjoy', 'text' => 'We bring it to your door.', 'icon' => null],
                ],
                'layout' => 'horizontal',
                'numbered' => true,
            ],
            'chart' => [
                'kind' => 'column',
                'title' => 'Our growth',
                'description' => '',
                'labels' => ['2023', '2024', '2025'],
                'series' => [['id' => 's1', 'name' => 'Orders', 'values' => [120, 340, 560]]],
                'unit' => '',
                'unit_position' => 'after',
                'y_starts_at_zero' => true,
                'show_values' => 'none',
                'show_legend' => true,
                'show_table' => false,
                'height' => 320,
                // B8a.
                'data_source' => 'manual',
                'source_product_id' => null,
            ],
            'gallery' => ['images' => [], 'columns' => ['base' => 3, 'tablet' => 3, 'mobile' => 2], 'aspect' => 'square', 'lightbox' => true, 'gap' => 'md'],
            'image_carousel' => ['images' => [], 'autoplay' => 0, 'show_dots' => true, 'show_arrows' => true, 'aspect' => '16:9'],
            'logo_carousel' => ['logos' => [], 'grayscale' => true, 'speed' => 'normal'],
            'map' => ['query' => '', 'title' => 'Find our store', 'height' => 360, 'zoom' => 15],
            'category_card' => ['category_id' => null, 'media_id' => null, 'title' => null, 'button_label' => 'Shop now', 'layout' => 'overlay'],
            'product_spotlight' => ['product_id' => null, 'layout' => 'image-left', 'show_description' => true, 'badge' => ''],
            'shop_the_look' => ['media_id' => null, 'alt' => '', 'title' => '', 'hotspots' => []],
            'trust_badges' => [
                'items' => [
                    ['id' => 'i1', 'icon' => 'truck', 'title' => 'Fast delivery', 'text' => ''],
                    ['id' => 'i2', 'icon' => 'shield-check', 'title' => 'Secure payment', 'text' => ''],
                    ['id' => 'i3', 'icon' => 'rotate-ccw', 'title' => 'Easy returns', 'text' => ''],
                ],
                'style' => 'row',
            ],
            'recently_viewed' => ['title' => 'Recently viewed', 'limit' => 6],
            'marquee' => [
                'items' => [
                    ['id' => 'i1', 'text' => 'Free delivery on larger orders'],
                    ['id' => 'i2', 'text' => 'New arrivals every week'],
                ],
                'speed' => 'normal',
                'direction' => 'left',
                'separator' => 'dot',
            ],
            // B8a. Before / after, comparison products (optional), bundle, review wall from a
            // product and the photo grid need content before they are valid (setup dialogs).
            'pricing_table' => [
                'plans' => [
                    [
                        'id' => 'p1', 'name' => 'Basic', 'price' => null, 'price_text' => 'Free', 'period' => '',
                        'description' => 'Everything you need to start.',
                        'features' => [
                            ['id' => 'f1', 'text' => 'Delivery inside Dhaka', 'included' => true],
                            ['id' => 'f2', 'text' => 'Gift wrapping', 'included' => false],
                        ],
                        'button' => ['label' => 'Get started', 'url' => '/shop'],
                        'highlighted' => false,
                        'badge' => '',
                    ],
                    [
                        'id' => 'p2', 'name' => 'Plus', 'price' => '499.00', 'price_text' => '', 'period' => '/month',
                        'description' => 'For regular shoppers.',
                        'features' => [
                            ['id' => 'f1', 'text' => 'Free delivery everywhere', 'included' => true],
                            ['id' => 'f2', 'text' => 'Gift wrapping', 'included' => true],
                        ],
                        'button' => ['label' => 'Choose Plus', 'url' => '/shop'],
                        'highlighted' => true,
                        'badge' => 'Popular',
                    ],
                ],
            ],
            'before_after' => [
                'before' => ['media_id' => null, 'alt' => ''],
                'after' => ['media_id' => null, 'alt' => ''],
                'before_label' => 'Before',
                'after_label' => 'After',
                'start' => 50,
                'orientation' => 'horizontal',
                'aspect' => '4:3',
            ],
            'comparison_table' => [
                'columns' => [
                    ['id' => 'c1', 'title' => 'Standard', 'product_id' => null, 'highlighted' => false],
                    ['id' => 'c2', 'title' => 'Premium', 'product_id' => null, 'highlighted' => true],
                ],
                'rows' => [
                    ['id' => 'r1', 'label' => 'Free delivery', 'cells' => ['c1' => ['kind' => 'no', 'text' => ''], 'c2' => ['kind' => 'yes', 'text' => '']]],
                    ['id' => 'r2', 'label' => 'Warranty', 'cells' => ['c1' => ['kind' => 'text', 'text' => '6 months'], 'c2' => ['kind' => 'text', 'text' => '1 year']]],
                ],
                'show_prices' => true,
                'show_buttons' => true,
            ],
            'flash_sale_bar' => [
                'promotion_id' => null,
                'title' => 'Flash sale',
                'text' => '',
                'show_products' => true,
                'product_limit' => 4,
                'style' => 'bar',
                'button' => ['label' => 'Shop the sale', 'url' => '/shop'],
            ],
            'bundle' => ['items' => [], 'title' => 'Frequently bought together', 'text' => '', 'button_label' => 'Add all to cart'],
            'team' => [
                'members' => [
                    ['id' => 'm1', 'media_id' => null, 'name' => 'Your name', 'role' => 'Founder', 'bio' => '', 'links' => []],
                    ['id' => 'm2', 'media_id' => null, 'name' => 'A team member', 'role' => 'Customer care', 'bio' => '', 'links' => []],
                ],
                'columns' => ['base' => 3, 'tablet' => 2, 'mobile' => 1],
                'style' => 'card',
            ],
            'review_wall' => [
                'source' => 'latest',
                'product_id' => null,
                'min_rating' => 4,
                'limit' => 6,
                'layout' => 'grid',
                'show_product' => true,
                'show_summary' => true,
                'title' => 'What our customers say',
            ],
            'photo_grid' => [
                'images' => [],
                'columns' => ['base' => 6, 'tablet' => 3, 'mobile' => 3],
                'gap' => 'sm',
                'profile' => null,
                'hover' => 'zoom',
            ],
            'store_hours' => [
                'days' => array_map(fn (string $day) => ['day' => $day, 'closed' => false, 'open' => $day === 'fri' ? '15:00' : '10:00', 'close' => '21:00'], self::WEEKDAYS),
                'title' => 'Opening hours',
                'note' => '',
                'show_open_now' => true,
                'highlight_today' => true,
                'week_starts' => 'sat',
            ],
            'progress_bars' => [
                'items' => [
                    ['id' => 'i1', 'label' => 'Happy customers', 'value' => 98],
                    ['id' => 'i2', 'label' => 'Orders delivered on time', 'value' => 95],
                    ['id' => 'i3', 'label' => 'Products made locally', 'value' => 80],
                ],
                'style' => 'bar',
                'show_value' => true,
                'animate' => true,
            ],
            // B8b: a contact form (name, e-mail for replies, message).
            'form' => [
                'title' => 'Get in touch',
                'text' => '',
                'fields' => [
                    ['id' => 'f_name', 'kind' => 'text', 'label' => 'Your name', 'placeholder' => '', 'help' => '', 'required' => true, 'options' => [], 'min' => null, 'max' => null, 'max_length' => null, 'reply_to' => false],
                    ['id' => 'f_email', 'kind' => 'email', 'label' => 'E-mail', 'placeholder' => '', 'help' => '', 'required' => true, 'options' => [], 'min' => null, 'max' => null, 'max_length' => null, 'reply_to' => true],
                    ['id' => 'f_message', 'kind' => 'textarea', 'label' => 'Message', 'placeholder' => '', 'help' => '', 'required' => true, 'options' => [], 'min' => null, 'max' => null, 'max_length' => null, 'reply_to' => false],
                ],
                'submit_label' => 'Send',
                'success_message' => 'Thank you! We will get back to you soon.',
                'consent' => null,
                'notify_email' => null,
                'layout' => 'stacked',
            ],
            // P2a: a one-product order form; the product is chosen in the editor's setup dialog.
            'order_form' => [
                'product_id' => null,
                'title' => 'Order now',
                'text' => '',
                'show_variants' => true,
                'quantity' => ['default' => 1, 'max' => 10],
                'fields' => ['email' => 'optional', 'note' => 'optional'],
                'payment' => 'cod_only',
                'button_label' => 'Confirm order',
                'success_message' => 'Thank you! Your order has been placed. We will call you soon to confirm it.',
                'upsell' => null,
                'layout' => 'stacked',
            ],
            // B17.
            'ornament' => [
                'name' => 'sparkle', 'color' => 'theme:primary', 'secondary_color' => null, 'size' => 96,
                'align' => 'center', 'flip' => 'none', 'opacity' => 100, 'repeat' => false,
            ],
            'payment_badges' => ['title' => 'How you can pay', 'show_store_methods' => true, 'wallets' => [], 'note' => '', 'style' => 'chips', 'align' => 'left', 'accent_color' => null],
            'delivery_promise' => ['title' => 'Delivery', 'zones' => 'all', 'show_price' => true, 'show_cod' => true, 'show_free_over' => true, 'layout' => 'cards', 'accent_color' => null],
            'bangla_date' => ['prefix' => '', 'show_gregorian' => false, 'show_hijri' => false, 'style' => 'plain', 'align' => 'left'],
            // B14.
            'dynamic_text' => ['field' => 'store.name', 'tag' => 'p', 'prefix' => '', 'suffix' => '', 'fallback' => '', 'format' => 'default'],
            'product_listing' => [
                'scope' => 'all',
                'category_ids' => [],
                'brand_ids' => [],
                'filters' => array_fill_keys(self::LISTING_FILTERS, true),
                'filter_layout' => 'sidebar',
                'sort_default' => 'featured',
                'per_page' => 24,
                'columns' => ['desktop' => 3, 'tablet' => 3, 'mobile' => 2],
                'show_count' => true,
                'pagination' => 'pages',
                // CAT1: the page's own header (listing templates; off in older designs) and the toolbar's parts.
                'show_breadcrumbs' => false,
                'show_banner' => false,
                'show_heading' => false,
                'description' => 'none',
                'subcategories' => 'none',
                'show_sort' => true,
                'show_per_page' => true,
                'show_view' => true,
            ],
            'blog_post_body' => ['show_cover' => true, 'show_meta' => true, 'show_share' => true, 'show_related' => true],
            'order_summary' => ['show_timeline' => true, 'show_items' => true, 'show_address' => true, 'show_delivery' => true],
            'not_found_message' => ['heading' => '', 'text' => '', 'show_search' => true, 'show_links' => true],
            // B23c.
            'cart_body' => ['summary_position' => 'right', 'sticky_summary' => true, 'show_coupon' => true, 'show_continue' => true],
            'checkout_body' => [
                'summary_position' => 'right', 'sticky_summary' => true, 'delivery_style' => 'cards', 'payment_style' => 'cards',
                'section_style' => 'filled', 'show_icons' => false, 'accent_color' => null,
                // CX2.
                'show_steps' => true, 'show_coupon' => true, 'show_edit_cart' => true, 'show_trust' => true,
                'trust_text' => '', 'notes_open' => false, 'mobile_bar' => true,
                // CF3.
                'card_radius' => 'theme', 'card_shadow' => false, 'card_color' => null, 'input_style' => 'outlined', 'label_style' => 'above',
            ],
            // CB1: the checkout's parts.
            'checkout_contact', 'checkout_address' => [
                'title' => '', 'show_title' => true, 'show_number' => true, 'box' => 'filled',
                'input_style' => 'outlined', 'label_style' => 'above', 'fields' => self::checkoutPartFields($type),
            ],
            'checkout_delivery', 'checkout_payment' => [
                'title' => '', 'show_title' => true, 'show_number' => true, 'box' => 'filled',
                'option_style' => 'cards', 'show_icons' => false, 'accent_color' => null,
            ],
            'checkout_extra' => [
                'title' => '', 'show_title' => true, 'show_number' => true, 'box' => 'filled',
                'input_style' => 'outlined', 'label_style' => 'above',
            ],
            'checkout_notes' => [
                'title' => '', 'show_title' => true, 'show_number' => true, 'box' => 'filled',
                'input_style' => 'outlined', 'label_style' => 'above', 'open' => false,
            ],
            'checkout_summary' => [
                'title' => '', 'show_title' => true, 'box' => 'filled', 'sticky' => true, 'phone_first' => true,
                'show_coupon' => true, 'show_edit_cart' => true,
            ],
            'checkout_submit' => [
                'label' => '', 'box' => 'filled', 'button_size' => 'md', 'button_align' => 'full',
                'button_color' => null, 'button_text_color' => null,
                'show_trust' => true, 'trust_text' => '', 'mobile_bar' => true,
            ],
            // CB3.
            'checkout_field' => [
                'kind' => 'text', 'label' => 'Your question', 'placeholder' => '', 'help' => '', 'required' => false,
                'options' => [], 'min' => null, 'max' => null, 'max_length' => null, 'min_length' => null,
                'searchable' => false, 'default_value' => '', 'read_only' => false,
                'input_style' => 'outlined', 'label_style' => 'above',
                'place' => '', 'width' => 'full', 'phone_width' => 'full',
            ],
            // OP1: the order page's parts.
            'order_heading' => ['align' => 'left', 'later_title' => '', 'box' => 'none', 'fields' => self::orderPartFields($type)],
            'order_payment', 'order_delivery' => ['title' => '', 'show_title' => true, 'box' => 'filled', 'fields' => self::orderPartFields($type)],
            'order_items' => [
                'title' => '', 'show_title' => true, 'box' => 'filled',
                'show_image' => true, 'show_variant' => true, 'show_sku' => true, 'show_quantity' => true, 'fields' => self::orderPartFields($type),
            ],
            'order_totals' => [
                'title' => '', 'show_title' => true, 'box' => 'filled',
                'subtotal_label' => '', 'tax_label' => '', 'delivery_label' => '', 'total_label' => '', 'fields' => self::orderPartFields($type),
            ],
            'order_address' => ['title' => '', 'show_title' => true, 'box' => 'filled', 'pickup_title' => '', 'fields' => self::orderPartFields($type)],
            'order_timeline' => [
                'title' => '', 'show_title' => true, 'box' => 'filled',
                'show_dates' => true, 'newest_first' => false, 'accent_color' => null, 'fields' => self::orderPartFields($type),
            ],
            // CP1: the cart page's parts.
            'cart_items' => ['show_count' => true, 'empty_text' => '', 'empty_button' => '', 'show_recent' => true],
            'cart_progress' => ['box' => 'none'],
            'cart_coupon' => ['box' => 'filled'],
            'cart_totals' => ['title' => '', 'show_title' => true, 'box' => 'filled'],
            'cart_checkout' => ['label' => '', 'show_continue' => true, 'continue_label' => '', 'box' => 'none'],
            // LP1: a listing page's parts.
            'listing_header' => ['show_breadcrumbs' => true, 'show_banner' => true, 'show_heading' => true, 'description' => 'short', 'subcategories' => 'chips'],
            'listing_filters' => ['filters' => array_fill_keys(self::LISTING_FILTERS, true), 'layout' => 'sidebar', 'box' => 'filled'],
            'listing_toolbar' => ['show_count' => true, 'show_sort' => true, 'show_per_page' => true, 'show_view' => true, 'box' => 'filled'],
            'listing_products' => ['sort_default' => 'featured', 'per_page' => 24, 'columns' => ['desktop' => 3, 'tablet' => 3, 'mobile' => 2], 'pagination' => 'pages'],
            // PP1: the blog post page's and the "page not found" page's parts.
            'post_header' => ['show_breadcrumbs' => true, 'show_category' => true, 'show_title' => true, 'show_meta' => true],
            'post_cover', 'post_content', 'post_share', 'not_found_search' => [],
            'post_navigation' => ['show_filed' => true, 'show_adjacent' => true],
            'post_related' => ['title' => ''],
            'not_found_text' => ['show_code' => true, 'heading' => '', 'text' => ''],
            'not_found_links' => ['show_shop' => true, 'shop_label' => '', 'show_home' => true, 'home_label' => ''],
            // B19: valid as inserted; the pictures are chosen afterwards (until then a placeholder
            // in the editor, and the page check reminds).
            'scroll_story' => [
                'steps' => [
                    ['id' => 's1', 'media_id' => null, 'alt' => '', 'kicker' => 'Step 1', 'heading' => 'Where it begins', 'text' => 'Tell shoppers how your products start their journey.', 'link' => null],
                    ['id' => 's2', 'media_id' => null, 'alt' => '', 'kicker' => 'Step 2', 'heading' => 'How it is made', 'text' => 'Show the care that goes into every piece.', 'link' => null],
                    ['id' => 's3', 'media_id' => null, 'alt' => '', 'kicker' => 'Step 3', 'heading' => 'On its way to you', 'text' => 'Explain how it is packed and delivered.', 'link' => null],
                ],
                'media_side' => 'left',
                'media_ratio' => 'portrait',
                'transition' => 'fade',
                'progress_dots' => true,
            ],
            'horizontal_gallery' => [
                'source' => 'images',
                'items' => [
                    ['id' => 'i1', 'media_id' => null, 'alt' => '', 'caption' => '', 'link' => null],
                    ['id' => 'i2', 'media_id' => null, 'alt' => '', 'caption' => '', 'link' => null],
                ],
                'product_ids' => [],
                'card_width' => 'medium',
                'pin' => true,
                'show_progress' => true,
            ],
            // B20 (an animated icon's `color` exists only with color_role `custom`).
            'animated_icon' => [
                'name' => 'delivery_truck', 'animation' => 'draw', 'trigger' => 'view', 'size' => 64, 'stroke' => 2,
                'color_role' => 'primary', 'background' => 'none', 'label' => '',
            ],
            'illustration' => ['name' => 'delivery_scene', 'play' => 'view', 'size' => 'medium', 'align' => 'center', 'palette' => 'theme', 'alt' => ''],
            // B22b: the product page's blocks.
            'product_breadcrumbs', 'product_short_description', 'product_wishlist', 'product_share', 'product_frequently_bought' => [],
            'product_gallery' => ['thumbnails' => 'bottom', 'zoom' => true, 'badges' => true],
            'product_title' => ['tag' => 'h1'],
            'product_rating' => ['show_count' => true],
            'product_price' => ['show_savings' => true],
            'product_buy' => ['show_quantity' => true, 'show_whatsapp' => true, 'full_width_button' => false],
            'product_meta' => ['fields' => ['sku', 'category']],
            'product_details' => ['layout' => 'tabs', 'sections' => self::PRODUCT_DETAILS_SECTIONS],
            'product_related', 'product_recently_viewed' => ['title' => ''],
            default => ['title' => null, 'subtitle' => null, 'config' => SectionType::from($type)->defaults(), 'items' => []],
        };
    }

    /**
     * CB2: a checkout part's standard fields as a new design has them.
     *
     * @return list<array{id: string, width: string, phone_width: string, label: string, placeholder: string, help: string, hidden: bool}>
     */
    public static function checkoutPartFields(string $type): array
    {
        $fields = [];
        foreach (self::CHECKOUT_PART_FIELDS[$type] as $id => $width) {
            $fields[] = ['id' => $id, 'width' => $width, 'phone_width' => 'full', 'label' => '', 'placeholder' => '', 'help' => '', 'hidden' => false];
        }

        return $fields;
    }

    /**
     * OP1: what an order part shows as a new design has it.
     *
     * @return list<array{id: string, label: string, hidden: bool}>
     */
    public static function orderPartFields(string $type): array
    {
        return array_map(fn (string $id) => ['id' => $id, 'label' => '', 'hidden' => false], self::ORDER_PART_FIELDS[$type]);
    }

    /**
     * Registry metadata for the editor (GET /storefront/builder/elements).
     *
     * @return array<string, mixed>
     */
    public static function metadata(): array
    {
        return [
            'types' => array_map(fn (string $type) => [
                'type' => $type,
                'group' => self::group($type),
                'label' => self::label($type),
                // B6: list item fields as patterns (`items.*.title`; stored as `items.<item id>.title`).
                'translatable' => self::translatablePatterns($type),
                'props' => (object) self::defaults($type),
                'children' => self::children($type),
                // B4: the document contexts it may be used in.
                'allowed_in' => self::allowedIn($type),
                'has_data' => self::hasData($type),
            ], self::types()),
            'limits' => [
                'sections' => BuilderDocumentSchema::MAX_SECTIONS,
                'nodes' => BuilderDocumentSchema::MAX_NODES,
                'bytes' => BuilderDocumentSchema::MAX_BYTES,
                'columns' => ['min' => 1, 'max' => BuilderDocumentSchema::MAX_COLUMNS],
                'elements_per_column' => BuilderDocumentSchema::MAX_ELEMENTS_PER_COLUMN,
                'column_width' => ['min' => BuilderDocumentSchema::COLUMN_WIDTH[0], 'max' => BuilderDocumentSchema::COLUMN_WIDTH[1]],
                'inner_row_depth' => 1,
                'text' => self::TEXT_LIMITS,
                'section_title' => 120,
                'section_subtitle' => 255,
                'heading_level' => ['min' => self::HEADING_LEVELS[0], 'max' => self::HEADING_LEVELS[1]],
                'divider_thickness' => ['min' => self::DIVIDER_THICKNESS[0], 'max' => self::DIVIDER_THICKNESS[1]],
                'divider_width' => ['min' => self::DIVIDER_WIDTH[0], 'max' => self::DIVIDER_WIDTH[1]],
                'shadows' => StyleSchema::MAX_SHADOWS,
                'text_shadows' => StyleSchema::MAX_TEXT_SHADOWS,
                'gradient_stops' => StyleSchema::GRADIENT_STOPS,
                'length_bounds' => StyleSchema::UNIT_BOUNDS,
                'border_width_px' => 20,
                'shadow' => ['x' => [-100, 100], 'y' => [-100, 100], 'blur' => [0, 200], 'spread' => [-100, 100]],
                'line_height' => [0.8, 3],
                'id_pattern' => BuilderDocumentSchema::ID_PATTERN,
                'anchor_pattern' => BuilderDocumentSchema::ANCHOR_PATTERN,
                'items' => array_filter(array_combine(
                    array_map(fn (SectionType $t) => $t->value, SectionType::cases()),
                    array_map(fn (SectionType $t) => self::itemLimits($t), SectionType::cases()),
                )),
                // B4 element limits.
                'translatable' => self::TRANSLATABLE,
                'video_url' => self::VIDEO_URL_MAX,
                'video_start' => ['min' => self::VIDEO_START[0], 'max' => self::VIDEO_START[1]],
                'icon_size' => ['min' => self::ICON_SIZE[0], 'max' => self::ICON_SIZE[1]],
                'logo_height' => ['min' => self::LOGO_HEIGHT[0], 'max' => self::LOGO_HEIGHT[1]],
                'logo_width' => ['min' => self::LOGO_WIDTH[0], 'max' => self::LOGO_WIDTH[1]],
                'social_icon_size' => ['min' => self::SOCIAL_ICON_SIZE[0], 'max' => self::SOCIAL_ICON_SIZE[1]],
                'payment_icon_height' => ['min' => self::PAYMENT_ICON_HEIGHT[0], 'max' => self::PAYMENT_ICON_HEIGHT[1]],
                'custom_html' => self::CUSTOM_HTML_MAX,
                // B6.
                'lists' => array_map(fn (array $r) => ['min' => $r[0], 'max' => $r[1]], self::LIST_LIMITS),
                'b6_text' => self::B6_TEXT_LIMITS,
                'list_translatable' => self::LIST_TRANSLATABLE,
                'string_list_translatable' => self::STRING_LIST_TRANSLATABLE,
                'item_id_pattern' => BuilderDocumentSchema::ID_PATTERN,
                'counter_value' => ['min' => self::COUNTER_VALUE[0], 'max' => self::COUNTER_VALUE[1], 'decimals' => 2],
                'chart_value' => ['max_abs' => self::CHART_VALUE_MAX],
                'chart_pie_labels' => self::CHART_PIE_LABELS,
                'chart_height' => ['min' => self::CHART_HEIGHT[0], 'max' => self::CHART_HEIGHT[1]],
                'gallery_columns' => array_map(fn (array $r) => ['min' => $r[0], 'max' => $r[1]], self::GALLERY_COLUMNS),
                'carousel_autoplay' => ['min' => self::CAROUSEL_AUTOPLAY[0], 'max' => self::CAROUSEL_AUTOPLAY[1]],
                'map_height' => ['min' => self::MAP_HEIGHT[0], 'max' => self::MAP_HEIGHT[1]],
                'map_zoom' => ['min' => self::MAP_ZOOM[0], 'max' => self::MAP_ZOOM[1]],
                'hotspot_position' => ['min' => 0, 'max' => 100, 'decimals' => 2],
                'recently_viewed_limit' => ['min' => self::RECENTLY_VIEWED_LIMIT[0], 'max' => self::RECENTLY_VIEWED_LIMIT[1]],
                'motion_duration' => ['min' => StyleSchema::MOTION_DURATION[0], 'max' => StyleSchema::MOTION_DURATION[1]],
                'motion_delay' => ['min' => StyleSchema::MOTION_DELAY[0], 'max' => StyleSchema::MOTION_DELAY[1]],
                // B18.
                'motion_stagger' => ['min' => StyleSchema::MOTION_STAGGER[0], 'max' => StyleSchema::MOTION_STAGGER[1]],
                'hover_duration' => ['min' => StyleSchema::HOVER_DURATION[0], 'max' => StyleSchema::HOVER_DURATION[1]],
                'text_effect' => [
                    'words' => ['min' => self::TEXT_EFFECT_WORDS[0], 'max' => self::TEXT_EFFECT_WORDS[1]],
                    'word_max' => self::TEXT_EFFECT_WORD_MAX,
                    'reveal_letters_max' => self::TEXT_EFFECT_REVEAL_LETTERS_MAX,
                    'cycles' => ['min' => self::TEXT_EFFECT_CYCLES[0], 'max' => self::TEXT_EFFECT_CYCLES[1]],
                ],
                'shape_height' => ['min' => BuilderDocumentSchema::SHAPE_HEIGHT[0], 'max' => BuilderDocumentSchema::SHAPE_HEIGHT[1]],
                'sticky_sections' => 1,
                // B8a.
                'b8a_text' => self::B8A_TEXT_LIMITS,
                'nested_list_translatable' => self::NESTED_LIST_TRANSLATABLE,
                'money_pattern' => self::MONEY_PATTERN,
                'time_pattern' => self::TIME_PATTERN,
                'before_after_start' => ['min' => self::BEFORE_AFTER_START[0], 'max' => self::BEFORE_AFTER_START[1]],
                'flash_sale_product_limit' => ['min' => self::FLASH_SALE_PRODUCT_LIMIT[0], 'max' => self::FLASH_SALE_PRODUCT_LIMIT[1]],
                'team_columns' => array_map(fn (array $r) => ['min' => $r[0], 'max' => $r[1]], self::TEAM_COLUMNS),
                'review_min_rating' => ['min' => self::REVIEW_MIN_RATING[0], 'max' => self::REVIEW_MIN_RATING[1]],
                'review_limit' => ['min' => self::REVIEW_LIMIT[0], 'max' => self::REVIEW_LIMIT[1]],
                'review_body' => self::REVIEW_BODY_MAX,
                'photo_grid_columns' => array_map(fn (array $r) => ['min' => $r[0], 'max' => $r[1]], self::PHOTO_GRID_COLUMNS),
                'progress_value' => ['min' => 0, 'max' => 100, 'decimals' => 1],
                'chart_stacked_series' => ['min' => self::CHART_STACKED_SERIES[0], 'max' => self::CHART_STACKED_SERIES[1]],
                'chart_store_categories' => self::CHART_STORE_CATEGORIES,
                // B8b.
                'b8b_text' => self::B8B_TEXT_LIMITS,
                'form_max_length' => ['min' => self::FORM_MAX_LENGTH[0], 'max' => self::FORM_MAX_LENGTH[1], 'defaults' => self::FORM_DEFAULT_MAX_LENGTH],
                'form_number' => ['max_abs' => self::FORM_NUMBER_BOUND, 'decimals' => 2],
                'popup' => PopupSettings::limits(),
                // P2a.
                'order_form_quantity' => [
                    'default' => ['min' => self::ORDER_FORM_QUANTITY_DEFAULT[0], 'max' => self::ORDER_FORM_QUANTITY_DEFAULT[1]],
                    'max' => ['min' => self::ORDER_FORM_QUANTITY_MAX[0], 'max' => self::ORDER_FORM_QUANTITY_MAX[1]],
                ],
                // B17.
                'ornament_size' => ['min' => self::ORNAMENT_SIZE[0], 'max' => self::ORNAMENT_SIZE[1]],
                'ornament_opacity' => ['min' => self::ORNAMENT_OPACITY[0], 'max' => self::ORNAMENT_OPACITY[1]],
                'delivery_zones' => ['min' => self::DELIVERY_ZONES[0], 'max' => self::DELIVERY_ZONES[1]],
                // B14.
                'product_listing_ids' => ['min' => self::LISTING_IDS[0], 'max' => self::LISTING_IDS[1]],
                'dynamic_text' => self::TRANSLATABLE['dynamic_text'],
                'not_found_message' => self::TRANSLATABLE['not_found_message'],
                // B19.
                'b19_text' => self::B19_TEXT_LIMITS,
                'scroll_progress_thickness' => ['min' => BuilderDocumentSchema::SCROLL_PROGRESS_THICKNESS[0], 'max' => BuilderDocumentSchema::SCROLL_PROGRESS_THICKNESS[1]],
                'horizontal_gallery_pin_warn' => self::HORIZONTAL_GALLERY_PIN_WARN,
                // B20.
                'animated_icon_size' => ['min' => self::ANIMATED_ICON_SIZE[0], 'max' => self::ANIMATED_ICON_SIZE[1]],
                'animated_icon_stroke' => ['min' => self::ANIMATED_ICON_STROKE[0], 'max' => self::ANIMATED_ICON_STROKE[1]],
                'background_fx_colors' => ['min' => StyleSchema::BACKGROUND_FX_COLORS[0], 'max' => StyleSchema::BACKGROUND_FX_COLORS[1]],
                'background_fx_warn' => StyleSchema::BACKGROUND_FX_WARN,
                'icon_loop_warn' => self::ICON_LOOP_WARN,
                // B21: the page wizard.
                'wizard' => WizardOptions::limits(),
            ],
            // B8a: elements whose data depends on their props (a chart has data only with a store source).
            // B14: a product listing only for chosen categories or brands.
            // B19: a horizontal gallery of products.
            'data_when' => ['chart' => 'data_source!=manual', 'product_listing' => 'scope in categories,brands', 'horizontal_gallery' => 'source=products'],
            'enums' => [
                'section_layouts' => BuilderDocumentSchema::SECTION_LAYOUTS,
                'breakpoints' => StyleSchema::BREAKPOINTS,
                'devices' => BuilderDocumentSchema::DEVICES,
                'groups' => self::GROUPS,
                'theme_colors' => array_map(fn (string $c) => 'theme:'.$c, ThemeSchema::COLORS),
                'fonts' => StyleSchema::FONTS,
                'units' => StyleSchema::UNITS,
                'text_aligns' => StyleSchema::TEXT_ALIGNS,
                'text_transforms' => StyleSchema::TEXT_TRANSFORMS,
                'background_types' => StyleSchema::BACKGROUND_TYPES,
                'background_positions' => StyleSchema::BACKGROUND_POSITIONS,
                'background_sizes' => StyleSchema::BACKGROUND_SIZES,
                'gradient_types' => StyleSchema::GRADIENT_TYPES,
                'gradient_shapes' => StyleSchema::GRADIENT_SHAPES,
                'layout_aligns' => StyleSchema::LAYOUT_ALIGNS,
                'layout_justify' => StyleSchema::LAYOUT_JUSTIFY,
                'border_styles' => StyleSchema::BORDER_STYLES,
                'hover_transforms' => StyleSchema::HOVER_TRANSFORMS,
                'pressed_transforms' => StyleSchema::PRESSED_TRANSFORMS,
                'image_aspects' => self::IMAGE_ASPECTS,
                'image_fits' => self::IMAGE_FITS,
                'button_variants' => self::BUTTON_VARIANTS,
                'button_sizes' => self::BUTTON_SIZES,
                'divider_lines' => self::DIVIDER_LINES,
                'divider_aligns' => self::DIVIDER_ALIGNS,
                'node_states' => ['hidden', 'scheduled', 'expired', 'empty'],
                'product_sources' => SectionType::PRODUCT_SOURCES,
                'category_strip_sources' => SectionType::CATEGORY_STRIP_SOURCES,
                'brand_strip_sources' => SectionType::BRAND_STRIP_SOURCES,
                'banner_grid_layouts' => SectionType::BANNER_GRID_LAYOUTS,
                'feature_icons' => SectionType::FEATURE_ICONS,
                'grid_columns' => SectionType::GRID_COLUMNS,
                // B4.
                'contexts' => self::CONTEXTS,
                'icons' => self::ICONS,
                'video_aspects' => self::VIDEO_ASPECTS,
                'video_providers' => self::VIDEO_PROVIDERS,
                'countdown_sources' => self::COUNTDOWN_SOURCES,
                'countdown_styles' => self::COUNTDOWN_STYLES,
                'aligns' => self::ALIGNS,
                'menu_layouts' => self::MENU_LAYOUTS,
                'menu_children' => self::MENU_CHILDREN,
                'language_switch_styles' => self::LANGUAGE_SWITCH_STYLES,
                'social_icon_styles' => self::SOCIAL_ICON_STYLES,
                'block_layouts' => self::BLOCK_LAYOUTS,
                'faq_styles' => self::FAQ_STYLES,
                // B6.
                'accordion_styles' => self::ACCORDION_STYLES,
                'tabs_layouts' => self::TABS_LAYOUTS,
                'icon_box_layouts' => self::ICON_BOX_LAYOUTS,
                'icon_styles' => self::ICON_STYLES,
                'icon_list_layouts' => self::ICON_LIST_LAYOUTS,
                'quote_styles' => self::QUOTE_STYLES,
                'notice_tones' => self::NOTICE_TONES,
                'steps_layouts' => self::STEPS_LAYOUTS,
                'chart_kinds' => self::CHART_KINDS,
                'chart_unit_positions' => self::CHART_UNIT_POSITIONS,
                'chart_show_values' => self::CHART_SHOW_VALUES,
                'gallery_aspects' => self::GALLERY_ASPECTS,
                'gallery_gaps' => self::GALLERY_GAPS,
                'speeds' => self::SPEEDS,
                'category_card_layouts' => self::CATEGORY_CARD_LAYOUTS,
                'spotlight_layouts' => self::SPOTLIGHT_LAYOUTS,
                'trust_badge_styles' => self::TRUST_BADGE_STYLES,
                'marquee_directions' => self::MARQUEE_DIRECTIONS,
                'marquee_separators' => self::MARQUEE_SEPARATORS,
                'motion_entrances' => StyleSchema::MOTION_ENTRANCES,
                'section_shapes' => BuilderDocumentSchema::SHAPES,
                // B18: motion studio.
                'motion_easings' => StyleSchema::MOTION_EASINGS,
                'motion_loops' => StyleSchema::MOTION_LOOPS,
                'motion_repeats' => StyleSchema::MOTION_REPEATS,
                'hover_effects' => StyleSchema::HOVER_EFFECTS,
                'parallax' => StyleSchema::PARALLAX,
                'shape_animations' => BuilderDocumentSchema::SHAPE_ANIMATIONS,
                'text_effect_types' => self::TEXT_EFFECT_TYPES,
                'text_effect_speeds' => self::TEXT_EFFECT_SPEEDS,
                'text_effect_color_roles' => self::TEXT_EFFECT_COLOR_ROLES,
                'text_effect_elements' => array_keys(self::TEXT_EFFECT_ELEMENTS),
                'card_hover_effects' => self::CARD_HOVER_EFFECTS,
                'card_hover_elements' => self::CARD_HOVER_ELEMENTS,
                'card_hover_second_image_elements' => self::CARD_HOVER_SECOND_IMAGE,
                'motion_themes' => BuilderDocumentSchema::MOTION_THEMES,
                // B8a.
                'chart_stacked_kinds' => self::CHART_STACKED_KINDS,
                'chart_data_sources' => self::CHART_DATA_SOURCES,
                'before_after_orientations' => self::BEFORE_AFTER_ORIENTATIONS,
                'before_after_aspects' => self::BEFORE_AFTER_ASPECTS,
                'comparison_cell_kinds' => self::COMPARISON_CELL_KINDS,
                'flash_sale_styles' => self::FLASH_SALE_STYLES,
                'team_styles' => self::TEAM_STYLES,
                'team_link_kinds' => self::TEAM_LINK_KINDS,
                'review_sources' => self::REVIEW_SOURCES,
                'review_layouts' => self::REVIEW_LAYOUTS,
                'photo_grid_gaps' => self::PHOTO_GRID_GAPS,
                'photo_grid_hovers' => self::PHOTO_GRID_HOVERS,
                'weekdays' => self::WEEKDAYS,
                'week_starts' => self::WEEK_STARTS,
                'progress_styles' => self::PROGRESS_STYLES,
                // B8b.
                'button_actions' => self::BUTTON_ACTIONS,
                'form_field_kinds' => self::FORM_FIELD_KINDS,
                'form_choice_kinds' => self::FORM_CHOICE_KINDS,
                'form_layouts' => self::FORM_LAYOUTS,
                'popup_layouts' => PopupSettings::LAYOUTS,
                'popup_positions' => PopupSettings::POSITIONS,
                'popup_widths' => PopupSettings::WIDTHS,
                'popup_triggers' => PopupSettings::TRIGGERS,
                'popup_frequencies' => PopupSettings::FREQUENCIES,
                'popup_pages' => PopupSettings::PAGES,
                'popup_devices' => PopupSettings::DEVICES,
                'popup_audiences' => PopupSettings::AUDIENCES,
                'popup_never_on' => PopupSettings::NEVER_ON,
                // P2a.
                'order_form_email' => self::ORDER_FORM_EMAIL,
                'order_form_note' => self::ORDER_FORM_NOTE,
                'order_form_payment' => self::ORDER_FORM_PAYMENT,
                // B17.
                'ornament_names' => self::ORNAMENT_NAMES,
                'ornament_repeatable' => self::ORNAMENT_REPEATABLE,
                'ornament_flips' => self::ORNAMENT_FLIPS,
                'payment_wallets' => self::PAYMENT_WALLETS,
                'payment_badge_styles' => self::PAYMENT_BADGE_STYLES,
                'delivery_layouts' => self::DELIVERY_LAYOUTS,
                'bangla_date_styles' => self::BANGLA_DATE_STYLES,
                // B14.
                'templates' => self::TEMPLATES,
                'template_core' => self::TEMPLATE_CORE,
                'template_fields' => ['store' => self::STORE_FIELDS, ...self::TEMPLATE_FIELDS],
                // B23c.
                'safe_templates' => self::SAFE_TEMPLATES,
                'safe_template_blocked' => self::SAFE_TEMPLATE_BLOCKED,
                'summary_positions' => self::SUMMARY_POSITIONS,
                'checkout_option_styles' => self::CHECKOUT_OPTION_STYLES,
                'checkout_section_styles' => self::CHECKOUT_SECTION_STYLES,
                'checkout_card_radii' => self::CHECKOUT_CARD_RADII,
                'checkout_input_styles' => self::CHECKOUT_INPUT_STYLES,
                'checkout_label_styles' => self::CHECKOUT_LABEL_STYLES,
                // CB1–CB3.
                'checkout_parts' => self::CHECKOUT,
                'checkout_required_parts' => self::CHECKOUT_REQUIRED,
                'checkout_part_boxes' => self::CHECKOUT_PART_BOXES,
                'checkout_button_sizes' => self::CHECKOUT_BUTTON_SIZES,
                'checkout_button_aligns' => self::CHECKOUT_BUTTON_ALIGNS,
                'checkout_field_widths' => self::CHECKOUT_FIELD_WIDTHS,
                'checkout_field_phone_widths' => self::CHECKOUT_FIELD_PHONE_WIDTHS,
                'checkout_optional_fields' => self::CHECKOUT_OPTIONAL_FIELDS,
                'checkout_field_kinds' => self::CHECKOUT_FIELD_KINDS,
                'checkout_field_places' => self::CHECKOUT_FIELD_PLACES,
                // OP1.
                'order_parts' => self::ORDER,
                'order_required_parts' => self::ORDER_REQUIRED,
                'order_part_fields' => self::ORDER_PART_FIELDS,
                'order_fixed_fields' => self::ORDER_FIXED_FIELDS,
                'order_aligns' => self::ORDER_ALIGNS,
                // CP1.
                'cart_parts' => self::CART,
                'cart_required_parts' => self::CART_REQUIRED,
                // LP1.
                'listing_parts' => self::LISTING,
                'listing_required_parts' => self::LISTING_REQUIRED,
                // PP1.
                'post_parts' => self::POST,
                'post_required_parts' => self::POST_REQUIRED,
                'not_found_parts' => self::NOT_FOUND,
                'not_found_required_parts' => self::NOT_FOUND_REQUIRED,
                'dynamic_text_tags' => self::DYNAMIC_TEXT_TAGS,
                'dynamic_text_formats' => self::DYNAMIC_TEXT_FORMATS,
                'product_listing_scopes' => self::LISTING_SCOPES,
                'product_listing_filters' => self::LISTING_FILTERS,
                'product_listing_layouts' => self::LISTING_FILTER_LAYOUTS,
                'product_listing_sorts' => self::LISTING_SORTS,
                'product_listing_per_page' => self::LISTING_PER_PAGE,
                'product_listing_columns' => self::LISTING_COLUMNS,
                'product_listing_paginations' => self::LISTING_PAGINATIONS,
                'product_listing_descriptions' => self::LISTING_DESCRIPTIONS,
                'product_listing_subcategories' => self::LISTING_SUBCATEGORIES,
                // B19: scroll stories.
                'scroll_effects' => StyleSchema::SCROLL_EFFECTS,
                'scroll_intensities' => StyleSchema::SCROLL_INTENSITIES,
                'scroll_ranges' => StyleSchema::SCROLL_RANGES,
                'background_scrolls' => BuilderDocumentSchema::BACKGROUND_SCROLLS,
                'ken_burns' => self::KEN_BURNS,
                'ken_burns_directions' => self::KEN_BURNS_DIRECTIONS,
                'ken_burns_elements' => self::KEN_BURNS_ELEMENTS,
                'scroll_story_media_sides' => self::SCROLL_STORY_MEDIA_SIDES,
                'scroll_story_media_ratios' => self::SCROLL_STORY_MEDIA_RATIOS,
                'scroll_story_transitions' => self::SCROLL_STORY_TRANSITIONS,
                'horizontal_gallery_sources' => self::HORIZONTAL_GALLERY_SOURCES,
                'horizontal_gallery_card_widths' => self::HORIZONTAL_GALLERY_CARD_WIDTHS,
                'scroll_progress_positions' => BuilderDocumentSchema::SCROLL_PROGRESS_POSITIONS,
                'scroll_progress_color_roles' => BuilderDocumentSchema::SCROLL_PROGRESS_COLOR_ROLES,
                'scroll_progress_contexts' => BuilderDocumentSchema::SCROLL_PROGRESS_CONTEXTS,
                // B20: animated graphics.
                'animated_icon_names' => self::animatedIconNames(),
                'animated_icon_groups' => array_map(
                    fn (string $key, array $group) => ['key' => $key, 'label' => $group[0], 'label_bn' => $group[1], 'icons' => $group[2]],
                    array_keys(self::ANIMATED_ICON_GROUPS),
                    array_values(self::ANIMATED_ICON_GROUPS),
                ),
                'animated_icon_keywords' => array_map(fn (array $words) => ['en' => $words[0], 'bn' => $words[1]], self::ANIMATED_ICON_KEYWORDS),
                'animated_icon_animations' => self::ANIMATED_ICON_ANIMATIONS,
                'animated_icon_triggers' => self::ANIMATED_ICON_TRIGGERS,
                'animated_icon_color_roles' => self::ANIMATED_ICON_COLOR_ROLES,
                'animated_icon_backgrounds' => self::ANIMATED_ICON_BACKGROUNDS,
                'illustration_names' => array_keys(self::ILLUSTRATIONS),
                'illustration_labels' => array_map(fn (array $names) => ['en' => $names[0], 'bn' => $names[1]], self::ILLUSTRATIONS),
                'illustration_plays' => self::ILLUSTRATION_PLAYS,
                'illustration_sizes' => self::ILLUSTRATION_SIZES,
                'illustration_palettes' => self::ILLUSTRATION_PALETTES,
                'background_fx_types' => StyleSchema::BACKGROUND_FX_TYPES,
                'background_fx_densities' => StyleSchema::BACKGROUND_FX_DENSITIES,
                'background_fx_speeds' => StyleSchema::BACKGROUND_FX_SPEEDS,
                'background_fx_color_roles' => StyleSchema::BACKGROUND_FX_COLOR_ROLES,
                'background_fx_default_colors' => StyleSchema::BACKGROUND_FX_DEFAULT_COLORS,
                'theme_add_to_cart_effects' => ThemeSchema::ADD_TO_CART_EFFECTS,
                'theme_effects_defaults' => ThemeSchema::EFFECTS_DEFAULTS,
                // B21: the page wizard's choices (its recipes are server-side only).
                'wizard_page_types' => WizardOptions::PAGE_TYPES,
                'wizard_goals' => WizardOptions::GOALS,
                'wizard_looks' => WizardOptions::LOOKS,
                'wizard_languages' => WizardOptions::LANGUAGES,
                'wizard_default_goals' => WizardOptions::DEFAULT_GOALS,
                // B22b: the product page layout's blocks.
                'product_gallery_thumbnails' => self::PRODUCT_GALLERY_THUMBNAILS,
                'product_title_tags' => self::PRODUCT_TITLE_TAGS,
                'product_meta_fields' => self::PRODUCT_META_FIELDS,
                'product_details_layouts' => self::PRODUCT_DETAILS_LAYOUTS,
                'product_details_sections' => self::PRODUCT_DETAILS_SECTIONS,
            ],
            // B8b: the settings a new popup starts with.
            'popup_defaults' => PopupSettings::present(PopupSettings::defaults()),
        ];
    }

    /**
     * What a wrapped section's `items` may hold: banners of a placement, or hand-picked
     * products / categories / brands (only while the config's source is `manual`).
     *
     * @return array{item_type: string, min: int, max: int, placement?: string, when?: string}|null
     */
    public static function itemLimits(SectionType $type): ?array
    {
        if (($limits = $type->itemLimits()) !== null) {
            return ['item_type' => 'banner', ...$limits, 'placement' => $type->bannerPlacement()?->value];
        }
        if (($manual = $type->manualItemLimits()) !== null) {
            return ['item_type' => $manual['type'], 'min' => $manual['min'], 'max' => $manual['max'], 'when' => 'source=manual'];
        }

        return null;
    }
}
