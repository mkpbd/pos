<?php

namespace App\Modules\Shared\Application\Localization;

use DateTimeInterface;
use Illuminate\Support\Facades\Lang;
use Stringable;

/**
 * BN4: a translatable sentence carried in a staff notification payload (title, message) and
 * resolved when the notification is written for one recipient — Laravel sends each recipient's
 * copy in their own locale (User::preferredLocale), so one notification reads in Bangla for a
 * Bangla user and in English for an English one. Replacements may be LocalizedText themselves.
 * Plain readonly data, so it survives the queue.
 */
final class LocalizedText implements Stringable
{
    /**
     * @param  array<string, mixed>  $replace
     */
    public function __construct(
        public readonly string $key,
        public readonly array $replace = [],
        public readonly ?int $count = null,
        public readonly ?string $fallback = null,
    ) {}

    /**
     * @param  array<string, mixed>  $replace
     */
    public static function choice(string $key, int $count, array $replace = []): self
    {
        return new self($key, $replace, $count);
    }

    /**
     * An English word (an enum label) with a translation in the locales that have one.
     */
    public static function label(string $key, string $english): self
    {
        return new self($key, fallback: $english);
    }

    /** "5 Dec 2026" in English; the month name translated, digits stay Latin. */
    public static function date(DateTimeInterface $at): self
    {
        return new self('notifications.date.day_month_year', [
            'day' => $at->format('j'), 'month' => self::month($at), 'year' => $at->format('Y'),
        ]);
    }

    /** "5 Dec, 2:30 PM" in English; Bangla uses the 24-hour clock. */
    public static function dateTime(DateTimeInterface $at): self
    {
        return new self('notifications.date.day_month_time', [
            'day' => $at->format('j'), 'month' => self::month($at), 'time' => $at->format('g:i A'), 'time24' => $at->format('H:i'),
        ]);
    }

    public function resolve(): string
    {
        if ($this->fallback !== null) {
            return Lang::hasForLocale($this->key) ? (string) __($this->key) : $this->fallback;
        }
        $replace = array_map(fn (mixed $value) => $value instanceof self ? $value->resolve() : $value, $this->replace);

        return $this->count === null ? (string) __($this->key, $replace) : trans_choice($this->key, $this->count, $replace);
    }

    public function __toString(): string
    {
        return $this->resolve();
    }

    /**
     * The payload with every LocalizedText (also in nested lists) resolved in the current locale.
     *
     * @param  array<array-key, mixed>  $payload
     * @return array<array-key, mixed>
     */
    public static function resolveIn(array $payload): array
    {
        return array_map(fn (mixed $value) => match (true) {
            $value instanceof self => $value->resolve(),
            is_array($value) => self::resolveIn($value),
            default => $value,
        }, $payload);
    }

    private static function month(DateTimeInterface $at): self
    {
        return new self('notifications.date.months.'.$at->format('n'));
    }
}
