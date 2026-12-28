<?php

namespace App\Modules\Shared\Application\Contracts;

/**
 * U1: the published designs of application (admin) pages, declared for the session bootstrap
 * (`app_designs`): a page without one makes no request and loads no code for it. Bound by the
 * Storefront module, which owns the page builder.
 */
interface AppDesigns
{
    /**
     * Page id => the number of its published version; null when application designs are switched off.
     *
     * @return array<string, int>|null
     */
    public function published(?string $organizationId): ?array;

    /**
     * U7: the published admin styles, or null when the admin looks as it was built (none published,
     * the look as built chosen, or application designs switched off).
     *
     * @return array<string, mixed>|null
     */
    public function styles(?string $organizationId): ?array;
}
