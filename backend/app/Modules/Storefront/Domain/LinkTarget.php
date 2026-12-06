<?php

namespace App\Modules\Storefront\Domain;

use App\Modules\Storefront\Domain\Builder\BuilderDocumentSchema;

/**
 * Links an admin may put on the storefront: a site-relative path ("/sale") or an
 * absolute http(s) URL. Everything else (javascript:, data:, protocol-relative
 * "//host", mailto: in nav links) is refused.
 */
final class LinkTarget
{
    public static function isSafe(string $link): bool
    {
        if ($link === '' || strlen($link) > 255 || preg_match('/[\s\x00-\x1F\x7F]/', $link) === 1) {
            return false;
        }

        if (str_starts_with($link, '/')) {
            return ! str_starts_with($link, '//') && ! str_contains($link, '\\');
        }

        $scheme = parse_url($link, PHP_URL_SCHEME);
        $host = parse_url($link, PHP_URL_HOST);

        return in_array(is_string($scheme) ? strtolower($scheme) : null, ['http', 'https'], true) && is_string($host) && $host !== '';
    }

    /**
     * B24a: links of builder elements (buttons, headings, images …). Besides isSafe() they may
     * call the shop ("tel:+8801712345678": an optional +, then 3–20 digits with spaces or
     * dashes) or jump to a section of the same page ("#order-form", a section anchor). Nav
     * menus, banners, the theme and section config keep isSafe().
     */
    public static function isSafeElementLink(string $link): bool
    {
        if (self::isSafe($link)) {
            return true;
        }
        if (str_starts_with($link, '#')) {
            return preg_match('/'.BuilderDocumentSchema::ANCHOR_PATTERN.'/', substr($link, 1)) === 1;
        }
        if (strlen($link) > 40 || preg_match('/^tel:\+?[0-9][0-9 -]*$/', $link) !== 1) {
            return false;
        }
        $digits = strlen((string) preg_replace('/\D/', '', $link));

        return $digits >= 3 && $digits <= 20;
    }
}
