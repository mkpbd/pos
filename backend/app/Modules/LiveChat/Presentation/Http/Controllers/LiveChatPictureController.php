<?php

namespace App\Modules\LiveChat\Presentation\Http\Controllers;

use App\Modules\LiveChat\Application\Services\ChatPictures;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatMessage;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * LC1b: a picture of a live chat, for whoever was given its signed address (the shopper of the
 * chat, or staff who may read it).
 */
class LiveChatPictureController
{
    /**
     * A live chat picture
     *
     * The address comes with the message and ends after a day or two (403).
     */
    public function __invoke(string $message): StreamedResponse
    {
        $attachment = LiveChatMessage::query()->withoutGlobalScopes()->whereKey($message)->first(['id', 'attachment'])?->attachment;
        $disk = Storage::disk(ChatPictures::DISK);
        abort_unless(($attachment['type'] ?? null) === 'image' && $disk->exists((string) $attachment['path']), 404);

        return $disk->response($attachment['path'], null, [
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "default-src 'none'",
        ]);
    }
}
