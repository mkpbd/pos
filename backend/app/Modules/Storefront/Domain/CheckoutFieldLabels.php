<?php

namespace App\Modules\Storefront\Domain;

/**
 * CF2: the store's own names for the standard checkout fields, `{<field>: {en?, bn?}}`. A name
 * left empty keeps the standard one, in that language.
 */
final class CheckoutFieldLabels
{
    /** The standard fields whose names can be changed. */
    public const FIELDS = ['name', 'phone', 'email', 'recipient_name', 'recipient_phone', 'division', 'district', 'area', 'postcode', 'address_line', 'notes'];

    public const LOCALES = ['en', 'bn'];

    public const MAX = 60;

    /**
     * Trimmed names without tags; unknown fields and empty names are left out.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, array<string, string>>
     */
    public static function normalize(array $input): array
    {
        $labels = [];
        foreach (self::FIELDS as $field) {
            foreach (self::LOCALES as $locale) {
                $value = $input[$field][$locale] ?? null;
                $value = is_string($value) ? trim(strip_tags($value)) : '';
                if ($value !== '') {
                    $labels[$field][$locale] = mb_substr($value, 0, self::MAX);
                }
            }
        }

        return $labels;
    }

    /**
     * The stored names in field order (jsonb keeps its own order); `{}` when none.
     *
     * @param  ?array<string, mixed>  $stored
     * @return array<string, array<string, string>>
     */
    public static function present(?array $stored): array
    {
        return self::normalize($stored ?? []);
    }
}
