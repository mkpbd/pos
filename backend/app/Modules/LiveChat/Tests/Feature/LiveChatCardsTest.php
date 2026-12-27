<?php

namespace App\Modules\LiveChat\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Orders\Tests\Concerns\BuildsCheckout;
use App\Modules\Orders\Tests\Concerns\BuildsCustomerOrders;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * LC1b: product and order cards, private pictures, quick replies, opening hours and the chats in
 * My account.
 */
class LiveChatCardsTest extends TestCase
{
    use ActsAsShopper, BuildsCheckout, BuildsCustomerOrders, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const TOKEN = 'guest-token-guest-token-guest-token-guest-1';

    private const SETTINGS = '/api/v1/storefront/live-chat/settings';

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $this->buildShop();
        $this->asStaff();
        $this->patchJson(self::SETTINGS, ['enabled' => true])->assertOk();
        $this->asVisitor();
    }

    private function asStaff(?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->tenant['admin']);
    }

    /** @param array<string, mixed> $body */
    private function say(array $body): TestResponse
    {
        return $this->browse('POST', $this->storeUrl('live-chat/messages'), $body + ['client_id' => (string) Str::uuid(), 'language' => 'en'], ['X-Chat-Token' => self::TOKEN]);
    }

    private function listen(): TestResponse
    {
        return $this->browse('GET', $this->storeUrl('live-chat'), [], ['X-Chat-Token' => self::TOKEN])->assertOk();
    }

    private function guestChat(string $phone = '01712345678'): string
    {
        $this->say(['message' => 'Hello', 'name' => 'Rina', 'phone' => $phone])->assertOk();

        return $this->chatId();
    }

    private function chatId(): string
    {
        return LiveChat::query()->withoutGlobalScopes()->where('token_hash', LiveChat::hashToken(self::TOKEN))->firstOrFail()->id;
    }

    /** @param array<string, mixed> $body */
    private function reply(string $chat, array $body): TestResponse
    {
        return $this->postJson("/api/v1/live-chats/{$chat}/messages", $body + ['client_id' => (string) Str::uuid()]);
    }

    /** @return list<string> */
    private function files(): array
    {
        return Storage::disk('local')->allFiles('live-chat');
    }

    public function test_a_product_card_shows_the_product_as_it_is_now(): void
    {
        $chat = $this->guestChat();
        $this->asStaff();
        $found = $this->getJson('/api/v1/live-chats/products?search=shir')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.name', 'Shirt')->assertJsonPath('data.0.price', '450.00')->assertJsonPath('data.0.in_stock', true)->json('data.0');
        $this->reply($chat, ['product_id' => $found['id']])->assertCreated()->assertJsonPath('data.text', '')
            ->assertJsonPath('data.card.type', 'product')->assertJsonPath('data.card.product.slug', $found['slug']);
        $this->getJson('/api/v1/live-chats')->assertJsonPath('data.0.last_card', 'product')->assertJsonPath('data.0.preview', null);

        $this->asVisitor();
        $this->listen()->assertJsonPath('data.messages.1.card.product.name', 'Shirt')->assertJsonPath('data.messages.0.card', null);

        // Off the web: the card stays, without a product; it cannot be sent again.
        $this->asStaff();
        $this->publish($found['id'], ['is_published' => false]);
        $this->reply($chat, ['product_id' => $found['id']])->assertUnprocessable()->assertJsonValidationErrors(['product_id'], 'error.details');
        $this->asVisitor();
        $this->listen()->assertJsonPath('data.messages.1.card', ['type' => 'product', 'product' => null]);
    }

    public function test_a_message_carries_one_thing_only_and_never_nothing(): void
    {
        $chat = $this->guestChat();
        $this->asStaff();
        $this->reply($chat, [])->assertUnprocessable();
        $this->reply($chat, ['message' => '  '])->assertUnprocessable();
        $this->reply($chat, ['product_id' => (string) Str::uuid(), 'order_id' => (string) Str::uuid()])->assertUnprocessable();
        $this->reply($chat, ['product_id' => (string) Str::uuid()])->assertUnprocessable();
        $this->reply($chat, ['order_id' => (string) Str::uuid()])->assertUnprocessable();
        $this->assertSame(1, LiveChatMessage::query()->withoutGlobalScopes()->count());
    }

    public function test_an_order_of_the_shoppers_own_account_is_shown_whole(): void
    {
        $this->registerShopper(self::HOST);
        $number = $this->customerOrder(['SHIRT' => 1]);
        $this->say(['message' => 'Where is it?'])->assertOk();
        $chat = $this->chatId();
        $this->asStaff();
        $order = $this->getJson("/api/v1/live-chats/{$chat}/orders")->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.number', $number)->assertJsonPath('data.0.items', ['Shirt'])->json('data.0');
        $this->reply($chat, ['order_id' => $order['id'], 'message' => 'Here'])->assertCreated()->assertJsonPath('data.card.order.number', $number);
        $this->listen()->assertJsonPath('data.messages.1.card.order.number', $number)->assertJsonPath('data.messages.1.card.order.own', true)
            ->assertJsonPath('data.messages.1.card.order.status', $order['status']);

        // The status of today, not of then.
        $this->advance($number, 'shipped');
        $this->listen()->assertJsonPath('data.messages.1.card.order.status', 'shipped');
    }

    public function test_a_guest_who_only_typed_the_phone_number_does_not_get_the_order_number(): void
    {
        $number = $this->customerOrder(['SHIRT' => 1]);
        $chat = $this->guestChat();
        $this->asStaff();
        $id = $this->getJson("/api/v1/live-chats/{$chat}/orders")->assertOk()->assertJsonPath('data.0.number', $number)->json('data.0.id');
        $this->reply($chat, ['order_id' => $id])->assertCreated()->assertJsonPath('data.card.order.number', $number);
        $seen = $this->listen()->assertJsonPath('data.messages.1.card.order.number', '…'.substr($number, -3))->assertJsonPath('data.messages.1.card.order.own', false);
        $this->assertStringNotContainsString($number, (string) $seen->getContent());
        $this->assertStringNotContainsString($id, (string) $seen->getContent());
    }

    public function test_only_orders_of_this_person_of_ones_branches_and_with_the_permission(): void
    {
        $this->customerOrder(['SHIRT' => 1]);
        $id = $this->orderModel($this->customerOrder(['JUICE' => 1]))->id;
        $chat = $this->guestChat('01812345678');
        $this->asStaff();
        $this->getJson("/api/v1/live-chats/{$chat}/orders")->assertOk()->assertJsonCount(0, 'data');
        $this->reply($chat, ['order_id' => $id])->assertUnprocessable()->assertJsonValidationErrors(['order_id'], 'error.details');

        DB::table('live_chats')->update(['phone' => '01712345678']);
        $this->getJson("/api/v1/live-chats/{$chat}/orders")->assertJsonCount(2, 'data');

        // Someone who answers chats but may not see web orders.
        $agent = $this->createUserWithRole($this->tenant['organization'], SystemRole::OnlineStoreManager);
        $this->inTenant($this->tenant['organization'], fn () => $agent->roles()->first()->permissions()->detach('web_orders.view'));
        $this->asStaff($agent->fresh());
        $this->getJson("/api/v1/live-chats/{$chat}")->assertOk();
        $this->getJson("/api/v1/live-chats/{$chat}/orders")->assertForbidden();
        $this->reply($chat, ['order_id' => $id])->assertForbidden();
        $this->assertSame(1, LiveChatMessage::query()->withoutGlobalScopes()->count());
    }

    public function test_a_picture_is_kept_private_and_opens_by_its_signed_address(): void
    {
        $picture = UploadedFile::fake()->image('me.jpg', 2000, 1000);
        // Something of the camera in the file must not reach the other side.
        file_put_contents($picture->getRealPath(), substr_replace((string) file_get_contents($picture->getRealPath()), "\xFF\xFE\x00\x0CGPS-SECRET", 2, 0));
        $sent = $this->say(['name' => 'Rina', 'phone' => '01712345678', 'image' => $picture])->assertOk()
            ->assertJsonPath('data.messages.0.text', '')->assertJsonPath('data.messages.0.card.type', 'image')
            ->assertJsonPath('data.messages.0.card.image.width', 1600)->assertJsonPath('data.messages.0.card.image.height', 800);
        $this->assertCount(1, $this->files());
        $this->assertStringNotContainsString('GPS-SECRET', (string) Storage::disk('local')->get($this->files()[0]));

        $url = $sent->json('data.messages.0.card.image.url');
        $this->assertStringStartsWith('/api/v1/live-chat-pictures/', $url);
        $shown = $this->get('http://'.self::HOST.$url)->assertOk();
        $this->assertSame('image/jpeg', $shown->headers->get('Content-Type'));
        $this->assertSame('nosniff', $shown->headers->get('X-Content-Type-Options'));
        $this->get('http://'.self::HOST.strtok($url, '?'))->assertForbidden();
        $this->get('http://'.self::HOST.str_replace($sent->json('data.messages.0.id'), (string) Str::uuid(), $url))->assertForbidden();
        $this->travel(3)->days();
        $this->get('http://'.self::HOST.$url)->assertForbidden();
        $this->travelBack();

        // Staff see it, and send one back.
        $chat = $this->chatId();
        $this->asStaff();
        $this->getJson('/api/v1/live-chats')->assertJsonPath('data.0.last_card', 'image');
        $this->getJson("/api/v1/live-chats/{$chat}")->assertJsonPath('data.messages.0.card.image.width', 1600);
        $this->reply($chat, ['image' => UploadedFile::fake()->image('box.png', 40, 30), 'message' => 'This one?'])->assertCreated()->assertJsonPath('data.card.image.width', 40);
        $this->assertCount(2, $this->files());
        $this->listen()->assertJsonPath('data.messages.1.card.type', 'image')->assertJsonPath('data.messages.1.text', 'This one?');
    }

    public function test_a_picture_that_is_refused_or_sent_again_leaves_no_file(): void
    {
        $first = ['client_id' => (string) Str::uuid(), 'name' => 'Rina', 'phone' => '01712345678'];
        $this->say($first + ['image' => UploadedFile::fake()->createWithContent('x.jpg', '<?php echo 1;')])->assertUnprocessable();
        $this->say($first + ['image' => UploadedFile::fake()->createWithContent('x.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>')])->assertUnprocessable();
        $this->say($first + ['image' => UploadedFile::fake()->create('big.jpg', 1901, 'image/jpeg')])->assertUnprocessable();
        // No name and phone: the picture was read, the chat not begun.
        $this->say(['image' => UploadedFile::fake()->image('a.jpg', 20, 20)])->assertUnprocessable()->assertJsonValidationErrors(['name'], 'error.details');
        $this->assertSame([], $this->files());

        $this->say($first + ['image' => UploadedFile::fake()->image('a.jpg', 20, 20)])->assertOk();
        $this->say($first + ['image' => UploadedFile::fake()->image('a.jpg', 20, 20)])->assertOk()->assertJsonCount(1, 'data.messages');
        $this->assertCount(1, $this->files());

        $this->asStaff();
        $this->patchJson(self::SETTINGS, ['enabled' => false])->assertOk();
        $this->say(['image' => UploadedFile::fake()->image('a.jpg', 20, 20)])->assertStatus(409);
        $this->assertCount(1, $this->files());
    }

    public function test_pictures_from_one_address_are_limited(): void
    {
        $this->guestChat();
        foreach (range(1, 40) as $i) {
            $this->travel(5)->seconds();
            $this->say(['image' => UploadedFile::fake()->image('a.jpg', 4, 4)])->assertOk();
        }
        $this->say(['image' => UploadedFile::fake()->image('a.jpg', 4, 4)])->assertStatus(429)->assertJsonPath('error.code', 'LIVE_CHAT_BUSY');
        $this->say(['message' => 'Words still go'])->assertOk();
    }

    public function test_quick_replies_are_saved_in_the_settings_and_read_by_whoever_answers(): void
    {
        $this->asStaff();
        $replies = [
            ['shortcut' => 'hours', 'text' => 'We are open 9 to 9.', 'text_bn' => 'আমরা ৯টা থেকে ৯টা খোলা।'],
            ['shortcut' => 'ডেলিভারি', 'text' => 'Delivery takes 2 days.'],
        ];
        $this->patchJson(self::SETTINGS, ['quick_replies' => $replies])->assertOk()->assertJsonPath('data.quick_replies.1', ['shortcut' => 'ডেলিভারি', 'text' => 'Delivery takes 2 days.', 'text_bn' => null]);
        foreach ([
            [$replies[0], ['shortcut' => 'HOURS', 'text' => 'Again']],
            [['shortcut' => 'two words', 'text' => 'x']],
            [['shortcut' => 'a']],
            [['shortcut' => 'a', 'text' => str_repeat('x', 1001)]],
            array_map(fn (int $i) => ['shortcut' => "r{$i}", 'text' => 'x'], range(1, 51)),
        ] as $bad) {
            $this->patchJson(self::SETTINGS, ['quick_replies' => $bad])->assertUnprocessable();
        }
        $this->getJson('/api/v1/live-chats/quick-replies')->assertOk()->assertJsonCount(2, 'data')->assertJsonPath('data.0.shortcut', 'hours');

        $this->asStaff($this->createUserWithRole($this->tenant['organization'], SystemRole::Cashier));
        $this->getJson('/api/v1/live-chats/quick-replies')->assertForbidden();
        $this->getJson('/api/v1/live-chats/products')->assertForbidden();
        $this->openStore('Other Shop', 'other.test');
        $this->getJson('/api/v1/live-chats/quick-replies')->assertOk()->assertJsonPath('data', []);
        $this->getJson('/api/v1/live-chats/products')->assertOk()->assertJsonPath('data', []);
    }

    public function test_opening_hours_tell_the_shopper_when_staff_answer_and_messages_still_come_in(): void
    {
        $this->asStaff();
        $day = ['09:00', '21:00'];
        $hours = ['mon' => $day, 'tue' => $day, 'wed' => $day, 'thu' => $day, 'fri' => null, 'sat' => $day, 'sun' => $day];
        $this->patchJson(self::SETTINGS, ['hours' => array_reverse($hours), 'away_message' => 'Back soon', 'away_message_bn' => ' '])->assertOk()
            ->assertJsonPath('data.hours', $hours)->assertJsonPath('data.away_message', 'Back soon')->assertJsonPath('data.away_message_bn', null);
        foreach ([['mon' => $day], ['mon' => ['9:00', '21:00']] + $hours, ['mon' => ['09:00']] + $hours, ['mon' => ['09:00', '24:00']] + $hours, ['day' => $day] + $hours] as $bad) {
            $this->patchJson(self::SETTINGS, ['hours' => $bad])->assertUnprocessable();
        }
        DB::table('organizations')->where('id', $this->tenant['organization']->id)->update(['timezone' => 'Asia/Dhaka']);

        $this->travelTo('2027-01-07T15:30:00Z'); // Thursday 21:30 in Dhaka; closed on Friday
        $this->asVisitor();
        $this->listen()->assertJsonPath('data.chat', null)->assertJsonPath('data.open', false)->assertJsonPath('data.opens_at', '2027-01-09T09:00:00+06:00');
        $this->say(['message' => 'Hello', 'name' => 'Rina', 'phone' => '01712345678'])->assertOk()->assertJsonPath('data.open', false)->assertJsonCount(1, 'data.messages');
        $this->browse('GET', $this->storeUrl('bootstrap'))->assertJsonPath('data.live_chat.open', false)->assertJsonPath('data.live_chat.away_message', 'Back soon');

        $this->travelTo('2027-01-07T14:30:00Z');
        $this->listen()->assertJsonPath('data.open', true)->assertJsonPath('data.opens_at', null);
        $this->travelBack();
        $this->asStaff();
        $this->patchJson(self::SETTINGS, ['hours' => null])->assertOk()->assertJsonPath('data.hours', null);
    }

    public function test_my_account_shows_ones_own_chats_only(): void
    {
        $list = $this->storeUrl('account/live-chats');
        $this->browse('GET', $list)->assertUnauthorized();
        // A guest's chat with the same phone number is nobody's proven chat.
        $guest = $this->guestChat();
        $this->registerShopper(self::HOST, extra: ['phone' => '01712345678']);
        $this->browse('GET', $list)->assertOk()->assertJsonCount(0, 'data');
        $this->browse('GET', "{$list}/{$guest}")->assertNotFound();

        $this->say(['message' => 'It is me'])->assertOk();
        $this->asStaff();
        $this->reply($guest, ['message' => 'Welcome'])->assertCreated();
        $this->browse('GET', $list)->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $guest)
            ->assertJsonPath('data.0.preview', 'Welcome')->assertJsonPath('data.0.last_role', 'staff')->assertJsonPath('data.0.status', 'open');
        $thread = $this->browse('GET', "{$list}/{$guest}")->assertOk()->assertJsonCount(3, 'data.messages')->assertJsonPath('data.has_older', false);
        $this->assertStringNotContainsString($this->tenant['admin']->name, (string) $thread->getContent());
        $this->browse('GET', "{$list}/{$guest}?before=3")->assertJsonCount(2, 'data.messages');

        $this->clearBrowser();
        $this->registerShopper(self::HOST, 'other@example.test');
        $this->browse('GET', $list)->assertJsonCount(0, 'data');
        $this->browse('GET', "{$list}/{$guest}")->assertNotFound();
    }
}
