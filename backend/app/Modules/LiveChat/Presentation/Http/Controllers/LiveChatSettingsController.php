<?php

namespace App\Modules\LiveChat\Presentation\Http\Controllers;

use App\Modules\LiveChat\Application\Actions\SaveLiveChatSettings;
use App\Modules\LiveChat\Application\Queries\LiveChatSettings;
use App\Modules\LiveChat\Domain\OpeningHours;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatSetting;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * LC1a: live chat settings of the online store (storefront.manage).
 */
class LiveChatSettingsController
{
    private const WORDS = ['greeting', 'greeting_bn', 'away_message', 'away_message_bn'];

    private const TIME = '/^([01]\d|2[0-3]):[0-5]\d$/';

    /**
     * Live chat settings
     *
     * `{enabled, greeting, greeting_bn, hours, away_message, away_message_bn, quick_replies}`; off until saved.
     */
    public function show(LiveChatSettings $settings): JsonResponse
    {
        return ApiResponse::success(self::present($settings->row()));
    }

    /**
     * Save live chat settings
     *
     * Any of `{enabled, greeting, greeting_bn, away_message, away_message_bn (each ≤ 200, blank = the store's own
     * words), hours: null (always open) | {mon … sun: ["09:00", "21:00"] | null (closed)}, quick_replies:
     * [{shortcut (≤ 30, no spaces, once), text (≤ 1000), text_bn}] (≤ 50)}`. A closing time at or before
     * the opening time is the next morning's.
     */
    public function update(Request $request, SaveLiveChatSettings $save): JsonResponse
    {
        $data = $request->validate([
            'enabled' => ['sometimes', 'boolean'],
            'greeting' => ['sometimes', 'nullable', 'string', 'max:200'],
            'greeting_bn' => ['sometimes', 'nullable', 'string', 'max:200'],
            'away_message' => ['sometimes', 'nullable', 'string', 'max:200'],
            'away_message_bn' => ['sometimes', 'nullable', 'string', 'max:200'],
            'hours' => ['sometimes', 'nullable', 'array:'.implode(',', OpeningHours::DAYS), 'required_array_keys:'.implode(',', OpeningHours::DAYS)],
            'hours.*' => ['nullable', 'array', 'list', 'size:2'],
            'hours.*.*' => ['required', 'string', 'regex:'.self::TIME],
            'quick_replies' => ['sometimes', 'nullable', 'array', 'list', 'max:50'],
            'quick_replies.*' => ['array:shortcut,text,text_bn'],
            'quick_replies.*.shortcut' => ['required', 'string', 'max:30', 'regex:/^[^\s\/]+$/u', 'distinct:ignore_case'],
            'quick_replies.*.text' => ['required', 'string', 'max:'.StoreLiveChatController::MAX_LENGTH],
            'quick_replies.*.text_bn' => ['nullable', 'string', 'max:'.StoreLiveChatController::MAX_LENGTH],
        ]);
        if (array_key_exists('enabled', $data)) {
            $data['enabled'] = $request->boolean('enabled');
        }
        foreach (self::WORDS as $key) {
            if (array_key_exists($key, $data)) {
                $data[$key] = trim((string) $data[$key]) === '' ? null : trim((string) $data[$key]);
            }
        }

        if (isset($data['hours'])) {
            // One order of days, so that saving the same hours changes nothing.
            $data['hours'] = array_map(fn (string $day) => $data['hours'][$day], array_combine(OpeningHours::DAYS, OpeningHours::DAYS));
        }
        if (array_key_exists('quick_replies', $data)) {
            $data['quick_replies'] = array_map(fn (array $reply) => [
                'shortcut' => $reply['shortcut'],
                'text' => $reply['text'],
                'text_bn' => $reply['text_bn'] ?? null,
            ], $data['quick_replies'] ?? []) ?: null;
        }

        return ApiResponse::success(self::present($save($data, (string) $request->user()->getAuthIdentifier())));
    }

    /** @return array<string, mixed> */
    private static function present(LiveChatSetting $row): array
    {
        return ['enabled' => $row->enabled] + $row->only(self::WORDS) + ['hours' => $row->hours, 'quick_replies' => $row->quick_replies ?? []];
    }
}
