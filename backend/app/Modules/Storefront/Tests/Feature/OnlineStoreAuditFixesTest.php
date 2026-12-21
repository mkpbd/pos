<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\Branches\Infrastructure\Models\Store;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Module audit 12 (docs/audit/modules/online-store-audit.md): OS-01 reserved hosts, OS-02
 * fulfilment store and pickup points follow the user's branches.
 */
class OnlineStoreAuditFixesTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    /** @var array<string, mixed> */
    private array $shop;

    protected function setUp(): void
    {
        parent::setUp();
        $this->shop = $this->openStore('Shop A', 'shop-a.example.test');
    }

    public function test_the_platforms_own_hosts_cannot_be_a_shop_domain(): void
    {
        config(['app.url' => 'https://pos.example.com', 'pos.frontend_url' => 'https://admin.example.net', 'sanctum.stateful' => ['localhost:3000', '127.0.0.1:8000', '::1'], 'pos.reserved_hosts' => ['Platform.Example.org']]);
        $refused = ['pos.example.com', 'www.pos.example.com', 'admin.example.net', 'platform.example.org', 'a.b.platform.example.org'];
        foreach ($refused as $host) {
            $this->postJson('/api/v1/storefront/domains', ['host' => $host])->assertUnprocessable()->assertJsonValidationErrors('host', 'error.details');
        }
        // Names that only look alike stay free, and loopback names (local development) are never platform hosts.
        foreach (['example.com', 'mypos.example.com', 'notlocalhost', 'shop.example.net', 'kids.shop.localhost', '127.0.0.1'] as $host) {
            $this->postJson('/api/v1/storefront/domains', ['host' => $host])->assertCreated();
        }
        $this->get('http://pos.example.com/')->assertNotFound();

        // A single-shop install: the platform's hosts are its own; the extra list still applies.
        config(['pos.store_on_app_host' => true]);
        $this->postJson('/api/v1/storefront/domains', ['host' => 'pos.example.com'])->assertCreated();
        $this->postJson('/api/v1/storefront/domains', ['host' => 'www.pos.example.com'])->assertCreated();
        $this->postJson('/api/v1/storefront/domains', ['host' => 'platform.example.org'])->assertUnprocessable();
    }

    public function test_changing_the_fulfilment_store_needs_every_branch(): void
    {
        $org = $this->shop['organization'];
        $b2 = $this->createBranch($org, 'B2');
        $b2Store = Store::query()->withoutGlobalScopes()->where('branch_id', $b2->id)->firstOrFail();
        $main = $this->shop['store']->id;

        $limited = $this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$b2->id]);
        $this->actingAsUser($limited);
        $this->patchJson('/api/v1/storefront/settings', ['fulfilment_store_id' => $b2Store->id])->assertForbidden();
        $this->patchJson('/api/v1/storefront/settings', ['fulfilment_store_id' => null])->assertForbidden();
        // The settings form sends the current value back: not a change.
        $this->patchJson('/api/v1/storefront/settings', ['fulfilment_store_id' => strtoupper($main), 'site_name' => 'Shop A+'])->assertOk()->assertJsonPath('data.site_name', 'Shop A+');

        $this->actingAsUser($this->shop['admin']);
        $this->patchJson("/api/v1/users/{$limited->id}", ['permission_overrides' => [['permission' => 'branches.access_all', 'effect' => 'grant']]])->assertOk();
        $this->actingAsUser(User::query()->withoutGlobalScopes()->findOrFail($limited->id));
        $this->patchJson('/api/v1/storefront/settings', ['fulfilment_store_id' => $b2Store->id])->assertOk()->assertJsonPath('data.fulfilment_store_id', $b2Store->id);
    }

    public function test_pickup_points_follow_the_users_branches(): void
    {
        $org = $this->shop['organization'];
        $b2 = $this->createBranch($org, 'B2');
        $b2Store = Store::query()->withoutGlobalScopes()->where('branch_id', $b2->id)->firstOrFail();
        $mainPoint = $this->postJson('/api/v1/shipping/pickup-points', ['store_id' => $this->shop['store']->id, 'name' => 'Main counter'])->assertCreated()->json('data.id');

        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$b2->id]));
        $this->postJson('/api/v1/shipping/pickup-points', ['store_id' => $this->shop['store']->id, 'name' => 'Not mine'])->assertForbidden();
        $own = $this->postJson('/api/v1/shipping/pickup-points', ['store_id' => $b2Store->id, 'name' => 'B2 counter'])->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/shipping/pickup-points/{$own}", ['name' => 'B2 front desk'])->assertOk();
        $this->patchJson("/api/v1/shipping/pickup-points/{$mainPoint}", ['name' => 'Taken over'])->assertForbidden();
        $this->deleteJson("/api/v1/shipping/pickup-points/{$mainPoint}")->assertForbidden();
        // Reading them all stays open (the checkout options and the web order page need them).
        $this->assertCount(2, $this->getJson('/api/v1/shipping/pickup-points')->assertOk()->json('data.pickup_points'));
        $this->deleteJson("/api/v1/shipping/pickup-points/{$own}")->assertNoContent();
    }
}
