<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * HR3b: attendance judged against the duty roster — the shift the day was judged by, the minutes
 * late and left early, who corrected the clock times by hand, and `import` as a source
 * (fingerprint device CSV).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendance_days', function (Blueprint $table) {
            $table->foreignUuid('shift_id')->nullable()->after('status')->constrained('hr_shifts')->nullOnDelete();
            $table->integer('late_minutes')->default(0)->after('worked_minutes');
            $table->integer('early_minutes')->default(0)->after('late_minutes');
            $table->timestampTz('corrected_at')->nullable()->after('note');
            $table->foreignUuid('corrected_by')->nullable()->after('corrected_at')->constrained('users')->nullOnDelete();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE attendance_days DROP CONSTRAINT IF EXISTS attendance_days_source_check');
            DB::statement("ALTER TABLE attendance_days ADD CONSTRAINT attendance_days_source_check CHECK (source IN ('sheet', 'clock', 'leave', 'system', 'import'))");
            DB::statement('ALTER TABLE attendance_days ADD CONSTRAINT attendance_days_duty_minutes_check CHECK (late_minutes >= 0 AND early_minutes >= 0)');
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE attendance_days DROP CONSTRAINT IF EXISTS attendance_days_duty_minutes_check');
            DB::statement('ALTER TABLE attendance_days DROP CONSTRAINT IF EXISTS attendance_days_source_check');
            DB::statement("ALTER TABLE attendance_days ADD CONSTRAINT attendance_days_source_check CHECK (source IN ('sheet', 'clock', 'leave', 'system'))");
        }
        Schema::table('attendance_days', function (Blueprint $table) {
            $table->dropConstrainedForeignId('shift_id');
            $table->dropConstrainedForeignId('corrected_by');
            $table->dropColumn(['late_minutes', 'early_minutes', 'corrected_at']);
        });
    }
};
