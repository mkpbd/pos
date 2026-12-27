<?php

namespace App\Modules\LiveChat\Tests\Feature;

use App\Modules\CustomerAccounts\Tests\Concerns\ActsAsShopper;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Users\Domain\Roles\SystemRole;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * LC1a: live chat — a guest's and a signed-in shopper's side (token, name and phone, repeated
 * sends, whose chat it is), the staff inbox (answer, unread, assign, close), settings,
 * permissions and tenant isolation.
 */
class LiveChatTest extends TestCase
{
    use ActsAsShopper, BuildsOnlineCatalog, InteractsWithTenancy, RefreshDatabase;

    private const HOST = 'berry.test';

    private const TOKEN = 'guest-token-guest-token-guest-token-guest-1';

    /** @var array<string, mixed> */
    private array $t;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', self::HOST);
        $this->admin = $this->t['admin'];
        $this->patchJson('/api/v1/storefront/live-chat/settings', ['enabled' => true, 'greeting' => 'Hello!', 'greeting_bn' => 'স্বাগতম'])->assertOk();
    }

    /** @param array<string, mixed> $extra */
    private function say(string $message, array $extra = [], ?string $token = self::TOKEN, string $host = self::HOST): TestResponse
    {
        return $this->browse('POST', "http://{$host}/api/v1/store/live-chat/messages", $extra + ['message' => $message, 'client_id' => (string) Str::uuid(), 'language' => 'en'],
            $token === null ? [] : ['X-Chat-Token' => $token]);
    }

    private function listen(?string $token = self::TOKEN, int $after = 0, string $host = self::HOST): TestResponse
    {
        return $this->browse('GET', "http://{$host}/api/v1/store/live-chat?after={$after}", [], $token === null ? [] : ['X-Chat-Token' => $token]);
    }

    private function guestChat(string $message = 'Is the red one in stock?'): string
    {
        $this->asVisitor();
        $this->say($message, ['name' => 'Rina', 'phone' => '+880 1712-345678'])->assertOk();

        return LiveChat::query()->withoutGlobalScopes()->where('token_hash', LiveChat::hashToken(self::TOKEN))->firstOrFail()->id;
    }

    private function asStaff(?User $user = null): void
    {
        $this->actingAsUser($user ?? $this->admin);
    }

    public function test_asking_for_new_messages_does_not_use_up_the_general_request_limit(): void
    {
        $this->asVisitor();
        config(['pos.api_rate_limit' => 2]);
        foreach (range(1, 5) as $ignored) {
            $this->listen()->assertOk();
        }
        $this->browse('GET', 'http://'.self::HOST.'/api/v1/store/bootstrap')->assertOk();
        // Its own limit still counts: 60 a minute for one chat.
        foreach (range(6, 60) as $ignored) {
            $this->listen()->assertOk();
        }
        $this->listen()->assertStatus(429);
    }

    public function test_a_guest_starts_a_chat_with_a_name_and_a_mobile_number(): void
    {
        $this->asVisitor();
        $this->say('Hello')->assertUnprocessable()->assertJsonValidationErrors(['name', 'phone'], 'error.details');
        $this->say('Hello', ['name' => 'Rina', 'phone' => '12345'])->assertUnprocessable()->assertJsonValidationErrors(['phone'], 'error.details');
        $this->say('Hello', ['name' => 'Rina', 'phone' => '01712345678'], null)->assertUnprocessable();
        $this->say('   ', ['name' => 'Rina', 'phone' => '01712345678'])->assertUnprocessable();
        $this->assertDatabaseCount('live_chats', 0);

        $sent = $this->say('Hello', ['name' => ' Rina ', 'phone' => '+880 1712-345678'])->assertOk();
        $sent->assertJsonPath('data.chat', ['status' => 'open', 'name' => 'Rina'])->assertJsonPath('data.messages.0.text', 'Hello');
        $this->assertStringContainsString('no-store', (string) $sent->headers->get('Cache-Control'));
        $this->assertDatabaseHas('live_chats', ['name' => 'Rina', 'phone' => '01712345678', 'signed_in' => false, 'token_hash' => hash('sha256', self::TOKEN), 'last_position' => 1]);

        // The second one needs neither; only what is new comes back.
        $this->say('Are you there?', ['after' => 1])->assertOk()->assertJsonCount(1, 'data.messages')->assertJsonPath('data.messages.0.position', 2);
        $this->listen()->assertOk()->assertJsonCount(2, 'data.messages');
        $this->listen('another-token-another-token-another-token-1')->assertOk()->assertJsonPath('data.chat', null)->assertJsonPath('data.messages', []);
        $this->listen(null)->assertOk()->assertJsonPath('data.chat', null);
    }

    public function test_the_same_message_sent_twice_is_kept_once(): void
    {
        $this->asVisitor();
        $first = ['name' => 'Rina', 'phone' => '01712345678', 'client_id' => '0190a1b2-0000-7000-8000-000000000001'];
        $this->say('Hello', $first)->assertOk();
        $this->say('Hello', $first)->assertOk()->assertJsonCount(1, 'data.messages');
        $this->assertDatabaseCount('live_chats', 1);
        $this->assertDatabaseCount('live_chat_messages', 1);

        $chat = LiveChat::query()->withoutGlobalScopes()->firstOrFail()->id;
        $this->asStaff();
        $reply = ['message' => 'Yes', 'client_id' => '0190a1b2-0000-7000-8000-000000000002'];
        $id = $this->postJson("/api/v1/live-chats/{$chat}/messages", $reply)->assertCreated()->json('data.id');
        $this->postJson("/api/v1/live-chats/{$chat}/messages", $reply)->assertCreated()->assertJsonPath('data.id', $id);
        $this->assertDatabaseCount('live_chat_messages', 2);
    }

    public function test_staff_answer_and_the_shopper_reads_it(): void
    {
        $chat = $this->guestChat();
        $this->asStaff();
        $this->getJson('/api/v1/live-chats/waiting')->assertOk()->assertJsonPath('data.count', 1);
        $this->getJson('/api/v1/live-chats')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.unread', true)->assertJsonPath('data.0.preview', 'Is the red one in stock?')
            ->assertJsonPath('data.0.assignee', null)->assertJsonPath('data.0.phone', '01712345678')->assertJsonPath('data.0.customer', null);

        // Read only as far as there are messages.
        $this->postJson("/api/v1/live-chats/{$chat}/read", ['position' => 9])->assertOk()->assertJsonPath('data.unread', true);
        $this->postJson("/api/v1/live-chats/{$chat}/read", ['position' => 1])->assertOk()->assertJsonPath('data.unread', false);
        $this->getJson('/api/v1/live-chats/waiting')->assertJsonPath('data.count', 0);

        $this->postJson("/api/v1/live-chats/{$chat}/messages", ['message' => 'Yes, 3 left.', 'client_id' => (string) Str::uuid()])
            ->assertCreated()->assertJsonPath('data.role', 'staff')->assertJsonPath('data.author', $this->admin->name)->assertJsonPath('data.position', 2);
        $this->getJson("/api/v1/live-chats/{$chat}?after=1")->assertOk()->assertJsonCount(1, 'data.messages')->assertJsonPath('data.has_older', false)
            ->assertJsonPath('data.assignee.id', $this->admin->id);

        $this->asVisitor();
        $answer = $this->listen(self::TOKEN, 1)->assertOk()->assertJsonCount(1, 'data.messages')->assertJsonPath('data.messages.0.text', 'Yes, 3 left.')->json('data');
        // The shopper does not learn who answered.
        $this->assertStringNotContainsString($this->admin->name, (string) json_encode($answer));
    }

    public function test_older_messages_come_in_steps(): void
    {
        $chat = $this->guestChat();
        $row = LiveChat::query()->withoutGlobalScopes()->findOrFail($chat);
        $rows = [];
        for ($i = 2; $i <= 130; $i++) {
            $rows[] = ['id' => (string) Str::uuid(), 'chat_id' => $chat, 'organization_id' => $row->organization_id, 'position' => $i, 'role' => 'shopper', 'client_id' => (string) Str::uuid(), 'body' => "No {$i}", 'created_at' => now()];
        }
        DB::table('live_chat_messages')->insert($rows);
        DB::table('live_chats')->update(['last_position' => 130, 'shopper_position' => 130]);

        $this->asStaff();
        $this->getJson("/api/v1/live-chats/{$chat}")->assertJsonCount(100, 'data.messages')->assertJsonPath('data.messages.0.position', 31)->assertJsonPath('data.has_older', true);
        $this->getJson("/api/v1/live-chats/{$chat}?before=31")->assertJsonCount(30, 'data.messages')->assertJsonPath('data.messages.0.position', 1)->assertJsonPath('data.has_older', false);
    }

    public function test_a_closed_chat_opens_again_when_the_shopper_writes(): void
    {
        $chat = $this->guestChat();
        $this->asStaff();
        $this->postJson("/api/v1/live-chats/{$chat}/close")->assertOk()->assertJsonPath('data.status', 'closed')->assertJsonPath('data.unread', false);
        $this->getJson('/api/v1/live-chats')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/live-chats?status=closed')->assertJsonCount(1, 'data');

        $this->asVisitor();
        $this->listen()->assertJsonPath('data.chat.status', 'closed');
        $this->say('One more thing')->assertOk()->assertJsonPath('data.chat.status', 'open');

        $this->asStaff();
        $this->getJson('/api/v1/live-chats')->assertJsonCount(1, 'data')->assertJsonPath('data.0.unread', true)->assertJsonPath('data.0.closed_at', null);
        $this->postJson("/api/v1/live-chats/{$chat}/close")->assertOk();
        $this->postJson("/api/v1/live-chats/{$chat}/reopen")->assertOk()->assertJsonPath('data.status', 'open');
    }

    public function test_a_chat_is_given_to_someone_who_may_answer(): void
    {
        $chat = $this->guestChat();
        $manager = $this->createUserWithRole($this->t['organization'], SystemRole::OnlineStoreManager);
        $cashier = $this->createUserWithRole($this->t['organization'], SystemRole::Cashier);
        $this->asStaff();
        $this->assertEqualsCanonicalizing([$this->admin->id, $manager->id], array_column($this->getJson('/api/v1/live-chats/staff')->assertOk()->json('data'), 'id'));

        $this->postJson("/api/v1/live-chats/{$chat}/assign", ['user_id' => $cashier->id])->assertUnprocessable()->assertJsonValidationErrors(['user_id'], 'error.details');
        $this->postJson("/api/v1/live-chats/{$chat}/assign", ['user_id' => $manager->id])->assertOk()->assertJsonPath('data.assignee.name', $manager->name);
        // It waits for the manager, no longer for the admin; an answer of the admin does not take it over.
        $this->getJson('/api/v1/live-chats/waiting')->assertJsonPath('data.count', 0);
        $this->getJson('/api/v1/live-chats?assigned=mine')->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/live-chats?assigned=none')->assertJsonCount(0, 'data');
        $this->postJson("/api/v1/live-chats/{$chat}/messages", ['message' => 'Hi', 'client_id' => (string) Str::uuid()])->assertCreated();
        $this->getJson("/api/v1/live-chats/{$chat}")->assertJsonPath('data.assignee.id', $manager->id);

        $this->asStaff($manager);
        $this->getJson('/api/v1/live-chats/waiting')->assertJsonPath('data.count', 1);
        $this->getJson('/api/v1/live-chats?assigned=mine')->assertJsonCount(1, 'data');
        $this->postJson("/api/v1/live-chats/{$chat}/assign", ['user_id' => null])->assertOk()->assertJsonPath('data.assignee', null);
    }

    public function test_a_guest_is_matched_to_a_customer_by_phone_for_staff_only(): void
    {
        $customer = $this->inTenant($this->t['organization'], fn () => Customer::query()->create(['code' => 'C-77', 'name' => 'Rina Akter', 'phone' => '01712345678']));
        $chat = $this->guestChat();
        $this->listen()->assertJsonPath('data.chat.name', 'Rina');
        $this->asStaff();
        $this->getJson("/api/v1/live-chats/{$chat}")->assertJsonPath('data.customer', ['id' => $customer->id, 'name' => 'Rina Akter', 'code' => 'C-77'])->assertJsonPath('data.signed_in', false);
        $this->getJson('/api/v1/live-chats?search=0171234')->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/live-chats?search=rin')->assertJsonCount(1, 'data');
        $this->getJson('/api/v1/live-chats?search=%25')->assertJsonCount(0, 'data');
    }

    public function test_a_signed_in_shopper_needs_no_name_and_keeps_the_chat_to_themselves(): void
    {
        $chat = $this->guestChat();
        $this->registerShopper(self::HOST);
        // The guest's chat becomes theirs with their next message.
        $this->say('It is me')->assertOk()->assertJsonCount(2, 'data.messages');
        $this->assertDatabaseCount('live_chats', 1);
        $this->assertDatabaseHas('live_chats', ['id' => $chat, 'signed_in' => true]);
        // Another device: the open chat comes back without the token.
        $this->listen(null)->assertOk()->assertJsonCount(2, 'data.messages');

        // Signed out, the token alone no longer opens it, and writing with it does not either.
        $this->clearBrowser();
        $this->listen()->assertOk()->assertJsonPath('data.chat', null);
        $this->say('Let me in', ['name' => 'X', 'phone' => '01812345678'])->assertStatus(409)->assertJsonPath('error.code', 'LIVE_CHAT_TOKEN');

        // Neither for another shopper.
        $this->registerShopper(self::HOST, 'other@example.test');
        $this->listen()->assertJsonPath('data.chat', null);
        $this->assertSame(2, LiveChatMessage::query()->withoutGlobalScopes()->count());

        $this->say('New here', [], 'token-of-the-other-token-of-the-other-token')->assertOk()->assertJsonPath('data.chat.name', 'Rina Akter')->assertJsonCount(1, 'data.messages');
        $this->assertDatabaseCount('live_chats', 2);
    }

    public function test_off_until_switched_on_and_in_the_bootstrap(): void
    {
        $bootstrap = fn (string $lang) => $this->browse('GET', 'http://'.self::HOST."/api/v1/store/bootstrap?lang={$lang}")->assertOk()->json('data.live_chat');
        $this->patchJson('/api/v1/storefront/settings', ['bangla_enabled' => true])->assertOk();
        $this->asVisitor();
        $words = ['away_message' => null, 'open' => true, 'opens_at' => null];
        $this->assertSame(['enabled' => true, 'greeting' => 'Hello!'] + $words, $bootstrap('en'));
        $this->assertSame(['enabled' => true, 'greeting' => 'স্বাগতম'] + $words, $bootstrap('bn'));

        $this->asStaff();
        $this->patchJson('/api/v1/storefront/live-chat/settings', ['enabled' => false, 'greeting_bn' => ' '])->assertOk()
            ->assertJsonPath('data', ['enabled' => false, 'greeting' => 'Hello!', 'greeting_bn' => null, 'away_message' => null, 'away_message_bn' => null, 'hours' => null, 'quick_replies' => []]);
        $this->patchJson('/api/v1/storefront/live-chat/settings', ['greeting' => str_repeat('a', 201)])->assertUnprocessable();
        $this->assertDatabaseHas('audit_logs', ['action' => 'live_chat.settings_updated']);
        $this->asVisitor();
        $this->assertSame(['enabled' => false, 'greeting' => null] + $words, $bootstrap('bn'));
        $this->say('Hello', ['name' => 'Rina', 'phone' => '01712345678'])->assertStatus(409)->assertJsonPath('error.code', 'LIVE_CHAT_OFF');
        $this->assertDatabaseCount('live_chats', 0);
    }

    public function test_only_people_with_the_permission_and_of_the_same_organization(): void
    {
        $chat = $this->guestChat();
        $this->asStaff($this->createUserWithRole($this->t['organization'], SystemRole::Cashier));
        $this->getJson('/api/v1/live-chats')->assertForbidden();
        $this->getJson("/api/v1/live-chats/{$chat}")->assertForbidden();
        $this->postJson("/api/v1/live-chats/{$chat}/messages", ['message' => 'Hi', 'client_id' => (string) Str::uuid()])->assertForbidden();
        $this->getJson('/api/v1/storefront/live-chat/settings')->assertForbidden();

        $other = $this->openStore('Other Shop', 'other.test');
        $this->getJson('/api/v1/live-chats')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/v1/live-chats/waiting')->assertJsonPath('data.count', 0);
        $this->getJson("/api/v1/live-chats/{$chat}")->assertNotFound();
        foreach (['messages' => ['message' => 'Hi', 'client_id' => (string) Str::uuid()], 'read' => ['position' => 1], 'assign' => ['user_id' => null], 'close' => [], 'reopen' => []] as $action => $body) {
            $this->postJson("/api/v1/live-chats/{$chat}/{$action}", $body)->assertNotFound();
        }
        $this->getJson('/api/v1/storefront/live-chat/settings')->assertOk()->assertJsonPath('data.enabled', false);
        $this->patchJson('/api/v1/storefront/live-chat/settings', ['enabled' => true])->assertOk();

        // The token of one store opens nothing in another.
        $this->asVisitor();
        $this->listen(self::TOKEN, 0, 'other.test')->assertOk()->assertJsonPath('data.chat', null);
        $this->assertSame(1, LiveChatMessage::query()->withoutGlobalScopes()->count());
        $this->assertNotSame($other['organization']->id, $this->t['organization']->id);
    }

    public function test_new_chats_from_one_address_are_limited(): void
    {
        $this->asVisitor();
        for ($i = 0; $i < 20; $i++) {
            $this->say('Hello', ['name' => 'Rina', 'phone' => '01712345678'], str_pad("token-{$i}-", 40, 'x'))->assertOk();
        }
        $this->say('Hello', ['name' => 'Rina', 'phone' => '01712345678'], str_repeat('y', 40))->assertStatus(429)->assertJsonPath('error.code', 'LIVE_CHAT_BUSY');
        // A chat that is open goes on.
        $this->say('Still here', [], str_pad('token-0-', 40, 'x'))->assertOk();
    }
}
