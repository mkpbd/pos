<?php

namespace App\Modules\Storefront\Application\Queries;

use App\Modules\LiveChat\Application\Contracts\StoreLiveChat;
use App\Modules\Media\Application\Contracts\MediaLibrary;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Shared\Application\Contracts\AiFeatures;
use App\Modules\Shared\Application\Contracts\StorefrontContentVersion;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Translations;
use App\Modules\Storefront\Application\Builder\BuilderPages;
use App\Modules\Storefront\Application\Contracts\StoreAssistantSettings;
use App\Modules\Storefront\Application\Contracts\StoreTracking;
use App\Modules\Storefront\Domain\BannerPlacement;
use App\Modules\Storefront\Domain\MenuLocation;
use App\Modules\Storefront\Domain\ThemeSchema;
use App\Modules\Storefront\Infrastructure\Models\Banner;
use App\Modules\Storefront\Infrastructure\Models\Menu;
use Carbon\CarbonImmutable;

/**
 * Everything the storefront needs before it can draw a page: store identity, theme
 * (media ids resolved to URLs), the announcement if it is live now, the active menus
 * with their visible items as trees (MenuTrees), and the live popup banner (E11) or null.
 *
 * E12b: texts in the request's language (menu labels, announcement, popup; per-field
 * fallback to the base text) and the store's languages: `store.locales` (`["en"]` or
 * `["en","bn"]`), `store.default_locale`, `store.bangla_digits` and the resolved `locale`.
 * Cached per language. B1: `builder.home` — a published store builder home page exists.
 * B4: `builder.header`, `builder.footer` and `builder.zones` (render payloads or null).
 * B10: `theme.fonts` — `{heading, body, bangla_heading, bangla_body, custom: [{id, name, family,
 * url, format, weight_min, weight_max}]}` (CustomFonts::themeFonts).
 * B20: `theme.effects` — `{add_to_cart: fly|bump|none, button_feedback}` (ThemeSchema::effects:
 * the defaults while the theme sets none).
 * AI2b: `assistant` {enabled (the store's switch AND AI available for the organization), name,
 * greeting (this language), handoff, handoff_url} — computed outside the content cache (the AI
 * switch is not storefront content); never limits or usage.
 * BD1a: `checkout` {email: required|optional|hidden, phone_verification: off|cod|all,
 * TH1 division: required|optional|hidden, postcode: optional|hidden, area: list|text} and
 * `account` {phone_login} (CheckoutContact; outside the content cache — they follow the SMS
 * set-up too).
 * BD1c: `tracking` {meta_pixel_id, ga4_measurement_id, tiktok_pixel_id} | null (StoreTracking,
 * public ids only; outside the content cache; null in draft previews and the builder canvas).
 */
class StorefrontBootstrap
{
    public function __construct(
        private readonly StorefrontConfig $config,
        private readonly MediaLibrary $media,
        private readonly OrganizationDirectory $organizations,
        private readonly TenantContext $tenant,
        private readonly StorefrontContentVersion $version,
        private readonly ContentSchedule $schedule,
        private readonly LocaleContext $locale,
        private readonly BuilderPages $builder,
        private readonly MenuTrees $menuTrees,
        private readonly CustomFonts $fonts,
        private readonly StoreAssistantSettings $assistant,
        private readonly AiFeatures $ai,
        private readonly CheckoutContact $contact,
        private readonly StoreTracking $tracking,
        private readonly StoreLiveChat $liveChat,
        private readonly StorefrontShopGroups $shopGroups,
    ) {}

    /**
     * Cached per organization content version until the next scheduled change (E12).
     *
     * @return array<string, mixed>
     */
    public function build(): array
    {
        return $this->version->remember(
            $this->tenant->requireOrganization(),
            'bootstrap',
            fn () => $this->compute(),
            fn () => self::earliest($this->schedule->nextChange(), $this->builder->partsNextChange()),
        ) + $this->live();
    }

    /**
     * The parts computed on every request: AI2b assistant, BD1a checkout contact fields and
     * phone sign-in.
     *
     * @return array<string, mixed>
     */
    private function live(): array
    {
        return [
            'assistant' => $this->assistant(),
            // LC1a: `{enabled, greeting}` of the live chat with staff.
            'live_chat' => $this->liveChat->current($this->locale->current()),
            'checkout' => [
                'email' => $this->contact->emailMode(),
                'phone_verification' => $this->contact->phoneVerification(),
                // TH1.
                'division' => $this->contact->divisionMode(),
                'postcode' => $this->contact->postcodeMode(),
                'area' => $this->contact->areaMode(),
            ],
            'account' => ['phone_login' => $this->contact->phoneLogin()],
            // BD1c: the ad pixels (public ids only).
            'tracking' => $this->tracking(),
        ];
    }

    /**
     * BD1c: `{meta_pixel_id, ga4_measurement_id, tiktok_pixel_id}`, or null when none is set.
     *
     * @return array{meta_pixel_id: ?string, ga4_measurement_id: ?string, tiktok_pixel_id: ?string}|null
     */
    public function tracking(): ?array
    {
        $tracking = $this->tracking->current();
        $ids = [
            'meta_pixel_id' => $tracking['meta_pixel_id'],
            'ga4_measurement_id' => $tracking['ga4_measurement_id'],
            'tiktok_pixel_id' => $tracking['tiktok_pixel_id'],
        ];

        return array_filter($ids) === [] ? null : $ids;
    }

    /**
     * AI2b: the shopper assistant as the store widget needs it.
     *
     * @return array{enabled: bool, name: string, greeting: ?string, handoff: string, handoff_url: ?string}
     */
    public function assistant(): array
    {
        $settings = $this->assistant->current($this->locale->current());

        return [
            'enabled' => $settings['enabled'] && $this->ai->enabledFor($this->tenant->requireOrganization()),
            'name' => $settings['name'],
            'greeting' => $settings['greeting'],
            'handoff' => $settings['handoff'],
            'handoff_url' => $settings['handoff_url'],
        ];
    }

    /**
     * B3: the payload with another theme document (the staff draft preview) instead of the live
     * one; not cached. Custom CSS stays the live one (it is not part of the draft). B4: with
     * the builder header, footer and zones as drafted too (staff preview and canvas).
     *
     * @param  array<string, mixed>  $theme  normalized theme settings
     * @return array<string, mixed>
     */
    public function buildWithTheme(array $theme): array
    {
        // BD1c: never the ad pixels in a draft preview or the builder canvas.
        return array_replace($this->compute($theme, true) + $this->live(), ['tracking' => null]);
    }

    /**
     * @param  array<string, mixed>|null  $override  theme settings instead of the live ones
     * @param  bool  $draftBuilder  B4: the builder parts' drafts instead of their published versions
     * @return array<string, mixed>
     */
    private function compute(?array $override = null, bool $draftBuilder = false): array
    {
        $settings = $this->config->settings();
        $theme = $this->config->theme();
        $t = $override ?? $theme->settings;
        $locale = $this->locale->current();

        $menus = $this->menuTrees->load(null);

        // E11: at most one popup — the first live one in sort order.
        $popup = Banner::query()->live()->where('placement', BannerPlacement::Popup)->orderBy('sort_order')->orderBy('created_at')->first();

        $mediaIds = ThemeSchema::mediaIds($t);
        if ($popup !== null) {
            array_push($mediaIds, ...array_filter([$popup->desktop_media_id, $popup->mobile_media_id]));
        }
        array_push($mediaIds, ...MenuTrees::mediaIds($menus));
        $refs = $this->media->refs(array_values(array_unique($mediaIds)));
        $ref = fn (?string $id) => $id !== null ? ($refs[$id] ?? null) : null;

        $trees = $this->menuTrees->trees($menus, $ref);
        $organization = $this->organizations->summary($this->tenant->requireOrganization());

        return [
            'store' => [
                'name' => $settings->site_name,
                'description' => $settings->meta_description,
                'currency' => $organization['base_currency'] ?? null,
                // B13: the store's IANA time zone (audience time rules).
                'timezone' => (string) ($organization['timezone'] ?? config('app.timezone')),
                // Exclusive tax mode: the storefront shows prices "excl. VAT"; tax is added at checkout.
                'prices_include_tax' => ($organization['tax_mode'] ?? 'exclusive') === 'inclusive',
                // E12: false (staging) = every page is noindex; the SPA keeps that on navigation.
                'allow_indexing' => $settings->allow_indexing,
                // E12b: the languages shoppers can switch between, the default and digits.
                'locales' => $settings->bangla_enabled ? LocaleContext::SUPPORTED : [LocaleContext::EN],
                'default_locale' => $settings->bangla_enabled ? $settings->default_locale : LocaleContext::EN,
                'bangla_digits' => $settings->bangla_enabled && $settings->bangla_digits,
                // P2b: the share bar; WhatsApp (wa.me/<number>) — the button flags are effective
                // (false while no number is set), so the storefront checks only the flag.
                'share_buttons' => (bool) ($settings->share_buttons ?? true),
                'whatsapp_number' => $settings->whatsapp_number,
                'whatsapp_order_button' => $settings->showsWhatsAppOrderButton(),
                'whatsapp_chat_button' => $settings->showsWhatsAppChatButton(),
            ],
            // E12b: the language of this payload (and of the page the shell serves).
            'locale' => $locale,
            // SGP1: how many product groups the shop page has (0 = it never asks for them).
            'shop_groups' => $this->shopGroups->liveCount(),
            'theme' => [
                // T1: the look the theme started from; the layout carries the variants.
                'preset' => $t['preset'],
                'colors' => $t['colors'],
                'typography' => $t['typography'],
                // B10: the font of each role (Bangla roles effective) and the custom fonts to load.
                'fonts' => $this->fonts->themeFonts($t),
                'shape' => $t['shape'],
                'layout' => $t['layout'],
                'logo' => $ref($t['logo_media_id']),
                // L1: {desktop, mobile} px, null = the header style's own size.
                'logo_height' => $t['logo_height'],
                // D1: off | auto | toggle (ThemeSchema::DARK_MODES).
                'dark_mode' => $t['dark_mode'],
                'favicon' => $ref($t['favicon_media_id']),
                'announcement' => $this->liveAnnouncement($t['announcement'], $locale),
                'footer' => [
                    'about' => $t['footer']['about'],
                    'copyright' => $t['footer']['copyright'],
                    'contact' => $t['footer']['contact'],
                    'social' => array_filter($t['footer']['social']),
                    'payment_logos' => array_values(array_filter(array_map($ref, $t['footer']['payment_logo_media_ids']))),
                ],
                'custom_css' => $theme->custom_css,
                // B20: store-wide add-to-cart effects, resolved (defaults when the theme sets none).
                'effects' => ThemeSchema::effects($t),
            ],
            'menus' => $menus
                ->mapWithKeys(fn (Menu $menu) => [$menu->location->value => [
                    'name' => $menu->name,
                    'items' => $trees[$menu->id],
                ]])
                ->sortKeysUsing(fn (string $a, string $b) => array_search(MenuLocation::from($a), MenuLocation::cases(), true) <=> array_search(MenuLocation::from($b), MenuLocation::cases(), true))
                ->all(),
            'popup' => $popup === null || $ref($popup->desktop_media_id) === null ? null : [
                'id' => $popup->id,
                'title' => Translations::pick($popup, 'title', $locale),
                'subtitle' => Translations::pick($popup, 'subtitle', $locale),
                'image' => $ref($popup->desktop_media_id),
                'mobile_image' => $ref($popup->mobile_media_id),
                'link_url' => $popup->link_url,
                'button_label' => Translations::pick($popup, 'button_label', $locale),
                'delay_seconds' => $popup->popup_delay_seconds ?? BannerPlacement::POPUP_DEFAULTS['popup_delay_seconds'],
                'frequency' => $popup->popup_frequency ?? BannerPlacement::POPUP_DEFAULTS['popup_frequency'],
                'updated_at' => $popup->updated_at?->toIso8601String(),
            ],
            // B1: `home` true once a builder home page is published (the SPA then renders it instead
            // of the legacy homepage sections). B4: the published (draft preview: drafted) builder
            // header, footer and shop / product zones as render payloads, null = classic rendering.
            // B14: `templates` — which store pages use their builder design (template key → bool).
            'builder' => ['home' => $this->builder->hasPublishedHome()] + $this->builder->parts($draftBuilder)
                + ['templates' => $this->builder->templates($draftBuilder)],
        ];
    }

    private static function earliest(?CarbonImmutable ...$times): ?CarbonImmutable
    {
        $times = array_filter($times);
        usort($times, fn (CarbonImmutable $a, CarbonImmutable $b) => $a <=> $b);

        return $times[0] ?? null;
    }

    /**
     * @param  array<string, mixed>  $announcement  `translations` {bn: {text}} since E12b
     * @return array{text: string, link: ?string, background: string, foreground: string}|null
     */
    private function liveAnnouncement(array $announcement, string $locale): ?array
    {
        if (! $announcement['enabled'] || ! is_string($announcement['text']) || $announcement['text'] === '') {
            return null;
        }

        $now = CarbonImmutable::now();
        if (($announcement['starts_at'] && $now->lt(CarbonImmutable::parse($announcement['starts_at'])))
            || ($announcement['ends_at'] && $now->gte(CarbonImmutable::parse($announcement['ends_at'])))) {
            return null;
        }

        return [
            'text' => Translations::value($announcement['translations'] ?? null, 'text', $locale, $announcement['text']),
            'link' => $announcement['link'],
            'background' => $announcement['background'],
            'foreground' => $announcement['foreground'],
        ];
    }
}
