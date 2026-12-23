<?php

namespace App\Modules\Storefront\Presentation\Http\Support;

use App\Modules\Shared\Application\Support\TranslationInput;
use App\Modules\Storefront\Application\Contracts\StoreAssistantSettings;
use App\Modules\Storefront\Domain\CheckoutCustomFields;
use App\Modules\Storefront\Domain\CheckoutFieldLabels;
use App\Modules\Storefront\Domain\ThemePresets;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\Menu;
use App\Modules\Storefront\Infrastructure\Models\MenuItem;
use App\Modules\Storefront\Infrastructure\Models\StorefrontDomain;
use App\Modules\Storefront\Infrastructure\Models\StorefrontSettings;
use App\Modules\Storefront\Infrastructure\Models\ThemeSettings;
use Illuminate\Support\Collection;

/**
 * Admin-facing output shapes of the storefront configuration.
 */
final class StorefrontPresenter
{
    /**
     * @return array<string, mixed>
     */
    public static function settings(StorefrontSettings $s): array
    {
        return [
            'is_enabled' => $s->is_enabled,
            'site_name' => $s->site_name,
            'meta_description' => $s->meta_description,
            'fulfilment_store_id' => $s->fulfilment_store_id,
            'guest_checkout_enabled' => $s->guest_checkout_enabled,
            'return_window_days' => $s->return_window_days,
            'allow_indexing' => $s->allow_indexing,
            'bangla_enabled' => $s->bangla_enabled,
            'default_locale' => $s->default_locale,
            'bangla_digits' => $s->bangla_digits,
            // P2b: share bar and WhatsApp.
            'share_buttons' => $s->share_buttons,
            'whatsapp_number' => $s->whatsapp_number,
            'whatsapp_order_button' => $s->whatsapp_order_button,
            'whatsapp_chat_button' => $s->whatsapp_chat_button,
            // AI2b: the shopper assistant (handoff: the choice; unset = WhatsApp with a number, else contact).
            'assistant' => [
                'enabled' => (bool) $s->assistant_enabled,
                'name' => trim((string) $s->assistant_name) === '' ? StoreAssistantSettings::DEFAULT_NAME : (string) $s->assistant_name,
                'greeting' => $s->assistant_greeting,
                'daily_conversation_limit' => (int) ($s->assistant_daily_limit ?? StoreAssistantSettings::DEFAULT_DAILY_LIMIT),
                'handoff' => $s->assistantHandoffChoice(),
                'translations' => TranslationInput::present($s->assistant_translations),
            ],
            // BD1a: the contact fields of the checkout.
            'checkout_email' => $s->checkout_email ?? 'optional',
            'checkout_phone_verification' => $s->checkout_phone_verification ?? 'off',
            'checkout_division' => $s->checkout_division ?? 'optional',
            'checkout_postcode' => $s->checkout_postcode ?? 'optional',
            'checkout_area' => $s->checkout_area ?? 'list',
            // CF1.
            'checkout_custom_fields' => CheckoutCustomFields::present($s->checkout_custom_fields),
            // CF2.
            'checkout_notes' => $s->checkout_notes ?? 'optional',
            'checkout_field_labels' => (object) CheckoutFieldLabels::present($s->checkout_field_labels),
            // BD1b: holding cash-on-delivery orders for a confirmation call.
            'cod_review' => $s->cod_review ?? 'off',
            'cod_review_min_success_rate' => (int) ($s->cod_review_min_success_rate ?? 70),
            'cod_review_new_numbers' => (bool) ($s->cod_review_new_numbers ?? false),
            // BD1c: the advance delivery charge of cash-on-delivery orders.
            'cod_advance' => $s->cod_advance ?? 'off',
            'cod_advance_amount' => $s->cod_advance_amount ?? 'delivery',
            'cod_advance_fixed' => $s->cod_advance_fixed === null ? null : (string) $s->cod_advance_fixed,
            'cod_advance_hold_hours' => (int) ($s->cod_advance_hold_hours ?? 24),
            // BD2b: abandoned-cart reminders and the shipped / delivered e-mails.
            'cart_reminders' => (bool) ($s->cart_reminders ?? false),
            'cart_reminder_after_hours' => (int) ($s->cart_reminder_after_hours ?? 3),
            'email_shipped' => (bool) ($s->email_shipped ?? true),
            'email_delivered' => (bool) ($s->email_delivered ?? true),
            'updated_at' => $s->updated_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function domain(StorefrontDomain $d): array
    {
        return [
            'id' => $d->id,
            'host' => $d->host,
            'is_primary' => $d->is_primary,
            // P2a: the page this address opens on (null = the home page).
            'entry_path' => $d->entry_path,
            'created_at' => $d->created_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public static function theme(ThemeSettings $t, bool $withCss): array
    {
        return [
            'settings' => $t->settings,
            'custom_css' => $withCss ? $t->custom_css : null,
            'has_custom_css' => $t->custom_css !== null,
            'updated_at' => $t->updated_at?->toIso8601String(),
        ];
    }

    /**
     * B3: the theme draft — `settings` (the draft, complete), `draft_revision` (0 before the
     * first draft), `has_unpublished_changes` (the draft differs from the live theme),
     * `published` (the live version or null), `draft_updated_at`, `preview_url` (the store
     * home with `?preview=draft`, null without a domain) and the custom CSS as on `GET
     * /storefront/theme` (not drafted: it stays immediate).
     *
     * @param  array{document: ?BuilderDocument, settings: array<string, mixed>, has_unpublished_changes: bool}  $state
     * @param  array<string, mixed>|null  $fonts
     * @return array<string, mixed>
     */
    public static function themeDraft(array $state, ThemeSettings $live, bool $withCss, ?string $storeUrl, ?array $fonts = null): array
    {
        $document = $state['document'];
        $published = $document?->publishedVersion;

        return [
            'settings' => $state['settings'],
            // B10: the draft's fonts as the storefront loads them (CustomFonts::themeFonts).
            'fonts' => $fonts,
            'draft_revision' => $document->draft_revision ?? 0,
            'has_unpublished_changes' => $state['has_unpublished_changes'],
            'draft_updated_at' => $document?->draft_updated_at?->toIso8601String(),
            'published' => $published === null ? null : [
                'version_id' => $published->id,
                'number' => $published->number,
                'published_at' => $published->published_at?->toIso8601String(),
            ],
            'preview_url' => $storeUrl === null ? null : $storeUrl.'/?preview=draft',
            'custom_css' => $withCss ? $live->custom_css : null,
            'has_custom_css' => $live->custom_css !== null,
        ];
    }

    /**
     * T1: the presets with the complete theme each produces on a blank theme.
     *
     * @return list<array{key: string, name: string, description: string, theme: array<string, mixed>}>
     */
    public static function themePresets(): array
    {
        return array_map(fn (string $key) => [
            'key' => $key,
            'name' => ThemePresets::name($key),
            'description' => ThemePresets::description($key),
            'theme' => ThemePresets::theme($key),
        ], ThemePresets::KEYS);
    }

    /**
     * @return array<string, mixed>
     */
    public static function menu(Menu $m, bool $withItems): array
    {
        $data = [
            'id' => $m->id,
            'name' => $m->name,
            'location' => $m->location->value,
            'location_label' => $m->location->label(),
            'is_active' => $m->is_active,
            'updated_at' => $m->updated_at?->toIso8601String(),
        ];

        if ($withItems) {
            $data['items'] = self::items($m->items, null);
        }

        return $data;
    }

    /**
     * @param  Collection<int, MenuItem>  $items
     * @return list<array<string, mixed>>
     */
    private static function items(Collection $items, ?string $parentId): array
    {
        return $items->where('parent_id', $parentId)->sortBy('sort_order')->map(fn (MenuItem $i) => [
            'id' => $i->id,
            'type' => $i->type->value,
            'label' => $i->label,
            'url' => $i->url,
            'target_id' => $i->target_id,
            'open_in_new_tab' => $i->open_in_new_tab,
            'is_visible' => $i->is_visible,
            'is_mega' => $i->is_mega,
            'mega_columns' => $i->mega_columns,
            'image_media_id' => $i->image_media_id,
            // E12b: {bn: {label}}.
            'translations' => TranslationInput::present($i->translations),
            'children' => self::items($items, $i->id),
        ])->values()->all();
    }
}
