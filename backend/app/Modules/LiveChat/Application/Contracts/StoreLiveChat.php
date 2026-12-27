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
     * @return array{enabled: bool, greeting: ?string}
     */
    public function current(string $locale): array;
}
