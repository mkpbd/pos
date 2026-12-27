<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * LC1b: cards in live chat messages (a product, an order's status, a picture), opening hours with
 * the words shown outside them, and quick replies for staff.
 *
 * `live_chat_messages.attachment`: {"type": "product"|"order", "id": uuid} or {"type": "image",
 * "path", "width", "height"}; a message with one may have no text.
 * `live_chat_settings.hours`: {"mon": ["09:00", "21:00"] | null, … "sun"}, null = always open.
 * `live_chat_settings.quick_replies`: [{"shortcut", "text", "text_bn"}].
 *
 * Manual SQL (PostgreSQL), same as up():
 *   ALTER TABLE live_chat_settings
 *       ADD COLUMN hours jsonb NULL,
 *       ADD COLUMN away_message varchar(200) NULL,
 *       ADD COLUMN away_message_bn varchar(200) NULL,
 *       ADD COLUMN quick_replies jsonb NULL;
 *   ALTER TABLE live_chat_messages ADD COLUMN attachment jsonb NULL;
 *   ALTER TABLE live_chat_messages DROP CONSTRAINT live_chat_messages_check;
 *   ALTER TABLE live_chat_messages ADD CONSTRAINT live_chat_messages_check
 *       CHECK (role IN ('shopper', 'staff') AND position > 0 AND (length(btrim(body)) > 0 OR attachment IS NOT NULL));
 * Undo: messages that are only a card have no text, so the old CHECK cannot come back while there
 * are any; down() keeps the new CHECK's meaning by giving them the text '-'.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('live_chat_settings', function (Blueprint $table) {
            $table->jsonb('hours')->nullable();
            $table->string('away_message', 200)->nullable();
            $table->string('away_message_bn', 200)->nullable();
            $table->jsonb('quick_replies')->nullable();
        });
        Schema::table('live_chat_messages', function (Blueprint $table) {
            $table->jsonb('attachment')->nullable();
        });
        $this->check('(length(btrim(body)) > 0 OR attachment IS NOT NULL)');
    }

    public function down(): void
    {
        DB::table('live_chat_messages')->whereRaw("btrim(body) = ''")->update(['body' => '-']);
        $this->check('length(btrim(body)) > 0');
        Schema::table('live_chat_messages', fn (Blueprint $table) => $table->dropColumn('attachment'));
        Schema::table('live_chat_settings', fn (Blueprint $table) => $table->dropColumn(['hours', 'away_message', 'away_message_bn', 'quick_replies']));
    }

    private function check(string $text): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE live_chat_messages DROP CONSTRAINT live_chat_messages_check');
            DB::statement("ALTER TABLE live_chat_messages ADD CONSTRAINT live_chat_messages_check CHECK (role IN ('shopper', 'staff') AND position > 0 AND {$text})");
        }
    }
};
