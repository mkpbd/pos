<?php

namespace App\Modules\Webhooks\Domain;

/**
 * WH1: the `X-Webhook-Signature` header — `t=<unix seconds>,v1=<hex HMAC-SHA256>` of
 * "<t>.<raw body>" with the endpoint's secret. A receiver recomputes it over the raw body it
 * got, compares in constant time and refuses an old `t` (replays).
 */
final class WebhookSignature
{
    public static function header(string $secret, int $timestamp, string $body): string
    {
        return 't='.$timestamp.',v1='.self::sign($secret, $timestamp, $body);
    }

    public static function sign(string $secret, int $timestamp, string $body): string
    {
        return hash_hmac('sha256', $timestamp.'.'.$body, $secret);
    }

    /** A new signing secret: `whsec_` + 48 hex characters (24 random bytes). */
    public static function newSecret(): string
    {
        return 'whsec_'.bin2hex(random_bytes(24));
    }
}
