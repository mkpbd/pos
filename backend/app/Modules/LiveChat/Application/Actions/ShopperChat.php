<?php

namespace App\Modules\LiveChat\Application\Actions;

use App\Modules\Customers\Application\Contracts\CustomerDirectory;
use App\Modules\LiveChat\Application\Queries\LiveChatSettings;
use App\Modules\LiveChat\Application\Queries\ShopperHistory;
use App\Modules\LiveChat\Application\Services\ChatPictures;
use App\Modules\LiveChat\Infrastructure\Models\LiveChat;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Cache\RateLimiter;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Throwable;

/**
 * LC1a: the shopper's side of a live chat. The browser makes a random token before its first
 * message and shows it with every request; a signed-in shopper also gets their open chat back
 * without it (another device). A chat of a signed-in shopper is never shown to anyone else, also
 * not with its token.
 */
final class ShopperChat
{
    /** The newest messages given when a chat is opened. */
    public const RECENT = 100;

    /** New chats from one address in an hour (many phones share one address on mobile data). */
    public const NEW_PER_HOUR = 20;

    /** Pictures from one address in an hour. */
    public const PICTURES_PER_HOUR = 40;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly LiveChatSettings $settings,
        private readonly CustomerDirectory $customers,
        private readonly AppendMessage $append,
        private readonly RateLimiter $limiter,
        private readonly ShopperHistory $history,
        private readonly ChatPictures $pictures,
    ) {}

    /**
     * `open` / `opens_at`: the shop's opening hours now.
     *
     * @return array{chat: ?array{status: string, name: string}, messages: list<array<string, mixed>>, open: bool, opens_at: ?string}
     */
    public function current(?string $token, ?string $customerId, int $after = 0): array
    {
        $chat = $this->find($token, $customerId);

        return $chat === null ? ['chat' => null, 'messages' => []] + $this->settings->opening() : $this->present($chat, $after);
    }

    /**
     * @param  array{name?: ?string, phone?: ?string}  $guest
     * @return array{chat: ?array{status: string, name: string}, messages: list<array<string, mixed>>, open: bool, opens_at: ?string}
     */
    public function send(string $token, ?string $customerId, string $body, string $clientId, string $language, array $guest, int $after, string $ip, ?UploadedFile $image = null): array
    {
        if (! $this->settings->row()->enabled) {
            throw new BusinessRuleViolation('LIVE_CHAT_OFF', 'Live chat is closed at the moment.', status: 409);
        }

        $picture = $image === null ? null : $this->picture($image, $ip);
        $send = fn (): array => DB::transaction(function () use ($token, $customerId, $body, $clientId, $language, $guest, $ip, $picture) {
            // Together: a chat never stands in the inbox without its first message.
            $chat = $this->find($token, $customerId) ?? $this->start($token, $customerId, $language, $guest, $ip);
            // A guest who signed in during the chat: it is theirs from now on.
            if ($customerId !== null && ! $chat->signed_in) {
                $chat->update(['customer_id' => $customerId, 'signed_in' => true]);
            }

            return [$chat, ($this->append)($chat, LiveChatMessage::SHOPPER, $body, $clientId, null, $picture)];
        });
        try {
            [$chat, $message] = $send();
        } catch (Throwable $e) {
            $this->pictures->discard($picture);
            throw $e;
        }
        if (($message->attachment['path'] ?? null) !== ($picture['path'] ?? null)) {
            // Sent before: the first copy stays.
            $this->pictures->discard($picture);
        }

        return $this->present($chat, $after);
    }

    /** @return array<string, mixed> */
    private function picture(UploadedFile $image, string $ip): array
    {
        $key = "live-chat-picture|{$this->tenant->requireOrganization()}|{$ip}";
        if ($this->limiter->tooManyAttempts($key, self::PICTURES_PER_HOUR)) {
            throw new BusinessRuleViolation('LIVE_CHAT_BUSY', 'Too many pictures from this connection. Try again later.', status: 429);
        }
        $this->limiter->hit($key, 3600);

        return $this->pictures->store($image);
    }

    private function find(?string $token, ?string $customerId): ?LiveChat
    {
        $chat = $token === null ? null : LiveChat::query()
            ->where('organization_id', $this->tenant->requireOrganization())
            ->where('token_hash', LiveChat::hashToken($token))->first();
        if ($chat !== null && (! $chat->signed_in || $chat->customer_id === $customerId)) {
            return $chat;
        }

        return $customerId === null ? null : LiveChat::query()
            ->where('organization_id', $this->tenant->requireOrganization())
            ->where('customer_id', $customerId)->where('signed_in', true)->where('status', LiveChat::OPEN)
            ->orderByDesc('last_message_at')->orderByDesc('id')->first();
    }

    /**
     * @param  array{name?: ?string, phone?: ?string}  $guest
     */
    private function start(string $token, ?string $customerId, string $language, array $guest, string $ip): LiveChat
    {
        $organizationId = $this->tenant->requireOrganization();
        $customer = $customerId === null ? null : $this->customers->find($customerId, $organizationId);
        if ($customer !== null) {
            $name = $customer['name'];
            $phone = BangladeshMobile::normalize($customer['phone']);
        } else {
            $customerId = null;
            $name = trim((string) ($guest['name'] ?? ''));
            $phone = BangladeshMobile::normalize($guest['phone'] ?? null);
            $errors = [];
            if ($name === '') {
                $errors['name'] = [__('validation.required', ['attribute' => 'name'])];
            }
            if ($phone === null) {
                $errors['phone'] = ['Enter a Bangladeshi mobile number, for example 01712345678.'];
            }
            if ($errors !== []) {
                throw ValidationException::withMessages($errors);
            }
        }

        $key = "live-chat-new|{$organizationId}|{$ip}";
        if ($this->limiter->tooManyAttempts($key, self::NEW_PER_HOUR)) {
            throw new BusinessRuleViolation('LIVE_CHAT_BUSY', 'Too many new chats from this connection. Try again later.', status: 429);
        }

        try {
            // A transaction of its own (a savepoint), so the outer one goes on after a clash.
            $chat = DB::transaction(fn () => LiveChat::query()->create([
                'organization_id' => $organizationId,
                'token_hash' => LiveChat::hashToken($token),
                'customer_id' => $customerId ?? ($phone === null ? null : $this->customers->idByPhone($organizationId, $phone)),
                'signed_in' => $customerId !== null,
                'name' => mb_substr($name, 0, 120),
                'phone' => $phone,
                'language' => $language,
                'started_at' => now(),
                'last_message_at' => now(),
            ]));
        } catch (UniqueConstraintViolationException) {
            // The same first message sent twice at once, or a token that is another shopper's chat.
            return $this->find($token, $customerId)
                ?? throw new BusinessRuleViolation('LIVE_CHAT_TOKEN', 'This chat has ended. Start a new one.', status: 409);
        }
        $this->limiter->hit($key, 3600);

        return $chat;
    }

    /**
     * @return array{chat: array{status: string, name: string}, messages: list<array<string, mixed>>, open: bool, opens_at: ?string}
     */
    private function present(LiveChat $chat, int $after): array
    {
        $messages = $chat->messages()->where('position', '>', $after)
            ->orderByDesc('position')->limit(self::RECENT)->get()->reverse()->values();

        return [
            'chat' => ['status' => $chat->status, 'name' => $chat->name],
            'messages' => $this->history->messages($chat, $messages->all()),
        ] + $this->settings->opening();
    }
}
