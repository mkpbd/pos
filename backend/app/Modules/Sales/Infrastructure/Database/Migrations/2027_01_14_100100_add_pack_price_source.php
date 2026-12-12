<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * SC10: `sale_lines.price_source` gains `pack` — the units were priced at a pack (carton) price
 * (catalog | wholesale | tier | pack | override | open).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        DB::unprepared(<<<'SQL'
            ALTER TABLE sale_lines DROP CONSTRAINT IF EXISTS sale_lines_price_source_check;
            ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_price_source_check
                CHECK (price_source IN ('catalog', 'wholesale', 'tier', 'pack', 'override', 'open')
                    AND promotion_discount >= 0 AND promotion_discount <= discount_amount);
        SQL);
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            return;
        }

        // NOT VALID: sales already recorded at pack prices are kept as they are.
        DB::unprepared(<<<'SQL'
            ALTER TABLE sale_lines DROP CONSTRAINT IF EXISTS sale_lines_price_source_check;
            ALTER TABLE sale_lines ADD CONSTRAINT sale_lines_price_source_check
                CHECK (price_source IN ('catalog', 'wholesale', 'tier', 'override', 'open')
                    AND promotion_discount >= 0 AND promotion_discount <= discount_amount) NOT VALID;
        SQL);
    }
};
