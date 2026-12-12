<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * AC1: roles held in one branch only, and per-user permission overrides.
 *
 * - branch_role_user: role R applies to user U only while U works in branch B (the request's
 *   active branch). Organization consistency (user, role and branch of one organization) is
 *   checked by AssignUserAccess. Org-wide roles stay in role_user.
 * - permission_user: org-wide grant / deny of one catalog permission for one user. No FK to
 *   `permissions`: overrides of a permission removed from the catalog are ignored when read
 *   (joined on the catalog), so a `pos:permissions:sync` never fails or silently cascades.
 *
 * New, empty tables: no rewrite of existing data, only short catalog locks.
 *
 * Manual SQL (PostgreSQL):
 *   CREATE TABLE branch_role_user (
 *     user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
 *     branch_id uuid NOT NULL REFERENCES branches (id) ON DELETE CASCADE,
 *     role_id uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
 *     PRIMARY KEY (user_id, branch_id, role_id));
 *   CREATE INDEX branch_role_user_branch_id_index ON branch_role_user (branch_id);
 *   CREATE INDEX branch_role_user_role_id_index ON branch_role_user (role_id);
 *   CREATE TABLE permission_user (
 *     user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
 *     permission_name varchar(100) NOT NULL,
 *     effect varchar(5) NOT NULL CONSTRAINT permission_user_effect_check CHECK (effect IN ('grant', 'deny')),
 *     created_by uuid NULL REFERENCES users (id) ON DELETE SET NULL,
 *     created_at timestamptz NULL, updated_at timestamptz NULL,
 *     PRIMARY KEY (user_id, permission_name));
 * Rollback:
 *   DROP TABLE IF EXISTS permission_user;
 *   DROP TABLE IF EXISTS branch_role_user;
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('branch_role_user', function (Blueprint $table) {
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('branch_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('role_id')->constrained()->cascadeOnDelete();
            $table->primary(['user_id', 'branch_id', 'role_id']);
            $table->index('branch_id');
            // Role deletion cascades through this FK.
            $table->index('role_id');
        });

        Schema::create('permission_user', function (Blueprint $table) {
            $table->foreignUuid('user_id')->constrained()->cascadeOnDelete();
            $table->string('permission_name', 100);
            $table->string('effect', 5);
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();
            $table->primary(['user_id', 'permission_name']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE permission_user ADD CONSTRAINT permission_user_effect_check CHECK (effect IN ('grant', 'deny'))");
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('permission_user');
        Schema::dropIfExists('branch_role_user');
    }
};
