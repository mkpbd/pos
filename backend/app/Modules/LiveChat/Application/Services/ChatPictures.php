<?php

namespace App\Modules\LiveChat\Application\Services;

use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use App\Modules\Media\Application\Contracts\PictureCleaner;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;

/**
 * LC1b: pictures sent in a live chat. They are private: kept outside the public folder and shown
 * through a signed address that ends after a day or two (an `<img>` cannot send the chat's token).
 */
final class ChatPictures
{
    public const DISK = 'local';

    public const ROUTE = 'live-chat.picture';

    /** Longest side kept, in pixels. */
    private const MAX_SIDE = 1600;

    public function __construct(private readonly PictureCleaner $cleaner, private readonly TenantContext $tenant) {}

    /** @return array{type: 'image', path: string, width: int, height: int} the message's attachment */
    public function store(UploadedFile $file): array
    {
        $picture = $this->cleaner->clean((string) $file->getRealPath(), self::MAX_SIDE);
        $path = 'live-chat/'.$this->tenant->requireOrganization().'/'.Str::uuid7().'.'.$picture['extension'];
        Storage::disk(self::DISK)->put($path, $picture['bytes']);

        return ['type' => 'image', 'path' => $path, 'width' => $picture['width'], 'height' => $picture['height']];
    }

    /** @param array<string, mixed>|null $attachment */
    public function discard(?array $attachment): void
    {
        if (($attachment['type'] ?? null) === 'image') {
            Storage::disk(self::DISK)->delete((string) $attachment['path']);
        }
    }

    /** Relative to the host, the same during a day so that browsers can keep the picture. */
    public function url(LiveChatMessage $message): string
    {
        return URL::temporarySignedRoute(self::ROUTE, now()->addDay()->endOfDay(), ['message' => $message->id], absolute: false);
    }
}
