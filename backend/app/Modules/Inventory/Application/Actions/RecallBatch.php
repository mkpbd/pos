<?php

namespace App\Modules\Inventory\Application\Actions;

use App\Modules\Inventory\Infrastructure\Models\Batch;
use App\Modules\Inventory\Infrastructure\Models\BatchRecallNotice;
use App\Modules\Inventory\Infrastructure\Queries\BatchTrace;
use App\Modules\Organizations\Application\Contracts\OrganizationDirectory;
use App\Modules\Products\Application\Contracts\ProductDirectory;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\BangladeshMobile;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use App\Modules\Sms\Application\Contracts\SmsSender;
use App\Modules\Storefront\Application\Queries\StorefrontConfig;
use Illuminate\Support\Facades\DB;

/**
 * SC6 §1: batch recalls.
 *
 * Recall: under a row lock on the batch, a new recall (numbered by `recall_count`) records who,
 * when and why, and whether it blocks sales (the ledger then never allocates the batch to a
 * sale, and a sale naming it is refused with BATCH_RECALLED). Recalling an active recall again
 * is idempotent: it can only switch the sales block on and send notices still missing.
 *
 * Notices (`notify_customers`): one `batch_recall` SMS per distinct customer phone that bought
 * from the batch at the till or online, never twice per phone and recall (`batch_recall_notices`,
 * unique per batch × recall × phone hash). The text is the "Batch recall" template ({product}
 * {batch} {shop} {shop_phone}) in the store's language, or `message` as typed. SMS_NOT_READY /
 * SMS_TEMPLATE_OFF (422) refuse the recall before anything changes. Phones are only ever
 * stored, audited and returned masked.
 *
 * Lift: clears the sales block and records who lifted it and why; the recall stays on record.
 */
class RecallBatch
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BatchTrace $trace,
        private readonly SmsSender $sms,
        private readonly ProductDirectory $products,
        private readonly OrganizationDirectory $organizations,
        private readonly StorefrontConfig $storefront,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{reason: string, block_sales: bool, notify_customers: bool, message?: ?string}  $data
     * @return array{batch: Batch, notices: ?array{recipients: int, queued: int, skipped: int, failed: int, already_notified: int}}
     *
     * @throws BusinessRuleViolation SMS_NOT_READY, SMS_TEMPLATE_OFF
     */
    public function recall(TenantUser $actor, Batch $batch, array $data): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $notify = (bool) $data['notify_customers'];
        $message = trim((string) ($data['message'] ?? ''));
        $text = null;
        if ($notify) {
            if (! $this->sms->ready($organizationId)) {
                throw new BusinessRuleViolation('SMS_NOT_READY', 'Text messages are not set up. Switch SMS on in Settings → SMS.');
            }
            if ($message === '' && ! $this->sms->templateEnabled($organizationId, SmsSender::BATCH_RECALL)) {
                throw new BusinessRuleViolation('SMS_TEMPLATE_OFF', 'The "Batch recall" text message is switched off in Settings → SMS.');
            }
            $text = $message !== '' ? $message : $this->text($organizationId, $batch);
        }

        return DB::transaction(function () use ($actor, $batch, $data, $text, $organizationId) {
            $locked = Batch::query()->whereKey($batch->id)->lockForUpdate()->firstOrFail();
            $before = $this->snapshot($locked);

            if ($locked->recallState() !== 'active') {
                $locked->forceFill([
                    'recalled_at' => now(),
                    'recall_reason' => trim($data['reason']),
                    'recall_blocks_sales' => (bool) $data['block_sales'],
                    'recalled_by' => $actor->getAuthIdentifier(),
                    'recall_count' => $locked->recall_count + 1,
                    'recall_lifted_at' => null,
                    'recall_lifted_by' => null,
                    'recall_lift_note' => null,
                ])->save();
                $this->audit->record('batch.recalled', $locked, $before, $this->snapshot($locked), ['batch_number' => $locked->batch_number]);
            } elseif ($data['block_sales'] && ! $locked->recall_blocks_sales) {
                $locked->forceFill(['recall_blocks_sales' => true])->save();
                $this->audit->record('batch.recall_blocked', $locked, $before, $this->snapshot($locked), ['batch_number' => $locked->batch_number]);
            }

            $notices = $text === null ? null : $this->notify($actor, $locked, $organizationId, $text);

            return ['batch' => $locked, 'notices' => $notices];
        });
    }

    /**
     * Idempotent: lifting a lifted recall changes nothing.
     *
     * @throws BusinessRuleViolation BATCH_NOT_RECALLED
     */
    public function lift(TenantUser $actor, Batch $batch, string $note): Batch
    {
        return DB::transaction(function () use ($actor, $batch, $note) {
            $locked = Batch::query()->whereKey($batch->id)->lockForUpdate()->firstOrFail();
            if ($locked->recallState() === 'none') {
                throw new BusinessRuleViolation('BATCH_NOT_RECALLED', "Batch {$locked->batch_number} has not been recalled.", ['batch_id' => $locked->id]);
            }
            if ($locked->recallState() === 'lifted') {
                return $locked;
            }

            $before = $this->snapshot($locked);
            $locked->forceFill([
                'recall_blocks_sales' => false,
                'recall_lifted_at' => now(),
                'recall_lifted_by' => $actor->getAuthIdentifier(),
                'recall_lift_note' => trim($note),
            ])->save();
            $this->audit->record('batch.recall_lifted', $locked, $before, $this->snapshot($locked), ['batch_number' => $locked->batch_number]);

            return $locked;
        });
    }

    /**
     * The "Batch recall" template text for a batch (also the preview on the trace).
     */
    public function text(string $organizationId, Batch $batch): string
    {
        $variant = $this->products->variants($organizationId, [$batch->variant_id])[$batch->variant_id] ?? null;

        return $this->sms->renderTemplate($organizationId, SmsSender::BATCH_RECALL, $this->locale(), [
            'product' => $variant['product_name'] ?? null,
            'batch' => $batch->batch_number,
            'shop_phone' => $this->organizations->summary($organizationId)['phone'] ?? null,
        ]);
    }

    /**
     * @return array{recipients: int, queued: int, skipped: int, failed: int, already_notified: int}
     */
    private function notify(TenantUser $actor, Batch $batch, string $organizationId, string $text): array
    {
        $recipients = $this->trace->recipients($batch);
        $sent = BatchRecallNotice::query()->where('batch_id', $batch->id)->where('recall_count', $batch->recall_count)
            ->pluck('phone_hash')->flip();
        $counts = ['recipients' => count($recipients), 'queued' => 0, 'skipped' => 0, 'failed' => 0, 'already_notified' => 0];

        foreach ($recipients as $phone => $customerId) {
            $hash = hash_hmac('sha256', (string) $phone, (string) config('app.key'));
            if ($sent->has($hash)) {
                $counts['already_notified']++;

                continue;
            }

            $messageId = $this->sms->queue($organizationId, (string) $phone, SmsSender::BATCH_RECALL, $text,
                "batch_recall:{$batch->id}:{$batch->recall_count}:".substr($hash, 0, 40), 'batch', $batch->id);
            $status = match ($messageId === null ? null : $this->sms->messageStatus($organizationId, $messageId)) {
                'queued', 'sent' => 'queued',
                'skipped' => 'skipped',
                default => 'failed',
            };
            BatchRecallNotice::query()->create([
                'batch_id' => $batch->id,
                'recall_count' => $batch->recall_count,
                'customer_id' => $customerId,
                'phone_masked' => BangladeshMobile::masked((string) $phone),
                'phone_hash' => $hash,
                'sms_message_id' => $messageId,
                'status' => $status,
                'created_by' => $actor->getAuthIdentifier(),
                'created_at' => now(),
            ]);
            $counts[$status]++;
        }

        $this->audit->record('batch.recall_notified', $batch, [], [], ['batch_number' => $batch->batch_number, 'recall' => $batch->recall_count] + $counts);

        return $counts;
    }

    /**
     * @return array<string, mixed>
     */
    private function snapshot(Batch $batch): array
    {
        return [
            'recalled_at' => $batch->recalled_at?->toIso8601String(),
            'recall_reason' => $batch->recall_reason,
            'recall_blocks_sales' => (bool) $batch->recall_blocks_sales,
            'recall_count' => (int) $batch->recall_count,
            'recall_lifted_at' => $batch->recall_lifted_at?->toIso8601String(),
            'recall_lift_note' => $batch->recall_lift_note,
        ];
    }

    /** The store's default language (Bangla only while Bangla is on), as for digital receipts. */
    private function locale(): string
    {
        $settings = $this->storefront->settings();

        return $settings->bangla_enabled && $settings->default_locale === 'bn' ? 'bn' : 'en';
    }
}
