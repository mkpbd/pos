<?php

namespace App\Modules\Sms\Application\Contracts;

use Carbon\CarbonImmutable;

/**
 * CU1b: the text messages sent to a phone number, for a customer's timeline (Customers).
 * Sign-in codes and test messages are left out.
 */
interface SmsHistory
{
    /**
     * At or before `$before` (null = all), newest first, at most `$limit`; tenant-scoped.
     *
     * @return list<array{id: string, at: CarbonImmutable, purpose: string, body: string, status: string}>
     */
    public function toPhone(string $phone, ?CarbonImmutable $before, int $limit): array;
}
