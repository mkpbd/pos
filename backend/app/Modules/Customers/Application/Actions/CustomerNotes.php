<?php

namespace App\Modules\Customers\Application\Actions;

use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Infrastructure\Models\CustomerNote;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use Illuminate\Support\Facades\DB;

/**
 * CU1b: staff notes on a customer. Internal: the customer never sees them. The audit log
 * records every note added, changed or removed, with its text.
 */
class CustomerNotes
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function add(Customer $customer, string $body, bool $pinned): CustomerNote
    {
        return DB::transaction(function () use ($customer, $body, $pinned) {
            $note = CustomerNote::query()->create([
                'customer_id' => $customer->id,
                'body' => $body,
                'is_pinned' => $pinned,
            ]);
            $this->audit->record('customer.note_added', $customer, new: ['note_id' => $note->id, 'body' => $body, 'is_pinned' => $pinned]);

            return $note;
        });
    }

    /** @param array{body?: string, is_pinned?: bool} $changes */
    public function update(CustomerNote $note, array $changes): CustomerNote
    {
        return DB::transaction(function () use ($note, $changes) {
            $old = $note->only(array_keys($changes));
            $note->fill($changes);
            if ($note->isDirty()) {
                $note->save();
                $this->audit->record('customer.note_updated', $this->customer($note), $old, ['note_id' => $note->id] + $changes);
            }

            return $note;
        });
    }

    public function delete(CustomerNote $note): void
    {
        DB::transaction(function () use ($note) {
            $note->delete();
            $this->audit->record('customer.note_deleted', $this->customer($note), ['note_id' => $note->id, 'body' => $note->body]);
        });
    }

    private function customer(CustomerNote $note): ?Customer
    {
        return Customer::withTrashed()->find($note->customer_id);
    }
}
