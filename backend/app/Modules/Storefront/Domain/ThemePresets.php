<?php

namespace App\Modules\Storefront\Domain;

use InvalidArgumentException;

/**
 * T1: ready-made looks for the storefront. A preset sets the presentation part of the theme
 * (colours, fonts, shape, layout and the `preset` marker) and never the content: logo,
 * favicon, announcement and footer stay as the shop owner wrote them. Every value stays
 * individually editable after applying a preset.
 *
 * `default` is today's look (ThemeSchema defaults). Text colour pairs meet WCAG AA (4.5:1):
 * primary / primary_foreground, accent / accent_foreground, button / button_foreground (B3),
 * heading, text, sale and link (B3) on canvas and surface (unit tested). The palette is the
 * owner's content and stays as it is.
 */
final class ThemePresets
{
    public const KEYS = ThemeSchema::PRESETS;

    /** The top-level theme keys a preset replaces. */
    public const PRESENTATION_KEYS = ['preset', 'colors', 'typography', 'shape', 'layout'];

    /**
     * The partial theme each preset sets, keyed by preset.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function all(): array
    {
        $defaults = ThemeSchema::defaults();
        // B4: presets do not set the products per row on listings (owner content); P1b: nor the product page layout;
        // FW: nor full width.
        unset($defaults['layout']['listing_columns'], $defaults['layout']['product'], $defaults['layout']['full_width'], $defaults['layout']['size_guide_width']);

        return [
            'default' => array_intersect_key($defaults, array_flip(self::PRESENTATION_KEYS)),
            // Organic and modern: fresh greens, a warm yellow accent on cream, rounded shapes.
            'vegan' => [
                'preset' => 'vegan',
                'colors' => [
                    // The accent is also a text colour (store name, outline buttons, link hovers),
                    // so the green is the accent and the warm yellow the primary (dark text on it).
                    'primary' => '#f6c445',
                    'primary_foreground' => '#3a2c00',
                    'accent' => '#2e7d32',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#7cb342',
                    'sale' => '#c2410c',
                    'heading' => '#1e3a24',
                    'text' => '#4b5a4e',
                    'canvas' => '#fbf8ef',
                    'surface' => '#ffffff',
                    'border' => '#e7e1cc',
                    'button' => '#f6c445',
                    'button_foreground' => '#3a2c00',
                    'link' => '#2e7d32',
                    'button_hover' => null,
                ],
                'typography' => self::typography('baloo', 'poppins'),
                'shape' => ['button_style' => 'pill', 'card_radius' => 16],
                'layout' => [
                    'container_width' => 1200,
                    'sticky_header' => true,
                    'header_style' => 'standard',
                    'footer_style' => 'columns',
                    'card_style' => 'standard',
                    'hero_style' => 'full',
                    'heading_case' => 'lowercase',
                    'top_bar' => 'ticker',
                ],
            ],
            // Premium, artisan and minimal: terracotta and dark brown on off-white, serif headings, square edges.
            'handmade' => [
                'preset' => 'handmade',
                'colors' => [
                    'primary' => '#9c4a2a',
                    'primary_foreground' => '#ffffff',
                    'accent' => '#3b2a20',
                    'accent_foreground' => '#f7f1e8',
                    'highlight' => '#7d8a5a',
                    'sale' => '#a63d1f',
                    'heading' => '#2e211a',
                    'text' => '#5b4a3f',
                    'canvas' => '#f7f2ea',
                    'surface' => '#fffdf9',
                    'border' => '#e3d8c8',
                    'button' => '#9c4a2a',
                    'button_foreground' => '#ffffff',
                    'link' => '#3b2a20',
                    'button_hover' => null,
                ],
                'typography' => self::typography('playfair', 'jost'),
                'shape' => ['button_style' => 'square', 'card_radius' => 0],
                'layout' => [
                    'container_width' => 1240,
                    'sticky_header' => false,
                    'header_style' => 'centered',
                    'footer_style' => 'showcase',
                    'card_style' => 'minimal',
                    'hero_style' => 'tiles',
                    'heading_case' => 'normal',
                    'top_bar' => 'utility',
                ],
            ],
            // Traditional, dense e-commerce: near-black and one strong blue on white, uppercase headings.
            'classic' => [
                'preset' => 'classic',
                'colors' => [
                    'primary' => '#111111',
                    'primary_foreground' => '#ffffff',
                    'accent' => '#1d4ed8',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#0f766e',
                    'sale' => '#c81e1e',
                    'heading' => '#111111',
                    'text' => '#4b5563',
                    'canvas' => '#ffffff',
                    'surface' => '#ffffff',
                    'border' => '#e5e7eb',
                    'button' => '#111111',
                    'button_foreground' => '#ffffff',
                    'link' => '#1d4ed8',
                    'button_hover' => null,
                ],
                'typography' => self::typography('jost', 'jost'),
                'shape' => ['button_style' => 'rounded', 'card_radius' => 4],
                'layout' => [
                    'container_width' => 1200,
                    'sticky_header' => true,
                    'header_style' => 'commerce',
                    'footer_style' => 'widgets',
                    'card_style' => 'commerce',
                    'hero_style' => 'sale',
                    'heading_case' => 'uppercase',
                    'top_bar' => 'utility',
                ],
            ],
            // K1: playful baby and kids store: warm amber and lavender with a mint-teal highlight on a light
            // canvas, rounded headings, pill buttons and arched product cards. The amber carries dark text
            // (white on it fails AA); the lavender (also the commerce menu bar) is dark enough for white
            // text and as a text colour; the coral sale colour carries white text (the card's ribbon).
            'kids' => [
                'preset' => 'kids',
                'colors' => [
                    'primary' => '#ffb020',
                    'primary_foreground' => '#3d2800',
                    'accent' => '#7a5cc8',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#1f7a63',
                    'sale' => '#c24626',
                    'heading' => '#444444',
                    'text' => '#5c6166',
                    'canvas' => '#f3f7fa',
                    'surface' => '#ffffff',
                    'border' => '#e1e1e1',
                    'button' => '#ffb020',
                    'button_foreground' => '#3d2800',
                    'link' => '#7a5cc8',
                    'button_hover' => null,
                ],
                'typography' => self::typography('baloo', 'poppins'),
                'shape' => ['button_style' => 'pill', 'card_radius' => 16],
                'layout' => [
                    'container_width' => 1170,
                    'sticky_header' => false,
                    'header_style' => 'commerce',
                    'footer_style' => 'columns',
                    'card_style' => 'arched',
                    'hero_style' => 'full',
                    'heading_case' => 'normal',
                    'top_bar' => 'none',
                ],
            ],
            // B11: editorial fashion boutique — near-black and a wine accent on warm ivory, serif display
            // headings in capitals, square corners and image-led minimal cards.
            'fashion' => [
                'preset' => 'fashion',
                'colors' => [
                    'primary' => '#1c1917',
                    'primary_foreground' => '#ffffff',
                    'accent' => '#9f1239',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#a16207',
                    'sale' => '#b91c1c',
                    'heading' => '#1c1917',
                    'text' => '#57534e',
                    'canvas' => '#faf7f2',
                    'surface' => '#ffffff',
                    'border' => '#e7e0d6',
                    'button' => '#1c1917',
                    'button_foreground' => '#ffffff',
                    'link' => '#9f1239',
                    'button_hover' => null,
                ],
                'typography' => self::typography('playfair', 'poppins'),
                'shape' => ['button_style' => 'square', 'card_radius' => 0],
                'layout' => [
                    'container_width' => 1320,
                    'sticky_header' => true,
                    'header_style' => 'standard',
                    'footer_style' => 'widgets',
                    'card_style' => 'minimal',
                    'hero_style' => 'full',
                    'heading_case' => 'uppercase',
                    'top_bar' => 'ticker',
                ],
            ],
            // B11: gadget shop — electric blue buttons and a deep navy accent on a cool grey canvas, a wide
            // search header, detailed product cards and a sale hero.
            'electronics' => [
                'preset' => 'electronics',
                'colors' => [
                    'primary' => '#2563eb',
                    'primary_foreground' => '#ffffff',
                    'accent' => '#0f172a',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#0e7490',
                    'sale' => '#c81e1e',
                    'heading' => '#0f172a',
                    'text' => '#475569',
                    'canvas' => '#f4f6fa',
                    'surface' => '#ffffff',
                    'border' => '#e2e8f0',
                    'button' => '#2563eb',
                    'button_foreground' => '#ffffff',
                    'link' => '#0f172a',
                    'button_hover' => null,
                ],
                'typography' => self::typography('poppins', 'system'),
                'shape' => ['button_style' => 'rounded', 'card_radius' => 8],
                'layout' => [
                    'container_width' => 1280,
                    'sticky_header' => true,
                    'header_style' => 'commerce',
                    'footer_style' => 'columns',
                    'card_style' => 'commerce',
                    'hero_style' => 'sale',
                    'heading_case' => 'normal',
                    'top_bar' => 'utility',
                ],
            ],
            // B11: neighbourhood supermarket — fresh green with a spice-orange accent, B10 Bangla fonts (both
            // with Latin letters) for a Bangla-first shop, a scrolling offer ticker.
            'grocery' => [
                'preset' => 'grocery',
                'colors' => [
                    'primary' => '#15803d',
                    'primary_foreground' => '#ffffff',
                    'accent' => '#c2410c',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#0f766e',
                    'sale' => '#be123c',
                    'heading' => '#14532d',
                    'text' => '#4b5563',
                    'canvas' => '#f6f9f3',
                    'surface' => '#ffffff',
                    'border' => '#dde7d6',
                    'button' => '#15803d',
                    'button_foreground' => '#ffffff',
                    'link' => '#c2410c',
                    'button_hover' => null,
                ],
                'typography' => self::typography('anek-bangla', 'hind-siliguri'),
                'shape' => ['button_style' => 'rounded', 'card_radius' => 10],
                'layout' => [
                    'container_width' => 1280,
                    'sticky_header' => true,
                    'header_style' => 'commerce',
                    'footer_style' => 'columns',
                    'card_style' => 'standard',
                    'hero_style' => 'full',
                    'heading_case' => 'normal',
                    'top_bar' => 'ticker',
                ],
            ],
            // B11: cosmetics and skincare — blush buttons with dark plum text, a plum accent on a soft pink
            // canvas, Tiro Bangla serif headings, pill buttons and promo tiles. The blush carries dark text
            // (white on it fails AA).
            'beauty' => [
                'preset' => 'beauty',
                'colors' => [
                    'primary' => '#f2c4c9',
                    'primary_foreground' => '#4a1530',
                    'accent' => '#8e3b5f',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#a23b65',
                    'sale' => '#b4234a',
                    'heading' => '#3b1f2b',
                    'text' => '#6b4f5a',
                    'canvas' => '#fdf6f4',
                    'surface' => '#ffffff',
                    'border' => '#f1dfdc',
                    'button' => '#f2c4c9',
                    'button_foreground' => '#4a1530',
                    'link' => '#8e3b5f',
                    'button_hover' => null,
                ],
                'typography' => self::typography('tiro-bangla', 'jost'),
                'shape' => ['button_style' => 'pill', 'card_radius' => 20],
                'layout' => [
                    'container_width' => 1200,
                    'sticky_header' => false,
                    'header_style' => 'standard',
                    'footer_style' => 'showcase',
                    'card_style' => 'standard',
                    'hero_style' => 'tiles',
                    'heading_case' => 'normal',
                    'top_bar' => 'ticker',
                ],
            ],
            // B11: furniture and home — forest green and warm oak on linen, a centred header, image-led cards
            // and nearly square corners.
            'furniture' => [
                'preset' => 'furniture',
                'colors' => [
                    'primary' => '#2f4a3a',
                    'primary_foreground' => '#ffffff',
                    'accent' => '#8a5a2b',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#55703f',
                    'sale' => '#b3261e',
                    'heading' => '#24211d',
                    'text' => '#5c564e',
                    'canvas' => '#f5f1ea',
                    'surface' => '#ffffff',
                    'border' => '#e4dccf',
                    'button' => '#2f4a3a',
                    'button_foreground' => '#ffffff',
                    'link' => '#8a5a2b',
                    'button_hover' => null,
                ],
                'typography' => self::typography('jost', 'poppins'),
                'shape' => ['button_style' => 'square', 'card_radius' => 2],
                'layout' => [
                    'container_width' => 1280,
                    'sticky_header' => true,
                    'header_style' => 'centered',
                    'footer_style' => 'showcase',
                    'card_style' => 'minimal',
                    'hero_style' => 'full',
                    'heading_case' => 'normal',
                    'top_bar' => 'utility',
                ],
            ],
            // Computer and IT store — teal buttons and graphite on cool grey-green, a wide search bar, a menu
            // bar, detailed product cards, three hero tiles and square corners.
            'computers' => [
                'preset' => 'computers',
                'colors' => [
                    'primary' => '#0f766e',
                    'primary_foreground' => '#ffffff',
                    'accent' => '#1e293b',
                    'accent_foreground' => '#ffffff',
                    'highlight' => '#b45309',
                    'sale' => '#b91c1c',
                    'heading' => '#111827',
                    'text' => '#4b5563',
                    'canvas' => '#f2f4f3',
                    'surface' => '#ffffff',
                    'border' => '#dfe5e3',
                    'button' => '#0f766e',
                    'button_foreground' => '#ffffff',
                    'link' => '#1e293b',
                    'button_hover' => null,
                ],
                'typography' => self::typography('jost', 'system'),
                'shape' => ['button_style' => 'square', 'card_radius' => 6],
                'layout' => [
                    'container_width' => 1320,
                    'sticky_header' => true,
                    'header_style' => 'commerce',
                    'footer_style' => 'widgets',
                    'card_style' => 'commerce',
                    'hero_style' => 'tiles',
                    'heading_case' => 'normal',
                    'top_bar' => 'utility',
                ],
            ],
        ];
    }

    public static function exists(string $preset): bool
    {
        return in_array($preset, self::KEYS, true);
    }

    public static function name(string $preset): string
    {
        return match (self::assertKnown($preset)) {
            'default' => 'Default',
            'vegan' => 'Vegan Store',
            'handmade' => 'Handmade',
            'classic' => 'Classic Shop',
            // B7: named after the demo it follows.
            'kids' => 'BerryKid Kids Store',
            'fashion' => 'Fashion Boutique',
            'electronics' => 'Electronics Store',
            'grocery' => 'Supermarket',
            'beauty' => 'Beauty & Cosmetics',
            'furniture' => 'Furniture & Home',
            'computers' => 'Computer & IT Store',
        };
    }

    public static function description(string $preset): string
    {
        return match (self::assertKnown($preset)) {
            'default' => 'The original look: amber and violet on a light canvas, rounded headings and pill buttons.',
            'vegan' => 'Organic and modern: fresh greens with a warm yellow accent on cream, lowercase headings and a scrolling announcement.',
            'handmade' => 'Premium and minimal: terracotta and dark brown on off-white, serif headings, a centred header and image-led product cards.',
            'classic' => 'Traditional, dense shop: black and blue on white, uppercase headings, a wide search bar and detailed product cards.',
            'kids' => 'BerryKid-style kids look: warm amber and soft purple on a light background, rounded headings, a menu bar under a wide search box and product cards with an arched label.',
            'fashion' => 'Editorial fashion boutique: black and wine red on warm ivory, serif headings in capitals, square buttons and photo-led product cards.',
            'electronics' => 'Gadget shop: bright blue buttons and deep navy on cool grey, a wide search bar, detailed product cards and a big sale banner.',
            'grocery' => 'Neighbourhood supermarket: fresh green and spice orange, Bangla-friendly fonts, a scrolling offer bar and a menu bar under the search box.',
            'beauty' => 'Beauty and skincare: blush pink and plum on a soft pink background, elegant serif headings, round buttons and promo tiles.',
            'furniture' => 'Furniture and home: forest green and warm oak on linen, a centred header, calm photo-led product cards and nearly square corners.',
            'computers' => 'Computer and IT store: teal buttons and graphite on cool grey, a wide search bar, a menu bar, detailed product cards and three hero tiles.',
        };
    }

    /**
     * The complete theme the preset produces on a blank theme.
     *
     * @return array<string, mixed>
     */
    public static function theme(string $preset): array
    {
        return ThemeSchema::normalize(self::all()[self::assertKnown($preset)]);
    }

    /**
     * The theme with the preset's presentation values over it; content (logo, favicon,
     * announcement, footer) is kept — B4: and the products per row on listings
     * (`layout.listing_columns`), P1b: and the product page layout (`layout.product`), FW: and
     * full width (`layout.full_width`), SG1: and the size guide width (`layout.size_guide_width`), which presets do not set.
     *
     * @param  array<string, mixed>  $settings  the current theme
     * @return array<string, mixed>
     */
    public static function apply(string $preset, array $settings): array
    {
        $current = ThemeSchema::normalize($settings);
        $result = array_replace($current, self::all()[self::assertKnown($preset)]);
        $result['layout']['listing_columns'] = $current['layout']['listing_columns'];
        $result['layout']['product'] = $current['layout']['product'];
        $result['layout']['full_width'] = $current['layout']['full_width'];
        $result['layout']['size_guide_width'] = $current['layout']['size_guide_width'];

        return $result;
    }

    /**
     * B3: the preset's fonts with the default type scale — the storefront components already size
     * and weigh each preset's headings, so today's scale keeps every preset's look.
     *
     * @return array<string, mixed>
     */
    private static function typography(string $heading, string $body): array
    {
        return ['heading_font' => $heading, 'body_font' => $body] + ThemeSchema::defaults()['typography'];
    }

    private static function assertKnown(string $preset): string
    {
        if (! self::exists($preset)) {
            throw new InvalidArgumentException("Unknown theme preset [{$preset}].");
        }

        return $preset;
    }
}
