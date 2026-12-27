<?php

namespace App\Modules\LiveChat\Application\Actions;

use App\Modules\LiveChat\Application\Queries\LiveChatSettings;
use App\Modules\LiveChat\Infrastructure\Models\LiveChatSetting;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use Illuminate\Support\Facades\DB;

/**
 * LC1a: switches live chat on or off and saves its words, opening hours and quick replies.
 */
final class SaveLiveChatSettings
{
    public function __construct(private readonly LiveChatSettings $settings, private readonly AuditTrail $audit) {}

    /** @param array<string, mixed> $changes the model's own columns, already checked */
    public function __invoke(array $changes, string $userId): LiveChatSetting
    {
        return DB::transaction(function () use ($changes, $userId) {
            $row = $this->settings->row();
            $old = $row->only(array_keys($changes));
            $row->fill($changes);
            if ($row->isDirty(array_keys($changes))) {
                $row->updated_by = $userId;
                $row->save();
                $this->audit->record('live_chat.settings_updated', $row, $old, $changes);
            }

            return $row;
        });
    }
}
