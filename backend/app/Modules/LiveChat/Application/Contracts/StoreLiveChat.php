<?php

namespace App\Modules\LiveChat\Application\Contracts;

/**
 * LC1a: the current store's live chat as its pages need it (Storefront's bootstrap).
 */
interface StoreLiveChat
{
    /**
     * `greeting` in the given language; null when unset: the store has its own words then.
     *
     * LC1b: `open` by the shop's opening hours; while closed `opens_at` is the next opening (null: none)
     * and `away_message` the shop's words for it, in the given language.
     *
     * @return array{enabled: bool, greeting: ?string, away_message: ?string, open: bool, opens_at: ?string}
     */
    public function current(string $locale): array;
}
