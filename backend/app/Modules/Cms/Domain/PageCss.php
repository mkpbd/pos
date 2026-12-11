<?php

namespace App\Modules\Cms\Domain;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;

/**
 * RP CP2: a page's own CSS is wrapped by the store in `[data-cms-page="<slug>"]{ … }` (native CSS
 * nesting) so it only styles that page's body. A stray `}` would close the wrapper and make the
 * rules that follow apply to the whole store, so braces must pair up — counted outside comments
 * and quoted strings, the way the browser reads them. The store-wide rules (size, no `<`,
 * `@import`, escapes, remote url()) are the theme's `CustomCssPolicy`, checked as well.
 */
final class PageCss
{
    public static function assertScopable(string $css): void
    {
        $depth = 0;
        $length = strlen($css);
        for ($i = 0; $i < $length; $i++) {
            $char = $css[$i];
            if ($char === '/' && ($css[$i + 1] ?? '') === '*') {
                $end = strpos($css, '*/', $i + 2);
                if ($end === false) {
                    throw self::rejected('A comment in the page CSS is not closed with */.');
                }
                $i = $end + 1;
            } elseif ($char === '"' || $char === "'") {
                $end = strpos($css, $char, $i + 1);
                // A line break ends a CSS string early; refuse rather than guess.
                if ($end === false || strpbrk(substr($css, $i + 1, $end - $i - 1), "\r\n\f") !== false) {
                    throw self::rejected('A quoted text in the page CSS is not closed.');
                }
                $i = $end;
            } elseif ($char === '{') {
                $depth++;
            } elseif ($char === '}' && --$depth < 0) {
                throw self::rejected('The page CSS has a } without a matching {.');
            }
        }
        if ($depth !== 0) {
            throw self::rejected('The page CSS has a { without a matching }.');
        }
    }

    private static function rejected(string $message): BusinessRuleViolation
    {
        return new BusinessRuleViolation('CUSTOM_CSS_REJECTED', $message);
    }
}
