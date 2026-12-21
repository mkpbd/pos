<?php

namespace App\Modules\Promotions\Tests\Feature;

use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Promotions\Tests\Concerns\BuildsPromotions;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\TestCase;

/**
 * MK-01: a till promotion applies at every branch's till, so changing one needs access to every
 * branch. Online-only promotions stay open to everyone with promotions.manage.
 */
class TillPromotionAccessTest extends TestCase
{
    use BuildsCheckout, BuildsOnlineCatalog, BuildsPromotions, InteractsWithTenancy, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    /**
     * @param  list<string>  $channels
     * @return array<string, mixed>
     */
    private function body(array $channels, array $overrides = []): array
    {
        return $overrides + ['name' => 'Offer', 'type' => 'percent', 'value' => '10', 'scope' => 'order', 'trigger' => 'automatic', 'channels' => $channels];
    }

    public function test_branch_limited_staff_cannot_change_till_promotions(): void
    {
        $org = $this->tenant['organization'];
        $till = $this->makePromotion($org, ['name' => 'Till 10', 'type' => 'percent', 'value' => '10', 'channels' => ['till'], 'trigger' => 'coupon']);
        $tillCoupon = $this->makeCoupon($org, $till, 'TILL10');
        $both = $this->makePromotion($org, ['name' => 'Both 5', 'type' => 'percent', 'value' => '5', 'channels' => ['online', 'till']]);
        $online = $this->makePromotion($org, ['name' => 'Web 5', 'type' => 'percent', 'value' => '5', 'channels' => ['online'], 'trigger' => 'coupon']);
        $onlineCoupon = $this->makeCoupon($org, $online, 'WEB5');

        $b2 = $this->createBranch($org, 'B2');
        $this->actingAsUser($this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$b2->id]));

        // Creating.
        $this->postJson('/api/v1/promotions', $this->body(['till']))->assertForbidden()
            ->assertJsonPath('error.code', 'TILL_PROMOTION_FORBIDDEN')
            ->assertJsonPath('error.message', 'Only someone with access to every branch can change promotions that apply at the till.');
        $this->postJson('/api/v1/promotions', $this->body(['online', 'till']))->assertForbidden();
        $this->postJson('/api/v1/promotions', $this->body(['online']))->assertCreated();
        // No channels sent: online only (the default).
        $this->postJson('/api/v1/promotions', array_diff_key($this->body([]), ['channels' => true]))->assertCreated()->assertJsonPath('data.channels', ['online']);

        // Changing and deleting a till promotion (removing till included).
        $this->patchJson("/api/v1/promotions/{$till->id}", ['value' => '90'])->assertForbidden();
        $this->patchJson("/api/v1/promotions/{$both->id}", ['channels' => ['online']])->assertForbidden();
        $this->patchJson("/api/v1/promotions/{$both->id}", ['is_active' => false])->assertForbidden();
        $this->deleteJson("/api/v1/promotions/{$both->id}")->assertForbidden();

        // Its coupon codes.
        $this->postJson("/api/v1/promotions/{$till->id}/coupons", ['code' => 'MORE10'])->assertForbidden();
        $this->patchJson("/api/v1/coupons/{$tillCoupon->id}", ['is_active' => false])->assertForbidden();
        $this->deleteJson("/api/v1/coupons/{$tillCoupon->id}")->assertForbidden();

        // Adding the till to an online promotion.
        $this->patchJson("/api/v1/promotions/{$online->id}", ['channels' => ['online', 'till']])->assertForbidden();

        // Online-only promotions and their codes stay open.
        $this->patchJson("/api/v1/promotions/{$online->id}", ['value' => '7'])->assertOk()->assertJsonPath('data.value', '7.00');
        $this->postJson("/api/v1/promotions/{$online->id}/coupons", ['code' => 'WEB7'])->assertCreated();
        $this->patchJson("/api/v1/coupons/{$onlineCoupon->id}", ['usage_limit' => 5])->assertOk();
        $this->deleteJson("/api/v1/coupons/{$onlineCoupon->id}")->assertNoContent();

        // Till promotions stay visible (read-only).
        $this->getJson("/api/v1/promotions/{$till->id}")->assertOk()->assertJsonPath('data.channels', ['till']);
        $this->getJson("/api/v1/promotions/{$till->id}/coupons")->assertOk()->assertJsonPath('data.0.code', 'TILL10');
        $this->assertContains('Till 10', array_column($this->getJson('/api/v1/promotions')->assertOk()->json('data'), 'name'));

        // Nothing changed.
        $this->assertSame(['10.00', ['till'], true], [$till->fresh()->value, $till->fresh()->channels, $tillCoupon->fresh()->is_active]);
        $this->assertSame([['online', 'till'], true], [$both->fresh()->channels, $both->fresh()->is_active]);
        $this->assertSame(['online'], $online->fresh()->channels);
    }

    public function test_staff_with_every_branch_can_change_till_promotions(): void
    {
        $org = $this->tenant['organization'];
        $b2 = $this->createBranch($org, 'B2');
        $manager = $this->createUserWithRole($org, SystemRole::OnlineStoreManager, [$b2->id]);
        $this->actingAsUser($this->tenant['admin']);
        $this->patchJson("/api/v1/users/{$manager->id}", ['permission_overrides' => [['permission' => 'branches.access_all', 'effect' => 'grant']]])->assertOk();

        $this->actingAsUser(User::query()->withoutGlobalScopes()->findOrFail($manager->id));
        $id = $this->postJson('/api/v1/promotions', $this->body(['online', 'till'], ['trigger' => 'coupon']))->assertCreated()->json('data.id');
        $this->patchJson("/api/v1/promotions/{$id}", ['value' => '15'])->assertOk();
        $coupon = $this->postJson("/api/v1/promotions/{$id}/coupons", ['code' => 'ALL15'])->assertCreated()->json('data.0.id');
        $this->patchJson("/api/v1/coupons/{$coupon}", ['is_active' => false])->assertOk();
        $this->deleteJson("/api/v1/coupons/{$coupon}")->assertNoContent();
        $this->deleteJson("/api/v1/promotions/{$id}")->assertNoContent();

        // The Organization Admin too.
        $this->actingAsUser($this->tenant['admin']);
        $this->postJson('/api/v1/promotions', $this->body(['till']))->assertCreated();
    }
}
