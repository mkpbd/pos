<?php

namespace App\Modules\Storefront\Application\Support;

/**
 * OS-01: host names no shop may add as its domain, with every name under them: the platform's
 * own hosts (the app URL, FRONTEND_URL and SANCTUM_STATEFUL_DOMAINS) and POS_RESERVED_HOSTS.
 * A single-shop install whose shop shares the back office's host sets POS_STORE_ON_APP_HOST,
 * which leaves the platform's own hosts out (POS_RESERVED_HOSTS still applies). Loopback names
 * (localhost, *.localhost, 127.0.0.1, ::1) are never taken from the platform's hosts: nobody can
 * reach them from outside, and local development serves its demo shops on *.shop.localhost.
 */
final class ReservedHosts
{
    /**
     * @return list<string>
     */
    public static function all(): array
    {
        $platform = [];
        if (! config('pos.store_on_app_host')) {
            $platform[] = parse_url((string) config('app.url'), PHP_URL_HOST);
            $platform[] = parse_url((string) config('pos.frontend_url'), PHP_URL_HOST);
            foreach ((array) config('sanctum.stateful', []) as $entry) {
                $platform[] = self::hostOf((string) $entry);
            }
        }
        $platform = array_filter(array_map(self::clean(...), $platform), fn (string $h) => ! self::isLoopback($h));

        return array_values(array_unique(array_filter([...array_map(self::clean(...), (array) config('pos.reserved_hosts', [])), ...$platform])));
    }

    /** The reserved name `$host` is, or falls under; null when it is free to use. */
    public static function covering(string $host): ?string
    {
        $host = self::normalize($host);
        foreach (self::all() as $reserved) {
            if ($host === $reserved || str_ends_with($host, '.'.$reserved)) {
                return $reserved;
            }
        }

        return null;
    }

    /** "localhost:3000", "https://shop.example.com", "[::1]:8000" → the host alone. */
    private static function hostOf(string $entry): string
    {
        $entry = trim($entry);
        if (str_contains($entry, '://')) {
            return (string) parse_url($entry, PHP_URL_HOST);
        }
        if (str_starts_with($entry, '[')) {
            return substr($entry, 1, (int) strpos($entry, ']') - 1);
        }

        // One colon: host:port. More: a bare IPv6 address.
        return substr_count($entry, ':') === 1 ? strstr($entry, ':', true) : $entry;
    }

    private static function clean(mixed $host): string
    {
        return is_string($host) ? self::normalize($host) : '';
    }

    private static function isLoopback(string $host): bool
    {
        return $host === 'localhost' || str_ends_with($host, '.localhost') || $host === '::1' || str_starts_with($host, '127.');
    }

    private static function normalize(string $host): string
    {
        return trim(mb_strtolower(trim($host)), '.[]');
    }
}
