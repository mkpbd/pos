<?php

namespace App\Modules\Storefront\Application\Queries;

use App\Modules\Storefront\Application\Forms\SubmitBuilderForm;
use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;
use App\Modules\Storefront\Domain\Forms\FormAnswers;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;

/**
 * CB3: the inputs of its own a store put on its checkout design (`checkout_field` elements) and
 * the shopper's answers to them, checked against the design as published — a draft never counts.
 *
 * The order request says which design the shopper filled in: `checkout_design: {version, fields:
 * {<element id>: value}}` (values as FormAnswers takes them, a time as HH:MM). Required inputs are
 * enforced, and values shoppers don't type (hidden, read-only) taken from the design, only for the
 * version online now: whoever got the standard page, or a design changed since, could not have
 * filled them in and must still be able to order. Whatever they did answer is checked and kept;
 * answers to inputs the design does not have are ignored.
 */
class CheckoutDesignFields
{
    /**
     * What the order keeps (`[{key, label, type, value}]` in the design's order, unanswered ones
     * left out — the shape of CheckoutCustomFields::answers) and the errors by request path.
     *
     * @return array{0: list<array{key: string, label: string, type: string, value: string}>, 1: array<string, string>}
     */
    public function answers(mixed $design): array
    {
        if (! is_array($design)) {
            return [[], []];
        }
        // The tenant scope keeps it to the store's own organization.
        $version = BuilderDocument::query()->builder()->with('publishedVersion')
            ->where('key', BuilderDocument::TEMPLATE_PREFIX.'checkout')->first()?->publishedVersion;

        return $version === null ? [[], []] : self::check($version->content, ($design['version'] ?? null) === $version->number, $design['fields'] ?? null);
    }

    /**
     * @param  array<string, mixed>  $content  the published version's content
     * @param  bool  $current  the shopper filled in this very version
     * @return array{0: list<array{key: string, label: string, type: string, value: string}>, 1: array<string, string>}
     */
    public static function check(array $content, bool $current, mixed $input): array
    {
        $input = is_array($input) ? $input : [];
        $answers = [];
        $errors = [];
        foreach (BuilderDocumentSchema::checkoutParts($content)['checkout_field'] ?? [] as ['id' => $id]) {
            $props = SubmitBuilderForm::liveElement($content, $id, 'checkout_field')['props'] ?? null;
            // CB4: a label asks nothing.
            if (! is_array($props) || $props['kind'] === 'label') {
                continue;
            }
            $given = $props['kind'] === 'hidden' || $props['read_only'];
            if ($given && ! $current) {
                continue;
            }
            $value = $given ? $props['default_value'] : ($input[$id] ?? null);
            if (is_string($value)) {
                $value = strip_tags($value);
            }
            $field = [...$props, 'id' => $id, 'kind' => $props['kind'] === 'hidden' ? 'text' : $props['kind'], 'required' => $props['required'] && $current, 'reply_to' => false];
            $result = FormAnswers::check(['fields' => [$field], 'consent' => null], [$id => $value], null);
            if ($result['errors'] !== []) {
                $errors['checkout_design.fields.'.$id] = reset($result['errors']);

                continue;
            }
            $answer = $result['values'][$id];
            if ($answer !== null && $answer !== false && $answer !== []) {
                $answers[] = ['key' => $id, 'label' => $props['label'], 'type' => $props['kind'], 'value' => FormAnswers::text($answer)];
            }
        }

        return [$answers, $errors];
    }
}
