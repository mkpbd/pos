<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * ACC1: double-entry books. The chart of accounts per organization (system accounts carry a
 * system_key the posting rules use), journals and their lines (append-only; every journal must
 * balance — checked in code and by a deferred constraint trigger at commit), the per-organization
 * accounting settings and the posting failures of automatic journals (one row per source).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('accounts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->string('code', 20);
            $table->string('name', 120);
            $table->string('type', 10);
            $table->uuid('parent_id')->nullable();
            $table->string('system_key', 80)->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();

            $table->unique(['organization_id', 'code']);
        });

        Schema::create('journals', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('branch_id')->nullable()->constrained()->restrictOnDelete();
            $table->string('number', 30);
            // The organization's local day.
            $table->date('date');
            $table->string('memo', 255);
            $table->string('source_type', 40)->nullable();
            $table->uuid('source_id')->nullable();
            $table->string('source_number', 60)->nullable();
            // post | reversal | manual | opening
            $table->string('kind', 20);
            $table->uuid('reverses_journal_id')->nullable();
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at');

            $table->unique(['organization_id', 'number']);
            $table->index(['organization_id', 'date']);
        });

        // Self-references, added once the primary keys exist.
        Schema::table('accounts', fn (Blueprint $table) => $table->foreign('parent_id')->references('id')->on('accounts')->restrictOnDelete());
        Schema::table('journals', fn (Blueprint $table) => $table->foreign('reverses_journal_id')->references('id')->on('journals')->restrictOnDelete());

        Schema::create('journal_lines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('journal_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('account_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('branch_id')->nullable()->constrained()->restrictOnDelete();
            $table->decimal('debit', 18, 2)->default(0);
            $table->decimal('credit', 18, 2)->default(0);
            $table->string('description', 255)->nullable();
            // customer | supplier
            $table->string('party_type', 20)->nullable();
            $table->uuid('party_id')->nullable();
            $table->unsignedSmallInteger('position')->default(0);

            $table->index('journal_id');
            $table->index(['organization_id', 'account_id']);
        });

        Schema::create('accounting_settings', function (Blueprint $table) {
            $table->foreignUuid('organization_id')->primary()->constrained()->restrictOnDelete();
            $table->unsignedSmallInteger('fiscal_year_start_month')->default(7);
            $table->boolean('posting_enabled')->default(true);
            $table->date('posted_from')->nullable();
            $table->timestampsTz();
        });

        Schema::create('accounting_posting_failures', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->string('source_type', 40);
            $table->uuid('source_id');
            $table->text('error');
            $table->unsignedInteger('attempts')->default(1);
            $table->timestampTz('last_attempt_at');

            $table->unique(['organization_id', 'source_type', 'source_id']);
        });

        DB::statement('CREATE UNIQUE INDEX accounts_system_key_unique ON accounts (organization_id, system_key) WHERE system_key IS NOT NULL');
        // The idempotency key of automatic journals: one journal per source and kind.
        DB::statement('CREATE UNIQUE INDEX journals_source_unique ON journals (organization_id, source_type, source_id, kind) WHERE source_type IS NOT NULL');
        // A journal is reversed at most once.
        DB::statement('CREATE UNIQUE INDEX journals_reverses_unique ON journals (reverses_journal_id) WHERE reverses_journal_id IS NOT NULL');

        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                ALTER TABLE accounts
                    ADD CONSTRAINT accounts_type_check CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense'));

                ALTER TABLE journals
                    ADD CONSTRAINT journals_kind_check CHECK (kind IN ('post', 'reversal', 'manual', 'opening'));

                ALTER TABLE journal_lines
                    ADD CONSTRAINT journal_lines_amounts_check
                        CHECK (debit >= 0 AND credit >= 0 AND ((debit > 0) <> (credit > 0))),
                    ADD CONSTRAINT journal_lines_party_check
                        CHECK (party_type IS NULL OR party_type IN ('customer', 'supplier'));

                ALTER TABLE accounting_settings
                    ADD CONSTRAINT accounting_settings_month_check CHECK (fiscal_year_start_month BETWEEN 1 AND 12);

                CREATE OR REPLACE FUNCTION prevent_journal_mutation() RETURNS trigger AS $$
                BEGIN
                    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
                END;
                $$ LANGUAGE plpgsql;

                CREATE TRIGGER journals_append_only BEFORE UPDATE OR DELETE ON journals
                    FOR EACH ROW EXECUTE FUNCTION prevent_journal_mutation();
                CREATE TRIGGER journal_lines_append_only BEFORE UPDATE OR DELETE ON journal_lines
                    FOR EACH ROW EXECUTE FUNCTION prevent_journal_mutation();

                -- At commit: the journal has at least two lines, all in its organization, and they balance.
                CREATE OR REPLACE FUNCTION check_journal_balanced() RETURNS trigger AS $$
                DECLARE
                    v_journal uuid;
                    v_org uuid;
                    v_lines integer;
                    v_debit numeric;
                    v_credit numeric;
                    v_foreign integer;
                BEGIN
                    IF TG_TABLE_NAME = 'journals' THEN
                        v_journal := NEW.id;
                    ELSE
                        v_journal := NEW.journal_id;
                    END IF;

                    SELECT organization_id INTO v_org FROM journals WHERE id = v_journal;

                    SELECT count(*), coalesce(sum(debit), 0), coalesce(sum(credit), 0),
                           count(*) FILTER (WHERE organization_id <> v_org)
                      INTO v_lines, v_debit, v_credit, v_foreign
                      FROM journal_lines WHERE journal_id = v_journal;

                    IF v_lines < 2 OR v_debit <> v_credit OR v_foreign > 0 THEN
                        RAISE EXCEPTION 'Journal % is not balanced (% lines, debit %, credit %)', v_journal, v_lines, v_debit, v_credit
                            USING ERRCODE = '23514', CONSTRAINT = 'journal_balanced';
                    END IF;

                    RETURN NULL;
                END;
                $$ LANGUAGE plpgsql;

                CREATE CONSTRAINT TRIGGER journals_balanced AFTER INSERT ON journals
                    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balanced();
                CREATE CONSTRAINT TRIGGER journal_lines_balanced AFTER INSERT ON journal_lines
                    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_journal_balanced();
            SQL);
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                DROP TRIGGER IF EXISTS journal_lines_balanced ON journal_lines;
                DROP TRIGGER IF EXISTS journals_balanced ON journals;
                DROP TRIGGER IF EXISTS journal_lines_append_only ON journal_lines;
                DROP TRIGGER IF EXISTS journals_append_only ON journals;
                DROP FUNCTION IF EXISTS check_journal_balanced();
                DROP FUNCTION IF EXISTS prevent_journal_mutation();
            SQL);
        }

        Schema::dropIfExists('accounting_posting_failures');
        Schema::dropIfExists('accounting_settings');
        Schema::dropIfExists('journal_lines');
        Schema::dropIfExists('journals');
        Schema::dropIfExists('accounts');
    }
};
