<?php

namespace App\Modules\Storefront\Domain\Builder;

use App\Modules\Storefront\Domain\ThemeSchema;

/**
 * Structured style values of builder nodes (B1, plan §4): `style = {base?, laptop?, tablet?, mobile?}`,
 * each a sparse set of groups (background, color, typography, spacing, size, layout, border,
 * effects). Normalizing keeps only known keys with valid, bounded values and never fills
 * defaults: anything unknown or invalid is dropped silently, as are groups and breakpoints
 * left empty. The storefront compiles the result to CSS (and validates it again).
 */
final class StyleSchema
{
    /**
     * Widest first; each applies from its width down unless a narrower one says otherwise. U3:
     * `laptop` (up to 1279 px) is optional, so designs saved before it are unchanged.
     */
    public const BREAKPOINTS = ['base', 'laptop', 'tablet', 'mobile'];

    public const UNITS = ['px', 'rem', 'em', '%', 'vh', 'vw'];

    /** Largest absolute value per unit. */
    public const UNIT_BOUNDS = ['px' => 2000, 'rem' => 100, 'em' => 100, '%' => 100, 'vh' => 100, 'vw' => 100];

    public const FONTS = ['theme:heading', 'theme:body'];

    public const TEXT_ALIGNS = ['left', 'center', 'right', 'justify'];

    public const TEXT_TRANSFORMS = ['none', 'uppercase', 'lowercase', 'capitalize'];

    public const BACKGROUND_TYPES = ['none', 'color', 'gradient', 'image'];

    public const BACKGROUND_POSITIONS = ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];

    public const BACKGROUND_SIZES = ['cover', 'contain', 'auto'];

    public const GRADIENT_TYPES = ['linear', 'radial'];

    public const GRADIENT_SHAPES = ['circle', 'ellipse'];

    public const GRADIENT_STOPS = ['min' => 2, 'max' => 5];

    public const LAYOUT_ALIGNS = ['start', 'center', 'end', 'stretch'];

    public const LAYOUT_JUSTIFY = ['start', 'center', 'end', 'between', 'around'];

    /** A column's elements: one under another or side by side. */
    public const LAYOUT_DIRECTIONS = ['column', 'row'];

    public const BORDER_STYLES = ['none', 'solid', 'dashed', 'dotted'];

    public const HOVER_TRANSFORMS = ['none', 'lift', 'grow'];

    /** U3: what a button does while it is pressed. */
    public const PRESSED_TRANSFORMS = ['none', 'down', 'shrink'];

    /**
     * B6: entrance animations of the `motion` group (base only); B9 adds the flip, bounce, blur and
     * rotate kinds; B18 the clip-path wipes (mask-up, mask-left), drop-in, swing and scale-down.
     */
    public const MOTION_ENTRANCES = [
        'none', 'fade', 'slide-up', 'slide-down', 'slide-left', 'slide-right', 'zoom', 'flip-up', 'flip-left', 'bounce-in', 'blur-in', 'rotate-in',
        'mask-up', 'mask-left', 'drop-in', 'swing', 'scale-down',
    ];

    /** B18: the entrance's easing curve (absent = smooth). */
    public const MOTION_EASINGS = ['smooth', 'snappy', 'gentle', 'spring', 'bounce', 'linear'];

    /** B6: entrance duration and delay, milliseconds. */
    public const MOTION_DURATION = [200, 2000];

    public const MOTION_DELAY = [0, 2000];

    /** B9: play the entrance once, or every time the node scrolls back into view. */
    public const MOTION_REPEATS = ['once', 'every_time'];

    /** B9: children of a section / inner row enter one after another, this many ms apart. */
    public const MOTION_STAGGER = [0, 500];

    /** B9: attention loops (3 cycles unless `loop_forever`); B18 adds wiggle, heartbeat, breathe, shine and spin-slow. */
    public const MOTION_LOOPS = ['none', 'pulse', 'float', 'shake', 'glow', 'wiggle', 'heartbeat', 'breathe', 'shine', 'spin-slow'];

    /**
     * B9: the `hover` group's effects (desktop pointer and focus-visible); B18 adds tilt-3d,
     * zoom-image, glare, pop, lift-shadow and shine.
     */
    public const HOVER_EFFECTS = ['none', 'lift', 'grow', 'shrink', 'tilt', 'glow', 'underline', 'tilt-3d', 'zoom-image', 'glare', 'pop', 'lift-shadow', 'shine'];

    /** B9: hover transition, milliseconds. */
    public const HOVER_DURATION = [100, 600];

    /** B9: section background image parallax. */
    public const PARALLAX = ['none', 'slow', 'medium'];

    /**
     * B19: scroll-linked effects of the `scroll` group (base only, any node) — the node's look
     * follows its position in the viewport (`none` drops the group).
     */
    public const SCROLL_EFFECTS = [
        'none', 'fade', 'rise', 'sink', 'scale_up', 'scale_down', 'rotate', 'slide_left', 'slide_right', 'blur',
        'reveal_up', 'reveal_left', 'reveal_circle',
    ];

    /** B19: how far a scroll effect moves / turns / blurs (absent = medium). */
    public const SCROLL_INTENSITIES = ['subtle', 'medium', 'strong'];

    /** B19: the part of the node's trip through the viewport the effect plays in (absent = enter). */
    public const SCROLL_RANGES = ['enter', 'cover', 'exit', 'enter_exit'];

    /**
     * B20: a moving background behind a section's or inner row's content (`background_fx`, base
     * only; `none` drops the group): drifting shapes or a flowing gradient, drawn by the storefront
     * with CSS / SVG only.
     */
    public const BACKGROUND_FX_TYPES = ['none', 'gradient_flow', 'floating_shapes', 'bubbles', 'sparkles', 'snow', 'petals', 'lanterns', 'confetti_fall', 'stars'];

    /** B20: how many shapes move (absent = medium). */
    public const BACKGROUND_FX_DENSITIES = ['low', 'medium', 'high'];

    /** B20: absent = slow. */
    public const BACKGROUND_FX_SPEEDS = ['slow', 'normal'];

    /** B20: theme colour roles of the moving shapes (`secondary` is the highlight colour), 1–3 of them. */
    public const BACKGROUND_FX_COLOR_ROLES = ['primary', 'accent', 'secondary', 'surface'];

    public const BACKGROUND_FX_COLORS = [1, 3];

    /** B20: the colours a moving background uses when it names none. */
    public const BACKGROUND_FX_DEFAULT_COLORS = [
        'gradient_flow' => ['primary', 'accent', 'secondary'],
        'floating_shapes' => ['primary', 'accent'],
        'bubbles' => ['primary', 'surface'],
        'sparkles' => ['accent', 'secondary'],
        'snow' => ['surface'],
        'petals' => ['secondary', 'accent'],
        'lanterns' => ['primary', 'accent'],
        'confetti_fall' => ['primary', 'accent', 'secondary'],
        'stars' => ['accent'],
    ];

    /** B20: more moving backgrounds than this on one page is too much (page check BACKGROUND_FX_MANY). */
    public const BACKGROUND_FX_WARN = 2;

    public const MAX_SHADOWS = 3;

    public const MAX_TEXT_SHADOWS = 2;

    public const SIDES = ['top', 'right', 'bottom', 'left'];

    public const CORNERS = ['tl', 'tr', 'br', 'bl'];

    private const LENGTH = '/^(-?)(\d{1,4}(?:\.\d{1,2})?)(px|rem|em|%|vh|vw)$/';

    private const UUID = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/';

    /**
     * B6: `motion` is kept at `base` only; `background.video` only at `base` and only where
     * `$backgroundVideo` allows it (sections and inner rows).
     *
     * B9: `hover` (base only, any node); `motion.stagger_children` only where `$backgroundVideo`
     * (containers: sections and inner rows); `background.parallax` at `base` of sections only.
     *
     * B19: `scroll` (base only, any node) — a scroll-linked effect.
     *
     * B20: `background_fx` (base only, containers: sections and inner rows) — a moving background.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function normalize(mixed $style, bool $backgroundVideo = false, bool $parallax = false): array
    {
        if (! is_array($style)) {
            return [];
        }

        $result = [];
        foreach (self::BREAKPOINTS as $breakpoint) {
            $groups = self::groups($style[$breakpoint] ?? null, $breakpoint === 'base', $backgroundVideo && $breakpoint === 'base', $parallax && $breakpoint === 'base', $backgroundVideo);
            if ($groups !== []) {
                $result[$breakpoint] = $groups;
            }
        }

        return $result;
    }

    /**
     * Media ids a (normalized) style uses: background images at every breakpoint.
     *
     * @param  array<string, mixed>  $style
     * @return list<string>
     */
    public static function mediaIds(array $style): array
    {
        $ids = [];
        foreach ($style as $groups) {
            // B6: the poster of a background video too.
            foreach ([$groups['background']['image']['media_id'] ?? null, $groups['background']['video']['poster']['media_id'] ?? null] as $id) {
                if (is_string($id)) {
                    $ids[] = $id;
                }
            }
        }

        return $ids;
    }

    /**
     * @return array<string, mixed>
     */
    private static function groups(mixed $groups, bool $base, bool $video, bool $parallax = false, bool $container = false): array
    {
        if (! is_array($groups)) {
            return [];
        }

        return self::compact([
            'background' => self::background($groups['background'] ?? null, $video, $parallax),
            'color' => self::color($groups['color'] ?? null),
            'typography' => self::typography($groups['typography'] ?? null),
            'spacing' => self::spacing($groups['spacing'] ?? null),
            'size' => self::size($groups['size'] ?? null),
            'layout' => self::layout($groups['layout'] ?? null),
            'border' => self::border($groups['border'] ?? null),
            'effects' => self::effects($groups['effects'] ?? null),
            'motion' => $base ? self::motion($groups['motion'] ?? null, $container) : null,
            'hover' => $base ? self::hover($groups['hover'] ?? null) : null,
            // B19: scroll-linked effect (base only).
            'scroll' => $base ? self::scroll($groups['scroll'] ?? null) : null,
            // B20: moving background (base only, sections and inner rows).
            'background_fx' => $base && $container ? self::backgroundFx($groups['background_fx'] ?? null) : null,
        ]) ?? [];
    }

    /**
     * B6: `{entrance, duration?, delay?}` — an entrance animation played once when the node
     * scrolls into view (the storefront skips it under reduced motion).
     *
     * B9: `repeat?` (once | every_time), `stagger_children?` (0–500 ms, containers only),
     * `loop?` (none | pulse | float | shake | glow) and `loop_forever?` (bool).
     *
     * B18: `easing?` (MOTION_EASINGS), more entrances and loops — kept only when set.
     *
     * @return array<string, mixed>|null
     */
    private static function motion(mixed $value, bool $container = false): ?array
    {
        if (! is_array($value) || ($entrance = self::enum($value['entrance'] ?? null, self::MOTION_ENTRANCES)) === null) {
            return null;
        }
        $int = fn (mixed $v, array $range) => is_int($v) && $v >= $range[0] && $v <= $range[1] ? $v : null;

        return self::compact([
            'entrance' => $entrance,
            'duration' => $int($value['duration'] ?? null, self::MOTION_DURATION),
            'delay' => $int($value['delay'] ?? null, self::MOTION_DELAY),
            'easing' => self::enum($value['easing'] ?? null, self::MOTION_EASINGS),
            'repeat' => self::enum($value['repeat'] ?? null, self::MOTION_REPEATS),
            'stagger_children' => $container ? $int($value['stagger_children'] ?? null, self::MOTION_STAGGER) : null,
            'loop' => self::enum($value['loop'] ?? null, self::MOTION_LOOPS),
            'loop_forever' => is_bool($value['loop_forever'] ?? null) ? $value['loop_forever'] : null,
        ]);
    }

    /**
     * B9: `{effect, duration?}` — a hover effect for pointer devices (focus-visible gets the same).
     *
     * @return array<string, mixed>|null
     */
    private static function hover(mixed $value): ?array
    {
        if (! is_array($value) || ($effect = self::enum($value['effect'] ?? null, self::HOVER_EFFECTS)) === null) {
            return null;
        }
        $duration = $value['duration'] ?? null;

        return self::compact([
            'effect' => $effect,
            'duration' => is_int($duration) && $duration >= self::HOVER_DURATION[0] && $duration <= self::HOVER_DURATION[1] ? $duration : null,
        ]);
    }

    /**
     * B19: `{effect, intensity?, range?}` — a scroll-linked effect; dropped when the effect is
     * unset, `none` or unknown; invalid intensity / range dropped silently.
     *
     * @return array<string, string>|null
     */
    private static function scroll(mixed $value): ?array
    {
        if (! is_array($value) || ($effect = self::enum($value['effect'] ?? null, self::SCROLL_EFFECTS)) === null || $effect === 'none') {
            return null;
        }

        return self::compact([
            'effect' => $effect,
            'intensity' => self::enum($value['intensity'] ?? null, self::SCROLL_INTENSITIES),
            'range' => self::enum($value['range'] ?? null, self::SCROLL_RANGES),
        ]);
    }

    /**
     * B20: `{type, density?, speed?, colors?}` — a moving background; dropped when the type is
     * unset, `none` or unknown. Invalid density / speed dropped; `colors` keeps the valid roles
     * once each (at most 3; dropped when none is left).
     *
     * @return array<string, mixed>|null
     */
    private static function backgroundFx(mixed $value): ?array
    {
        if (! is_array($value) || ($type = self::enum($value['type'] ?? null, self::BACKGROUND_FX_TYPES)) === null || $type === 'none') {
            return null;
        }
        $colors = null;
        if (is_array($value['colors'] ?? null) && array_is_list($value['colors'])) {
            $roles = array_values(array_unique(array_filter($value['colors'], fn ($role) => self::enum($role, self::BACKGROUND_FX_COLOR_ROLES) !== null)));
            $colors = $roles === [] ? null : array_slice($roles, 0, self::BACKGROUND_FX_COLORS[1]);
        }

        return self::compact([
            'type' => $type,
            'density' => self::enum($value['density'] ?? null, self::BACKGROUND_FX_DENSITIES),
            'speed' => self::enum($value['speed'] ?? null, self::BACKGROUND_FX_SPEEDS),
            'colors' => $colors,
        ]);
    }

    /**
     * B6: a section background video `{url, provider, video_id, poster?: {media_id}}` — a YouTube
     * or Vimeo link (the video element's parser), stored with its provider and id.
     *
     * @return array<string, mixed>|null
     */
    private static function video(mixed $value): ?array
    {
        if (! is_array($value) || ($parsed = ElementRegistry::parseVideoUrl($value['url'] ?? null)) === null) {
            return null;
        }
        $poster = null;
        if (is_array($value['poster'] ?? null) && is_string($id = $value['poster']['media_id'] ?? null) && preg_match(self::UUID, strtolower($id)) === 1) {
            $poster = ['media_id' => strtolower($id)];
        }

        return self::compact(['url' => $value['url'], ...$parsed, 'poster' => $poster]);
    }

    /**
     * `#rrggbb` / `#rrggbbaa` (lower-cased) or `theme:<colour role>`.
     */
    public static function color(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        if (preg_match('/^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/', $value) === 1) {
            return strtolower($value);
        }
        if (str_starts_with($value, 'theme:') && in_array(substr($value, 6), ThemeSchema::COLORS, true)) {
            return $value;
        }

        return null;
    }

    /**
     * A length string within its unit's bounds, or null.
     *
     * @param  list<string>  $units
     */
    public static function length(mixed $value, bool $negative = false, bool $auto = false, array $units = self::UNITS, ?float $maxPx = null): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        if ($value === 'auto') {
            return $auto ? $value : null;
        }
        if (preg_match(self::LENGTH, $value, $m) !== 1 || ! in_array($m[3], $units, true)) {
            return null;
        }
        if ($m[1] === '-' && ! $negative) {
            return null;
        }
        $bound = $m[3] === 'px' && $maxPx !== null ? $maxPx : self::UNIT_BOUNDS[$m[3]];

        return (float) $m[2] <= $bound ? $value : null;
    }

    private static function number(mixed $value, float $min, float $max): int|float|null
    {
        if (! is_int($value) && ! is_float($value)) {
            return null;
        }

        return $value >= $min && $value <= $max ? $value : null;
    }

    private static function enum(mixed $value, array $allowed): ?string
    {
        return is_string($value) && in_array($value, $allowed, true) ? $value : null;
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function background(mixed $value, bool $video = false, bool $parallax = false): ?array
    {
        if (! is_array($value) || ($type = self::enum($value['type'] ?? null, self::BACKGROUND_TYPES)) === null) {
            return null;
        }

        $image = null;
        if (is_array($value['image'] ?? null) && is_string($id = $value['image']['media_id'] ?? null) && preg_match(self::UUID, strtolower($id)) === 1) {
            $image = self::compact([
                'media_id' => strtolower($id),
                'position' => self::enum($value['image']['position'] ?? null, self::BACKGROUND_POSITIONS),
                'size' => self::enum($value['image']['size'] ?? null, self::BACKGROUND_SIZES),
                'repeat' => is_bool($value['image']['repeat'] ?? null) ? $value['image']['repeat'] : null,
            ]);
        }

        return self::compact([
            'type' => $type,
            'color' => self::color($value['color'] ?? null),
            'gradient' => self::gradient($value['gradient'] ?? null),
            'image' => $image,
            'overlay' => self::color($value['overlay'] ?? null) ?? self::gradient($value['overlay'] ?? null),
            'video' => $video ? self::video($value['video'] ?? null) : null,
            // B9: sections only, base only.
            'parallax' => $parallax ? self::enum($value['parallax'] ?? null, self::PARALLAX) : null,
        ]);
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function gradient(mixed $value): ?array
    {
        if (! is_array($value) || ($type = self::enum($value['type'] ?? null, self::GRADIENT_TYPES)) === null || ! is_array($value['stops'] ?? null) || ! array_is_list($value['stops'])) {
            return null;
        }

        $stops = [];
        foreach ($value['stops'] as $stop) {
            $color = is_array($stop) ? self::color($stop['color'] ?? null) : null;
            $position = is_array($stop) ? self::number($stop['position'] ?? null, 0, 100) : null;
            if ($color === null || $position === null) {
                return null;
            }
            $stops[] = ['color' => $color, 'position' => $position];
        }
        if (count($stops) < self::GRADIENT_STOPS['min'] || count($stops) > self::GRADIENT_STOPS['max']) {
            return null;
        }

        return self::compact([
            'type' => $type,
            'angle' => $type === 'linear' ? self::number($value['angle'] ?? null, 0, 360) : null,
            'shape' => $type === 'radial' ? self::enum($value['shape'] ?? null, self::GRADIENT_SHAPES) : null,
            'stops' => $stops,
        ]);
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function typography(mixed $value): ?array
    {
        if (! is_array($value)) {
            return null;
        }
        $weight = $value['weight'] ?? null;

        return self::compact([
            'font' => self::enum($value['font'] ?? null, self::FONTS),
            'size' => self::length($value['size'] ?? null),
            'weight' => is_int($weight) && $weight >= 100 && $weight <= 900 && $weight % 100 === 0 ? $weight : null,
            'line_height' => self::number($value['line_height'] ?? null, 0.8, 3),
            'letter_spacing' => self::length($value['letter_spacing'] ?? null, negative: true, units: ['em', 'px']),
            'align' => self::enum($value['align'] ?? null, self::TEXT_ALIGNS),
            'transform' => self::enum($value['transform'] ?? null, self::TEXT_TRANSFORMS),
        ]);
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function spacing(mixed $value): ?array
    {
        if (! is_array($value)) {
            return null;
        }

        return self::compact([
            'margin' => self::sides($value['margin'] ?? null, true),
            'padding' => self::sides($value['padding'] ?? null, false),
        ]);
    }

    /**
     * @return array<string, string>|null
     */
    private static function sides(mixed $value, bool $margin): ?array
    {
        if (! is_array($value)) {
            return null;
        }
        $result = [];
        foreach (self::SIDES as $side) {
            $result[$side] = self::length($value[$side] ?? null, negative: $margin, auto: $margin);
        }

        return self::compact($result);
    }

    /**
     * B22a: `width` may be `auto` — a smaller device's explicit "do not fill the column width",
     * overriding a `100%` inherited from a wider one.
     *
     * @return array<string, string>|null
     */
    private static function size(mixed $value): ?array
    {
        if (! is_array($value)) {
            return null;
        }

        return self::compact([
            'width' => self::length($value['width'] ?? null, auto: true),
            'height' => self::length($value['height'] ?? null),
            'min_height' => self::length($value['min_height'] ?? null),
            'max_width' => self::length($value['max_width'] ?? null),
        ]);
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function layout(mixed $value): ?array
    {
        if (! is_array($value)) {
            return null;
        }

        return self::compact([
            'gap' => self::length($value['gap'] ?? null),
            'row_gap' => self::length($value['row_gap'] ?? null),
            'align' => self::enum($value['align'] ?? null, self::LAYOUT_ALIGNS),
            'justify' => self::enum($value['justify'] ?? null, self::LAYOUT_JUSTIFY),
            'wrap' => is_bool($value['wrap'] ?? null) ? $value['wrap'] : null,
            'direction' => self::enum($value['direction'] ?? null, self::LAYOUT_DIRECTIONS),
        ]);
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function border(mixed $value): ?array
    {
        if (! is_array($value)) {
            return null;
        }
        $radius = null;
        if (is_array($value['radius'] ?? null)) {
            $radius = [];
            foreach (self::CORNERS as $corner) {
                $radius[$corner] = self::length($value['radius'][$corner] ?? null);
            }
            $radius = self::compact($radius);
        }

        return self::compact([
            'width' => self::length($value['width'] ?? null, units: ['px'], maxPx: 20),
            'style' => self::enum($value['style'] ?? null, self::BORDER_STYLES),
            'color' => self::color($value['color'] ?? null),
            'radius' => $radius,
        ]);
    }

    /**
     * @return array<string, mixed>|null
     */
    private static function effects(mixed $value): ?array
    {
        if (! is_array($value)) {
            return null;
        }
        $hover = null;
        if (is_array($value['hover'] ?? null)) {
            $hover = self::compact([
                'color' => self::color($value['hover']['color'] ?? null),
                'background_color' => self::color($value['hover']['background_color'] ?? null),
                'shadow' => self::shadows($value['hover']['shadow'] ?? null, self::MAX_SHADOWS),
                'transform' => self::enum($value['hover']['transform'] ?? null, self::HOVER_TRANSFORMS),
            ]);
        }
        // U3: a button while pressed, and buttons and fields while they can't be used.
        $pressed = null;
        if (is_array($value['pressed'] ?? null)) {
            $pressed = self::compact([
                'color' => self::color($value['pressed']['color'] ?? null),
                'background_color' => self::color($value['pressed']['background_color'] ?? null),
                'transform' => self::enum($value['pressed']['transform'] ?? null, self::PRESSED_TRANSFORMS),
            ]);
        }
        $disabled = null;
        if (is_array($value['disabled'] ?? null)) {
            $disabled = self::compact([
                'color' => self::color($value['disabled']['color'] ?? null),
                'background_color' => self::color($value['disabled']['background_color'] ?? null),
                'opacity' => self::number($value['disabled']['opacity'] ?? null, 0, 1),
            ]);
        }

        return self::compact([
            'shadow' => self::shadows($value['shadow'] ?? null, self::MAX_SHADOWS),
            'text_shadow' => self::shadows($value['text_shadow'] ?? null, self::MAX_TEXT_SHADOWS),
            'opacity' => self::number($value['opacity'] ?? null, 0, 1),
            'hover' => $hover,
            'pressed' => $pressed,
            'disabled' => $disabled,
        ]);
    }

    /**
     * Valid shadow layers (at most `$max`; invalid layers dropped); null when every layer was
     * invalid, [] for an explicit empty list.
     *
     * @return list<array<string, mixed>>|null
     */
    private static function shadows(mixed $value, int $max): ?array
    {
        if (! is_array($value) || ! array_is_list($value)) {
            return null;
        }
        // An explicit empty list is kept ("no shadow", e.g. overriding a desktop shadow on mobile).
        if ($value === []) {
            return [];
        }
        $result = [];
        foreach ($value as $shadow) {
            if (! is_array($shadow)) {
                continue;
            }
            // x, y, blur and colour are required; spread and inset optional.
            $layer = [
                'x' => self::number($shadow['x'] ?? null, -100, 100),
                'y' => self::number($shadow['y'] ?? null, -100, 100),
                'blur' => self::number($shadow['blur'] ?? null, 0, 200),
                'spread' => self::number($shadow['spread'] ?? null, -100, 100),
                'color' => self::color($shadow['color'] ?? null),
                'inset' => is_bool($shadow['inset'] ?? null) ? $shadow['inset'] : null,
            ];
            if ($layer['x'] === null || $layer['y'] === null || $layer['blur'] === null || $layer['color'] === null) {
                continue;
            }
            $result[] = array_filter($layer, fn ($v) => $v !== null);
        }

        return $result === [] ? null : array_slice($result, 0, $max);
    }

    /**
     * Drops null values (invalid or empty groups come back as null); null when nothing is left.
     *
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>|null
     */
    private static function compact(array $values): ?array
    {
        $values = array_filter($values, fn ($v) => $v !== null);

        return $values === [] ? null : $values;
    }
}
