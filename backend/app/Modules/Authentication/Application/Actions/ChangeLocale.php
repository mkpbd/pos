<?php

namespace App\Modules\Authentication\Application\Actions;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * BN1: a user's own admin language (`en` | `bn`, validated by the caller). Audited only when it
 * changes.
 */
class ChangeLocale
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function __invoke(User $user, string $locale): void
    {
        $previous = $user->locale;
        if ($previous === $locale) {
            return;
        }

        DB::transaction(function () use ($user, $locale, $previous) {
            $user->forceFill(['locale' => $locale])->save();
            $this->audit->record('user.locale_changed', $user, ['locale' => $previous], ['locale' => $locale]);
        });
    }
}
