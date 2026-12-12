<?php

namespace App\Modules\Webhooks\Domain;

/**
 * WH1: the events an endpoint can subscribe to, and `ping` (the test event, sent on request
 * only). Keys are part of the public contract: add new ones, never rename.
 */
final class WebhookEvents
{
    public const PING = 'ping';

    public const SUBSCRIBABLE = [
        'sale.completed' => 'A till sale was completed (also exchanges and layaway pickups).',
        'order.placed' => 'A web order was placed.',
        'order.status_changed' => 'A web order moved to another status (confirmed, shipped, delivered, cancelled…).',
        'stock.low' => 'A product fell to or below its reorder level in a store.',
    ];

    /** @return list<string> */
    public static function keys(): array
    {
        return array_keys(self::SUBSCRIBABLE);
    }

    /** @return list<array{key: string, description: string}> */
    public static function catalog(): array
    {
        return array_map(fn (string $key) => ['key' => $key, 'description' => self::SUBSCRIBABLE[$key]], self::keys());
    }
}
