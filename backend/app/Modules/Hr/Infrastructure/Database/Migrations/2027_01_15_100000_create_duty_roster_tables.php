<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * HR3a duty roster: shifts (a start and an end time; an end at or before the start ends the next
 * morning — a night shift) and one roster entry per employee and day: a shift, or a day off.
 * A day without an entry keeps the HR settings (work start, hours, weekly off days).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('hr_shifts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            // NULL = every branch.
            $table->foreignUuid('branch_id')->nullable()->constrained()->restrictOnDelete();
            $table->string('name', 60);
            $table->string('code', 10);
            $table->time('starts_at');
            $table->time('ends_at');
            $table->integer('break_minutes')->default(0);
            $table->string('color', 7)->nullable();
            $table->boolean('is_active')->default(true);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['organization_id', 'code']);
            $table->index(['organization_id', 'branch_id']);
        });

        Schema::create('duty_roster_entries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('branch_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('employee_id')->constrained()->restrictOnDelete();
            $table->date('date');
            $table->string('kind', 10);
            $table->foreignUuid('shift_id')->nullable()->constrained('hr_shifts')->restrictOnDelete();
            $table->string('note', 255)->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignUuid('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->unique(['employee_id', 'date']);
            $table->index(['organization_id', 'branch_id', 'date']);
            $table->index('shift_id');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE hr_shifts ADD CONSTRAINT hr_shifts_values_check CHECK (starts_at <> ends_at AND break_minutes >= 0 AND break_minutes < 720 AND (color IS NULL OR color ~ '^#[0-9a-fA-F]{6}$'))");
            DB::statement("ALTER TABLE duty_roster_entries ADD CONSTRAINT duty_roster_entries_kind_check CHECK ((kind = 'shift' AND shift_id IS NOT NULL) OR (kind = 'off' AND shift_id IS NULL))");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('duty_roster_entries');
        Schema::dropIfExists('hr_shifts');
    }
};
