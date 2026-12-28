<?php

namespace App\Modules\Storefront\Domain\Builder;

/**
 * U7: the admin styles of an organization — a few choices the whole admin is dressed in. A colour,
 * the corners and the font left out (null) keep the look the admin was built with, so an update of
 * that look reaches everybody who did not choose otherwise. The admin turns them into CSS
 * (frontend/src/features/admin-styles/compile.ts); nothing here is CSS or free text.
 *
 * Status colours (red, green, amber, blue) are not in the list: they carry a meaning.
 */
final class AppStyleSchema
{
    public const MODES = ['light', 'dark'];

    public const COLORS = ['primary', 'topbar', 'menu', 'canvas', 'surface', 'heading', 'text', 'border'];

    /** Pixels; null = 4, as built. */
    public const RADII = [0, 2, 6, 8, 12, 16];

    /** Null = Plus Jakarta Sans, as built. */
    public const FONTS = ['poppins', 'jost', 'hind-siliguri', 'noto-sans-bengali', 'anek-bangla', 'system'];

    /** Looks by group; the first choice of each is the look as built. */
    public const LOOKS = [
        'button' => ['look' => ['solid', 'soft', 'outline'], 'shape' => ['corners', 'square', 'pill']],
        'field' => ['look' => ['outline', 'filled', 'line']],
        'card' => ['look' => ['shadow', 'border', 'flat'], 'title' => ['caps', 'plain']],
        'table' => ['rows' => ['lines', 'striped', 'grid'], 'density' => ['standard', 'compact', 'roomy'], 'head' => ['tinted', 'plain']],
    ];

    /** What the admin is built with, as far as problems() needs it (frontend/src/index.css). */
    private const BUILT = [
        'light' => ['canvas' => '#f3f3f3', 'surface' => '#ffffff'],
        'dark' => ['canvas' => '#22282e', 'surface' => '#282f36'],
    ];

    /** Words need this contrast on what they stand on (WCAG AA). */
    private const READABLE = 4.5;

    /** The light look stays light and the dark one dark: badges and status words are made for that. */
    private const LIGHTEST_DARK = 0.06;

    private const DARKEST_LIGHT = 0.75;

    /**
     * @return array<string, mixed>
     */
    public static function defaults(): array
    {
        return self::normalize([]);
    }

    /**
     * The whole document in a fixed order; anything unknown becomes the look as built.
     *
     * @param  array<string, mixed>  $settings
     * @return array<string, mixed>
     */
    public static function normalize(array $settings): array
    {
        $result = [];
        foreach (self::MODES as $mode) {
            foreach (self::COLORS as $color) {
                $value = $settings[$mode][$color] ?? null;
                $result[$mode][$color] = is_string($value) && preg_match('/^#[0-9a-f]{6}$/i', $value) === 1 ? strtolower($value) : null;
            }
        }
        $result['radius'] = in_array($settings['radius'] ?? null, self::RADII, true) ? $settings['radius'] : null;
        $result['font'] = in_array($settings['font'] ?? null, self::FONTS, true) ? $settings['font'] : null;
        foreach (self::LOOKS as $group => $looks) {
            foreach ($looks as $key => $options) {
                $value = $settings[$group][$key] ?? null;
                $result[$group][$key] = in_array($value, $options, true) ? $value : $options[0];
            }
        }

        return $result;
    }

    /**
     * Laravel rules of the whole document. Every key must be there: a client that does not know one
     * would otherwise set it back to the look as built without a word.
     *
     * @return array<string, list<string>>
     */
    public static function rules(string $prefix = ''): array
    {
        $rules = [];
        foreach (self::MODES as $mode) {
            $rules["{$prefix}{$mode}"] = ['required', 'array:'.implode(',', self::COLORS)];
            foreach (self::COLORS as $color) {
                $rules["{$prefix}{$mode}.{$color}"] = ['present', 'nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/D'];
            }
        }
        $rules["{$prefix}radius"] = ['present', 'nullable', 'integer:strict', 'in:'.implode(',', self::RADII)];
        $rules["{$prefix}font"] = ['present', 'nullable', 'string', 'in:'.implode(',', self::FONTS)];
        foreach (self::LOOKS as $group => $looks) {
            $rules["{$prefix}{$group}"] = ['required', 'array:'.implode(',', array_keys($looks))];
            foreach ($looks as $key => $options) {
                $rules["{$prefix}{$group}.{$key}"] = ['required', 'string', 'in:'.implode(',', $options)];
            }
        }

        return $rules;
    }

    /**
     * Colours nobody could work with: words that cannot be read on what they stand on, and a light
     * look that is not light (or a dark one that is not dark). Such styles do not go live. The same
     * check as in the admin (compile.ts, colorProblems), which leaves these colours out as well.
     *
     * @param  array<string, mixed>  $settings  normalized
     * @return array<string, 'unreadable'|'too_dark'|'too_light'> by path (`light.text`)
     */
    public static function problems(array $settings): array
    {
        $problems = [];
        foreach (self::MODES as $mode) {
            $under = self::BUILT[$mode];
            foreach (['canvas', 'surface'] as $ground) {
                $color = $settings[$mode][$ground];
                if ($color === null) {
                    continue;
                }
                $luminance = self::luminance($color);
                if ($mode === 'light' && $luminance < self::DARKEST_LIGHT) {
                    $problems["{$mode}.{$ground}"] = 'too_dark';
                } elseif ($mode === 'dark' && $luminance > self::LIGHTEST_DARK) {
                    $problems["{$mode}.{$ground}"] = 'too_light';
                } else {
                    $under[$ground] = $color;
                }
            }
            foreach (['heading', 'text'] as $words) {
                $color = $settings[$mode][$words];
                if ($color !== null && min(self::contrast($color, $under['canvas']), self::contrast($color, $under['surface'])) < self::READABLE) {
                    $problems["{$mode}.{$words}"] = 'unreadable';
                }
            }
        }

        return $problems;
    }

    /** WCAG contrast (1–21) of two `#rrggbb` colours. */
    private static function contrast(string $a, string $b): float
    {
        [$a, $b] = [self::luminance($a), self::luminance($b)];

        return (max($a, $b) + 0.05) / (min($a, $b) + 0.05);
    }

    private static function luminance(string $color): float
    {
        [$r, $g, $b] = array_map(function (string $pair): float {
            $c = hexdec($pair) / 255;

            return $c <= 0.03928 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
        }, str_split(substr($color, 1), 2));

        return 0.2126 * $r + 0.7152 * $g + 0.0722 * $b;
    }
}
