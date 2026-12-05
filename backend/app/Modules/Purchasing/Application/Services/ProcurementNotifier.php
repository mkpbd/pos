<?php

namespace App\Modules\Purchasing\Application\Services;

use App\Modules\Purchasing\Domain\Procurement\ApprovalLevel;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseOrder;
use App\Modules\Purchasing\Infrastructure\Models\PurchaseRequisition;
use App\Modules\Purchasing\Infrastructure\Notifications\ProcurementNotification;
use App\Modules\Shared\Application\Localization\LocalizedText;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;

/**
 * In-app notifications of the approval workflow (SC2), sent after the transaction commits:
 * submitted requisitions and orders waiting for approval → the eligible approvers of the
 * branch (never the requester / submitter); decisions → the requester / submitter.
 */
class ProcurementNotifier
{
    public function __construct(
        private readonly ApprovalRules $rules,
        private readonly UserDirectory $users,
    ) {}

    public function requisitionSubmitted(PurchaseRequisition $requisition): void
    {
        $recipients = $this->rules->approvers($requisition->organization_id, $requisition->approval_level, $requisition->branch_id, [$requisition->requested_by]);
        $names = $this->users->names($requisition->organization_id, [$requisition->requested_by]);
        $this->send($recipients, 'purchasing.requisition_submitted', [
            'title' => new LocalizedText('notifications.procurement.requisition_submitted.title', ['number' => $requisition->number]),
            'message' => new LocalizedText('notifications.procurement.requisition_submitted.message', [
                'name' => $names[$requisition->requested_by] ?? new LocalizedText('notifications.fallback.colleague'),
                'amount' => (string) $requisition->estimated_total, 'currency' => $requisition->currency,
                'level' => self::level($requisition->approval_level),
            ]),
            'requisition_id' => $requisition->id,
            'number' => $requisition->number,
            'amount' => $requisition->estimated_total,
            'approval_level' => $requisition->approval_level->value,
            'link' => '/purchasing/requisitions/'.$requisition->id,
        ]);
    }

    public function requisitionDecided(PurchaseRequisition $requisition, bool $approved): void
    {
        $recipients = $this->users->active($requisition->organization_id, [$requisition->requested_by]);
        $this->send($recipients, $approved ? 'purchasing.requisition_approved' : 'purchasing.requisition_rejected', [
            'title' => new LocalizedText('notifications.procurement.requisition_'.($approved ? 'approved' : 'rejected').'.title', ['number' => $requisition->number]),
            'message' => $approved
                ? new LocalizedText('notifications.procurement.requisition_approved.message', [
                    'number' => $requisition->number, 'amount' => (string) $requisition->estimated_total, 'currency' => $requisition->currency,
                ])
                : new LocalizedText('notifications.procurement.requisition_rejected.message', ['number' => $requisition->number, 'reason' => (string) $requisition->rejection_reason]),
            'requisition_id' => $requisition->id,
            'number' => $requisition->number,
            'link' => '/purchasing/requisitions/'.$requisition->id,
        ]);
    }

    public function orderPendingApproval(PurchaseOrder $order): void
    {
        $recipients = $this->rules->approvers($order->organization_id, $order->approval_level, $order->branch_id, [$order->created_by, $order->submitted_by]);
        $this->send($recipients, 'purchasing.order_pending_approval', [
            'title' => new LocalizedText('notifications.procurement.order_pending_approval.title', ['number' => $order->number]),
            'message' => new LocalizedText('notifications.procurement.order_pending_approval.message', [
                'number' => $order->number, 'amount' => (string) $order->total, 'currency' => $order->currency, 'level' => self::level($order->approval_level),
            ]),
            'purchase_order_id' => $order->id,
            'number' => $order->number,
            'amount' => $order->total,
            'approval_level' => $order->approval_level->value,
            'link' => '/purchasing/orders/'.$order->id,
        ]);
    }

    public function orderDecided(PurchaseOrder $order, bool $approved): void
    {
        $recipients = $this->users->active($order->organization_id, array_values(array_filter([$order->submitted_by])));
        $this->send($recipients, $approved ? 'purchasing.order_approved' : 'purchasing.order_rejected', [
            'title' => new LocalizedText('notifications.procurement.order_'.($approved ? 'approved' : 'rejected').'.title', ['number' => $order->number]),
            'message' => $approved
                ? new LocalizedText('notifications.procurement.order_approved.message', ['number' => $order->number])
                : new LocalizedText('notifications.procurement.order_rejected.message', ['number' => $order->number, 'reason' => (string) $order->rejection_reason]),
            'purchase_order_id' => $order->id,
            'number' => $order->number,
            'link' => '/purchasing/orders/'.$order->id,
        ]);
    }

    /** "manager" / "high" in English sentences (the enum value, as before); translated elsewhere. */
    private static function level(ApprovalLevel $level): LocalizedText
    {
        return LocalizedText::label('notifications.labels.approval_level.'.$level->value, $level->value);
    }

    /**
     * @param  Collection<int, mixed>  $recipients
     * @param  array<string, mixed>  $payload
     */
    private function send(Collection $recipients, string $type, array $payload): void
    {
        if ($recipients->isEmpty()) {
            return;
        }
        DB::afterCommit(fn () => Notification::send($recipients, new ProcurementNotification($type, $payload)));
    }
}
