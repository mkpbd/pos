<?php

namespace App\Modules\LiveChat\Presentation\Http\Controllers;

use App\Modules\LiveChat\Application\Actions\SaveLiveChatSettings;
use App\Modules\LiveChat\Application\Queries\LiveChatSettings;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatSetting;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * LC1a: live chat settings of the online store (storefront.manage).
 */
class LiveChatSettingsController
{
    /**
     * Live chat settings
     *
     * `{enabled, greeting, greeting_bn}`; off until saved.
     */
    public function show(LiveChatSettings $settings): JsonResponse
    {
        return ApiResponse::success(self::present($settings->row()));
    }

    /**
     * Save live chat settings
     *
     * `{enabled?, greeting? (≤ 200), greeting_bn? (≤ 200)}`; a blank greeting = the store's own words.
     */
    public function update(Request $request, SaveLiveChatSettings $save): JsonResponse
    {
        $data = $request->validate([
            'enabled' => ['sometimes', 'boolean'],
            'greeting' => ['sometimes', 'nullable', 'string', 'max:200'],
            'greeting_bn' => ['sometimes', 'nullable', 'string', 'max:200'],
        ]);
        if (array_key_exists('enabled', $data)) {
            $data['enabled'] = $request->boolean('enabled');
        }
        foreach (['greeting', 'greeting_bn'] as $key) {
            if (array_key_exists($key, $data)) {
                $data[$key] = trim((string) $data[$key]) === '' ? null : trim((string) $data[$key]);
            }
        }

        return ApiResponse::success(self::present($save($data, (string) $request->user()->getAuthIdentifier())));
    }

    /** @return array{enabled: bool, greeting: ?string, greeting_bn: ?string} */
    private static function present(LiveChatSetting $row): array
    {
        return ['enabled' => $row->enabled, 'greeting' => $row->greeting, 'greeting_bn' => $row->greeting_bn];
    }
}
