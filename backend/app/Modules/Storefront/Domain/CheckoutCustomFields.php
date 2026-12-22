<?php

namespace App\Modules\Storefront\Domain;

/**
 * CF1: the store's own checkout fields (Online store → Settings → Checkout) and the shopper's
 * answers to them.
 *
 * A field is `{key, label, label_bn, type, required, options}`: `type` text | textarea | number |
 * date | select (`options`: the choices of a select, else []). `key` is stable across edits so
 * an answer stays tied to its field; it is made for a new field.
 */
final class CheckoutCustomFields
{
    public const MAX_FIELDS = 10;

    public const TYPES = ['text', 'textarea', 'number', 'date', 'select'];

    public const LABEL_MAX = 80;

    public const MAX_OPTIONS = 20;

    public const KEY_PATTERN = '/^[a-z][a-z0-9_]{0,39}$/';

    /** The longest answer of each type. */
    private const VALUE_MAX = ['text' => 255, 'textarea' => 1000, 'number' => 20, 'date' => 10, 'select' => 80];

    /**
     * Clean field definitions as validated by the settings request: trimmed labels without tags,
     * a key for new fields, options only for a select (de-duplicated). Returns the definitions
     * and the errors by input path (`checkout_custom_fields.0.options`), empty when valid.
     *
     * @param  list<array<string, mixed>>  $input
     * @return array{0: list<array{key: string, label: string, label_bn: ?string, type: string, required: bool, options: list<string>}>, 1: array<string, string>}
     */
    public static function normalize(array $input): array
    {
        $fields = [];
        $errors = [];
        $keys = [];
        foreach (array_values($input) as $i => $raw) {
            $path = 'checkout_custom_fields.'.$i;
            $label = self::text($raw['label'] ?? null);
            $type = in_array($raw['type'] ?? null, self::TYPES, true) ? $raw['type'] : 'text';
            $key = is_string($raw['key'] ?? null) && preg_match(self::KEY_PATTERN, $raw['key']) === 1 ? $raw['key'] : null;
            if ($key === null || isset($keys[$key])) {
                do {
                    $key = 'cf_'.bin2hex(random_bytes(4));
                } while (isset($keys[$key]));
            }
            $keys[$key] = true;
            if ($label === null) {
                $errors[$path.'.label'] = 'Enter the field name.';
            }
            $options = [];
            if ($type === 'select') {
                foreach ((array) ($raw['options'] ?? []) as $option) {
                    $option = self::text($option);
                    if ($option !== null && ! in_array($option, $options, true)) {
                        $options[] = mb_substr($option, 0, self::LABEL_MAX);
                    }
                }
                if ($options === []) {
                    $errors[$path.'.options'] = 'Add at least one choice to a drop-down field.';
                }
            }
            $fields[] = [
                'key' => $key,
                'label' => mb_substr((string) $label, 0, self::LABEL_MAX),
                'label_bn' => ($bn = self::text($raw['label_bn'] ?? null)) === null ? null : mb_substr($bn, 0, self::LABEL_MAX),
                'type' => $type,
                'required' => (bool) ($raw['required'] ?? false),
                'options' => $options,
            ];
        }

        return [$fields, $errors];
    }

    /**
     * The shopper's answers checked against the fields: what the order keeps
     * (`[{key, label, type, value}]`, unanswered optional fields left out) and the errors by
     * request path (`custom_fields.<key>`). Answers to fields the store does not have are ignored.
     *
     * @param  list<array<string, mixed>>  $fields  the store's fields (normalized)
     * @param  mixed  $input  the request's `custom_fields` ({key: value})
     * @return array{0: list<array{key: string, label: string, type: string, value: string}>, 1: array<string, string>}
     */
    public static function answers(array $fields, mixed $input): array
    {
        $input = is_array($input) ? $input : [];
        $answers = [];
        $errors = [];
        foreach ($fields as $field) {
            $key = (string) $field['key'];
            $type = (string) $field['type'];
            $raw = $input[$key] ?? null;
            $value = is_string($raw) || is_int($raw) || is_float($raw) ? trim(strip_tags((string) $raw)) : '';
            $path = 'custom_fields.'.$key;
            if ($value === '') {
                if ($field['required'] ?? false) {
                    $errors[$path] = $type === 'select' ? 'Choose one.' : 'This field is required.';
                }

                continue;
            }
            $error = match (true) {
                mb_strlen($value) > self::VALUE_MAX[$type] => 'Use at most '.self::VALUE_MAX[$type].' characters.',
                $type === 'number' && preg_match('/^-?\d{1,15}(\.\d{1,4})?$/', $value) !== 1 => 'Enter a number.',
                $type === 'date' && ! self::isDate($value) => 'Enter a date.',
                $type === 'select' && ! in_array($value, (array) $field['options'], true) => 'Choose one of the options.',
                default => null,
            };
            if ($error !== null) {
                $errors[$path] = $error;

                continue;
            }
            $answers[] = ['key' => $key, 'label' => (string) $field['label'], 'type' => $type, 'value' => $value];
        }

        return [$answers, $errors];
    }

    /**
     * The stored fields in their documented shape and key order (jsonb keeps its own order).
     *
     * @param  ?array<int, array<string, mixed>>  $stored
     * @return list<array{key: string, label: string, label_bn: ?string, type: string, required: bool, options: list<string>}>
     */
    public static function present(?array $stored): array
    {
        return array_values(array_map(fn (array $f) => [
            'key' => (string) ($f['key'] ?? ''),
            'label' => (string) ($f['label'] ?? ''),
            'label_bn' => isset($f['label_bn']) ? (string) $f['label_bn'] : null,
            'type' => (string) ($f['type'] ?? 'text'),
            'required' => (bool) ($f['required'] ?? false),
            'options' => array_values(array_map('strval', (array) ($f['options'] ?? []))),
        ], $stored ?? []));
    }

    private static function text(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $value = trim(strip_tags($value));

        return $value === '' ? null : $value;
    }

    private static function isDate(string $value): bool
    {
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $m) !== 1) {
            return false;
        }

        return checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
    }
}
