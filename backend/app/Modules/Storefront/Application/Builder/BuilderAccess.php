<?php

namespace App\Modules\Storefront\Application\Builder;

use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use Illuminate\Contracts\Auth\Access\Authorizable;

/**
 * U1: who may see, edit and publish a builder document — the abilities `builder.view`,
 * `builder.manage` and `builder.publish` (`can:builder.view,document`), decided by its kind:
 *
 * - the store's documents: storefront.view / storefront.manage / storefront.publish, as always;
 * - designs of application pages: app_design.manage / app_design.publish and the permissions of the
 *   page itself — nobody designs a page they may not open. The store's permissions don't open
 *   them, and theirs don't open the store's.
 *
 * Without a document (the element list, media for the canvas) either side's permission will do.
 */
final class BuilderAccess
{
    private const STORE = ['view' => 'storefront.view', 'manage' => 'storefront.manage', 'publish' => 'storefront.publish'];

    private const APP = ['view' => 'app_design.manage', 'manage' => 'app_design.manage', 'publish' => 'app_design.publish'];

    public const ACTIONS = ['view', 'manage', 'publish'];

    public static function allows(Authorizable $user, string $action, BuilderDocument|string|null $document): bool
    {
        if (is_string($document)) {
            $document = BuilderDocument::query()->find(strtolower($document));
        }
        if ($document === null) {
            return $user->can(self::STORE[$action]) || (self::enabled() && $user->can(self::APP[$action]));
        }
        if (! $document->isApp()) {
            return $user->can(self::STORE[$action]);
        }

        return self::enabled() && $user->can(self::APP[$action]) && self::mayOpen($user, $document->appPage());
    }

    /** Whether the user may start or see the design of an application page (AppPages id). */
    public static function allowsPage(Authorizable $user, ?string $page): bool
    {
        return self::enabled() && $user->can(self::APP['manage']) && self::mayOpen($user, $page);
    }

    /** The permission of the people who work on a document (its comments' mentions). */
    public static function viewPermission(BuilderDocument $document): string
    {
        return $document->isApp() ? self::APP['view'] : self::STORE['view'];
    }

    /** The server switch of all application designs (APP_DESIGNS_ENABLED). */
    public static function enabled(): bool
    {
        return (bool) config('storefront.app_designs', true);
    }

    /**
     * As the page's route asks: every group of permissions, any one of a group. A page that left
     * the application asks for none any more: its design can be deleted.
     */
    private static function mayOpen(Authorizable $user, ?string $page): bool
    {
        foreach (AppPages::find($page)['permissions'] ?? [] as $group) {
            if (! array_any($group, fn (string $permission) => $user->can($permission))) {
                return false;
            }
        }

        return true;
    }
}
