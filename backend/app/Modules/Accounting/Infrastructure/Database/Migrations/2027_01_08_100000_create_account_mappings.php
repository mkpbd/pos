<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ACC3a: account mapping. A row points a posting purpose (a system key such as "sales" or
 * "cash", or "expense_category:<uuid>") at an account of the organization's chart, for the
 * whole organization (branch_id null) or, for money purposes, one branch. Without a row the
 * purpose posts to its system account as before. New table only: existing journals are
 * untouched.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('account_mappings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->string('purpose', 80);
            $table->foreignUuid('branch_id')->nullable()->constrained()->restrictOnDelete();
            $table->foreignUuid('account_id')->constrained('accounts')->restrictOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            // "Is this account mapped?" (account edits) and the FK.
            $table->index(['organization_id', 'account_id']);
        });

        // One account per purpose and branch; the organization-wide row has branch_id null.
        DB::statement('CREATE UNIQUE INDEX account_mappings_purpose_branch_unique ON account_mappings (organization_id, purpose, branch_id) NULLS NOT DISTINCT');
    }

    public function down(): void
    {
        Schema::dropIfExists('account_mappings');
    }
};
