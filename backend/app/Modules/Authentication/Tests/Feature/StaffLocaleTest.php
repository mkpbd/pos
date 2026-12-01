<?php

namespace App\Modules\Authentication\Tests\Feature;

use App\Modules\Audit\Infrastructure\Models\AuditLog;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * BN1 §1: a staff user's admin language (`users.locale`), `PATCH /profile/locale`, and the
 * server's validation messages in that language (sign-in routes: `X-Locale`). The storefront,
 * jobs and stored data are not affected.
 */
class StaffLocaleTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    /** The locale a dispatched job ran in (closure jobs are serialized: no references). */
    public static ?string $jobLocale = null;

    public function test_a_user_changes_their_own_locale_and_it_is_audited(): void
    {
        ['admin' => $admin, 'organization' => $org, 'branch' => $branch] = $this->provisionTenant();
        $cashier = $this->createUserWithRole($org, SystemRole::Cashier, [$branch->id]);
        $this->assertSame('en', $admin->fresh()->locale);

        $this->patchJson('/api/v1/profile/locale', ['locale' => 'bn'])->assertUnauthorized();

        $this->actingAsUser($admin);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.locale', 'en')->assertJsonPath('data.user.locale', 'en');

        $this->patchJson('/api/v1/profile/locale', ['locale' => 'fr'])->assertStatus(422)->assertJsonValidationErrors('locale', 'error.details');
        $this->patchJson('/api/v1/profile/locale', [])->assertStatus(422)->assertJsonValidationErrors('locale', 'error.details');
        // Own row only: there is no way to name another user.
        $this->patchJson('/api/v1/profile/locale', ['locale' => 'bn', 'user_id' => $cashier->id])
            ->assertOk()->assertJsonPath('data', ['locale' => 'bn']);
        $this->assertSame('bn', $admin->fresh()->locale);
        $this->assertSame('en', $cashier->fresh()->locale);

        $this->actingAsUser($admin);
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.locale', 'bn')->assertJsonPath('data.user.locale', 'bn');
        $this->getJson("/api/v1/users/{$admin->id}")->assertOk()->assertJsonPath('data.locale', 'bn');

        // The same language again changes nothing and is not audited.
        $this->patchJson('/api/v1/profile/locale', ['locale' => 'bn'])->assertOk()->assertJsonPath('data.locale', 'bn');

        $audit = AuditLog::query()->withoutGlobalScopes()->where('action', 'user.locale_changed')->get();
        $this->assertCount(1, $audit);
        $this->assertSame([$admin->id, $admin->id, ['locale' => 'en'], ['locale' => 'bn']], [
            $audit[0]->subject_id, $audit[0]->user_id, $audit[0]->old_values, $audit[0]->new_values,
        ]);
    }

    public function test_the_database_only_accepts_en_or_bn(): void
    {
        ['admin' => $admin] = $this->provisionTenant();

        $this->expectException(QueryException::class);
        DB::table('users')->where('id', $admin->id)->update(['locale' => 'fr']);
    }

    public function test_validation_errors_follow_the_signed_in_users_locale(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $cart = ['store_id' => 'not-a-store', 'lines' => [['variant_id' => 'nope', 'quantity' => '1']]];

        $this->actingAsUser($admin);
        $this->postJson('/api/v1/pos/price', $cart)->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonPath('error.details.store_id.0', 'The store id field must be a valid UUID.')
            ->assertJsonPath('error.details', fn (array $errors) => str_starts_with($errors['lines.0.variant_id'][0], 'The ') && str_ends_with($errors['lines.0.variant_id'][0], 'must be a valid UUID.'));
        // The header is for the sign-in pages only: a signed-in user's stored language wins.
        $this->postJson('/api/v1/pos/price', $cart, ['X-Locale' => 'bn'])->assertStatus(422)
            ->assertJsonPath('error.details.store_id.0', 'The store id field must be a valid UUID.');

        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);
        $this->postJson('/api/v1/pos/price', $cart, ['X-Locale' => 'en'])->assertStatus(422)
            ->assertJsonPath('error.details.store_id.0', 'দোকান একটি সঠিক UUID হতে হবে।')
            ->assertJsonPath('error.details', fn (array $errors) => $errors['lines.0.variant_id'] === ['পণ্য একটি সঠিক UUID হতে হবে।']);
        $this->putJson('/api/v1/profile/pin', ['current_password' => 'password1'])->assertStatus(422)
            ->assertJsonPath('error.details.pin.0', 'PIN দিতে হবে।');
        $this->patchJson('/api/v1/profile/locale', ['locale' => 'fr'])->assertStatus(422)
            ->assertJsonPath('error.details.locale.0', 'বেছে নেওয়া ভাষা সঠিক নয়।');

        // Reset after every request.
        $this->assertSame('en', App::getLocale());
    }

    public function test_the_sign_in_routes_take_the_x_locale_header(): void
    {
        $this->postJson('/api/v1/auth/login', [], ['X-Locale' => 'bn'])->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'ইমেইল দিতে হবে।')
            ->assertJsonPath('error.details.password.0', 'পাসওয়ার্ড দিতে হবে।');
        $this->postJson('/api/v1/auth/forgot-password', ['email' => 'not-an-email'], ['X-Locale' => ' BN '])->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'ইমেইল একটি সঠিক ইমেইল ঠিকানা হতে হবে।');

        $this->postJson('/api/v1/auth/login', [])->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'The email field is required.');
        $this->postJson('/api/v1/auth/login', [], ['X-Locale' => 'fr'])->assertStatus(422)
            ->assertJsonPath('error.details.email.0', 'The email field is required.');
        $this->assertSame('en', App::getLocale());
    }

    public function test_the_storefront_is_unaffected(): void
    {
        ['admin' => $admin] = $this->openStore('Berry Kids', 'shop.example.test');
        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);

        $this->getJson('http://shop.example.test/api/v1/store/geo/districts?division=abc&lang=bn', ['X-Locale' => 'bn'])
            ->assertStatus(422)
            ->assertJsonPath('error.details.division.0', 'The division field must be an integer.');
        $this->assertSame('en', App::getLocale());
    }

    public function test_jobs_run_in_the_default_locale_and_stored_text_does_not_change(): void
    {
        ['admin' => $admin] = $this->provisionTenant();
        $admin->forceFill(['locale' => 'bn'])->save();
        $this->actingAsUser($admin);

        // A job the sync queue runs inside a request of a `bn` user still runs in English.
        App::setLocale('bn');
        self::$jobLocale = null;
        dispatch(function () {
            StaffLocaleTest::$jobLocale = App::getLocale();
        });
        $this->assertSame('en', self::$jobLocale);
        $this->assertSame('bn', App::getLocale());
        App::setLocale('en');

        // What a `bn` user writes is stored as it is written: audit rows keep codes and values.
        $this->putJson('/api/v1/profile/pin', ['current_password' => 'password1', 'pin' => '2580'])->assertNoContent();
        $this->patchJson('/api/v1/profile/locale', ['locale' => 'en'])->assertOk();
        $rows = AuditLog::query()->withoutGlobalScopes()->where('subject_id', $admin->id)
            ->whereIn('action', ['user.pin_set', 'user.locale_changed'])->orderBy('created_at')->get();
        $this->assertSame(['user.pin_set', 'user.locale_changed'], $rows->pluck('action')->all());
        $this->assertSame(['changed' => false], $rows[0]->context);
        $this->assertSame([['locale' => 'bn'], ['locale' => 'en']], [$rows[1]->old_values, $rows[1]->new_values]);
        foreach ($rows as $row) {
            $this->assertFalse((bool) preg_match('/\p{Bengali}/u', (string) json_encode($row->getAttributes(), JSON_UNESCAPED_UNICODE)));
        }
        $this->assertSame('en', App::getLocale());
    }
}
