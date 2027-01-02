<?php

namespace App\Modules\Users\Application\Actions;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * OPS1: the account that looks after the server (System status, organizations). It belongs to no
 * organization. Only the installation command makes one; no endpoint does.
 */
class CreatePlatformAdmin
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function __invoke(string $name, string $email, string $password): User
    {
        return DB::transaction(function () use ($name, $email, $password) {
            $user = User::query()->create(['name' => $name, 'email' => mb_strtolower($email), 'password' => $password]);
            $user->forceFill(['is_platform_admin' => true, 'email_verified_at' => now()])->save();

            $this->audit->record('user.created', $user, new: ['name' => $user->name, 'email' => $user->email, 'is_platform_admin' => true]);

            return $user;
        });
    }
}
