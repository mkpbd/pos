<?php

namespace App\Modules\Suppliers\Application\Actions;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Suppliers\Infrastructure\Models\Supplier;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Archived suppliers disappear from pick lists but stay referenced by past purchases.
 */
class ArchiveSupplier
{
    public function __construct(private readonly AuditTrail $audit) {}

    public function archive(Supplier $supplier): void
    {
        DB::transaction(function () use ($supplier) {
            $supplier->delete();
            $this->audit->record('supplier.archived', $supplier, old: ['code' => $supplier->code, 'name' => $supplier->name]);
        });
    }

    public function restore(Supplier $supplier): Supplier
    {
        return DB::transaction(function () use ($supplier) {
            // SU-05: the code may have been reused while archived; the unique index would only say "conflict".
            $taken = Supplier::query()->where('organization_id', $supplier->organization_id)
                ->whereRaw('lower(code) = lower(?)', [$supplier->code])->first(['id', 'name']);
            if ($taken !== null) {
                throw ValidationException::withMessages(['code' => [__('Code :code is now used by :name. Change one of the codes, then restore.', ['code' => $supplier->code, 'name' => $taken->name])]]);
            }

            $supplier->restore();
            $this->audit->record('supplier.restored', $supplier, new: ['code' => $supplier->code, 'name' => $supplier->name]);

            return $supplier;
        });
    }
}
