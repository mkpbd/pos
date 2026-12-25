<?php

namespace App\Modules\Sms\Application\Services;

use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Sms\Application\Contracts\SmsHistory;
use App\Modules\Sms\Infrastructure\Models\SmsMessage;
use Carbon\CarbonImmutable;

class EloquentSmsHistory implements SmsHistory
{
    public function toPhone(string $phone, ?CarbonImmutable $before, int $limit): array
    {
        $phone = BangladeshMobile::normalize($phone);
        if ($phone === null) {
            return [];
        }

        return SmsMessage::query()
            ->where('to_phone', $phone)
            ->whereNotIn('purpose', ['otp', 'test'])
            ->when($before, fn ($q) => $q->where('created_at', '<=', $before))
            ->orderByDesc('created_at')->limit($limit)
            ->get(['id', 'purpose', 'body', 'status', 'created_at'])
            ->map(fn (SmsMessage $m) => ['id' => $m->id, 'at' => $m->created_at, 'purpose' => $m->purpose, 'body' => $m->body, 'status' => $m->status])
            ->all();
    }
}
