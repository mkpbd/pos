<?php

namespace App\Modules\Storefront\Domain\Builder;

/**
 * U1: the application (admin) pages that can be designed with the page builder, and their parts.
 *
 * `app-pages.json` is written from the page definitions of the admin app
 * (`frontend/src/features/app-designs/registry.ts`; a test on each side fails when it is out of
 * date), so a design is checked here against the list the page itself uses. A page:
 * `{title, route, permissions, layout?, parts: {<part>: {label, class, required, whole?, gap, was,
 * fields: [{id, required, words, width, help?, span?, was}]}}}` in display order. `permissions`: what
 * its route asks for — every group must hold, any permission of a group will do; none: everyone who
 * is signed in. `was`: earlier ids, so a saved design keeps working after a part or a field got
 * another name in the code. `layout` (U5): `{width, parts: [<part> | [{width, parts}]]}`, how a new
 * design starts: the page's greatest width, and which parts stand side by side.
 *
 * Every page has the part `page` (`whole`): the page itself (U2). A page that has more parts (U4)
 * starts with those; a design holds either the page as a whole or its parts, never both.
 */
final class AppPages
{
    /** The document key prefix (`app:customers.list`), also the schema context. */
    public const PREFIX = 'app:';

    /** @var array<string, array<string, mixed>>|null */
    private static ?array $pages = null;

    public static function path(): string
    {
        return __DIR__.'/app-pages.json';
    }

    /**
     * @return array<string, array<string, mixed>> page id => page
     */
    public static function all(): array
    {
        return self::$pages ??= (array) json_decode((string) file_get_contents(self::path()), true, 32, JSON_THROW_ON_ERROR);
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function find(?string $page): ?array
    {
        return $page === null ? null : (self::all()[$page] ?? null);
    }

    /** The page id of a document key (`app:customers.list` → `customers.list`), or null. */
    public static function idOf(string $key): ?string
    {
        $page = str_starts_with($key, self::PREFIX) ? substr($key, strlen(self::PREFIX)) : null;

        return self::find($page) === null ? null : $page;
    }

    /**
     * A page's part by the reference a design stores (`customers.list:table`, or an earlier id).
     *
     * @return array{id: string, part: array<string, mixed>}|null
     */
    public static function part(string $page, mixed $reference): ?array
    {
        $parts = self::find($page)['parts'] ?? [];
        if (! is_string($reference) || ! str_starts_with($reference, $page.':')) {
            return null;
        }
        $id = substr($reference, strlen($page) + 1);
        if (isset($parts[$id])) {
            return ['id' => $id, 'part' => $parts[$id]];
        }
        foreach ($parts as $current => $part) {
            if (in_array($id, $part['was'] ?? [], true)) {
                return ['id' => (string) $current, 'part' => $part];
            }
        }

        return null;
    }

    /** The reference of the part that is the page as a whole (`customers.list:page`), or null. */
    public static function wholePart(string $page): ?string
    {
        foreach (self::find($page)['parts'] ?? [] as $id => $part) {
            if ($part['whole'] ?? false) {
                return "{$page}:{$id}";
            }
        }

        return null;
    }

    /**
     * The references of the parts a design cannot go live without: the page as a whole when the
     * design holds it (or the page has no other), else each part the page needs.
     *
     * @param  list<string>  $placed  the references of the parts the design holds
     * @return array<string, string> reference => label
     */
    public static function requiredParts(string $page, array $placed = []): array
    {
        $whole = self::wholePart($page);
        $labels = [];
        $required = [];
        foreach (self::find($page)['parts'] ?? [] as $id => $part) {
            $labels["{$page}:{$id}"] = $part['label'];
            if ($part['required'] && "{$page}:{$id}" !== $whole) {
                $required["{$page}:{$id}"] = $part['label'];
            }
        }

        return $whole !== null && ($required === [] || in_array($whole, $placed, true)) ? [$whole => $labels[$whole]] : $required;
    }

    /**
     * What a part shows as a new design has it.
     *
     * @param  array<string, mixed>  $part
     * @return list<array{id: string, label: string, hidden: bool, width: ?int}>
     */
    public static function fields(array $part): array
    {
        return array_map(fn (array $field) => ['id' => $field['id'], 'label' => '', 'hidden' => false, 'width' => null], $part['fields'] ?? []);
    }

    /**
     * The design a page starts from: every part once in its usual place, spaced as the page is
     * (the page as a whole only where it has no other part). U5: as wide as the page, with its
     * columns. The editor takes a page apart the same way (frontend app-parts-edit.ts, `openPage`).
     *
     * @return array<string, mixed>
     */
    public static function starter(string $page): array
    {
        $definition = self::find($page) ?? [];
        $parts = $definition['parts'] ?? [];
        $single = array_filter($parts, fn (array $part) => ! ($part['whole'] ?? false));
        $below = fn (int $gap): array => $gap > 0 ? ['base' => ['spacing' => ['margin' => ['bottom' => $gap.'px']]]] : [];
        // A part can be narrower than its page (U6).
        $within = fn (?string $width): array => $width === null ? [] : ['base' => ['size' => ['max_width' => $width]]];
        $element = fn (string $id, int $gap): array => [
            'id' => 'p-'.str_replace('_', '-', $id),
            'type' => 'app_part',
            'props' => ['part' => "{$page}:{$id}", 'fields' => self::fields($parts[$id])],
            'style' => array_merge_recursive($within($parts[$id]['width'] ?? null), $below($gap)),
        ];

        $elements = [];
        foreach ($definition['layout']['parts'] ?? array_keys($single === [] ? $parts : $single) as $i => $entry) {
            if (is_string($entry)) {
                $elements[] = $element($entry, $parts[$entry]['gap'] ?? 0);

                continue;
            }
            // Side by side: nothing stands below the last part of a column.
            $columns = [];
            foreach ($entry as $n => $column) {
                $last = array_key_last($column['parts']);
                $columns[] = [
                    'id' => "c-{$i}-{$n}",
                    'width' => $column['width'],
                    'elements' => array_map(fn (int $at, string $id) => $element($id, $at === $last ? 0 : ($parts[$id]['gap'] ?? 0)), array_keys($column['parts']), $column['parts']),
                ];
            }
            $elements[] = ['id' => "r-{$i}", 'type' => 'inner_row', 'props' => [], 'style' => $below(8), 'columns' => $columns];
        }
        $width = $definition['layout']['width'] ?? null;

        return [
            'schema_version' => BuilderDocumentSchema::SCHEMA_VERSION,
            'sections' => [[
                'id' => 's_page',
                'type' => 'section',
                'props' => ['layout' => 'full-bleed', 'anchor' => null],
                'columns' => [[
                    'id' => 'c_page',
                    'width' => ['base' => 100],
                    'style' => $width === null ? [] : ['base' => ['size' => ['max_width' => $width], 'spacing' => ['margin' => ['left' => 'auto', 'right' => 'auto']]]],
                    'elements' => $elements,
                ]],
            ]],
        ];
    }
}
