<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * SC8 §2: approval limits per branch. A row overrides the organization's auto-approve and
 * manager limits for documents (requisitions, purchase orders) of that branch; no row = the
 * organization's limits. Additive.
 *
 * Manual SQL (PostgreSQL):
 *   CREATE TABLE purchase_approval_branch_limits (
 *     id uuid PRIMARY KEY,
 *     organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT,
 *     branch_id uuid NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
 *     auto_approve_limit numeric(18,2) NOT NULL,
 *     manager_limit numeric(18,2) NOT NULL,
 *     created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     updated_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     created_at timestamptz NULL, updated_at timestamptz NULL,
 *     CONSTRAINT purchase_approval_branch_limits_organization_id_branch_id_unique UNIQUE (organization_id, branch_id),
 *     CONSTRAINT purchase_approval_branch_limits_limits_check
 *       CHECK (auto_approve_limit >= 0 AND manager_limit >= 0 AND auto_approve_limit <= manager_limit)
 *   );
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('purchase_approval_branch_limits', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            // Only the limits; nothing else hangs off the row, so it goes with its branch.
            $table->foreignUuid('branch_id')->constrained()->cascadeOnDelete();
            $table->decimal('auto_approve_limit', 18, 2);
            $table->decimal('manager_limit', 18, 2);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['organization_id', 'branch_id']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE purchase_approval_branch_limits ADD CONSTRAINT purchase_approval_branch_limits_limits_check
                CHECK (auto_approve_limit >= 0 AND manager_limit >= 0 AND auto_approve_limit <= manager_limit)');
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('purchase_approval_branch_limits');
    }
};
