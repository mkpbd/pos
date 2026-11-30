<?php

namespace App\Modules\Purchasing\Application\Actions;

use App\Modules\Purchasing\Domain\GoodsReceiptStatus;
use App\Modules\Purchasing\Infrastructure\Models\GoodsReceipt;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * SC5: removes a goods receipt still awaiting inspection (nothing of it was posted), like a
 * draft; audited with what it held. A posted receipt is refused (409 RECEIPT_POSTED).
 */
class DiscardGoodsReceipt
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function __invoke(TenantUser $actor, GoodsReceipt $receipt): void
    {
        if (! $actor->canAccessBranch($receipt->branch_id)) {
            throw new NotFoundHttpException;
        }

        DB::transaction(function () use ($receipt) {
            $locked = GoodsReceipt::query()->whereKey($receipt->id)->lockForUpdate()->first() ?? throw new NotFoundHttpException;
            if ($locked->status !== GoodsReceiptStatus::AwaitingInspection) {
                throw new BusinessRuleViolation('RECEIPT_POSTED', "Goods receipt {$locked->number} is posted; only receipts awaiting inspection can be discarded.", status: 409);
            }

            $this->audit->record('goods_receipt.discarded', $locked, old: [
                'number' => $locked->number,
                'supplier_id' => $locked->supplier_id,
                'store_id' => $locked->store_id,
                'purchase_order_id' => $locked->purchase_order_id,
                'supplier_invoice_number' => $locked->supplier_invoice_number,
                'invoice_date' => $locked->invoice_date->toDateString(),
                'total' => $locked->total,
                'lines' => $locked->lines()->count(),
            ]);
            $locked->charges()->delete();
            $locked->lines()->delete();
            $locked->delete();
        });
    }
}
