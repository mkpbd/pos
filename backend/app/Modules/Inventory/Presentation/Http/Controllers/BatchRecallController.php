<?php

namespace App\Modules\Inventory\Presentation\Http\Controllers;

use App\Modules\Inventory\Application\Actions\RecallBatch;
use App\Modules\Inventory\Infrastructure\Models\Batch;
use App\Modules\Inventory\Infrastructure\Models\BatchRecallNotice;
use App\Modules\Inventory\Infrastructure\Queries\BatchTrace;
use App\Modules\Inventory\Presentation\Http\Support\InventoryPresenter;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Sms\Application\Contracts\SmsSender;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * SC6 §1: batch trace, recalls and the recalls list.
 */
class BatchRecallController
{
    public function __construct(
        private readonly InventoryPresenter $presenter,
        private readonly BatchTrace $trace,
        private readonly TenantContext $tenant,
        private readonly UserDirectory $users,
    ) {}

    /**
     * Batch trace
     *
     * The batch with its recall, totals (received, sold, returned_by_customers,
     * returned_to_supplier, written_off, on_hand), stock per store (`on_hand`) and the lists
     * `receipts`, `moves` (transfers, adjustments / stocktakes, purchase returns; signed
     * quantity), `sales` (till), `web_orders` and `returns` — each `{count, rows}` with at most
     * 500 rows, newest first. Limited to the branches the user may see. Customers on sales and web
     * orders (`customer: {id, name ("Walk-in" without one), phone_masked}`) only with
     * `customers.view`. With `inventory.recall`, `recall_preview` gives what a recall would text:
     * `{sms_ready, template_enabled, recipients, message}`.
     */
    public function trace(Request $request, Batch $batch, RecallBatch $recalls, SmsSender $sms): JsonResponse
    {
        /** @var TenantUser $user */
        $user = $request->user();
        $data = $this->trace->trace($batch, $user->accessibleBranchIds());

        $storeIds = array_merge(
            array_column($data['on_hand'], 'store_id'),
            ...array_map(fn (string $list) => array_column($data[$list]['rows'], 'store_id'), ['receipts', 'moves', 'sales', 'web_orders', 'returns']),
        );
        $lookups = $this->presenter->lookups([$batch->variant_id], $storeIds);
        $store = fn (array $row) => ['store' => $lookups['stores'][$row['store_id']] ?? null] + array_diff_key($row, ['store_id' => true]);
        $withCustomers = $user->can('customers.view');
        $buyer = function (array $row, string $walkIn) use ($store, $withCustomers) {
            $out = array_diff_key($store($row), array_flip(['customer_id', 'customer_name', 'customer_phone']));
            if ($withCustomers) {
                $out['customer'] = [
                    'id' => $row['customer_id'],
                    'name' => $row['customer_name'] ?? $walkIn,
                    'phone_masked' => filled($row['customer_phone']) ? BangladeshMobile::masked((string) $row['customer_phone']) : null,
                ];
            }

            return $out;
        };

        $organizationId = $this->tenant->requireOrganization();
        $preview = null;
        if ($user->can('inventory.recall')) {
            $preview = [
                'sms_ready' => $sms->ready($organizationId),
                'template_enabled' => $sms->templateEnabled($organizationId, SmsSender::BATCH_RECALL),
                'recipients' => count($this->trace->recipients($batch)),
                'message' => $recalls->text($organizationId, $batch),
            ];
        }

        return ApiResponse::success([
            'batch' => $this->batch($batch, $lookups['variants'][$batch->variant_id] ?? null),
            'totals' => $data['totals'],
            'on_hand' => array_map($store, $data['on_hand']),
            'receipts' => ['count' => $data['receipts']['count'], 'rows' => array_map($store, $data['receipts']['rows'])],
            'moves' => ['count' => $data['moves']['count'], 'rows' => array_map($store, $data['moves']['rows'])],
            'sales' => ['count' => $data['sales']['count'], 'rows' => array_map(fn (array $r) => $buyer($r, 'Walk-in'), $data['sales']['rows'])],
            'web_orders' => ['count' => $data['web_orders']['count'], 'rows' => array_map(fn (array $r) => $buyer($r, 'Guest'), $data['web_orders']['rows'])],
            'returns' => ['count' => $data['returns']['count'], 'rows' => array_map($store, $data['returns']['rows'])],
            'recall_preview' => $preview,
        ]);
    }

    /**
     * Recall a batch
     *
     * `{reason, block_sales, notify_customers, message?}`. Idempotent per active recall (a repeat
     * may only switch the sales block on and send notices still missing). `notices` (null without
     * notify_customers): `{recipients, queued, skipped, failed, already_notified}`.
     * 422 SMS_NOT_READY / SMS_TEMPLATE_OFF when texting is asked for but not possible.
     */
    public function recall(Request $request, Batch $batch, RecallBatch $recalls): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'max:500'],
            'block_sales' => ['required', 'boolean'],
            'notify_customers' => ['required', 'boolean'],
            'message' => ['nullable', 'string', 'max:480'],
        ]);
        /** @var TenantUser $user */
        $user = $request->user();
        $result = $recalls->recall($user, $batch, $data);

        return ApiResponse::success([
            'batch' => $this->batch($result['batch'], $this->presenter->lookups([$batch->variant_id])['variants'][$batch->variant_id] ?? null),
            'notices' => $result['notices'],
        ]);
    }

    /**
     * Lift a recall
     *
     * `{note}`: clears the sales block; the recall stays on record. 422 BATCH_NOT_RECALLED.
     */
    public function lift(Request $request, Batch $batch, RecallBatch $recalls): JsonResponse
    {
        $data = $request->validate(['note' => ['required', 'string', 'max:500']]);
        /** @var TenantUser $user */
        $user = $request->user();
        $lifted = $recalls->lift($user, $batch, $data['note']);

        return ApiResponse::success(['batch' => $this->batch($lifted, $this->presenter->lookups([$batch->variant_id])['variants'][$batch->variant_id] ?? null)]);
    }

    /**
     * Recalled batches
     *
     * Newest recall first (at most 500): the batch, product, reason, date, by, `blocks_sales`,
     * `state` (active | lifted), `on_hand` (in the branches the user may see) and `notified`
     * (customer texts of the current recall).
     */
    public function index(Request $request): JsonResponse
    {
        /** @var TenantUser $user */
        $user = $request->user();
        $batches = Batch::query()->whereNotNull('recalled_at')->orderByDesc('recalled_at')->orderBy('id')->limit(BatchTrace::LIMIT)->get();
        $ids = $batches->pluck('id')->all();
        $onHand = $this->trace->onHand($ids, $user->accessibleBranchIds());
        $variants = $this->presenter->lookups($batches->pluck('variant_id')->all())['variants'];
        $names = $this->users->names($this->tenant->requireOrganization(), $batches->pluck('recalled_by')->filter()->unique()->values()->all());
        $notified = $ids === [] ? collect() : DB::table('batch_recall_notices as n')
            ->join('batches as b', fn ($j) => $j->on('b.id', '=', 'n.batch_id')->on('b.recall_count', '=', 'n.recall_count'))
            ->whereIn('n.batch_id', $ids)->groupBy('n.batch_id')->selectRaw('n.batch_id, count(*) as notified')->pluck('notified', 'batch_id');

        return ApiResponse::success($batches->map(fn (Batch $b) => [
            'batch' => ['id' => $b->id, 'batch_number' => $b->batch_number, 'expires_on' => $b->expires_on?->toDateString()],
            'variant' => InventoryPresenter::variant($variants[$b->variant_id] ?? null),
            'reason' => $b->recall_reason,
            'recalled_at' => $b->recalled_at?->toIso8601String(),
            'recalled_by' => $b->recalled_by === null ? null : ['id' => $b->recalled_by, 'name' => $names[$b->recalled_by] ?? null],
            'blocks_sales' => $b->recall_blocks_sales,
            'state' => $b->recallState(),
            'lifted_at' => $b->recall_lifted_at?->toIso8601String(),
            'on_hand' => array_reduce($onHand[$b->id] ?? [], fn (string $s, array $r) => Decimal::add($s, $r['quantity'], 3), '0.000'),
            'notified' => (int) ($notified[$b->id] ?? 0),
        ])->values());
    }

    /**
     * @param  array<string, mixed>|null  $variant
     * @return array<string, mixed>
     */
    private function batch(Batch $batch, ?array $variant): array
    {
        $names = $this->users->names($batch->organization_id, array_values(array_filter([$batch->recalled_by, $batch->recall_lifted_by])));
        $user = fn (?string $id) => $id === null ? null : ['id' => $id, 'name' => $names[$id] ?? null];

        return [
            'id' => $batch->id,
            'batch_number' => $batch->batch_number,
            'manufactured_on' => $batch->manufactured_on?->toDateString(),
            'expires_on' => $batch->expires_on?->toDateString(),
            'variant' => InventoryPresenter::variant($variant),
            'recall' => $batch->recallState() === 'none' ? null : [
                'state' => $batch->recallState(),
                'reason' => $batch->recall_reason,
                'blocks_sales' => $batch->recall_blocks_sales,
                'recalled_at' => $batch->recalled_at?->toIso8601String(),
                'recalled_by' => $user($batch->recalled_by),
                'lifted_at' => $batch->recall_lifted_at?->toIso8601String(),
                'lifted_by' => $user($batch->recall_lifted_by),
                'lift_note' => $batch->recall_lift_note,
                'notified' => BatchRecallNotice::query()->where('batch_id', $batch->id)->where('recall_count', $batch->recall_count)->count(),
            ],
        ];
    }
}
