<?php

namespace App\Modules\Users\Application\Services;

use App\Modules\Users\Domain\Enums\UserStatus;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;

/**
 * OPS1: staff accounts of the demo data that still have their published password. On a server that
 * started from a copy of a demo database they are an open door. All of them have an address ending
 * in `.test`, which no real mailbox has.
 */
final class DemoAccounts
{
    public const PASSWORD = 'password';

    /**
     * @return list<string> their e-mail addresses
     */
    public function open(): array
    {
        $accounts = User::query()->withoutGlobalScopes()->where('status', UserStatus::Active)->where('email', 'like', '%.test')
            ->orderBy('email')->limit(50)->get(['id', 'email', 'password']);

        // Checking a password is slow on purpose, and System status asks every half minute.
        return Cache::remember('users:open-demo-accounts:'.sha1($accounts->pluck('password', 'id')->toJson()), 86400, fn () => $accounts
            ->filter(fn (User $user) => Hash::check(self::PASSWORD, $user->password))
            ->pluck('email')->values()->all());
    }
}
