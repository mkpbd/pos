<?php

namespace App\Modules\Orders\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * CB1 / CB3: a checkout design made of parts — goes live only with every part an order needs,
 * shown to everyone — and the store's own inputs on it, checked against the published design
 * when the order is placed and kept on the order; drafts, other organizations and the standard
 * page never matter.
 */
class CheckoutDesignPartsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        $this->buildShop();
    }

    /**
     * @param  list<array<string, mixed>>  $extra
     * @param  list<string>  $without
     * @return array<string, mixed>
     */
    private static function design(array $extra = [], array $without = []): array
    {
        $parts = array_map(fn (string $type) => ['id' => 'e_'.$type, 'type' => $type], array_values(array_diff(ElementRegistry::CHECKOUT_REQUIRED, $without)));

        return ['schema_version' => 1, 'sections' => [['id' => 's_main', 'type' => 'section', 'columns' => [
            ['id' => 'c_main', 'width' => ['base' => 100], 'elements' => [...$parts, ...$extra]],
        ]]]];
    }

    /**
     * @param  array<string, mixed>  $props
     * @param  array<string, mixed>  $node
     * @return array<string, mixed>
     */
    private static function input(string $id, array $props, array $node = []): array
    {
        return $node + ['id' => $id, 'type' => 'checkout_field', 'props' => $props];
    }

    private function document(): string
    {
        $this->actingAsUser($this->tenant['admin']);

        return $this->postJson(self::DOCS, ['kind' => 'page', 'key' => 'template:checkout', 'title' => 'Checkout', 'from' => 'blank'])->assertCreated()->json('data.id');
    }

    /**
     * @param  array<string, mixed>  $content
     */
    private function save(string $id, array $content): TestResponse
    {
        $this->actingAsUser($this->tenant['admin']);

        return $this->putJson(self::DOCS."/{$id}/draft", ['revision' => $this->getJson(self::DOCS."/{$id}")->json('data.draft_revision'), 'content' => $content]);
    }

    /**
     * @param  array<string, mixed>  $content
     */
    private function publishDesign(string $id, array $content): int
    {
        $this->save($id, $content)->assertOk();
        $number = $this->postJson(self::DOCS."/{$id}/publish")->assertOk()->json('data.published.number');
        $this->asVisitor();

        return $number;
    }

    /**
     * @param  array<string, mixed>|null  $design
     */
    private function order(?array $design): TestResponse
    {
        return $this->placeOrder($this->checkoutBody('510.00', $design === null ? [] : ['checkout_design' => $design]));
    }

    /**
     * @return list<array<string, mixed>>|null
     */
    private function kept(TestResponse $placed): ?array
    {
        $stored = DB::table('orders')->where('number', $placed->assertCreated()->json('data.order.number'))->value('custom_fields');

        return $stored === null ? null : json_decode($stored, true);
    }

    public function test_a_design_of_parts_goes_live_only_when_everyone_can_order(): void
    {
        $id = $this->document();
        foreach (ElementRegistry::CHECKOUT_REQUIRED as $part) {
            $this->save($id, self::design([], [$part]))->assertOk();
            $this->postJson(self::DOCS."/{$id}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_MISSING')->assertJsonPath('error.details.element', $part);
            $issues = $this->postJson(self::DOCS."/{$id}/check")->assertOk()->json('data.issues');
            $this->assertContains(['TEMPLATE_CORE_MISSING', 'error', $part], array_map(fn (array $i) => [$i['code'], $i['severity'], $i['details']['element'] ?? null], $issues));
        }

        $hidden = self::design();
        $hidden['sections'][0]['columns'][0]['elements'][3]['hidden'] = true;
        $this->save($id, $hidden)->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_MISSING')->assertJsonPath('error.details.node_id', 'e_checkout_payment');

        // A part, or an input an order needs, that not everyone sees.
        $phones = ['visibility' => ['desktop' => true, 'tablet' => true, 'mobile' => false]];
        $conditional = self::design();
        $conditional['sections'][0]['columns'][0]['elements'][5] += $phones;
        $cases = [
            'e_checkout_submit' => $conditional,
            'e_ask' => self::design([self::input('e_ask', ['label' => 'Floor', 'required' => true], $phones)]),
            'e_extra' => self::design([['id' => 'e_extra', 'type' => 'checkout_extra'] + $phones]),
        ];
        foreach ($cases as $node => $content) {
            $this->save($id, $content)->assertOk();
            $this->postJson(self::DOCS."/{$id}/publish")->assertUnprocessable()->assertJsonPath('error.code', 'TEMPLATE_CORE_CONDITIONAL')->assertJsonPath('error.details.node_id', $node);
            $issues = array_column($this->postJson(self::DOCS."/{$id}/check")->json('data.issues'), null, 'code');
            $this->assertSame(['error', $node], [$issues['TEMPLATE_CORE_CONDITIONAL']['severity'], $issues['TEMPLATE_CORE_CONDITIONAL']['node_id']]);
        }

        // An input nobody has to fill in, or a hidden one, may.
        $this->assertSame(1, $this->publishDesign($id, self::design([
            self::input('e_ask', ['label' => 'Floor'], $phones),
            self::input('e_off', ['label' => 'Door', 'required' => true], $phones + ['hidden' => true]),
        ])));
        $payload = $this->browse('GET', $this->storeUrl('builder/templates/checkout'))->assertOk()->json('data');
        $this->assertSame(1, $payload['document']['version']);
        $this->assertSame([...ElementRegistry::CHECKOUT_REQUIRED, 'checkout_field'], array_column($payload['sections'][0]['columns'][0]['elements'], 'type'));
    }

    public function test_answers_to_the_designs_inputs_are_checked_and_kept_on_the_order(): void
    {
        $this->actingAsUser($this->tenant['admin']);
        $own = $this->patchJson('/api/v1/storefront/settings', ['checkout_custom_fields' => [['label' => 'Landmark', 'type' => 'text']]])->assertOk()->json('data.checkout_custom_fields.0.key');
        $id = $this->document();
        $slots = [['id' => 'o_am', 'label' => 'Morning'], ['id' => 'o_pm', 'label' => 'Evening']];
        $version = $this->publishDesign($id, self::design([
            self::input('e_gift', ['label' => 'Gift message', 'min_length' => 3, 'max_length' => 20]),
            self::input('e_slot', ['kind' => 'radio', 'label' => 'Delivery time', 'required' => true, 'options' => $slots]),
            self::input('e_days', ['kind' => 'checkboxes', 'label' => 'Days', 'options' => $slots]),
            self::input('e_call', ['kind' => 'time', 'label' => 'Call at']),
            self::input('e_floor', ['kind' => 'number', 'label' => 'Floor', 'min' => 0, 'max' => 30]),
            self::input('e_agree', ['kind' => 'checkbox', 'label' => 'Call me first']),
            self::input('e_from', ['kind' => 'hidden', 'label' => 'Campaign', 'default_value' => 'Eid']),
            self::input('e_promise', ['label' => 'Promise', 'read_only' => true, 'default_value' => 'Same-day']),
            self::input('e_gone', ['label' => 'Switched off', 'required' => true], ['hidden' => true]),
        ]));
        $this->addToCart('SHIRT', 1);

        $this->order(['version' => $version, 'fields' => ['e_gift' => 'Hi', 'e_days' => ['o_xx'], 'e_call' => '25:00', 'e_floor' => '31']])->assertStatus(422)
            ->assertJsonValidationErrors(array_map(fn (string $key) => "checkout_design.fields.{$key}", ['e_gift', 'e_slot', 'e_days', 'e_call', 'e_floor']), 'error.details')
            ->assertJsonMissingValidationErrors(['checkout_design.fields.e_gone', 'checkout_design.fields.e_from'], 'error.details');
        $this->assertSame(0, DB::table('orders')->count());

        $placed = $this->placeOrder($this->checkoutBody('510.00', ['custom_fields' => [$own => 'Near the mosque'], 'checkout_design' => ['version' => $version, 'fields' => [
            'e_gift' => ' <b>Eid Mubarak</b> ', 'e_slot' => 'o_pm', 'e_days' => ['o_pm', 'o_am'], 'e_call' => '18:30', 'e_floor' => '07', 'e_agree' => true,
            // Not the shopper's to decide, not on the page, not in the design.
            'e_from' => 'Hacked', 'e_promise' => 'Free', 'e_gone' => 'x', 'e_else' => 'x',
        ]]]));
        $this->assertEquals([
            ['key' => $own, 'label' => 'Landmark', 'type' => 'text', 'value' => 'Near the mosque'],
            ['key' => 'e_gift', 'label' => 'Gift message', 'type' => 'text', 'value' => 'Eid Mubarak'],
            ['key' => 'e_slot', 'label' => 'Delivery time', 'type' => 'radio', 'value' => 'Evening'],
            ['key' => 'e_days', 'label' => 'Days', 'type' => 'checkboxes', 'value' => 'Morning, Evening'],
            ['key' => 'e_call', 'label' => 'Call at', 'type' => 'time', 'value' => '18:30'],
            ['key' => 'e_floor', 'label' => 'Floor', 'type' => 'number', 'value' => '7'],
            ['key' => 'e_agree', 'label' => 'Call me first', 'type' => 'checkbox', 'value' => 'Yes'],
            ['key' => 'e_from', 'label' => 'Campaign', 'type' => 'hidden', 'value' => 'Eid'],
            ['key' => 'e_promise', 'label' => 'Promise', 'type' => 'text', 'value' => 'Same-day'],
        ], $this->kept($placed));

        // Staff see them with the order, like the settings' own fields.
        $this->actingAsUser($this->tenant['admin']);
        $order = (string) DB::table('orders')->value('id');
        $this->getJson("/api/v1/web-orders/{$order}")->assertOk()->assertJsonCount(9, 'data.custom_fields')
            ->assertJsonPath('data.custom_fields.2', ['label' => 'Delivery time', 'value' => 'Evening']);
    }

    public function test_only_the_design_online_now_can_hold_an_order_back(): void
    {
        $id = $this->document();
        $ask = self::input('e_ask', ['label' => 'Floor', 'required' => true]);
        $campaign = self::input('e_from', ['kind' => 'hidden', 'label' => 'Campaign', 'default_value' => 'Eid']);
        $this->addToCart('SHIRT', 2);

        // A draft is nobody's checkout yet.
        $this->save($id, self::design([$ask, $campaign]))->assertOk();
        $this->asVisitor();
        $this->assertNull($this->kept($this->placeOrder($this->checkoutBody('960.00', ['checkout_design' => ['version' => 1, 'fields' => ['e_ask' => '3']]]))));

        $version = $this->publishDesign($id, self::design([$ask, $campaign]));
        $this->addToCart('SHIRT', 1);
        $this->order(['version' => $version, 'fields' => []])->assertStatus(422)->assertJsonValidationErrors(['checkout_design.fields.e_ask'], 'error.details');
        // The standard page (the design could not be loaded): the shopper never saw the question.
        $this->assertNull($this->kept($this->order(null)));
        // An older design: what was answered counts, what was not asked does not.
        $this->addToCart('SHIRT', 1);
        $this->assertSame(['e_ask'], array_column($this->kept($this->order(['version' => $version - 1, 'fields' => ['e_ask' => '3']])), 'key'));

        // Taken off the store: the standard checkout again.
        $this->actingAsUser($this->tenant['admin']);
        $this->postJson(self::DOCS."/{$id}/unpublish")->assertOk();
        $this->asVisitor();
        $this->addToCart('SHIRT', 1);
        $this->assertNull($this->kept($this->order(['version' => $version, 'fields' => ['e_ask' => '3']])));
    }

    public function test_another_stores_design_never_counts(): void
    {
        $mine = $this->tenant;
        $other = $this->openStore('Tiny Shop', 'tiny.test');
        $this->tenant = $other;
        $version = $this->publishDesign($this->document(), self::design([self::input('e_ask', ['label' => 'Floor', 'required' => true])]));
        $this->tenant = $mine;

        $this->asVisitor();
        $this->addToCart('SHIRT', 1);
        $this->assertNull($this->kept($this->order(['version' => $version, 'fields' => ['e_ask' => 'theirs']])));
    }
}
