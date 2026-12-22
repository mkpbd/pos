<?php

namespace App\Modules\Authentication\Presentation\Http\Middleware;

use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Users\Infrastructure\Models\User;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\App;
use Symfony\Component\HttpFoundation\Response;

/**
 * BN1: the language of the server's messages (Laravel validation, lang/bn) for the admin.
 * In the `api` group, ordered right after authentication (bootstrap/app.php):
 * - staff routes (`auth:sanctum`): the signed-in user's `locale`;
 * - the public staff sign-in routes (`auth.*`: sign-in, two-factor, password reset, PIN):
 *   the `X-Locale: en|bn` header when present;
 * - everything else (storefront, public, webhooks) is left alone; the storefront uses the
 *   shopper's own `?lang=` instead (ResolveStorefront, SF-01).
 * The previous locale is restored after the response. Stored data never depends on it: the
 * application writes no translated text (only framework messages are translated), and queued
 * jobs run in the default locale (AuthenticationServiceProvider).
 */
class ApplyStaffLocale
{
    public function handle(Request $request, Closure $next): Response
    {
        $locale = $this->localeFor($request);
        if ($locale === null) {
            return $next($request);
        }

        $previous = App::getLocale();
        App::setLocale($locale);

        try {
            return $next($request);
        } finally {
            App::setLocale($previous);
        }
    }

    private function localeFor(Request $request): ?string
    {
        $route = $request->route();
        if ($route === null) {
            return null;
        }

        if (in_array('auth:sanctum', $route->gatherMiddleware(), true)) {
            $user = $request->user();

            return $user instanceof User ? $user->locale : null;
        }

        if (str_starts_with((string) $route->getName(), 'auth.')) {
            $header = $request->header('X-Locale');
            $header = is_string($header) ? mb_strtolower(trim($header)) : null;

            return in_array($header, LocaleContext::SUPPORTED, true) ? $header : null;
        }

        return null;
    }
}
