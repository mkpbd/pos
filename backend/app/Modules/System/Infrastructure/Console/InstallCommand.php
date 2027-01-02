<?php

namespace App\Modules\System\Infrastructure\Console;

use App\Modules\Organizations\Application\Actions\ProvisionOrganization;
use App\Modules\Organizations\Application\DTOs\ProvisionOrganizationData;
use App\Modules\System\Application\Services\ReleaseState;
use App\Modules\Users\Application\Actions\CreatePlatformAdmin;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;

/**
 * OPS1: a new server from an empty database to the first sign-in: the account that looks after the
 * server, and the first shop with its owner. Refuses a server that already has such an account, so
 * it cannot be used to get into a running one a second time.
 *
 * Passwords are asked for, never taken as options: a command line is readable by other users of the
 * server and stays in the shell history. Without a terminal they are generated and shown once.
 */
class InstallCommand extends Command
{
    protected $signature = 'pos:install
        {--admin-name= : Name of the person who looks after the server}
        {--admin-email= : Their e-mail address}
        {--shop= : Name of the shop}
        {--owner-name= : Name of the shop owner}
        {--owner-email= : Their e-mail address (another one than the admin\'s)}
        {--currency= : Three letters, e.g. BDT (default: POS_DEFAULT_CURRENCY)}
        {--timezone= : e.g. Asia/Dhaka (default: POS_DEFAULT_TIMEZONE)}';

    protected $description = 'Set up a new server: the platform admin, the first shop and its owner';

    public function handle(ReleaseState $release, CreatePlatformAdmin $createAdmin, ProvisionOrganization $provision): int
    {
        if ($release->pendingMigrations() > 0) {
            $this->components->error('The database is not ready. Run "php artisan migrate --force" first.');

            return self::FAILURE;
        }
        if (User::query()->withoutGlobalScopes()->where('is_platform_admin', true)->exists()) {
            $this->components->error('This server is already set up: it has a platform admin. Nothing was changed.');

            return self::FAILURE;
        }

        $data = [
            'admin_name' => $this->answer('admin-name', 'Name of the person who looks after the server'),
            'admin_email' => mb_strtolower($this->answer('admin-email', 'Their e-mail address')),
            'shop' => $this->answer('shop', 'Name of the shop'),
            'owner_name' => $this->answer('owner-name', 'Name of the shop owner'),
            'owner_email' => mb_strtolower($this->answer('owner-email', 'E-mail address of the owner (another one than above)')),
            'currency' => mb_strtoupper((string) ($this->option('currency') ?: config('pos.default_currency'))),
            'timezone' => (string) ($this->option('timezone') ?: config('pos.default_timezone')),
            'admin_password' => $this->newPassword('Password of the platform admin'),
            'owner_password' => $this->newPassword('Password of the shop owner'),
        ];

        $validator = Validator::make($data, [
            'admin_name' => ['required', 'string', 'max:255'],
            'admin_email' => ['required', 'email:rfc', 'max:255', 'unique:users,email', 'different:owner_email'],
            'shop' => ['required', 'string', 'max:255'],
            'owner_name' => ['required', 'string', 'max:255'],
            'owner_email' => ['required', 'email:rfc', 'max:255', 'unique:users,email'],
            'currency' => ['required', 'regex:/^[A-Z]{3}$/'],
            'timezone' => ['required', 'timezone:all'],
            'admin_password' => ['required', Password::defaults()],
            'owner_password' => ['required', Password::defaults(), 'different:admin_password'],
        ]);
        if ($validator->fails()) {
            $this->components->error('Nothing was created:');
            $this->components->bulletList($validator->errors()->all());

            return self::FAILURE;
        }

        // Both or neither: a half-done setup could not be repeated.
        DB::transaction(function () use ($data, $createAdmin, $provision) {
            $provision(new ProvisionOrganizationData(
                organizationName: $data['shop'],
                adminName: $data['owner_name'],
                adminEmail: $data['owner_email'],
                adminPassword: $data['owner_password'],
                currency: $data['currency'],
                timezone: $data['timezone'],
            ));
            $createAdmin($data['admin_name'], $data['admin_email'], $data['admin_password']);
        });

        $this->components->info("\"{$data['shop']}\" is ready.");
        $url = rtrim((string) config('pos.frontend_url'), '/').'/admin';
        $shown = fn (string $key) => $this->input->isInteractive() ? 'the password you entered' : $data[$key];
        $this->components->twoColumnDetail('Sign in at', $url);
        $this->components->twoColumnDetail('Shop owner: '.$data['owner_email'], $shown('owner_password'));
        $this->components->twoColumnDetail('Platform admin: '.$data['admin_email'], $shown('admin_password'));
        if (! $this->input->isInteractive()) {
            $this->components->warn('The passwords are not shown again. Change them after the first sign-in.');
        }

        $this->components->info('Next: start the scheduler (php artisan schedule:run every minute) and a queue worker, then run "php artisan pos:status" again.');
        // What is left to set up. It is a list for the operator, not a failed installation.
        $this->call('pos:status');

        return self::SUCCESS;
    }

    private function answer(string $option, string $question): string
    {
        $given = trim((string) $this->option($option));

        return $given !== '' || ! $this->input->isInteractive() ? $given : trim((string) $this->ask($question));
    }

    private function newPassword(string $question): string
    {
        return $this->input->isInteractive() ? (string) $this->secret($question) : Str::password(20, symbols: false);
    }
}
