<?php

namespace App\Modules\Storefront\Domain\Builder;

/**
 * U1: props of a part of an application page (`app_part`): which part it is and what it shows. How
 * the part looks and what it is called only — its data, actions and rules stay the page's own.
 *
 * - `part`: `<page>:<part>` (AppPages), a part of the design's own page.
 * - `fields`: the part's columns, inputs or buttons in the design's order, each exactly once with
 *   its own words ('' = the standard ones), `hidden`, and a column's `width` in px (null = as wide
 *   as it needs). U5, for inputs and only when set: `help`, the text below it, and `span`, how much
 *   of its row it takes. An id the page does not have is dropped; one missing from the list is put
 *   back in its usual place, so a design never hides something the page got later. What the page
 *   cannot do without stays shown.
 */
final class AppElementProps extends ElementProps
{
    /** The longest own words of a field, and its longest help text (U5). */
    public const LABEL_MAX = 200;

    public const HELP_MAX = 300;

    /** U5: how much of its row an input takes (as the checkout's fields; on a phone all of it). */
    public const SPANS = ['full', 'half', 'third', 'two_thirds'];

    /** A column's width, px. */
    public const WIDTH = [40, 1200];

    private ?string $page = null;

    /** The page the design is of (null: no page, so no part fits). */
    public function on(?string $page): self
    {
        $this->page = $page;

        return $this;
    }

    /**
     * The element with today's ids for a part and fields that had another one before (`was`) —
     * in its props and in the translations of its fields.
     *
     * @param  array<string, mixed>  $node
     * @return array<string, mixed>
     */
    public static function current(array $node, ?string $page): array
    {
        $found = $page === null ? null : AppPages::part($page, $node['props']['part'] ?? null);
        if ($found === null) {
            return $node;
        }
        $node['props']['part'] = "{$page}:{$found['id']}";
        $was = [];
        foreach ($found['part']['fields'] ?? [] as $field) {
            foreach ($field['was'] ?? [] as $old) {
                $was[$old] = $field['id'];
            }
        }
        if ($was === []) {
            return $node;
        }
        foreach (is_array($node['props']['fields'] ?? null) ? $node['props']['fields'] : [] as $i => $field) {
            if (is_array($field) && is_string($field['id'] ?? null) && isset($was[$field['id']])) {
                $node['props']['fields'][$i]['id'] = $was[$field['id']];
            }
        }
        foreach (is_array($node['translations'] ?? null) ? $node['translations'] : [] as $locale => $texts) {
            foreach (is_array($texts) ? $texts : [] as $key => $text) {
                if (preg_match('/^fields\.([^.]+)\.(.+)$/', (string) $key, $m) === 1 && isset($was[$m[1]])) {
                    unset($node['translations'][$locale][$key]);
                    $node['translations'][$locale]["fields.{$was[$m[1]]}.{$m[2]}"] ??= $text;
                }
            }
        }

        return $node;
    }

    /**
     * @param  array<string, mixed>  $props
     * @return array<string, mixed>
     */
    public function normalize(string $type, array $props): array
    {
        $this->start($type, $props);
        $found = $this->page === null ? null : AppPages::part($this->page, $this->raw('part'));
        if ($found === null) {
            $this->fail('part', 'This part is not on this page (any more). Delete it.');

            return ['part' => '', 'fields' => []];
        }

        return ['part' => "{$this->page}:{$found['id']}", 'fields' => $this->fields($found['part'])];
    }

    /**
     * @param  array<string, mixed>  $part
     * @return list<array{id: string, label: string, hidden: bool, width: ?int, help?: string, span?: string}>
     */
    private function fields(array $part): array
    {
        $known = array_column($part['fields'] ?? [], null, 'id');
        $given = $this->list('fields', ElementRegistry::LIST_LIMITS['app_part.fields'], function (array $field, string $path) use ($known) {
            $definition = $known[$field['id'] ?? ''] ?? null;
            if ($definition === null) {
                return ['known' => false];
            }
            $hidden = $this->boolOf($field['hidden'] ?? false, "{$path}.hidden");
            if ($hidden && $definition['required']) {
                $this->fail("{$path}.hidden", "\"{$definition['label']}\" cannot be hidden: the page needs it.");
            }

            return [
                'known' => true,
                'label' => $definition['words'] ? $this->text($field['label'] ?? null, "{$path}.label", 0, self::LABEL_MAX) : '',
                'hidden' => $hidden,
                'width' => $definition['width'] ? $this->width($field['width'] ?? null, "{$path}.width") : null,
                'help' => ($definition['help'] ?? false) ? $this->text($field['help'] ?? null, "{$path}.help", 0, self::HELP_MAX) : '',
                'span' => ($definition['span'] ?? false) && ($field['span'] ?? null) !== null ? $this->enumOf($field['span'], "{$path}.span", self::SPANS, self::SPANS[0]) : null,
            ];
        });

        $fields = [];
        foreach ($given as $field) {
            if ($field['known']) {
                $fields[] = [
                    'id' => $field['id'], 'label' => $field['label'], 'hidden' => $field['hidden'], 'width' => $field['width'],
                    ...($field['help'] === '' ? [] : ['help' => $field['help']]),
                    ...($field['span'] === null ? [] : ['span' => $field['span']]),
                ];
            }
        }
        // One the design does not have yet goes after the one that stands before it on the page.
        $before = null;
        foreach (AppPages::fields($part) as $standard) {
            $ids = array_column($fields, 'id');
            if (! in_array($standard['id'], $ids, true)) {
                $at = $before === null ? 0 : (int) array_search($before, $ids, true) + 1;
                array_splice($fields, $at, 0, [$standard]);
            }
            $before = $standard['id'];
        }

        return $fields;
    }

    private function width(mixed $value, string $path): ?int
    {
        [$min, $max] = self::WIDTH;
        if ($value === null || (is_int($value) && $value >= $min && $value <= $max)) {
            return $value;
        }
        $this->fail($path, "Enter a whole number from {$min} to {$max}, or leave it empty.");

        return null;
    }
}
