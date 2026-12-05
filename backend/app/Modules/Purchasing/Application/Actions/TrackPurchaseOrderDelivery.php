<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Organizations\Application\Support\OrganizationDate;
use App\Modules\Purchasing\Infrastructure\Documents\PurchaseOrderDocument;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrderExpectedDateChange;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrderFollowUp;
use App\Modules\Purchasing\Infrastructure\Notifications\PurchaseOrderReminderMail;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Support\StaffActor;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Suppliers\Application\Contracts\SupplierDirectory;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Validation\ValidationException;

/**
 * SC5: chasing late deliveries on an open (ordered / partly received) purchase order, each under
 * a row lock on the order:
 * - change the expected date with a reason (history row + audit); the first change keeps the
 *   promised date in `original_expected_date`, which supplier performance judges on-time against;
 * - add a follow-up note, optionally with the next follow-up day;
 * - e-mail the supplier a reminder with the PO PDF (as EmailPurchaseOrder: rendered in the
 *   transaction, queued after the commit), recorded as a `reminder` follow-up. At most one per
 *   order and organization-local day: 429 `REMINDER_ALREADY_SENT`.
 * Anything else than an open order: 422 `PURCHASE_ORDER_NOT_OPEN` (details.status).
 */
class TrackPurchaseOrderDelivery
{
    public function __construct(
        private readonly PurchaseOrderDocument $document,
        private readonly SupplierDirectory $suppliers,
        private readonly DocumentLetterhead $letterhead,
        private readonly AuditTrail $audit,
        private readonly OrganizationDate $dates,
    ) {}

    public function changeExpectedDate(PurchaseOrder $order, string $date, string $reason): PurchaseOrder
    {
        return DB::transaction(function () use ($order, $date, $reason) {
            $locked = $this->lockOpen($order);
            $from = $locked->expected_date?->toDateString();
            if ($date < $locked->order_date->toDateString()) {
                throw ValidationException::withMessages(['expected_date' => [__('The expected date cannot be before the order date (:date).', ['date' => $locked->order_date->toDateString()])]]);
            }
            if ($date === $from) {
                throw ValidationException::withMessages(['expected_date' => ['The order is already expected on that date.']]);
            }

            $reason = trim($reason);
            $original = $locked->original_expected_date?->toDateString() ?? $from ?? $date;
            $locked->forceFill(['expected_date' => $date, 'original_expected_date' => $original])->save();
            PurchaseOrderExpectedDateChange::query()->create([
                'organization_id' => $locked->organization_id,
                'purchase_order_id' => $locked->id,
                'from_date' => $from,
                'to_date' => $date,
                'reason' => mb_substr($reason, 0, 500),
                'actor_user_id' => StaffActor::id(),
                'created_at' => now(),
            ]);
            $this->audit->record('purchase_order.expected_date_changed', $locked, ['expected_date' => $from], [
                'expected_date' => $date,
                'original_expected_date' => $original,
                'reason' => $reason,
            ]);

            return $locked;
        });
    }

    public function addFollowUp(PurchaseOrder $order, string $note, ?string $nextOn): PurchaseOrderFollowUp
    {
        return DB::transaction(function () use ($order, $note, $nextOn) {
            $locked = $this->lockOpen($order);
            if ($nextOn !== null && $nextOn < $this->dates->today()) {
                throw ValidationException::withMessages(['next_follow_up_on' => ['The next follow-up cannot be in the past.']]);
            }

            return $this->followUp($locked, PurchaseOrderFollowUp::NOTE, trim($note), $nextOn);
        });
    }

    public function remind(PurchaseOrder $order, ?string $to, ?string $message): PurchaseOrderFollowUp
    {
        return DB::transaction(function () use ($order, $to, $message) {
            $locked = $this->lockOpen($order);
            $dayStart = CarbonImmutable::now($this->dates->timezone())->startOfDay()->utc();
            $last = PurchaseOrderFollowUp::query()->where('purchase_order_id', $locked->id)
                ->where('kind', PurchaseOrderFollowUp::REMINDER)->where('created_at', '>=', $dayStart)->max('created_at');
            if ($last !== null) {
                throw new BusinessRuleViolation('REMINDER_ALREADY_SENT', "A reminder about {$locked->number} was already e-mailed today; send the next one tomorrow.", [
                    'last_reminded_at' => CarbonImmutable::parse($last)->toIso8601String(),
                ], 429);
            }

            $contact = $this->suppliers->contacts($locked->organization_id, [$locked->supplier_id])[$locked->supplier_id];
            $address = filled($to) ? (string) $to : $contact['email'];
            if ($address === null || filter_var($address, FILTER_VALIDATE_EMAIL) === false) {
                throw ValidationException::withMessages(['to' => [filled($to) ? 'Enter a valid e-mail address.' : __(':contact has no e-mail address; enter one.', ['contact' => $contact['name']])]]);
            }
            $letterhead = $this->letterhead->forOrganization($locked->organization_id);
            $mail = new PurchaseOrderReminderMail(
                organizationName: $letterhead['name'],
                replyTo: filled($letterhead['email'] ?? null) ? (string) $letterhead['email'] : null,
                supplierName: $contact['contact_person'] ?: $contact['name'],
                order: ['number' => $locked->number, 'due_date' => $locked->expected_date?->format('d M Y')],
                message: filled($message) ? (string) $message : null,
                filename: PurchaseOrderDocument::filename($locked, $contact),
                // BN4: the supplier's copy stays English (suppliers have no language of their own).
                pdfBase64: base64_encode($this->document->render($locked, 'en')),
            );

            $followUp = $this->followUp($locked, PurchaseOrderFollowUp::REMINDER, "Reminder e-mailed to {$address}.", null);
            $this->audit->record('purchase_order.reminder_emailed', $locked, [], ['emailed_to' => $address]);
            DB::afterCommit(fn () => Notification::route('mail', $address)->notify($mail));

            return $followUp;
        });
    }

    private function followUp(PurchaseOrder $order, string $kind, string $note, ?string $nextOn): PurchaseOrderFollowUp
    {
        return PurchaseOrderFollowUp::query()->create([
            'organization_id' => $order->organization_id,
            'purchase_order_id' => $order->id,
            'kind' => $kind,
            'note' => mb_substr($note, 0, 1000),
            'next_follow_up_on' => $nextOn,
            'created_by' => StaffActor::id(),
            'created_at' => now(),
        ]);
    }

    private function lockOpen(PurchaseOrder $order): PurchaseOrder
    {
        $locked = PurchaseOrder::query()->whereKey($order->id)->lockForUpdate()->firstOrFail();
        if (! $locked->status->acceptsReceipts()) {
            throw new BusinessRuleViolation('PURCHASE_ORDER_NOT_OPEN', "Purchase order {$locked->number} is {$locked->status->value}; only an ordered or partly received order is expected.", [
                'status' => $locked->status->value,
            ]);
        }

        return $locked;
    }
}
