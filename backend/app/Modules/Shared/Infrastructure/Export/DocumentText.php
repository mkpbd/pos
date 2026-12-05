<?php

namespace App\Modules\Shared\Infrastructure\Export;

use App\Modules\Shared\Application\Localization\LocaleContext;
use BackedEnum;
use Carbon\CarbonImmutable;
use DateTimeInterface;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Facades\Lang;

/**
 * BN4: the language of printed back-office documents (PDF views). They print in the requesting
 * staff user's language (ApplyStaffLocale sets the app locale); texts live in lang/{en,bn}/documents.php.
 * English output is what the documents printed before; Bangla keeps Latin digits.
 */
final class DocumentText
{
    /** `en` or `bn`: the language the document prints in. */
    public static function locale(): string
    {
        return App::getLocale() === LocaleContext::BN ? LocaleContext::BN : LocaleContext::EN;
    }

    /**
     * A date in the document's language: English as PHP formats it ("05 Dec 2026"); Bangla with
     * Bangla month names and Latin digits ("05 ডিসে 2026").
     */
    public static function date(?DateTimeInterface $value, string $format = 'd M Y'): ?string
    {
        if ($value === null) {
            return null;
        }

        return self::locale() === LocaleContext::EN
            ? $value->format($format)
            : CarbonImmutable::instance($value)->locale(LocaleContext::BN)->translatedFormat($format);
    }

    /**
     * The "Page X of Y" part of a PDF footer. The footer is drawn without the embedded fonts, so
     * Bangla shows only the figures ("X / Y").
     */
    public static function pages(): string
    {
        return __('documents.page_of', ['page' => '<span class="pageNumber"></span>', 'total' => '<span class="totalPages"></span>']);
    }

    /** A status / kind word (`documents.<group>.<value>`; an enum by its value), or $fallback when there is none. */
    public static function word(string $group, BackedEnum|string|null $value, string $fallback): string
    {
        $value = $value instanceof BackedEnum ? (string) $value->value : $value;
        $key = "documents.{$group}.{$value}";

        return $value !== null && $value !== '' && Lang::has($key) ? __($key) : $fallback;
    }

    /**
     * Runs $render with documents in $locale (null = the current language): supplier e-mails
     * attach English documents whatever the sender's language.
     *
     * @template T
     *
     * @param  callable(): T  $render
     * @return T
     */
    public static function in(?string $locale, callable $render): mixed
    {
        $previous = App::getLocale();
        if ($locale === null || $locale === $previous) {
            return $render();
        }
        App::setLocale($locale);

        try {
            return $render();
        } finally {
            App::setLocale($previous);
        }
    }
}
