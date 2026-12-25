<?php

namespace App\Modules\Customers\Application\Actions;

use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Sms\Application\Contracts\SmsSender;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * CU1: a text message of the staff's own to the selected customers (`{name}` becomes each
 * customer's name). Customers without a valid Bangladeshi mobile number, archived ones and
 * messages the gateway refuses are counted as skipped. Queued through SmsSender with purpose
 * `customer_message`, so it shows in the SMS log and counts against the monthly limit.
 * Audited once as `customer.message_sent` (the text and the counts).
 */
class SendCustomerMessages
{
    public function __construct(
        private readonly SmsSender $sms,
        private readonly AuditTrail $audit,
        private readonly TenantContext $tenant,
    ) {}

    /**
     * @param  list<string>  $customerIds
     * @return array{queued: int, skipped: int}
     */
    public function __invoke(array $customerIds, string $message): array
    {
        $organizationId = $this->tenant->requireOrganization();
        if (! $this->sms->ready($organizationId)) {
            throw new BusinessRuleViolation('SMS_NOT_READY', 'Text messages are not set up. Switch SMS on in Settings → SMS.');
        }
        $ids = array_values(array_unique($customerIds));
        $customers = Customer::query()->withTrashed()->whereIn('id', $ids)->orderBy('name')->get();
        if ($customers->count() !== count($ids)) {
            throw ValidationException::withMessages(['customer_ids' => ['Some of these customers were not found.']]);
        }

        return DB::transaction(function () use ($customers, $message, $organizationId) {
            $queued = 0;
            foreach ($customers as $customer) {
                $phone = $customer->trashed() ? null : BangladeshMobile::normalize($customer->phone);
                if ($phone === null) {
                    continue;
                }
                $text = str_replace('{name}', $customer->name, $message);
                if ($this->sms->queue($organizationId, $phone, SmsSender::CUSTOMER_MESSAGE, $text, null, 'customer', $customer->id) !== null) {
                    $queued++;
                }
            }
            $result = ['queued' => $queued, 'skipped' => $customers->count() - $queued];
            $this->audit->record('customer.message_sent', null, [], ['text' => $message] + $result, ['channel' => 'sms', 'customers' => $customers->count()]);

            return $result;
        });
    }
}
