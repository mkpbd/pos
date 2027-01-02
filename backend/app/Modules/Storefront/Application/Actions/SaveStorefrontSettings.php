<?php

namespace App\Modules\Storefront\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Support\TranslationInput;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Sms\Application\Contracts\SmsSender;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use App\Modules\Storefront\Domain\CheckoutCustomFields;
use App\Modules\Storefront\Domain\CheckoutFieldLabels;
use App\Modules\Storefront\Domain\WhatsAppNumber;
use App\Modules\Storefront\Infrastructure\Models\StorefrontDomain;
use App\Modules\Storefront\Infrastructure\Models\StorefrontSettings;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class SaveStorefrontSettings
{
    private const AUDITED = ['is_enabled', 'site_name', 'meta_description', 'fulfilment_store_id', 'guest_checkout_enabled', 'return_window_days', 'allow_indexing', 'bangla_enabled', 'default_locale', 'bangla_digits',
        // P2b.
        'share_buttons', 'whatsapp_number', 'whatsapp_order_button', 'whatsapp_chat_button',
        // AI2b.
        'assistant_enabled', 'assistant_name', 'assistant_greeting', 'assistant_translations', 'assistant_daily_limit', 'assistant_handoff',
        // BD1a.
        'checkout_email', 'checkout_phone_verification',
        // TH1.
        'checkout_division', 'checkout_postcode', 'checkout_area',
        // CF1.
        'checkout_custom_fields',
        // CF2.
        'checkout_notes', 'checkout_field_labels',
        // BD1b.
        'cod_review', 'cod_review_min_success_rate', 'cod_review_new_numbers',
        // BD1c.
        'cod_advance', 'cod_advance_amount', 'cod_advance_fixed', 'cod_advance_hold_hours',
        // BD2b.
        'cart_reminders', 'cart_reminder_after_hours', 'email_shipped', 'email_delivered'];

    public function __construct(
        private readonly StorefrontConfig $config,
        private readonly BranchDirectory $branches,
        private readonly TenantContext $tenant,
        private readonly AuditTrail $audit,
        private readonly SmsSender $sms,
        private readonly ManageHomepageSections $sections,
    ) {}

    /**
     * AI2b: `assistant` {enabled?, name?, greeting?, daily_conversation_limit?, handoff?,
     * translations?: {bn: {greeting}}} — partial; a blank name or greeting clears it.
     *
     * BD1a: `checkout_email` (required | optional | hidden) and `checkout_phone_verification`
     * (off | cod | all) — switching the phone check on needs SMS codes to work for the
     * organization (SmsSender::otpReady), else SMS_NOT_READY.
     *
     * BD1b: `cod_review` (off | risky | all), `cod_review_min_success_rate` (0–100) and
     * `cod_review_new_numbers` — which cash-on-delivery orders wait for a confirmation call.
     *
     * BD1c: `cod_advance` (off | risky | all), `cod_advance_amount` (delivery | fixed),
     * `cod_advance_fixed` (> 0, required once the amount is `fixed`, else 422) and
     * `cod_advance_hold_hours` (1–168) — the advance delivery charge of cash-on-delivery orders.
     *
     * BD2b: `cart_reminders` and `cart_reminder_after_hours` (1–72) — the abandoned-cart reminders
     * of `cart:reminders`; `email_shipped` / `email_delivered` — the shopper's order e-mails.
     *
     * CF1: `checkout_custom_fields` — the store's own checkout fields, replaced as a whole
     * (CheckoutCustomFields::normalize; an empty list removes them).
     *
     * CF2: `checkout_notes` (optional | hidden) and `checkout_field_labels` — the store's names
     * for the standard fields, replaced as a whole (CheckoutFieldLabels::normalize; empty = standard).
     *
     * @param  array{checkout_custom_fields?: list<array<string, mixed>>, checkout_notes?: string, checkout_field_labels?: ?array<string, mixed>, cart_reminders?: bool, cart_reminder_after_hours?: int, email_shipped?: bool, email_delivered?: bool, cod_advance?: string, cod_advance_amount?: string, cod_advance_fixed?: ?string, cod_advance_hold_hours?: int, cod_review?: string, cod_review_min_success_rate?: int, cod_review_new_numbers?: bool, checkout_email?: string, checkout_phone_verification?: string, checkout_division?: string, checkout_postcode?: string, checkout_area?: string, is_enabled?: bool, site_name?: string, meta_description?: ?string, fulfilment_store_id?: ?string, guest_checkout_enabled?: bool, return_window_days?: int, allow_indexing?: bool, bangla_enabled?: bool, default_locale?: string, bangla_digits?: bool, share_buttons?: bool, whatsapp_number?: ?string, whatsapp_order_button?: bool, whatsapp_chat_button?: bool, assistant?: array<string, mixed>}  $attributes
     */
    public function __invoke(array $attributes): StorefrontSettings
    {
        $assistant = $attributes['assistant'] ?? null;
        unset($attributes['assistant']);

        // P2b: wa.me needs E.164 digits without "+"; an empty value clears the number.
        if (array_key_exists('whatsapp_number', $attributes)) {
            $raw = $attributes['whatsapp_number'];
            $attributes['whatsapp_number'] = $raw === null || trim((string) $raw) === '' ? null : WhatsAppNumber::normalize((string) $raw);
            if ($attributes['whatsapp_number'] === null && $raw !== null && trim((string) $raw) !== '') {
                throw ValidationException::withMessages(['whatsapp_number' => ['Enter a mobile number such as 01712345678 or an international number starting with +.']]);
            }
        }

        // CF1: clean definitions, a key for each new field.
        if (array_key_exists('checkout_custom_fields', $attributes)) {
            [$fields, $errors] = CheckoutCustomFields::normalize((array) $attributes['checkout_custom_fields']);
            if ($errors !== []) {
                throw ValidationException::withMessages(array_map(fn (string $message) => [$message], $errors));
            }
            $attributes['checkout_custom_fields'] = $fields === [] ? null : $fields;
        }

        // CF2: clean names; none left = the standard names.
        if (array_key_exists('checkout_field_labels', $attributes)) {
            $labels = CheckoutFieldLabels::normalize((array) $attributes['checkout_field_labels']);
            $attributes['checkout_field_labels'] = $labels === [] ? null : $labels;
        }

        $storeId = $attributes['fulfilment_store_id'] ?? null;
        if ($storeId !== null) {
            $store = $this->branches->store($storeId, $this->tenant->requireOrganization());
            if ($store === null || ! $store['is_active']) {
                throw new BusinessRuleViolation('STORE_NOT_FOUND', 'Choose an active store of your organization as the fulfilment store.');
            }
        }

        return DB::transaction(function () use ($attributes, $assistant) {
            $settings = $this->config->settings();
            $creating = ! $settings->exists;
            $before = $creating ? [] : $settings->only(self::AUDITED);

            // BD1a: the phone check can only be switched on while SMS codes can be sent.
            $verification = $attributes['checkout_phone_verification'] ?? null;
            if ($verification !== null && $verification !== 'off' && $verification !== $settings->checkout_phone_verification
                && ! $this->sms->otpReady($this->tenant->requireOrganization())) {
                throw new BusinessRuleViolation('SMS_NOT_READY', 'Set up SMS (with a gateway that can send codes) before checking phone numbers at checkout.');
            }

            $settings->fill($attributes);
            if (is_array($assistant)) {
                $this->fillAssistant($settings, $assistant);
            }
            // E12b: the default language must be one shoppers can use.
            if (! $settings->bangla_enabled && $settings->default_locale !== LocaleContext::BASE) {
                throw ValidationException::withMessages(['default_locale' => ['Switch Bangla on before making it the default language.']]);
            }
            // BD1c: a fixed advance needs its amount.
            if (($settings->cod_advance_amount ?? 'delivery') === 'fixed' && ($settings->cod_advance_fixed === null || Decimal::compare((string) $settings->cod_advance_fixed, '0') <= 0)) {
                throw ValidationException::withMessages(['cod_advance_fixed' => ['Enter the fixed advance amount (more than 0).']]);
            }
            if ($settings->is_enabled && ! StorefrontDomain::query()->exists()) {
                throw new BusinessRuleViolation('STOREFRONT_DOMAIN_REQUIRED', 'Add a domain before opening the storefront.');
            }
            $settings->save();
            if ($creating) {
                $this->sections->addStandardShopGroups();
            }

            [$old, $new] = Changes::between($before, $settings->only(self::AUDITED));
            if ($new !== []) {
                $this->audit->record('storefront.settings_updated', $settings, $old, $new);
            }

            return $settings;
        });
    }

    /**
     * @param  array<string, mixed>  $input  validated `assistant` object
     */
    private function fillAssistant(StorefrontSettings $settings, array $input): void
    {
        $text = fn (mixed $value) => is_string($value) && trim(strip_tags($value)) !== '' ? trim(strip_tags($value)) : null;
        $map = ['enabled' => 'assistant_enabled', 'daily_conversation_limit' => 'assistant_daily_limit', 'handoff' => 'assistant_handoff'];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $input)) {
                $settings->{$column} = $input[$key];
            }
        }
        if (array_key_exists('name', $input)) {
            $settings->assistant_name = $text($input['name']);
        }
        if (array_key_exists('greeting', $input)) {
            $settings->assistant_greeting = $text($input['greeting']);
        }
        if (array_key_exists('translations', $input)) {
            $translations = $input['translations'];
            if (is_array($translations)) {
                foreach ($translations as $locale => $fields) {
                    if (is_array($fields) && array_key_exists('greeting', $fields)) {
                        $translations[$locale]['greeting'] = $text($fields['greeting']);
                    }
                }
            }
            $settings->assistant_translations = TranslationInput::apply($settings->assistant_translations, $translations, ['greeting']);
        }
    }
}
