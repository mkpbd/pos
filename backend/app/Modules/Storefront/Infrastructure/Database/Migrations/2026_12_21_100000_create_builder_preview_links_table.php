<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * B22c: "Preview on your phone" — share links that open the draft of one builder document on the
 * store without signing in. Only the sha256 of the 32-byte random token is stored (never the
 * token); a link lives 24 hours and can be revoked. Additive only; links go with their document.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('builder_preview_links', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->restrictOnDelete();
            $table->foreignUuid('builder_document_id')->constrained('builder_documents')->cascadeOnDelete();
            $table->char('token_hash', 64)->unique();
            $table->timestampTz('expires_at');
            $table->foreignUuid('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('created_at');
            $table->timestampTz('revoked_at')->nullable();
            $table->index(['builder_document_id', 'expires_at'], 'builder_preview_links_doc_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('builder_preview_links');
    }
};
