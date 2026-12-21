#!/usr/bin/env bash
# Enterprise POS — repair a server whose `php artisan migrate` stops on migrations that are not POS code
# (docs/DEPLOYMENT_GUIDE.md "Database", deploy/README.md).
#
# Run on the SERVER:   bash deploy/scripts/fix-migrations.sh   (or from backend/: bash ../deploy/scripts/fix-migrations.sh)
# 1. backs up the database, 2. moves migration files that are not part of the POS repo
# (e.g. create_posts_table) out of the way, 3. finds tables no POS migration creates
# (e.g. posts) and, after you type y, moves them to the schema stray_tables,
# 4. runs the pending POS migrations. Drops no table, deletes no data.
set -euo pipefail

# Work in backend/: the current folder when it holds artisan, otherwise the backend/ beside this script.
[ -f artisan ] || cd "$(dirname "$0")/../../backend" 2>/dev/null || true
[ -f artisan ] || { echo "Run this inside the backend/ folder (where artisan is)."; exit 1; }

STASH=../stray-migrations
mkdir -p "$STASH"

echo "== 1. Database backup"
cfg() { php artisan tinker --execute="echo config('database.connections.pgsql.$1');" 2>/dev/null | tail -1; }
DB=$(cfg database)
if command -v pg_dump >/dev/null 2>&1; then
  OUT="../${DB}_backup_$(date +%Y%m%d_%H%M%S).sql"
  if PGPASSWORD="$(cfg password)" pg_dump -h "$(cfg host)" -p "$(cfg port)" -U "$(cfg username)" "$DB" > "$OUT" && [ -s "$OUT" ]; then
    echo "Backup: $OUT"
  else
    echo "Backup failed: back up the '$DB' database yourself, then press Enter (Ctrl+C to stop)."; read -r
  fi
else
  echo "pg_dump not found: back up the '$DB' database yourself, then press Enter (Ctrl+C to stop)."; read -r
fi

echo "== 2. Stray migration files"
FILES=$(find . -path ./vendor -prune -o -name "*create_posts_table*.php" -print)
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  # Any migration file git does not know about is not part of the POS code.
  FILES="$FILES $(git ls-files --others --exclude-standard -- database/migrations 'app/Modules/*/Infrastructure/Database/Migrations')"
fi
for f in $FILES; do
  [ -f "$f" ] || continue
  echo "moving $f -> $STASH/"
  mv "$f" "$STASH/"
done

echo "== 3. Tables and migration rows that are not from the POS code"
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
cat > "$TMP" <<'PHP'
<?php
// php <this file> <backend dir> list|apply
[, $base, $mode] = $argv + [null, null, 'list'];
require $base.'/vendor/autoload.php';
$app = require $base.'/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$db = Illuminate\Support\Facades\DB::connection();

$files = array_merge(glob($base.'/database/migrations/*.php'), glob($base.'/app/Modules/*/Infrastructure/Database/Migrations/*.php'));
$src = implode("\n", array_map('file_get_contents', $files));
$names = array_map(fn ($f) => basename($f, '.php'), $files);

$tables = array_column($db->select("select table_name from information_schema.tables where table_schema = current_schema() and table_type = 'BASE TABLE' order by 1"), 'table_name');
// A POS table is named in some POS migration; anything else came from elsewhere.
$extra = array_values(array_filter($tables, fn ($t) => $t !== 'migrations' && ! str_contains($src, "'$t'") && ! str_contains($src, "\"$t\"")));
$orphans = array_values(array_diff($db->table('migrations')->pluck('migration')->all(), $names));
$q = fn ($t) => '"'.str_replace('"', '""', $t).'"';

if ($mode === 'list') {
    if (! $extra && ! $orphans) { echo "None: every table and migration row belongs to the POS code.\n"; exit(0); }
    foreach ($extra as $t) { echo "table  $t (".$db->table($t)->count()." rows)\n"; }
    foreach ($orphans as $m) { echo "migration row without a file: $m\n"; }
    exit(10);
}

$db->transaction(function () use ($db, $extra, $orphans, $q) {
    $db->statement('create schema if not exists stray_tables');
    foreach ($extra as $t) {
        if ($db->selectOne("select 1 as x from information_schema.tables where table_schema = 'stray_tables' and table_name = ?", [$t])) {
            throw new RuntimeException("stray_tables.$t already exists: rename or drop it first.");
        }
        $db->statement('alter table '.$q($t).' set schema stray_tables');
        echo "moved table $t -> stray_tables.$t\n";
    }
    if ($orphans) {
        $db->statement('create table if not exists stray_tables.removed_migration_rows (migration varchar(255), batch integer, removed_at timestamptz default now())');
        foreach ($db->table('migrations')->whereIn('migration', $orphans)->get() as $row) {
            $db->table('stray_tables.removed_migration_rows')->insert(['migration' => $row->migration, 'batch' => $row->batch]);
        }
        $db->table('migrations')->whereIn('migration', $orphans)->delete();
        echo 'removed '.count($orphans)." migration row(s), kept in stray_tables.removed_migration_rows\n";
    }
});
PHP
rc=0; php "$TMP" "$PWD" list || rc=$?
if [ "$rc" -eq 10 ]; then
  read -r -p "Move these tables to the schema stray_tables and remove these migration rows? [y/N] " ans
  if [ "$ans" = "y" ] || [ "$ans" = "Y" ]; then php "$TMP" "$PWD" apply; else echo "Left as they are."; fi
elif [ "$rc" -ne 0 ]; then
  echo "Table check failed (exit $rc)."; exit "$rc"
fi

echo "== 4. Migrate"
php artisan migrate --force

echo "== 5. Check"
if php artisan migrate:status | grep -qi pending; then
  echo "Still pending:"; php artisan migrate:status | grep -i pending; exit 1
fi
php artisan tinker --execute="echo Schema::hasColumn('product_barcodes','price') ? 'product_barcodes.price OK' : 'product_barcodes.price MISSING';"
echo
php artisan optimize:clear
echo "Done. Moved files (if any) are in $STASH"
echo "Moved tables (if any) are in the schema stray_tables. Put one back:  ALTER TABLE stray_tables.<name> SET SCHEMA public;"
