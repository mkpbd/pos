<?php

namespace App\Modules\System\Tests\Feature;

use App\Modules\Organizations\Infrastructure\Models\Organization;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Infrastructure\Models\Permission;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * OPS1: `pos:install`, and the warnings about an installation or an update that is not finished.
 */
class InstallationTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    private const ANSWERS = [
        '--admin-name' => 'Server Admin', '--admin-email' => 'Admin@Shop.example', '--shop' => 'Corner Shop',
        '--owner-name' => 'Shop Owner', '--owner-email' => 'owner@shop.example', '--currency' => 'bdt', '--timezone' => 'Asia/Dhaka',
    ];

    /**
     * @return list<string>
     */
    private function warnings(): array
    {
        $this->actingAsUser(User::factory()->platformAdmin()->create());

        return array_column($this->getJson('/api/v1/platform/system/status')->assertOk()->json('data.warnings'), 'code');
    }

    public function test_install_asks_for_the_passwords_and_creates_the_admin_and_the_shop(): void
    {
        $this->artisan('pos:install', self::ANSWERS)
            ->expectsQuestion('Password of the platform admin', 'Server-Pass-1')
            ->expectsQuestion('Password of the shop owner', 'Owner-Pass-22')
            ->doesntExpectOutputToContain('Server-Pass-1')
            ->assertSuccessful();

        $admin = User::query()->withoutGlobalScopes()->where('email', 'admin@shop.example')->sole();
        $this->assertTrue($admin->is_platform_admin);
        $this->assertNull($admin->organization_id);
        $this->assertTrue(Hash::check('Server-Pass-1', $admin->password));
        $shop = Organization::query()->sole();
        $this->assertSame(['Corner Shop', 'BDT', 'Asia/Dhaka'], [$shop->name, $shop->base_currency, $shop->timezone]);
        $owner = User::query()->withoutGlobalScopes()->where('email', 'owner@shop.example')->sole();
        $this->assertSame([$shop->id, false], [$owner->organization_id, $owner->is_platform_admin]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'user.created', 'subject_id' => $admin->id]);

        $this->assertTrue(Hash::check('Owner-Pass-22', $owner->password));
        $this->actingAsUser($owner);
        $this->getJson('/api/v1/users')->assertOk();
    }

    public function test_without_a_terminal_the_passwords_are_made_and_shown_once(): void
    {
        $this->artisan('pos:install', [...self::ANSWERS, '--no-interaction' => true])
            ->expectsOutputToContain('The passwords are not shown again')
            ->assertSuccessful();

        $this->assertSame(2, User::query()->withoutGlobalScopes()->count());
    }

    public function test_a_server_that_has_a_platform_admin_is_refused(): void
    {
        User::factory()->platformAdmin()->create();

        $this->artisan('pos:install', [...self::ANSWERS, '--no-interaction' => true])
            ->expectsOutputToContain('already set up')->assertFailed();

        $this->assertSame(1, User::query()->withoutGlobalScopes()->count());
        $this->assertSame(0, Organization::query()->count());
    }

    public function test_wrong_answers_create_nothing(): void
    {
        foreach ([['--owner-email' => 'admin@shop.example'], ['--shop' => ''], ['--timezone' => 'Moon/Base'], ['--admin-email' => 'nobody']] as $wrong) {
            $this->artisan('pos:install', [...self::ANSWERS, ...$wrong, '--no-interaction' => true])
                ->expectsOutputToContain('Nothing was created')->assertFailed();
        }
        $this->artisan('pos:install', self::ANSWERS)
            ->expectsQuestion('Password of the platform admin', 'short')
            ->expectsQuestion('Password of the shop owner', 'Owner-Pass-22')
            ->assertFailed();

        $this->assertSame(0, User::query()->withoutGlobalScopes()->count());
        $this->assertSame(0, Organization::query()->count());
    }

    public function test_status_warns_about_migrations_and_permissions_that_an_update_left_out(): void
    {
        $this->artisan('pos:permissions:sync');
        $this->assertEmpty(array_intersect(['MIGRATIONS_PENDING', 'PERMISSIONS_MISSING'], $this->warnings()));

        DB::table('migrations')->where('migration', 'like', '%_add_files_to_system_backups')->delete();
        Permission::query()->whereKey('sales.view')->delete();

        $this->assertEmpty(array_diff(['MIGRATIONS_PENDING', 'PERMISSIONS_MISSING'], $this->warnings()));
        $this->artisan('pos:status')->expectsOutputToContain('MIGRATIONS_PENDING')->assertFailed();
    }

    public function test_an_empty_database_gets_a_clear_answer(): void
    {
        Schema::drop('migrations');

        $this->artisan('pos:install', ['--no-interaction' => true])->expectsOutputToContain('php artisan migrate --force')->assertFailed();
        $this->assertSame(0, User::query()->count());
    }

    public function test_right_after_an_update_nobody_is_told_to_set_up_the_scheduler_again(): void
    {
        config(['queue.default' => 'database']);
        $both = ['SCHEDULER_STALE', 'QUEUE_STALE'];
        $this->assertEmpty(array_diff($both, $this->warnings()), 'a developer is told at once');

        $this->app['env'] = 'production';
        Cache::flush();
        $this->assertEmpty(array_intersect($both, $this->warnings()));
        $this->travel(301)->seconds();
        $this->assertEmpty(array_diff($both, $this->warnings()));
    }

    public function test_status_warns_about_an_old_web_app_and_open_demo_accounts_in_production(): void
    {
        $frontend = str_replace('\\', '/', sys_get_temp_dir()).'/pos-web-'.Str::lower(Str::random(8));
        $this->beforeApplicationDestroyed(fn () => File::deleteDirectory($frontend));
        File::ensureDirectoryExists($frontend.'/src/app');
        File::ensureDirectoryExists($frontend.'/dist');
        file_put_contents($frontend.'/src/app/main.tsx', '');
        file_put_contents($frontend.'/dist/index.html', '');
        touch($frontend.'/src/app/main.tsx', now()->subHour()->getTimestamp());
        touch($frontend.'/dist/index.html', now()->subMinutes(30)->getTimestamp());
        config(['pos.frontend_path' => $frontend]);
        User::factory()->create(['email' => 'cashier@demo.test', 'password' => 'password']);
        User::factory()->create(['email' => 'owner@demo.test', 'password' => 'Changed-Since-1']);
        User::factory()->create(['email' => 'owner@mati.test', 'password' => 'password']);
        User::factory()->create(['email' => 'manager@demo.test', 'password' => 'password', 'status' => 'inactive']);
        User::factory()->create(['email' => 'real@example.com', 'password' => 'password']);
        $both = ['WEB_APP_OLD', 'DEMO_ACCOUNTS'];
        $this->assertEmpty(array_intersect($both, $this->warnings()), 'a developer sees neither');

        $this->app['env'] = 'production';
        $this->assertSame(['DEMO_ACCOUNTS'], array_values(array_intersect($both, $this->warnings())));
        $message = collect($this->getJson('/api/v1/platform/system/status')->json('data.warnings'))->firstWhere('code', 'DEMO_ACCOUNTS')['message'];
        $this->assertStringContainsString('cashier@demo.test, owner@mati.test.', $message);
        foreach (['owner@demo.test', 'manager@demo.test', 'real@example.com'] as $closed) {
            $this->assertStringNotContainsString($closed, $message);
        }
        User::query()->where('email', 'cashier@demo.test')->sole()->update(['password' => 'Changed-Since-2']);
        $message = collect($this->getJson('/api/v1/platform/system/status')->json('data.warnings'))->firstWhere('code', 'DEMO_ACCOUNTS')['message'];
        $this->assertStringNotContainsString('cashier@demo.test', $message);

        touch($frontend.'/src/app/main.tsx', now()->getTimestamp());
        clearstatcache();
        $this->assertContains('WEB_APP_OLD', $this->warnings());

        // Built somewhere else: only the build is here, so there is nothing to compare.
        File::deleteDirectory($frontend.'/src');
        $this->assertNotContains('WEB_APP_OLD', $this->warnings());
    }
}
