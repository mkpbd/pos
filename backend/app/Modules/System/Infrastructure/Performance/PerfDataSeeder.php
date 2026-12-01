<?php

namespace App\Modules\System\Infrastructure\Performance;

use App\Modules\Accounting\Application\Services\ChartOfAccounts;
use App\Modules\Accounting\Domain\SystemAccount;
use App\Modules\Branches\Application\Actions\CreateBranch;
use App\Modules\Organizations\Application\Actions\ProvisionOrganization;
use App\Modules\Organizations\Application\DTOs\ProvisionOrganizationData;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Users\Domain\Roles\SystemRole;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use RuntimeException;

/**
 * G1c: production-sized data for `EXPLAIN` (development and testing databases only).
 *
 * One large organization ("Perf Mart": 5 branches, 10 stores, at scale 1 about 50 000 products,
 * 80 000 variants, 200 000 customers, 600 000 sales with 2 000 000 lines over two years,
 * 150 000 web orders, 3 000 000 stock movements, 50 000 purchase order lines, audit and sign-in
 * rows) plus a few small organizations so tenant filters have something to filter out.
 *
 * The organizations, branches and their default stores come from the real provisioning
 * actions; everything else is bulk SQL (`INSERT … SELECT generate_series`, PostgreSQL 18
 * `uuidv7(shift)` so keys are time-ordered like the application's UUIDv7). The rows satisfy
 * every CHECK constraint and foreign key; append-only tables only receive inserts. The data is
 * shaped like the application writes it (exclusive tax, completed / cancelled sales, sale and
 * web-order stock movements, payments ledger rows) but no stock ledger replay is done:
 * `stock_levels` quantities are synthetic and `balance_after` is not a running balance.
 *
 * Writes across modules on purpose — this is a seeding tool like `database/seeders`, never
 * called by the application.
 */
final class PerfDataSeeder
{
    public const SLUG_PREFIX = 'perf-';

    public const MAIN_NAME = 'Perf Mart';

    public const MAIN_HOST = 'perf-mart.shop.test';

    public const OWNER_EMAIL = 'perf-owner@perf.test';

    public const MANAGER_EMAIL = 'perf-manager@perf.test';

    public const PASSWORD = 'password';

    /** Base volumes at scale 1. */
    private const BASE = [
        'products' => 50_000,
        'customers' => 200_000,
        'sales' => 600_000,
        'orders' => 150_000,
        'movements' => 3_000_000,
        'purchase_orders' => 5_000,
        'expenses' => 8_000,
        'audit' => 500_000,
        'logins' => 60_000,
        'suppliers' => 500,
        'brands' => 300,
        'categories' => 200,
        'kits' => 200,
        'assemblies' => 2_000,
        'adjustments' => 20_000,
        'drawer_openings' => 20_000,
        'locations' => 480,
    ];

    private const DAYS = 730;

    private const CHUNKS = 24;

    /** @var Closure(string): void */
    private Closure $log;

    public function __construct(
        private readonly ProvisionOrganization $provision,
        private readonly CreateBranch $createBranch,
        private readonly TenantContext $tenant,
        private readonly ChartOfAccounts $chart,
    ) {}

    /**
     * @param  Closure(string): void  $log
     * @return array{organization_id: string, counts: array<string, int>, small: list<string>}
     */
    public function seed(float $scale, int $smallOrganizations, Closure $log): array
    {
        if (DB::getDriverName() !== 'pgsql') {
            throw new RuntimeException('The performance seed needs PostgreSQL (18+, for uuidv7).');
        }
        if (DB::table('organizations')->where('slug', 'like', self::SLUG_PREFIX.'%')->exists()) {
            throw new RuntimeException('Performance organizations already exist. Run `php artisan migrate:fresh --seed` first.');
        }
        $this->log = $log;

        DB::statement("SET synchronous_commit = 'off'");
        DB::statement("SET work_mem = '256MB'");

        $main = $this->seedOrganization(self::MAIN_NAME, 'pm', self::OWNER_EMAIL, self::MAIN_HOST, $scale, branches: 5, withManager: true);
        $small = [];
        for ($i = 1; $i <= $smallOrganizations; $i++) {
            $small[] = $this->seedOrganization("Perf Small {$i}", "s{$i}", "perf-small-{$i}@perf.test", "perf-small-{$i}.shop.test", max(0.001, $scale / 100), branches: 1, withManager: false)['organization_id'];
        }

        // VACUUM sets the visibility map (index-only scans) like autovacuum would in production;
        // inside a transaction (tests) only ANALYZE is possible.
        $this->step('vacuum analyze', function () {
            $command = DB::transactionLevel() > 0 ? 'ANALYZE' : 'VACUUM (ANALYZE)';
            foreach (self::TABLES as $table) {
                DB::statement("{$command} {$table}");
            }
        });

        return ['organization_id' => $main['organization_id'], 'counts' => $main['counts'], 'small' => $small];
    }

    /** Tables the seed writes (vacuumed and analyzed at the end). */
    private const TABLES = ['categories', 'brands', 'category_listings', 'brand_listings', 'products', 'product_variants', 'product_barcodes',
        'product_listings', 'variant_listings', 'product_images', 'customers', 'customer_accounts', 'stock_levels', 'stock_movements',
        'sales', 'sale_lines', 'sale_payments', 'sale_returns', 'sale_return_lines', 'payments', 'orders', 'order_lines', 'order_addresses',
        'suppliers', 'supplier_products', 'purchase_orders', 'purchase_order_lines', 'expenses', 'expense_categories', 'audit_logs',
        'login_activities', 'users', 'branch_user', 'role_user', 'stores', 'branches',
        'goods_receipts', 'goods_receipt_lines', 'supplier_payments', 'supplier_allocations', 'supplier_price_history', 'demand_events', 'batches',
        'stock_adjustments', 'stock_adjustment_lines', 'pos_drawer_openings', 'storage_locations', 'variant_locations', 'product_components',
        'stock_assemblies', 'stock_assembly_lines', 'stocktakes', 'stocktake_lines', 'accounts', 'journals', 'journal_lines',
        'bank_reconciliations', 'bank_reconciliation_lines'];

    /**
     * @return array{organization_id: string, counts: array<string, int>}
     */
    private function seedOrganization(string $name, string $tag, string $ownerEmail, string $host, float $scale, int $branches, bool $withManager): array
    {
        $n = fn (string $key, int $min = 1) => max($min, (int) round(self::BASE[$key] * $scale));
        $p = [
            'P' => $n('products', 20),
            'C' => $n('customers', 50),
            'S' => $n('sales', 100),
            'O' => $n('orders', 30),
            'MOV' => $n('movements', 100),
            'PO' => $n('purchase_orders', 5),
            'EXP' => $n('expenses', 10),
            'AUD' => $n('audit', 50),
            'LOG' => $n('logins', 20),
            'NS' => $n('suppliers', 3),
            'B' => $n('brands', 3),
            'TOP' => max(2, (int) round($n('categories', 4) / 10)),
            'K' => $n('kits', 2),
            'ASM' => $n('assemblies', 5),
            'ADJ' => $n('adjustments', 10),
            'DRW' => $n('drawer_openings', 10),
            // Whole aisles of six shelves, at least one.
            'NLOC' => max(6, intdiv($n('locations', 6), 6) * 6),
        ];
        $p['CHILD'] = max(2, $n('categories', 4) - $p['TOP']);
        $p['MULTI'] = (int) round($p['P'] * 0.6);
        $p['CA'] = max(10, intdiv($p['C'], 4));
        $p['NB'] = $branches;
        $p['days'] = self::DAYS;
        $p['start'] = CarbonImmutable::now('UTC')->subDays(self::DAYS)->startOfDay()->format('Y-m-d H:i:sP');
        $p['tag'] = $tag;

        ($this->log)("== {$name} (scale {$scale}): {$p['P']} products, {$p['C']} customers, {$p['S']} sales, {$p['O']} web orders");

        // Organization, branches and their default stores through the real actions.
        $org = null;
        $this->step('organization', function () use (&$org, $name, $ownerEmail, $branches) {
            $result = ($this->provision)(new ProvisionOrganizationData(
                organizationName: $name,
                adminName: $name.' Owner',
                adminEmail: $ownerEmail,
                adminPassword: self::PASSWORD,
                currency: (string) config('pos.default_currency', 'BDT'),
                timezone: (string) config('pos.default_timezone', 'Asia/Dhaka'),
                branchName: 'Branch 1',
                branchCode: 'B1',
            ));
            $org = ['id' => $result['organization']->id, 'admin' => $result['admin']->id, 'currency' => $result['organization']->base_currency];
            $this->tenant->runAs($org['id'], function () use ($branches) {
                for ($i = 2; $i <= $branches; $i++) {
                    ($this->createBranch)(['code' => "B{$i}", 'name' => "Branch {$i}"]);
                }
            });
        });
        $p['o'] = $org['id'];
        $p['admin'] = $org['admin'];
        $p['cur'] = $org['currency'];

        $this->step('reference data, users, stores', function () use ($p, $withManager, $tag) {
            $this->setupReferenceData($p, $withManager, $tag);
        });
        $p['unit'] = (string) DB::table('units')->where('organization_id', $p['o'])->where('code', 'pcs')->value('id');

        $this->sql('categories and brands', $p, self::TAXONOMY_SQL);
        $this->sql('products and variants (temp)', $p, self::PRODUCT_TEMP_SQL);
        $this->sql('products', $p, self::PRODUCTS_SQL);
        $this->sql('variants and barcodes', $p, self::VARIANTS_SQL);
        $this->sql('listings and images', $p, self::LISTINGS_SQL);
        $this->sql('customers and accounts', $p, self::CUSTOMERS_SQL);
        $this->sql('stock levels and opening movements', $p, self::STOCK_SQL);

        $perChunk = fn (int $total, int $c) => [intdiv($total * ($c - 1), self::CHUNKS) + 1, intdiv($total * $c, self::CHUNKS)];
        $this->step('sales and web orders ('.self::CHUNKS.' monthly chunks)', function () use ($p, $perChunk) {
            for ($c = 1; $c <= self::CHUNKS; $c++) {
                [$a, $b] = $perChunk($p['S'], $c);
                if ($a <= $b) {
                    $this->run($p + ['a' => $a, 'b' => $b], self::SALES_CHUNK_SQL);
                }
                [$a, $b] = $perChunk($p['O'], $c);
                if ($a <= $b) {
                    $this->run($p + ['a' => $a, 'b' => $b], self::ORDERS_CHUNK_SQL);
                }
            }
        });

        $existing = (int) DB::table('stock_movements')->where('organization_id', $p['o'])->count();
        $p['FILL'] = max(0, $p['MOV'] - $existing);
        $this->sql('purchasing, receipts movements, expenses', $p, self::PURCHASING_SQL);
        $this->sql('audit and sign-in history', $p, self::HISTORY_SQL);
        $this->seedSupplyChainAndBooks($p);
        $this->run($p, self::CLEANUP_SQL);

        $counts = [];
        foreach (['products', 'product_variants', 'customers', 'sales', 'sale_lines', 'orders', 'order_lines', 'stock_levels', 'stock_movements', 'payments', 'purchase_order_lines', 'audit_logs', 'login_activities',
            'goods_receipts', 'goods_receipt_lines', 'supplier_payments', 'supplier_allocations', 'supplier_price_history', 'batches', 'stock_adjustments', 'pos_drawer_openings',
            'storage_locations', 'variant_locations', 'product_components', 'stock_assemblies', 'stocktake_lines', 'journals', 'journal_lines', 'bank_reconciliations'] as $table) {
            $counts[$table] = (int) DB::table($table)->where('organization_id', $p['o'])->count();
        }

        return ['organization_id' => $p['o'], 'counts' => $counts];
    }

    /**
     * @param  array<string, mixed>  $p
     */
    private function setupReferenceData(array $p, bool $withManager, string $tag): void
    {
        $o = $p['o'];
        $now = now();
        $hash = Hash::make(self::PASSWORD);
        $branches = DB::table('branches')->where('organization_id', $o)->orderBy('code')->get(['id', 'code']);
        $roles = DB::table('roles')->where('organization_id', $o)->pluck('id', 'system_key');

        DB::statement('DROP TABLE IF EXISTS perf_br, perf_cashier, perf_tax, perf_grp');
        DB::statement('CREATE TEMP TABLE perf_br (i int PRIMARY KEY, branch_id uuid, store_id uuid, wh_id uuid, code text)');
        DB::statement('CREATE TEMP TABLE perf_cashier (bi int, k int, user_id uuid, PRIMARY KEY (bi, k))');
        DB::statement('CREATE TEMP TABLE perf_tax (i int PRIMARY KEY, id uuid, rate numeric)');
        DB::statement('CREATE TEMP TABLE perf_grp (i int PRIMARY KEY, id uuid)');

        foreach ($branches->values() as $index => $branch) {
            $i = $index + 1;
            $store = DB::table('stores')->where('branch_id', $branch->id)->where('type', 'store')->value('id');
            $warehouse = (string) DB::selectOne('SELECT uuidv7() AS id')->id;
            DB::table('stores')->insert(['id' => $warehouse, 'organization_id' => $o, 'branch_id' => $branch->id, 'code' => 'WH', 'name' => "Warehouse {$i}",
                'type' => 'warehouse', 'is_active' => true, 'created_by' => $p['admin'], 'created_at' => $now, 'updated_at' => $now]);
            DB::table('perf_br')->insert(['i' => $i, 'branch_id' => $branch->id, 'store_id' => $store, 'wh_id' => $warehouse, 'code' => $branch->code]);
            DB::table('branch_user')->insertOrIgnore(['branch_id' => $branch->id, 'user_id' => $p['admin']]);

            for ($k = 1; $k <= 4; $k++) {
                $userId = (string) DB::selectOne('SELECT uuidv7() AS id')->id;
                DB::table('users')->insert(['id' => $userId, 'organization_id' => $o, 'name' => "Cashier {$i}.{$k}", 'email' => "perf-cashier-{$tag}-{$i}-{$k}@perf.test",
                    'password' => $hash, 'status' => 'active', 'email_verified_at' => $now, 'created_by' => $p['admin'], 'created_at' => $now, 'updated_at' => $now]);
                DB::table('role_user')->insert(['role_id' => $roles[SystemRole::Cashier->value], 'user_id' => $userId]);
                DB::table('branch_user')->insert(['branch_id' => $branch->id, 'user_id' => $userId]);
                DB::table('perf_cashier')->insert(['bi' => $i, 'k' => $k, 'user_id' => $userId]);
            }
        }

        if ($withManager) {
            // A branch-scoped user, so scoped report paths can be measured too.
            $userId = (string) DB::selectOne('SELECT uuidv7() AS id')->id;
            DB::table('users')->insert(['id' => $userId, 'organization_id' => $o, 'name' => 'Perf Branch Manager', 'email' => self::MANAGER_EMAIL,
                'password' => $hash, 'status' => 'active', 'email_verified_at' => $now, 'created_by' => $p['admin'], 'created_at' => $now, 'updated_at' => $now]);
            DB::table('role_user')->insert(['role_id' => $roles[SystemRole::BranchManager->value], 'user_id' => $userId]);
            DB::table('branch_user')->insert(['branch_id' => $branches->first()->id, 'user_id' => $userId]);
        }

        $id = fn () => (string) DB::selectOne('SELECT uuidv7() AS id')->id;
        DB::table('units')->insert([
            ['id' => $id(), 'organization_id' => $o, 'name' => 'Piece', 'code' => 'pcs', 'allow_decimal' => false, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
            ['id' => $id(), 'organization_id' => $o, 'name' => 'Kilogram', 'code' => 'kg', 'allow_decimal' => true, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now],
        ]);
        foreach ([1 => ['VAT 5%', '5.0000'], 2 => ['VAT 15%', '15.0000']] as $i => [$label, $rate]) {
            $taxId = $id();
            DB::table('tax_rates')->insert(['id' => $taxId, 'organization_id' => $o, 'name' => $label, 'rate' => $rate, 'is_active' => true, 'created_at' => $now, 'updated_at' => $now]);
            DB::table('perf_tax')->insert(['i' => $i, 'id' => $taxId, 'rate' => $rate]);
        }
        foreach ([1 => ['Wholesale', '5.00'], 2 => ['VIP', '3.00'], 3 => ['Staff', '10.00']] as $i => [$label, $discount]) {
            $groupId = $id();
            DB::table('customer_groups')->insert(['id' => $groupId, 'organization_id' => $o, 'name' => $label, 'discount_percent' => $discount, 'created_at' => $now, 'updated_at' => $now]);
            DB::table('perf_grp')->insert(['i' => $i, 'id' => $groupId]);
        }

        DB::table('storefront_settings')->insert(['id' => $id(), 'organization_id' => $o, 'is_enabled' => true, 'site_name' => 'Perf Shop '.$tag,
            'fulfilment_store_id' => DB::table('perf_br')->where('i', 1)->value('store_id'), 'created_at' => $now, 'updated_at' => $now]);
        DB::table('storefront_domains')->insert(['id' => $id(), 'organization_id' => $o, 'host' => $p['tag'] === 'pm' ? self::MAIN_HOST : "perf-{$tag}.shop.test",
            'is_primary' => true, 'created_at' => $now, 'updated_at' => $now]);
    }

    private const TAXONOMY_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_cat, perf_leaf, perf_brand;
        CREATE TEMP TABLE perf_cat AS
            SELECT g AS i, uuidv7() AS id, NULL::int AS parent_i, 'Department ' || g AS name, g AS sort_order FROM generate_series(1, {TOP}) g
            UNION ALL
            SELECT {TOP} + g, uuidv7(), 1 + (g - 1) % {TOP}, 'Aisle ' || g, g FROM generate_series(1, {CHILD}) g;
        INSERT INTO categories (id, organization_id, parent_id, name, sort_order, is_active, created_by, created_at, updated_at)
            SELECT c.id, '{o}'::uuid, p.id, c.name, c.sort_order, true, '{admin}'::uuid, timestamptz '{start}' - interval '400 days', timestamptz '{start}' - interval '400 days'
            FROM perf_cat c LEFT JOIN perf_cat p ON p.i = c.parent_i ORDER BY c.i;
        CREATE TEMP TABLE perf_leaf AS SELECT i - {TOP} AS i, id FROM perf_cat WHERE parent_i IS NOT NULL;
        CREATE TEMP TABLE perf_brand AS SELECT g AS i, uuidv7() AS id FROM generate_series(1, {B}) g;
        INSERT INTO brands (id, organization_id, name, is_active, created_by, created_at, updated_at)
            SELECT id, '{o}'::uuid, 'Brand ' || lpad(i::text, 4, '0'), true, '{admin}'::uuid, now(), now() FROM perf_brand;
        INSERT INTO category_listings (id, organization_id, category_id, slug, is_visible, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, id, 'cat-' || i, true, now(), now() FROM perf_cat;
        INSERT INTO brand_listings (id, organization_id, brand_id, slug, is_visible, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, id, 'brand-' || i, true, now(), now() FROM perf_brand;
        SQL;

    private const PRODUCT_TEMP_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_prod, perf_var, perf_lv;
        CREATE TEMP TABLE perf_prod AS
            SELECT g AS n, uuidv7(ts - clock_timestamp()) AS id, ts AS created_at,
                1 + (g::bigint * 7919) % {CHILD} AS cat_i,
                CASE WHEN g % 10 = 0 THEN NULL ELSE 1 + (g::bigint * 104729) % {B} END AS brand_i,
                CASE WHEN g % 10 = 0 THEN NULL WHEN g % 10 IN (1, 2) THEN 2 ELSE 1 END AS tax_i,
                (ARRAY['Classic','Premium','Organic','Fresh','Deluxe','Smart','Eco','Royal','Golden','Super','Natural','Pure','Crispy','Soft','Spicy',
                       'Sweet','Herbal','Instant','Family','Mini','Mega','Ultra','Daily','Lite','Pro'])[1 + g % 25]
                || ' ' ||
                (ARRAY['Rice','Tea','Coffee','Soap','Shampoo','Biscuit','Noodles','Oil','Sugar','Salt','Flour','Lentil','Milk','Juice','Water',
                       'Chocolate','Chips','Toothpaste','Detergent','Lotion','Shirt','Saree','Panjabi','Kurta','Jeans','T-Shirt','Sandal','Shoe','Bag','Wallet',
                       'Cap','Scarf','Towel','Bedsheet','Pillow','Mug','Plate','Bottle','Lamp','Fan','Charger','Cable','Headphone','Speaker','Mouse',
                       'Keyboard','Notebook','Pen','Pencil','Marker','Honey','Ghee','Spice','Masala','Pickle','Jam','Butter','Cheese','Yogurt','Cereal'])[1 + (g / 25) % 60]
                || ' ' || g AS name,
                g <= {MULTI} AS multi,
                g % 200 <> 0 AS active,
                g % 250 = 0 AS archived
            FROM (SELECT g, timestamptz '{start}' - interval '400 days' + (g::float8 / {P}) * interval '395 days' AS ts FROM generate_series(1, {P}) g) x;
        CREATE UNIQUE INDEX ON perf_prod (n);
        CREATE TEMP TABLE perf_var AS
            SELECT (row_number() OVER (ORDER BY p.n, k))::int AS vn, uuidv7(p.created_at - clock_timestamp()) AS id, p.n AS pn, p.id AS product_id, k,
                'PF-' || lpad(p.n::text, 6, '0') || '-' || k AS sku,
                CASE WHEN p.multi THEN (ARRAY['M','L'])[k] END AS opt,
                round((40 + (p.n * 37) % 4960 + (k - 1) * 15)::numeric, 2) AS price,
                round((40 + (p.n * 37) % 4960 + (k - 1) * 15)::numeric * 0.7, 2) AS cost,
                COALESCE(t.rate, 0) AS rate, p.name AS pname, p.created_at,
                (p.active AND NOT p.archived AND p.n % 10 < 6) AS listed
            FROM perf_prod p LEFT JOIN perf_tax t ON t.i = p.tax_i
            CROSS JOIN LATERAL generate_series(1, CASE WHEN p.multi THEN 2 ELSE 1 END) k;
        CREATE UNIQUE INDEX ON perf_var (vn);
        CREATE TEMP TABLE perf_lv AS SELECT (row_number() OVER (ORDER BY vn))::int AS ln, v.* FROM perf_var v WHERE v.listed;
        CREATE UNIQUE INDEX ON perf_lv (ln);
        ANALYZE perf_prod; ANALYZE perf_var; ANALYZE perf_lv;
        SQL;

    private const PRODUCTS_SQL = <<<'SQL'
        INSERT INTO products (id, organization_id, category_id, brand_id, unit_id, tax_rate_id, name, type, track_stock, track_batches, track_serials,
                options, is_active, created_by, updated_by, created_at, updated_at, deleted_at)
            SELECT p.id, '{o}'::uuid, c.id, b.id, '{unit}', t.id, p.name, 'standard', true, false, false,
                CASE WHEN p.multi THEN '[{"name": "Size", "values": ["M", "L"]}]'::jsonb END,
                p.active, '{admin}'::uuid, '{admin}'::uuid, p.created_at, p.created_at, CASE WHEN p.archived THEN p.created_at + interval '30 days' END
            FROM perf_prod p JOIN perf_leaf c ON c.i = p.cat_i LEFT JOIN perf_brand b ON b.i = p.brand_i LEFT JOIN perf_tax t ON t.i = p.tax_i
            ORDER BY p.n;
        SQL;

    private const VARIANTS_SQL = <<<'SQL'
        INSERT INTO product_variants (id, organization_id, product_id, sku, name, option_values, purchase_price, selling_price, reorder_level,
                is_active, sort_order, created_at, updated_at)
            SELECT id, '{o}'::uuid, product_id, sku, NULL, CASE WHEN opt IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('Size', opt) END,
                cost, price, CASE WHEN vn % 3 = 0 THEN 10 ELSE 0 END, true, k - 1, created_at, created_at
            FROM perf_var ORDER BY vn;
        INSERT INTO product_barcodes (id, organization_id, variant_id, barcode, created_at, updated_at)
            SELECT uuidv7(created_at - clock_timestamp()), '{o}'::uuid, id, '29' || lpad(vn::text, 11, '0'), created_at, created_at FROM perf_var ORDER BY vn;
        SQL;

    private const LISTINGS_SQL = <<<'SQL'
        INSERT INTO product_listings (id, organization_id, product_id, slug, is_published, published_at, is_featured, short_description, created_by, created_at, updated_at)
            SELECT uuidv7(p.created_at - clock_timestamp()), '{o}'::uuid, p.id, 'p-' || p.n, true, p.created_at, p.n % 50 = 0,
                'Short description of ' || p.name, '{admin}'::uuid, p.created_at, p.created_at
            FROM perf_prod p WHERE p.active AND NOT p.archived AND p.n % 10 < 6 ORDER BY p.n;
        INSERT INTO product_images (id, organization_id, product_id, path, original_name, mime_type, size, sort_order, created_at, updated_at)
            SELECT uuidv7(p.created_at - clock_timestamp()), '{o}'::uuid, p.id, 'products/perf/' || p.n || '.jpg', p.n || '.jpg', 'image/jpeg', 50000, 0, p.created_at, p.created_at
            FROM perf_prod p WHERE p.active AND NOT p.archived AND p.n % 10 < 6 ORDER BY p.n;
        INSERT INTO variant_listings (id, organization_id, variant_id, compare_at_price, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, id, round(price * 1.25, 2), now(), now() FROM perf_lv WHERE vn % 5 = 0;
        SQL;

    private const CUSTOMERS_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_cust;
        CREATE TEMP TABLE perf_cust AS
            SELECT g AS n, uuidv7(ts - clock_timestamp()) AS id, ts AS created_at,
                (ARRAY['Rahim','Karim','Fatema','Ayesha','Hasan','Hussain','Nusrat','Tanvir','Sadia','Mehedi','Rafiq','Jannat','Sabbir','Farhana','Imran',
                       'Shirin','Arif','Mitu','Sumon','Rina'])[1 + g % 20]
                || ' ' ||
                (ARRAY['Ahmed','Khan','Hossain','Islam','Rahman','Chowdhury','Akter','Begum','Uddin','Sarker','Mia','Das','Roy','Siddique','Talukder',
                       'Biswas','Molla','Sheikh','Haque','Kabir'])[1 + (g / 20) % 20] AS name,
                '01' || (3 + g % 7) || lpad(g::text, 8, '0') AS phone,
                'customer' || g || '@{tag}.perf.test' AS email
            FROM (SELECT g, timestamptz '{start}' - interval '200 days' + (g::float8 / {C}) * interval '{days} days' AS ts FROM generate_series(1, {C}) g) x;
        CREATE UNIQUE INDEX ON perf_cust (n);
        ANALYZE perf_cust;
        INSERT INTO customers (id, organization_id, customer_group_id, code, name, phone, email, credit_limit, opening_balance, is_active, created_by, created_at, updated_at)
            SELECT c.id, '{o}'::uuid, g.id, 'CUS-' || lpad(c.n::text, 7, '0'), c.name, c.phone, c.email, 0, 0, true, '{admin}'::uuid, LEAST(c.created_at, now()), LEAST(c.created_at, now())
            FROM perf_cust c LEFT JOIN perf_grp g ON g.i = CASE WHEN c.n % 10 = 0 THEN 1 + (c.n / 10) % 3 END ORDER BY c.n;
        INSERT INTO customer_accounts (id, organization_id, customer_id, email, phone, password, status, email_verified_at, created_at, updated_at)
            SELECT uuidv7(LEAST(c.created_at, now()) - clock_timestamp()), '{o}'::uuid, c.id, c.email, c.phone, (SELECT password FROM users WHERE id = '{admin}'::uuid), 'active',
                LEAST(c.created_at, now()), LEAST(c.created_at, now()), LEAST(c.created_at, now())
            FROM perf_cust c WHERE c.n <= {CA} ORDER BY c.n;
        SQL;

    private const STOCK_SQL = <<<'SQL'
        INSERT INTO stock_levels (id, organization_id, branch_id, store_id, variant_id, quantity, average_cost, updated_at)
            SELECT uuidv7(), '{o}'::uuid, b.branch_id, b.store_id, v.id,
                CASE WHEN v.vn % 7 = 0 THEN v.vn % 5 ELSE 5 + (v.vn * 13 + b.i) % 150 END, v.cost, now()
            FROM perf_var v CROSS JOIN perf_br b
            UNION ALL
            SELECT uuidv7(), '{o}'::uuid, b.branch_id, b.wh_id, v.id, 20 + (v.vn * 17 + b.i) % 400, v.cost, now()
            FROM perf_var v CROSS JOIN perf_br b WHERE v.vn % 4 = 0;
        INSERT INTO stock_movements (id, organization_id, branch_id, store_id, variant_id, type, quantity, unit_cost, balance_after,
                reference_type, reference_id, reference_number, created_by, created_at)
            SELECT uuidv7(timestamptz '{start}' - interval '1 day' - clock_timestamp()), '{o}'::uuid, l.branch_id, l.store_id, l.variant_id, 'opening', l.quantity + 100,
                l.average_cost, l.quantity + 100, 'stock_adjustment', uuidv7(timestamptz '{start}' - interval '1 day' - clock_timestamp()), 'ADJ-OPEN', '{admin}'::uuid,
                timestamptz '{start}' - interval '1 day'
            FROM stock_levels l WHERE l.organization_id = '{o}'::uuid;
        SQL;

    private const SALES_CHUNK_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_s, perf_sl;
        CREATE TEMP TABLE perf_s AS
            WITH x AS MATERIALIZED (
                SELECT n,
                    LEAST(date_trunc('day', timestamptz '{start}' + ((n - 1)::float8 / {S}) * interval '{days} days') + interval '3 hours' + random() * interval '12 hours',
                          now() - interval '1 minute') AS sold_at,
                    1 + n % {NB} AS bi,
                    1 + (n / {NB}) % 4 AS ck,
                    CASE WHEN random() < 0.4 THEN 1 + floor({C} * power(random(), 2))::int END AS cust_n,
                    (ARRAY[2, 3, 5])[1 + n % 3] AS nlines
                FROM generate_series({a}, {b}) n)
            SELECT x.*, uuidv7(x.sold_at - clock_timestamp()) AS id, x.n % 100 = 0 AS cancelled FROM x;
        CREATE TEMP TABLE perf_sl AS
            WITH x AS MATERIALIZED (
                SELECT s.id AS sale_id, s.n, s.sold_at, k AS pos,
                    LEAST({V}, 1 + floor({V} * power(random(), 2))::int) AS vn,
                    (1 + floor(random() * 3))::numeric AS q,
                    random() < 0.1 AS disc
                FROM perf_s s CROSS JOIN LATERAL generate_series(1, s.nlines) k),
            y AS (
                SELECT x.*, v.id AS variant_id, v.pname, v.opt, v.sku, v.price, v.cost, v.rate,
                    round(x.q * v.price, 2) AS lsub,
                    CASE WHEN x.disc THEN round(round(x.q * v.price, 2) * 0.05, 2) ELSE 0 END AS damt
                FROM x JOIN perf_var v ON v.vn = x.vn)
            SELECT y.*, uuidv7(y.sold_at - clock_timestamp()) AS id, y.lsub - y.damt AS net,
                round((y.lsub - y.damt) * y.rate / 100, 2) AS tax,
                (y.lsub - y.damt) + round((y.lsub - y.damt) * y.rate / 100, 2) AS total,
                round(y.q * y.cost, 2) AS cost_total
            FROM y;
        CREATE INDEX ON perf_sl (sale_id);
        ANALYZE perf_s; ANALYZE perf_sl;
        INSERT INTO sales (id, organization_id, branch_id, store_id, number, customer_id, status, tax_mode, currency, subtotal, item_discount_total,
                invoice_discount_total, tax_total, total, paid_total, change_total, due_total, cost_total, sold_at, created_by,
                cancelled_at, cancelled_by, cancellation_reason, created_at, updated_at)
            SELECT s.id, '{o}'::uuid, b.branch_id, b.store_id, 'INV-' || b.code || '-' || lpad(s.n::text, 7, '0'), c.id,
                CASE WHEN s.cancelled THEN 'cancelled' ELSE 'completed' END, 'exclusive', '{cur}', a.sub, a.disc, 0, a.tax, a.total,
                CASE WHEN c.id IS NOT NULL AND s.n % 25 = 0 THEN 0 ELSE a.total END, 0,
                CASE WHEN c.id IS NOT NULL AND s.n % 25 = 0 THEN a.total ELSE 0 END, a.cost, s.sold_at, u.user_id,
                CASE WHEN s.cancelled THEN s.sold_at + interval '10 minutes' END, CASE WHEN s.cancelled THEN u.user_id END,
                CASE WHEN s.cancelled THEN 'Entered by mistake' END, s.sold_at, s.sold_at
            FROM perf_s s
            JOIN (SELECT sale_id, sum(lsub) AS sub, sum(damt) AS disc, sum(tax) AS tax, sum(total) AS total, sum(cost_total) AS cost FROM perf_sl GROUP BY sale_id) a ON a.sale_id = s.id
            JOIN perf_br b ON b.i = s.bi JOIN perf_cashier u ON u.bi = s.bi AND u.k = s.ck LEFT JOIN perf_cust c ON c.n = s.cust_n
            ORDER BY s.sold_at;
        INSERT INTO sale_lines (id, organization_id, sale_id, position, variant_id, product_name, variant_name, sku, unit_code, quantity, unit_price,
                discount_type, discount_value, line_subtotal, discount_amount, invoice_discount_share, net_amount, tax_rate, tax_amount, line_total,
                unit_cost, cost_total, created_at)
            SELECT l.id, '{o}'::uuid, l.sale_id, l.pos, l.variant_id, l.pname, l.opt, l.sku, 'pcs', l.q, l.price,
                CASE WHEN l.disc THEN 'percent' END, CASE WHEN l.disc THEN 5 END, l.lsub, l.damt, 0, l.net, l.rate, l.tax, l.total,
                l.cost, l.cost_total, l.sold_at
            FROM perf_sl l ORDER BY l.sold_at, l.pos;
        INSERT INTO sale_payments (id, organization_id, sale_id, branch_id, kind, method, amount, created_by, created_at)
            SELECT uuidv7(s.sold_at - clock_timestamp()), '{o}'::uuid, s.id, s.branch_id, 'payment', (ARRAY['cash','card','mobile_banking'])[1 + p.n % 3],
                s.paid_total, s.created_by, s.sold_at
            FROM perf_s p JOIN sales s ON s.id = p.id WHERE s.paid_total > 0
            UNION ALL
            SELECT uuidv7(s.cancelled_at - clock_timestamp()), '{o}'::uuid, s.id, s.branch_id, 'reversal', (ARRAY['cash','card','mobile_banking'])[1 + p.n % 3],
                -s.paid_total, s.cancelled_by, s.cancelled_at
            FROM perf_s p JOIN sales s ON s.id = p.id WHERE s.paid_total > 0 AND p.cancelled;
        INSERT INTO payments (id, organization_id, branch_id, direction, method, currency, amount, source_type, source_id, source_number, customer_id, created_by, created_at)
            SELECT uuidv7(s.sold_at - clock_timestamp()), '{o}'::uuid, s.branch_id, 'in', (ARRAY['cash','card','mobile_banking'])[1 + p.n % 3], '{cur}',
                s.paid_total, 'sale', s.id, s.number, s.customer_id, s.created_by, s.sold_at
            FROM perf_s p JOIN sales s ON s.id = p.id WHERE s.paid_total > 0
            UNION ALL
            SELECT uuidv7(s.cancelled_at - clock_timestamp()), '{o}'::uuid, s.branch_id, 'out', (ARRAY['cash','card','mobile_banking'])[1 + p.n % 3], '{cur}',
                s.paid_total, 'sale_cancellation', s.id, s.number, s.customer_id, s.cancelled_by, s.cancelled_at
            FROM perf_s p JOIN sales s ON s.id = p.id WHERE s.paid_total > 0 AND p.cancelled;
        INSERT INTO stock_movements (id, organization_id, branch_id, store_id, variant_id, type, quantity, unit_cost, balance_after,
                reference_type, reference_id, reference_number, created_by, created_at)
            SELECT uuidv7(l.sold_at - clock_timestamp()), '{o}'::uuid, s.branch_id, s.store_id, l.variant_id, 'sale', -l.q, l.cost, 50,
                'sale', s.id, s.number, s.created_by, l.sold_at
            FROM perf_sl l JOIN sales s ON s.id = l.sale_id
            UNION ALL
            SELECT uuidv7(s.cancelled_at - clock_timestamp()), '{o}'::uuid, s.branch_id, s.store_id, l.variant_id, 'sale_cancellation', l.q, l.cost, 50,
                'sale', s.id, s.number, s.cancelled_by, s.cancelled_at
            FROM perf_sl l JOIN sales s ON s.id = l.sale_id WHERE s.status = 'cancelled';
        INSERT INTO sale_returns (id, organization_id, branch_id, store_id, sale_id, customer_id, number, status, currency, subtotal, tax_total, total,
                credited_total, refunded_total, requested_by, requested_at, decided_by, decided_at, created_at, updated_at)
            SELECT uuidv7(LEAST(s.sold_at + interval '1 day', now()) - clock_timestamp()), '{o}'::uuid, s.branch_id, s.store_id, s.id, s.customer_id,
                'RET-' || substr(s.number, 5), 'completed', '{cur}', l.net, l.tax, l.total, 0, l.total, s.created_by, LEAST(s.sold_at + interval '1 day', now()),
                s.created_by, LEAST(s.sold_at + interval '1 day', now()), LEAST(s.sold_at + interval '1 day', now()), LEAST(s.sold_at + interval '1 day', now())
            FROM perf_s p JOIN sales s ON s.id = p.id JOIN perf_sl l ON l.sale_id = p.id AND l.pos = 1
            WHERE p.n % 200 = 1 AND NOT p.cancelled;
        INSERT INTO sale_return_lines (id, organization_id, sale_return_id, sale_line_id, variant_id, quantity, restock, net_amount, tax_amount, line_total,
                unit_cost, cost_total, created_at)
            SELECT uuidv7(r.decided_at - clock_timestamp()), '{o}'::uuid, r.id, l.id, l.variant_id, l.q, true, l.net, l.tax, l.total, l.cost, l.cost_total, r.decided_at
            FROM perf_s p JOIN sale_returns r ON r.sale_id = p.id JOIN perf_sl l ON l.sale_id = p.id AND l.pos = 1
            WHERE p.n % 200 = 1 AND NOT p.cancelled;
        INSERT INTO stock_movements (id, organization_id, branch_id, store_id, variant_id, type, quantity, unit_cost, balance_after,
                reference_type, reference_id, reference_number, created_by, created_at)
            SELECT uuidv7(r.decided_at - clock_timestamp()), '{o}'::uuid, r.branch_id, r.store_id, rl.variant_id, 'sale_return', rl.quantity, rl.unit_cost, 50,
                'sale_return', r.id, r.number, r.decided_by, r.decided_at
            FROM perf_s p JOIN sale_returns r ON r.sale_id = p.id JOIN sale_return_lines rl ON rl.sale_return_id = r.id
            WHERE p.n % 200 = 1;
        SQL;

    private const ORDERS_CHUNK_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_o, perf_ol;
        CREATE TEMP TABLE perf_o AS
            WITH x AS MATERIALIZED (
                SELECT n,
                    LEAST(timestamptz '{start}' + ((n - 1)::float8 / {O}) * interval '{days} days' + random() * interval '20 hours', now() - interval '5 minutes') AS placed_at,
                    CASE WHEN n % 10 < 7 THEN LEAST({CA}, 1 + floor({CA} * power(random(), 2))::int) END AS cust_n,
                    1 + n % 4 AS nlines,
                    n % 5 = 0 AS bank
                FROM generate_series({a}, {b}) n)
            SELECT x.*, uuidv7(x.placed_at - clock_timestamp()) AS id,
                CASE WHEN x.placed_at < now() - interval '14 days' THEN (CASE WHEN x.n % 20 = 0 THEN 'cancelled' ELSE 'delivered' END)
                     ELSE (ARRAY['pending_payment','confirmed','processing','shipped','delivered','cancelled'])[1 + x.n % 6] END AS status
            FROM x;
        CREATE TEMP TABLE perf_ol AS
            WITH x AS MATERIALIZED (
                SELECT o.id AS order_id, o.n, o.placed_at, k AS pos,
                    LEAST({LV}, 1 + floor({LV} * power(random(), 2))::int) AS ln,
                    (1 + floor(random() * 2))::numeric AS q
                FROM perf_o o CROSS JOIN LATERAL generate_series(1, o.nlines) k)
            SELECT x.*, uuidv7(x.placed_at - clock_timestamp()) AS id, v.id AS variant_id, v.product_id, v.pn, v.pname, v.opt, v.sku, v.price, v.cost, v.rate,
                round(x.q * v.price, 2) AS lsub, round(round(x.q * v.price, 2) * v.rate / 100, 2) AS tax, round(x.q * v.cost, 2) AS cost_total
            FROM x JOIN perf_lv v ON v.ln = x.ln;
        ANALYZE perf_o; ANALYZE perf_ol;
        INSERT INTO orders (id, organization_id, number, customer_id, customer_account_id, branch_id, store_id, status, payment_status, payment_method,
                shipping_method_name, eta_min_days, eta_max_days, currency, tax_mode, subtotal, tax_total, shipping_total, cod_fee, total, paid_total, cost_total,
                contact_name, contact_email, contact_phone, access_token_hash, placed_at, confirmed_at, shipped_at, delivered_at, cancelled_at, cancel_reason,
                ip, user_agent, created_at, updated_at, discount_total, shipping_discount, refunded_total, locale, source)
            SELECT z.id, '{o}'::uuid, 'WEB-' || lpad(z.n::text, 7, '0'), c.id, ca.id, b.branch_id, b.store_id, z.status,
                CASE WHEN z.paid THEN 'paid' ELSE 'unpaid' END, CASE WHEN z.bank THEN 'bank_transfer' ELSE 'cod' END,
                CASE WHEN z.n % 3 = 0 THEN 'Outside Dhaka' ELSE 'Inside Dhaka' END, CASE WHEN z.n % 3 = 0 THEN 3 ELSE 1 END, CASE WHEN z.n % 3 = 0 THEN 5 ELSE 2 END,
                '{cur}', 'exclusive', a.sub, a.tax, z.ship, z.cod, a.sub + a.tax + z.ship + z.cod,
                CASE WHEN z.paid THEN a.sub + a.tax + z.ship + z.cod ELSE 0 END, a.cost,
                COALESCE(c.name, 'Guest ' || z.n), COALESCE(c.email, 'guest' || z.n || '@{tag}.perf.test'), COALESCE(c.phone, '019' || lpad(z.n::text, 8, '0')),
                CASE WHEN c.id IS NULL THEN encode(sha256(('perf' || z.n)::bytea), 'hex') END,
                z.placed_at,
                CASE WHEN z.status NOT IN ('pending_payment', 'cancelled') THEN z.placed_at + interval '1 hour' END,
                CASE WHEN z.status IN ('shipped', 'delivered') THEN LEAST(z.placed_at + interval '1 day', now()) END,
                CASE WHEN z.status = 'delivered' THEN LEAST(z.placed_at + interval '3 days', now()) END,
                CASE WHEN z.status = 'cancelled' THEN z.placed_at + interval '2 hours' END,
                CASE WHEN z.status = 'cancelled' THEN 'Customer asked to cancel' END,
                '103.4.' || (z.n % 250) || '.' || (z.n % 200), 'Mozilla/5.0 (Linux; Android 14) Mobile', z.placed_at, z.placed_at, 0, 0, 0,
                CASE WHEN z.n % 4 = 0 THEN 'bn' ELSE 'en' END, 'storefront'
            FROM (SELECT o.*, CASE WHEN o.n % 3 = 0 THEN 120 ELSE 60 END AS ship, CASE WHEN o.bank THEN 0 ELSE 10 END AS cod,
                    (o.status = 'delivered' OR (o.bank AND o.status IN ('confirmed', 'processing', 'shipped'))) AS paid FROM perf_o o) z
            JOIN (SELECT order_id, sum(lsub) AS sub, sum(tax) AS tax, sum(cost_total) AS cost FROM perf_ol GROUP BY order_id) a ON a.order_id = z.id
            JOIN perf_br b ON b.i = 1 LEFT JOIN perf_cust c ON c.n = z.cust_n LEFT JOIN customer_accounts ca ON ca.customer_id = c.id
            ORDER BY z.placed_at;
        INSERT INTO order_lines (id, organization_id, order_id, position, product_id, variant_id, product_name, variant_name, product_slug, sku, option_values,
                quantity, unit_price, line_subtotal, net_amount, tax_rate, tax_amount, line_total, unit_cost, cost_total, created_at, discount_amount)
            SELECT l.id, '{o}'::uuid, l.order_id, l.pos, l.product_id, l.variant_id, l.pname, l.opt, 'p-' || l.pn, l.sku,
                CASE WHEN l.opt IS NOT NULL THEN json_build_object('Size', l.opt) END,
                l.q, l.price, l.lsub, l.lsub, l.rate, l.tax, l.lsub + l.tax, l.cost, l.cost_total, l.placed_at, 0
            FROM perf_ol l ORDER BY l.placed_at, l.pos;
        INSERT INTO order_addresses (id, organization_id, order_id, kind, recipient_name, phone, email, division_id, division_name, district_id, district_name,
                area, address_line, postcode, created_at)
            SELECT uuidv7(o.placed_at - clock_timestamp()), '{o}'::uuid, o.id, 'shipping', o.contact_name, o.contact_phone, o.contact_email, 3, 'Dhaka',
                1 + p.n % 64, 'District ' || (1 + p.n % 64), 'Area ' || (p.n % 50), 'House ' || p.n || ', Road ' || (p.n % 30), lpad((1000 + p.n % 8000)::text, 4, '0'), o.placed_at
            FROM perf_o p JOIN orders o ON o.id = p.id;
        INSERT INTO stock_movements (id, organization_id, branch_id, store_id, variant_id, type, quantity, unit_cost, balance_after,
                reference_type, reference_id, reference_number, created_by, created_at)
            SELECT uuidv7(l.placed_at - clock_timestamp()), '{o}'::uuid, o.branch_id, o.store_id, l.variant_id, 'online_order', -l.q, l.cost, 50,
                'online_order', o.id, o.number, NULL, l.placed_at
            FROM perf_ol l JOIN orders o ON o.id = l.order_id
            UNION ALL
            SELECT uuidv7(o.cancelled_at - clock_timestamp()), '{o}'::uuid, o.branch_id, o.store_id, l.variant_id, 'online_order_cancel', l.q, l.cost, 50,
                'online_order', o.id, o.number, '{admin}'::uuid, o.cancelled_at
            FROM perf_ol l JOIN orders o ON o.id = l.order_id WHERE o.status = 'cancelled';
        INSERT INTO payments (id, organization_id, branch_id, direction, method, currency, amount, source_type, source_id, source_number, customer_id, created_by, created_at)
            SELECT uuidv7(COALESCE(o.delivered_at, o.confirmed_at) - clock_timestamp()), '{o}'::uuid, o.branch_id, 'in',
                CASE WHEN o.payment_method = 'cod' THEN 'cash_on_delivery' ELSE 'bank_transfer' END, '{cur}', o.paid_total, 'online_order', o.id, o.number,
                o.customer_id, '{admin}'::uuid, COALESCE(o.delivered_at, o.confirmed_at)
            FROM perf_o p JOIN orders o ON o.id = p.id WHERE o.paid_total > 0;
        SQL;

    private const PURCHASING_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_sup, perf_po;
        CREATE TEMP TABLE perf_sup AS SELECT g AS i, uuidv7() AS id FROM generate_series(1, {NS}) g;
        INSERT INTO suppliers (id, organization_id, code, name, phone, email, payment_terms_days, opening_balance, is_active, created_by, created_at, updated_at)
            SELECT id, '{o}'::uuid, 'SUP-' || lpad(i::text, 5, '0'), 'Supplier ' || i || ' Traders', '0171' || lpad(i::text, 7, '0'), 'supplier' || i || '@{tag}.perf.test',
                30, 0, true, '{admin}'::uuid, timestamptz '{start}' - interval '300 days', timestamptz '{start}' - interval '300 days'
            FROM perf_sup;
        INSERT INTO supplier_products (id, organization_id, supplier_id, variant_id, supplier_sku, unit_cost, pack_size, lead_time_days, is_preferred, is_active, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, s.id, v.id, 'S-' || v.sku, v.cost, 1, 7, true, true, now(), now()
            FROM perf_var v JOIN perf_sup s ON s.i = 1 + v.vn % {NS} WHERE v.vn % 2 = 1;
        CREATE TEMP TABLE perf_po AS
            SELECT g AS n, uuidv7(d::timestamptz - clock_timestamp()) AS id, d, 1 + g % {NB} AS bi, 1 + (g * 31) % {NS} AS si,
                CASE WHEN d < current_date - 30 THEN (CASE WHEN g % 10 = 0 THEN 'cancelled' ELSE 'received' END)
                     ELSE (ARRAY['draft','ordered','partially_received','ordered','pending_approval'])[1 + g % 5] END AS status
            FROM (SELECT g, ((timestamptz '{start}')::date + ((g - 1)::float8 / {PO} * {days})::int) AS d FROM generate_series(1, {PO}) g) x;
        INSERT INTO purchase_orders (id, organization_id, number, supplier_id, branch_id, store_id, status, order_date, expected_date, currency,
                subtotal, tax_total, total, created_by, updated_by, ordered_at, cancelled_at, submitted_by, submitted_at, approval_level, created_at, updated_at)
            SELECT p.id, '{o}'::uuid, 'PO-' || lpad(p.n::text, 6, '0'), s.id, b.branch_id, b.store_id, p.status, p.d, p.d + 7, '{cur}', 0, 0, 0, '{admin}'::uuid, '{admin}'::uuid,
                CASE WHEN p.status NOT IN ('draft', 'pending_approval') THEN p.d::timestamptz + interval '10 hours' END,
                CASE WHEN p.status = 'cancelled' THEN p.d::timestamptz + interval '1 day' END,
                CASE WHEN p.status = 'pending_approval' THEN '{admin}'::uuid END, CASE WHEN p.status = 'pending_approval' THEN p.d::timestamptz + interval '9 hours' END,
                CASE WHEN p.status = 'pending_approval' THEN 'manager' END,
                p.d::timestamptz + interval '9 hours', p.d::timestamptz + interval '9 hours'
            FROM perf_po p JOIN perf_sup s ON s.i = p.si JOIN perf_br b ON b.i = p.bi ORDER BY p.n;
        INSERT INTO purchase_order_lines (id, organization_id, purchase_order_id, variant_id, quantity, unit_cost, tax_rate, line_subtotal, line_tax, line_total,
                received_quantity, sort_order)
            SELECT uuidv7(), '{o}'::uuid, p.id, v.id, q, v.cost, 0, round(q * v.cost, 2), 0, round(q * v.cost, 2),
                CASE p.status WHEN 'received' THEN q WHEN 'partially_received' THEN floor(q / 2) ELSE 0 END, x.line_no - 1
            FROM perf_po p CROSS JOIN LATERAL generate_series(1, 10) x(line_no)
            JOIN perf_var v ON v.vn = 1 + ((p.n::bigint * 10 + x.line_no) * 7919) % {V}
            CROSS JOIN LATERAL (SELECT (24 + ((p.n + x.line_no) * 13) % 96)::numeric AS q) qq;
        UPDATE purchase_orders o SET subtotal = t.s, total = t.s
            FROM (SELECT purchase_order_id, sum(line_subtotal) AS s FROM purchase_order_lines WHERE organization_id = '{o}'::uuid GROUP BY purchase_order_id) t
            WHERE o.id = t.purchase_order_id;
        INSERT INTO stock_movements (id, organization_id, branch_id, store_id, variant_id, type, quantity, unit_cost, balance_after,
                reference_type, reference_id, reference_number, created_by, created_at)
            SELECT uuidv7(ts - clock_timestamp()), '{o}'::uuid, b.branch_id, b.store_id, v.id, 'purchase_receipt', 24 + g % 96, v.cost, 100,
                'goods_receipt', uuidv7(date_trunc('day', ts) - clock_timestamp()), 'GRN-' || lpad((g / 20)::text, 6, '0'), '{admin}'::uuid, ts
            FROM (SELECT g, timestamptz '{start}' + ((g - 1)::float8 / GREATEST({FILL}, 1)) * interval '{days} days' AS ts FROM generate_series(1, {FILL}) g) x
            JOIN perf_br b ON b.i = 1 + (g / 20) % {NB}
            JOIN perf_var v ON v.vn = 1 + (g::bigint * 7919) % {V};
        INSERT INTO expense_categories (id, organization_id, type, name, is_active, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, 'expense', n, true, now(), now() FROM unnest(ARRAY['Rent','Salaries','Utilities','Transport','Marketing']) n;
        INSERT INTO expenses (id, organization_id, branch_id, type, number, expense_category_id, currency, amount, method, occurred_on, created_by, created_at, updated_at)
            SELECT uuidv7(d::timestamptz - clock_timestamp()), '{o}'::uuid, b.branch_id, 'expense', 'EXP-' || lpad(g::text, 6, '0'), c.id, '{cur}',
                500 + (g * 37) % 20000, 'cash', d, '{admin}'::uuid, d::timestamptz + interval '12 hours', d::timestamptz + interval '12 hours'
            FROM (SELECT g, ((timestamptz '{start}')::date + ((g - 1)::float8 / {EXP} * {days})::int) AS d FROM generate_series(1, {EXP}) g) x
            JOIN perf_br b ON b.i = 1 + g % {NB}
            JOIN (SELECT id, row_number() OVER (ORDER BY name) AS i FROM expense_categories WHERE organization_id = '{o}'::uuid) c ON c.i = 1 + g % 5;
        SQL;

    private const HISTORY_SQL = <<<'SQL'
        INSERT INTO audit_logs (id, organization_id, branch_id, user_id, action, subject_type, subject_id, new_values, ip_address, request_id, created_at)
            SELECT uuidv7(ts - clock_timestamp()), '{o}'::uuid, b.branch_id, u.user_id, a.action, a.subject, uuidv7(ts - clock_timestamp()),
                jsonb_build_object('note', 'perf ' || g), '10.0.' || (g % 250) || '.' || (g % 200), md5(g::text), ts
            FROM (SELECT g, timestamptz '{start}' + ((g - 1)::float8 / {AUD}) * interval '{days} days' AS ts FROM generate_series(1, {AUD}) g) x
            JOIN perf_br b ON b.i = 1 + g % {NB}
            JOIN perf_cashier u ON u.bi = 1 + g % {NB} AND u.k = 1 + (g / 7) % 4
            JOIN (VALUES (0, 'register_session.opened', 'cash_register_sessions'), (1, 'register_session.closed', 'cash_register_sessions'),
                         (2, 'web_order.processing', 'orders'), (3, 'web_order.shipped', 'orders'), (4, 'web_order.delivered', 'orders'),
                         (5, 'product.updated', 'products'), (6, 'customer.updated', 'customers'), (7, 'stock_adjustment.posted', 'stock_adjustments'),
                         (8, 'sale.cancelled', 'sales'), (9, 'sale_return.completed', 'sale_returns')) a(i, action, subject) ON a.i = g % 10;
        INSERT INTO login_activities (id, organization_id, user_id, email, channel, succeeded, failure_reason, ip_address, user_agent, created_at)
            SELECT uuidv7(ts - clock_timestamp()), '{o}'::uuid, u.user_id, 'perf-cashier-{tag}-' || u.bi || '-' || u.k || '@perf.test', 'session', g % 20 <> 0,
                CASE WHEN g % 20 = 0 THEN 'invalid_credentials' END, '10.0.' || (g % 250) || '.' || (g % 200), 'Mozilla/5.0 (Windows NT 10.0)', ts
            FROM (SELECT g, timestamptz '{start}' + ((g - 1)::float8 / {LOG}) * interval '{days} days' AS ts FROM generate_series(1, {LOG}) g) x
            JOIN perf_cashier u ON u.bi = 1 + g % {NB} AND u.k = 1 + (g / 3) % 4;
        SQL;

    /**
     * H2a: the tables added since G1c (SC4a–SC9 purchasing and stock, R1, ACC1/ACC2 books).
     *
     * @param  array<string, mixed>  $p
     */
    private function seedSupplyChainAndBooks(array $p): void
    {
        $this->sql('batches (4 % of products) and batch stock', $p, self::BATCHES_SQL);
        $this->sql('goods receipts, supplier payments, allocations', $p, self::SUPPLIER_BILLS_SQL);
        $this->sql('supplier price history, demand events', $p, self::PRICE_HISTORY_SQL);
        $this->sql('locations, kits, assemblies, wastage, no-sales', $p, self::STOCK_EXTRAS_SQL);

        // ACC1: the books — one journal per document, written like the posting rules write them
        // (the PHP posting pipeline would take hours at this size); the chart comes from the
        // real service, every journal balances (the deferred trigger checks it at each commit).
        $p['tz'] = (string) DB::table('organizations')->where('id', $p['o'])->value('timezone');
        $this->step('chart of accounts', function () use ($p) {
            $this->chart->ensureSeeded($p['o']);
            $names = [];
            foreach (DB::table('expense_categories')->where('organization_id', $p['o'])->pluck('name', 'id') as $id => $name) {
                $names[SystemAccount::expenseCategory((string) $id)] = (string) $name;
            }
            if ($names !== []) {
                $this->chart->idsByKey($p['o'], array_keys($names), $names);
            }
            $this->run($p, self::BOOKS_SETUP_SQL);
        });
        $this->step('journals ('.self::CHUNKS.' chunks)', function () use ($p) {
            $start = CarbonImmutable::parse($p['start']);
            for ($c = 1; $c <= self::CHUNKS; $c++) {
                $from = $c === 1 ? '1970-01-01 00:00:00+00' : $start->addSeconds(intdiv(($c - 1) * (self::DAYS + 1) * 86400, self::CHUNKS))->format('Y-m-d H:i:sP');
                $to = $c === self::CHUNKS ? '2999-01-01 00:00:00+00' : $start->addSeconds(intdiv($c * (self::DAYS + 1) * 86400, self::CHUNKS))->format('Y-m-d H:i:sP');
                $this->run($p + ['from' => $from, 'to' => $to], self::JOURNALS_CHUNK_SQL);
            }
        });
        $this->sql('journal sequence, bank reconciliations', $p, self::BOOKS_FINISH_SQL);
    }

    /** SC6: batch-tracked products (n % 25 = 3) — three batches per variant, their stock split by batch. */
    private const BATCHES_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_bv;
        CREATE TEMP TABLE perf_bv AS
            SELECT v.vn, v.pn, v.id AS variant_id, v.product_id, v.cost, g.bk AS k, uuidv7() AS batch_id,
                CASE g.bk WHEN 1 THEN current_date + (v.vn % 120) - 20 WHEN 2 THEN current_date + 60 + (v.vn % 180) ELSE current_date + 300 + (v.vn % 400) END AS expires_on
            FROM perf_var v CROSS JOIN generate_series(1, 3) g(bk) WHERE v.pn % 25 = 3;
        ANALYZE perf_bv;
        UPDATE products SET track_batches = true WHERE id IN (SELECT product_id FROM perf_bv);
        INSERT INTO batches (id, organization_id, variant_id, batch_number, manufactured_on, expires_on, created_at, updated_at)
            SELECT batch_id, '{o}'::uuid, variant_id, 'B' || lpad(vn::text, 6, '0') || '-' || k, expires_on - 730, expires_on, now(), now() FROM perf_bv ORDER BY vn, k;
        UPDATE stock_levels sl SET batch_id = b.batch_id
            FROM perf_bv b WHERE b.k = 1 AND sl.organization_id = '{o}'::uuid AND sl.variant_id = b.variant_id AND sl.batch_id IS NULL;
        INSERT INTO stock_levels (id, organization_id, branch_id, store_id, variant_id, batch_id, quantity, average_cost, updated_at)
            SELECT uuidv7(), '{o}'::uuid, br.branch_id, br.store_id, b.variant_id, b.batch_id, 10 + (b.vn * b.k + br.i) % 60, b.cost, now()
            FROM perf_bv b CROSS JOIN perf_br br WHERE b.k > 1;
        SQL;

    /**
     * SC4a: a posted receipt for every received / partly received order (its bill), paid on the
     * due date by one supplier payment allocated to it (every 20th half paid, every 10th still
     * open), and an unallocated advance from every 25th supplier.
     */
    private const SUPPLIER_BILLS_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_gr, perf_pay;
        CREATE TEMP TABLE perf_gr AS
            SELECT p.n, uuidv7(LEAST(p.d + 5, current_date)::timestamptz + interval '11 hours' - clock_timestamp()) AS id, p.id AS po_id, p.si, p.bi,
                LEAST(p.d + 5, current_date) AS invoice_date
            FROM perf_po p WHERE p.status IN ('received', 'partially_received');
        INSERT INTO goods_receipts (id, organization_id, number, supplier_id, branch_id, store_id, purchase_order_id, supplier_invoice_number, invoice_date, currency,
                subtotal, tax_total, total, landed_total, payable_total, status, created_by, created_at, updated_at)
            SELECT g.id, '{o}'::uuid, 'GRN-' || lpad(g.n::text, 6, '0'), s.id, b.branch_id, b.store_id, g.po_id, 'SINV-' || g.n, g.invoice_date, '{cur}',
                0, 0, 0, 0, 0, 'posted', '{admin}'::uuid, g.invoice_date + time '11:00', g.invoice_date + time '11:00'
            FROM perf_gr g JOIN perf_sup s ON s.i = g.si JOIN perf_br b ON b.i = g.bi ORDER BY g.invoice_date, g.n;
        INSERT INTO goods_receipt_lines (id, organization_id, goods_receipt_id, purchase_order_line_id, variant_id, batch_id, quantity, unit_cost, tax_rate,
                line_subtotal, line_tax, line_total, landed_cost, landed_unit_cost, effective_unit_cost, ordered_unit_cost)
            SELECT uuidv7(g.invoice_date::timestamptz - clock_timestamp()), '{o}'::uuid, g.id, l.id, l.variant_id, b.batch_id, l.received_quantity, l.unit_cost, 0,
                round(l.received_quantity * l.unit_cost, 2), 0, round(l.received_quantity * l.unit_cost, 2), round(l.received_quantity * l.unit_cost, 2),
                l.unit_cost, l.unit_cost, l.unit_cost
            FROM perf_gr g JOIN purchase_order_lines l ON l.purchase_order_id = g.po_id LEFT JOIN perf_bv b ON b.variant_id = l.variant_id AND b.k = 1
            WHERE l.received_quantity > 0
            ORDER BY g.invoice_date, g.n, l.sort_order;
        UPDATE goods_receipts r SET subtotal = t.s, total = t.s, landed_total = t.s, payable_total = t.s
            FROM (SELECT goods_receipt_id, sum(line_total) AS s FROM goods_receipt_lines WHERE organization_id = '{o}'::uuid GROUP BY goods_receipt_id) t
            WHERE r.id = t.goods_receipt_id;
        CREATE TEMP TABLE perf_pay AS
            SELECT (row_number() OVER (ORDER BY r.invoice_date, r.number))::int AS n, uuidv7((r.invoice_date + 30) + time '12:00' - clock_timestamp()) AS id,
                r.id AS receipt_id, r.supplier_id, r.branch_id, r.invoice_date + 30 AS paid_on,
                CASE WHEN g.n % 20 = 0 THEN round(r.payable_total / 2, 2) ELSE r.payable_total END AS amount,
                (ARRAY['bank_transfer', 'cash', 'cheque', 'mobile_banking'])[1 + g.n % 4] AS method
            FROM perf_gr g JOIN goods_receipts r ON r.id = g.id
            WHERE r.invoice_date <= current_date - 40 AND g.n % 10 <> 0 AND r.payable_total > 0;
        INSERT INTO supplier_payments (id, organization_id, number, supplier_id, branch_id, currency, amount, method, reference, paid_on, created_by, created_at, updated_at)
            SELECT id, '{o}'::uuid, 'SPAY-' || lpad(n::text, 6, '0'), supplier_id, branch_id, '{cur}', amount, method,
                CASE WHEN method IN ('bank_transfer', 'cheque') THEN 'TRX-' || n END, paid_on, '{admin}'::uuid, paid_on + time '12:00', paid_on + time '12:00'
            FROM perf_pay ORDER BY n;
        INSERT INTO supplier_allocations (id, organization_id, supplier_id, credit_type, credit_id, debit_type, debit_id, amount, allocated_on, created_by, created_at)
            SELECT uuidv7(paid_on + time '12:00' - clock_timestamp()), '{o}'::uuid, supplier_id, 'payment', id, 'goods_receipt', receipt_id, amount, paid_on,
                '{admin}'::uuid, paid_on + time '12:00'
            FROM perf_pay ORDER BY n;
        INSERT INTO supplier_payments (id, organization_id, number, supplier_id, branch_id, currency, amount, method, reference, paid_on, created_by, created_at, updated_at)
            SELECT uuidv7((current_date - s.i % 60) + time '12:00' - clock_timestamp()), '{o}'::uuid, 'SPAY-A' || lpad(s.i::text, 5, '0'), s.id, b.branch_id, '{cur}',
                5000 + s.i * 10, 'bank_transfer', 'ADV-' || s.i, current_date - s.i % 60, '{admin}'::uuid,
                (current_date - s.i % 60) + time '12:00', (current_date - s.i % 60) + time '12:00'
            FROM perf_sup s JOIN perf_br b ON b.i = 1 WHERE s.i % 25 = 0;
        SQL;

    /**
     * SC8: price points — one per receipt line (as the receipt posting records them) and six
     * catalog points per supplier product over the two years; a few demand events.
     */
    private const PRICE_HISTORY_SQL = <<<'SQL'
        INSERT INTO supplier_price_history (id, organization_id, supplier_id, variant_id, unit_cost, source_type, source_id, recorded_on, created_at)
            SELECT uuidv7(r.created_at - clock_timestamp()), '{o}'::uuid, r.supplier_id, l.variant_id, round(avg(l.effective_unit_cost), 4), 'goods_receipt', r.id,
                r.invoice_date, r.created_at
            FROM goods_receipts r JOIN goods_receipt_lines l ON l.goods_receipt_id = r.id
            WHERE r.organization_id = '{o}'::uuid
            GROUP BY r.id, r.supplier_id, l.variant_id, r.invoice_date, r.created_at;
        INSERT INTO supplier_price_history (id, organization_id, supplier_id, variant_id, unit_cost, source_type, source_id, recorded_on, created_at)
            SELECT uuidv7(d::timestamptz - clock_timestamp()), '{o}'::uuid, sp.supplier_id, sp.variant_id,
                round(sp.unit_cost * (0.82 + 0.03 * g.pk + ((v.vn * g.pk) % 7) / 100.0), 4), 'catalog', sp.id, d, d::timestamptz
            FROM supplier_products sp JOIN perf_var v ON v.id = sp.variant_id CROSS JOIN generate_series(1, 6) g(pk)
            CROSS JOIN LATERAL (SELECT LEAST(current_date, (timestamptz '{start}')::date + g.pk * 120 - v.vn % 90) AS d) dd
            WHERE sp.organization_id = '{o}'::uuid;
        INSERT INTO demand_events (id, organization_id, name, starts_on, ends_on, uplift_percent, category_ids, notes, created_by, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, e.name, current_date + e.a, current_date + e.b, e.uplift, e.cats, NULL, '{admin}'::uuid, now(), now()
            FROM (VALUES
                ('Eid ul-Fitr', 12, 18, 60, NULL::jsonb),
                ('Pohela Boishakh', 25, 27, 40, (SELECT jsonb_agg(id ORDER BY i) FROM perf_cat WHERE parent_i IS NULL AND i <= 3)),
                ('Winter sale', -5, 20, 25, (SELECT jsonb_agg(id ORDER BY i) FROM (SELECT id, i FROM perf_cat WHERE parent_i IS NOT NULL ORDER BY i LIMIT 10) c)),
                ('Ramadan', 40, 70, 30, NULL),
                ('Eid ul-Adha (last year)', -300, -295, 50, NULL)) e(name, a, b, uplift, cats);
        SQL;

    /**
     * SC7: storage locations of branch 1's store (zones of ten aisles × six shelves), a primary
     * home for 70 % of the variants and an overflow home for 10 %, a location stocktake of zone
     * Z1 being counted; SC9: kits (2–5 components) and their assemblies; SC6 / R1: wastage
     * adjustments and no-sale drawer openings.
     */
    private const STOCK_EXTRAS_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_loc, perf_kit, perf_kc, perf_asm, perf_adj, perf_stl;
        CREATE TEMP TABLE perf_loc AS
            SELECT g AS i, uuidv7() AS id, 'Z' || ((g - 1) / 60 + 1) AS zone,
                'Z' || ((g - 1) / 60 + 1) || '-A' || lpad((((g - 1) / 6) % 10 + 1)::text, 2, '0') || '-S' || ((g - 1) % 6 + 1) AS code
            FROM generate_series(1, {NLOC}) g;
        INSERT INTO storage_locations (id, organization_id, store_id, code, zone, sort_order, is_active, created_by, created_at, updated_at)
            SELECT l.id, '{o}'::uuid, b.store_id, l.code, l.zone, l.i * 10, true, '{admin}'::uuid, now(), now() FROM perf_loc l JOIN perf_br b ON b.i = 1 ORDER BY l.i;
        INSERT INTO variant_locations (id, organization_id, store_id, variant_id, location_id, is_primary, sort, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, b.store_id, v.id, l.id, true, 0, now(), now()
            FROM perf_var v JOIN perf_br b ON b.i = 1 JOIN perf_loc l ON l.i = 1 + (v.pn::bigint * 7919) % {NLOC} WHERE v.vn % 10 < 7
            UNION ALL
            SELECT uuidv7(), '{o}'::uuid, b.store_id, v.id, l.id, false, 1, now(), now()
            FROM perf_var v JOIN perf_br b ON b.i = 1 JOIN perf_loc l ON l.i = 1 + (v.pn::bigint * 7919 + 1) % {NLOC} WHERE v.vn % 10 = 0;

        INSERT INTO stocktakes (id, organization_id, branch_id, store_id, number, status, scope, scope_ids, blind, notes, started_at, created_by, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, b.branch_id, b.store_id, 'STK-000001', 'counting', 'location', (SELECT jsonb_agg(id ORDER BY i) FROM perf_loc WHERE zone = 'Z1'),
                false, 'Zone Z1', now() - interval '1 hour', '{admin}'::uuid, now() - interval '2 hours', now() - interval '1 hour'
            FROM perf_br b WHERE b.i = 1;
        CREATE TEMP TABLE perf_stl AS
            SELECT (row_number() OVER (ORDER BY x.sort_order, x.name, x.variant_id))::int AS pos, x.variant_id, st.quantity
            FROM (SELECT vl.variant_id, min(l.i) AS sort_order, min(v.pname) AS name
                  FROM variant_locations vl JOIN perf_loc l ON l.id = vl.location_id AND l.zone = 'Z1' JOIN perf_var v ON v.id = vl.variant_id
                  WHERE v.pn % 25 <> 3 GROUP BY vl.variant_id) x
            JOIN perf_br b ON b.i = 1
            LEFT JOIN stock_levels st ON st.store_id = b.store_id AND st.variant_id = x.variant_id AND st.batch_id IS NULL;
        INSERT INTO stocktake_lines (id, organization_id, stocktake_id, variant_id, position, system_quantity, counted_quantity, counted_at, counted_by, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, t.id, s.variant_id, s.pos,
                CASE WHEN s.pos % 3 = 0 THEN COALESCE(s.quantity, 0) END, CASE WHEN s.pos % 3 = 0 THEN GREATEST(COALESCE(s.quantity, 0) - s.pos % 2, 0) END,
                CASE WHEN s.pos % 3 = 0 THEN now() END, CASE WHEN s.pos % 3 = 0 THEN '{admin}'::uuid END, now(), now()
            FROM perf_stl s JOIN stocktakes t ON t.organization_id = '{o}'::uuid AND t.number = 'STK-000001' ORDER BY s.pos;

        CREATE TEMP TABLE perf_kit AS
            SELECT (row_number() OVER (ORDER BY v.vn DESC))::int AS i, v.id, v.vn
            FROM perf_var v JOIN perf_prod p ON p.n = v.pn
            WHERE NOT p.multi AND p.active AND NOT p.archived AND p.n % 25 <> 3 ORDER BY v.vn DESC LIMIT {K};
        CREATE TEMP TABLE perf_kc AS
            SELECT DISTINCT ON (k.i, cv.id) k.i, k.id AS kit_id, cv.id AS comp_id, cv.cost, c AS sort, (1 + (k.i + c) % 3)::numeric AS qty
            FROM perf_kit k CROSS JOIN LATERAL generate_series(1, 2 + k.i % 4) c
            JOIN perf_var cv ON cv.vn = 1 + ((k.i::bigint * 7919 + c * 104729) % GREATEST({V} - 2 * {K}, 1))
            WHERE cv.pn % 25 <> 3
            ORDER BY k.i, cv.id, c;
        INSERT INTO product_components (id, organization_id, kit_variant_id, component_variant_id, quantity, sort, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, kit_id, comp_id, qty, sort, now(), now() FROM perf_kc ORDER BY i, sort;
        CREATE TEMP TABLE perf_asm AS
            SELECT g AS n, uuidv7(ts - clock_timestamp()) AS id, ts, 1 + (g * 7) % {K} AS ki, 1 + g % {NB} AS bi,
                CASE WHEN g % 10 = 0 THEN 'disassemble' ELSE 'assemble' END AS kind, (1 + g % 10)::numeric AS q
            FROM (SELECT g, timestamptz '{start}' + ((g - 1)::float8 / {ASM}) * interval '{days} days' AS ts FROM generate_series(1, {ASM}) g) x;
        INSERT INTO stock_assemblies (id, organization_id, branch_id, store_id, number, kind, kit_variant_id, quantity, kit_unit_cost, total_cost, created_by,
                posted_at, created_at, updated_at)
            SELECT a.id, '{o}'::uuid, b.branch_id, b.store_id, 'ASM-' || lpad(a.n::text, 6, '0'), a.kind, k.id, a.q, round(c.unit, 4), round(c.unit * a.q, 2),
                '{admin}'::uuid, a.ts, a.ts, a.ts
            FROM perf_asm a JOIN perf_kit k ON k.i = a.ki JOIN perf_br b ON b.i = a.bi
            JOIN (SELECT i, sum(qty * cost) AS unit FROM perf_kc GROUP BY i) c ON c.i = a.ki
            ORDER BY a.ts;
        INSERT INTO stock_assembly_lines (id, organization_id, stock_assembly_id, component_variant_id, quantity, unit_cost, total_cost, allocations, sort)
            SELECT uuidv7(a.ts - clock_timestamp()), '{o}'::uuid, a.id, c.comp_id, c.qty * a.q, c.cost, round(c.qty * a.q * c.cost, 2), '[]'::jsonb, c.sort
            FROM perf_asm a JOIN perf_kc c ON c.i = a.ki JOIN stock_assemblies sa ON sa.id = a.id;

        CREATE TEMP TABLE perf_adj AS
            SELECT g AS n, uuidv7(ts - clock_timestamp()) AS id, ts, 1 + g % {NB} AS bi,
                (ARRAY['damage', 'expiry', 'theft', 'damage', 'count', 'correction', 'other'])[1 + g % 7] AS reason
            FROM (SELECT g, timestamptz '{start}' + ((g - 1)::float8 / {ADJ}) * interval '{days} days' AS ts FROM generate_series(1, {ADJ}) g) x;
        INSERT INTO stock_adjustments (id, organization_id, branch_id, store_id, number, reason, created_by, created_at, updated_at, status)
            SELECT a.id, '{o}'::uuid, b.branch_id, b.store_id, 'ADJ-' || lpad(a.n::text, 6, '0'), a.reason, '{admin}'::uuid, a.ts, a.ts, 'posted'
            FROM perf_adj a JOIN perf_br b ON b.i = a.bi ORDER BY a.ts;
        INSERT INTO stock_adjustment_lines (id, organization_id, stock_adjustment_id, variant_id, quantity, unit_cost)
            SELECT uuidv7(a.ts - clock_timestamp()), '{o}'::uuid, a.id, v.id, -(1 + (a.n + g.ak) % 5), v.cost
            FROM perf_adj a CROSS JOIN LATERAL generate_series(1, 1 + a.n % 3) g(ak)
            JOIN perf_var v ON v.vn = 1 + ((a.n::bigint * 3 + g.ak) * 7919) % {V}
            WHERE v.pn % 25 <> 3;
        INSERT INTO pos_drawer_openings (id, organization_id, branch_id, store_id, user_id, reason, opened_at)
            SELECT uuidv7(ts - clock_timestamp()), '{o}'::uuid, b.branch_id, b.store_id, u.user_id,
                (ARRAY['Change for a customer', 'Wrong tender', 'Float check', 'No sale'])[1 + g % 4], ts
            FROM (SELECT g, timestamptz '{start}' + ((g - 1)::float8 / {DRW}) * interval '{days} days' AS ts FROM generate_series(1, {DRW}) g) x
            JOIN perf_br b ON b.i = 1 + g % {NB} JOIN perf_cashier u ON u.bi = 1 + g % {NB} AND u.k = 1 + (g / 5) % 4;
        SQL;

    /** ACC1: account ids by system key, the journal number sequence, the money account / label of a payment method (SystemAccount::forPaymentMethod, SaleRule::label). */
    private const BOOKS_SETUP_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_acct;
        CREATE TEMP TABLE perf_acct AS SELECT system_key AS key, id FROM accounts WHERE organization_id = '{o}'::uuid AND system_key IS NOT NULL;
        CREATE UNIQUE INDEX ON perf_acct (key);
        DROP SEQUENCE IF EXISTS perf_jseq;
        CREATE TEMP SEQUENCE perf_jseq;
        SELECT setval('perf_jseq', COALESCE((SELECT next_number FROM document_sequences WHERE organization_id = '{o}'::uuid AND key = 'journal'), 1), false);
        -- Cash on delivery: as remitted in cash (the seed has no COD remittances, which would carry it).
        CREATE OR REPLACE FUNCTION pg_temp.perf_money(m text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
            SELECT CASE m WHEN 'cash' THEN 'cash' WHEN 'cash_on_delivery' THEN 'cash' WHEN 'card' THEN 'card' WHEN 'mobile_banking' THEN 'mobile'
                WHEN 'bank_transfer' THEN 'bank' WHEN 'cheque' THEN 'bank' ELSE 'suspense' END
        $$;
        CREATE OR REPLACE FUNCTION pg_temp.perf_label(m text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
            SELECT upper(left(m, 1)) || replace(substr(m, 2), '_', ' ')
        $$;
        INSERT INTO accounting_settings (organization_id, fiscal_year_start_month, posting_enabled, posted_from, created_at, updated_at)
            VALUES ('{o}'::uuid, 7, true, (timestamptz '{start}')::date, now(), now())
            ON CONFLICT (organization_id) DO NOTHING;
        SQL;

    /**
     * One journal per sale, sale return, delivered web order, web-order payment, goods receipt,
     * supplier payment and expense of the period (the lines of SaleRule, SaleReturnRule,
     * WebOrderRule, WebOrderPaymentRule, GoodsReceiptRule, SupplierPaymentRule, ExpenseRule;
     * zero lines left out), then the reversal of each sale cancelled in the period.
     */
    private const JOURNALS_CHUNK_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_j, perf_jl, perf_jr;
        CREATE TEMP TABLE perf_j AS
            SELECT uuidv7(s.sold_at - clock_timestamp()) AS id, s.branch_id, (s.sold_at AT TIME ZONE '{tz}')::date AS date, 'Sale ' || s.number AS memo,
                'sale'::text AS source_type, s.id AS source_id, s.number::text AS source_number, s.sold_at AS at
            FROM sales s WHERE s.organization_id = '{o}'::uuid AND s.sold_at >= '{from}' AND s.sold_at < '{to}' AND (s.total <> 0 OR s.cost_total <> 0)
            UNION ALL
            SELECT uuidv7(r.decided_at - clock_timestamp()), r.branch_id, (r.decided_at AT TIME ZONE '{tz}')::date, 'Sale return ' || r.number, 'sale_return', r.id, r.number, r.decided_at
            FROM sale_returns r WHERE r.organization_id = '{o}'::uuid AND r.status = 'completed' AND r.decided_at >= '{from}' AND r.decided_at < '{to}'
            UNION ALL
            SELECT uuidv7(o.delivered_at - clock_timestamp()), o.branch_id, (o.delivered_at AT TIME ZONE '{tz}')::date, 'Web order ' || o.number, 'web_order', o.id, o.number, o.delivered_at
            FROM orders o WHERE o.organization_id = '{o}'::uuid AND o.status = 'delivered' AND o.delivered_at >= '{from}' AND o.delivered_at < '{to}'
            UNION ALL
            SELECT uuidv7(p.created_at - clock_timestamp()), p.branch_id, (p.created_at AT TIME ZONE '{tz}')::date, 'Payment of web order ' || p.source_number, 'web_order_payment',
                p.id, p.source_number, p.created_at
            FROM payments p WHERE p.organization_id = '{o}'::uuid AND p.source_type = 'online_order' AND p.direction = 'in' AND p.created_at >= '{from}' AND p.created_at < '{to}'
            UNION ALL
            SELECT uuidv7(r.created_at - clock_timestamp()), r.branch_id, r.invoice_date, 'Goods receipt ' || r.number, 'goods_receipt', r.id, r.number, r.created_at
            FROM goods_receipts r WHERE r.organization_id = '{o}'::uuid AND r.status = 'posted' AND r.created_at >= '{from}' AND r.created_at < '{to}'
            UNION ALL
            SELECT uuidv7(sp.created_at - clock_timestamp()), sp.branch_id, sp.paid_on, 'Supplier payment ' || sp.number, 'supplier_payment', sp.id, sp.number, sp.created_at
            FROM supplier_payments sp WHERE sp.organization_id = '{o}'::uuid AND sp.voided_at IS NULL AND sp.created_at >= '{from}' AND sp.created_at < '{to}'
            UNION ALL
            SELECT uuidv7(e.created_at - clock_timestamp()), e.branch_id, e.occurred_on, 'Expense ' || e.number, 'expense', e.id, e.number, e.created_at
            FROM expenses e WHERE e.organization_id = '{o}'::uuid AND e.type = 'expense' AND e.created_at >= '{from}' AND e.created_at < '{to}';
        ANALYZE perf_j;
        CREATE TEMP TABLE perf_jl (journal_id uuid, branch_id uuid, at timestamptz, k int, account text, debit numeric, credit numeric, description text, party_type text, party_id uuid);
        INSERT INTO perf_jl
            SELECT j.id, j.branch_id, j.at, x.* FROM perf_j j JOIN sales s ON s.id = j.source_id
            LEFT JOIN LATERAL (SELECT sp.method FROM sale_payments sp WHERE sp.sale_id = s.id AND sp.kind = 'payment' LIMIT 1) t ON true
            CROSS JOIN LATERAL (VALUES
                (1, pg_temp.perf_money(t.method), s.paid_total, 0::numeric, pg_temp.perf_label(t.method), NULL::text, NULL::uuid),
                (2, 'receivables', s.due_total, 0, 'Due', CASE WHEN s.customer_id IS NOT NULL THEN 'customer' END, s.customer_id),
                (3, 'sales', 0, s.total - s.tax_total, 'Sales', NULL, NULL),
                (4, 'vat_output', 0, s.tax_total, 'Output VAT', NULL, NULL),
                (5, 'cogs', s.cost_total, 0, 'Cost of goods sold', NULL, NULL),
                (6, 'inventory', 0, s.cost_total, 'Cost of goods sold', NULL, NULL)) x(k, account, debit, credit, description, party_type, party_id)
            WHERE j.source_type = 'sale';
        INSERT INTO perf_jl
            SELECT j.id, j.branch_id, j.at, x.* FROM perf_j j JOIN sale_returns r ON r.id = j.source_id JOIN sales s ON s.id = r.sale_id
            CROSS JOIN LATERAL (SELECT COALESCE(sum(rl.cost_total), 0) AS c FROM sale_return_lines rl WHERE rl.sale_return_id = r.id AND rl.restock) rs
            CROSS JOIN LATERAL (VALUES
                (1, 'sales_returns', r.subtotal, 0::numeric, 'Sales returns', NULL::text, NULL::uuid),
                (2, 'vat_output', r.tax_total, 0, 'Output VAT reversed', NULL, NULL),
                (3, 'receivables', 0, r.credited_total, 'Credited against the amount due', CASE WHEN s.customer_id IS NOT NULL THEN 'customer' END, s.customer_id),
                (4, 'cash', 0, r.refunded_total, 'Refund: Cash', NULL, NULL),
                (5, 'inventory', rs.c, 0, 'Restocked at cost', NULL, NULL),
                (6, 'cogs', 0, rs.c, 'Restocked at cost', NULL, NULL)) x(k, account, debit, credit, description, party_type, party_id)
            WHERE j.source_type = 'sale_return';
        INSERT INTO perf_jl
            SELECT j.id, j.branch_id, j.at, x.* FROM perf_j j JOIN orders o ON o.id = j.source_id
            CROSS JOIN LATERAL (VALUES
                (1, 'receivables', o.total, 0::numeric, 'Web order', CASE WHEN o.customer_id IS NOT NULL THEN 'customer' END, o.customer_id),
                (2, 'sales', 0, o.total - o.tax_total - o.shipping_total - o.cod_fee, 'Sales', NULL, NULL),
                (3, 'vat_output', 0, o.tax_total, 'Output VAT', NULL, NULL),
                (4, 'delivery_income', 0, o.shipping_total + o.cod_fee, 'Delivery charge', NULL, NULL),
                (5, 'cogs', o.cost_total, 0, 'Cost of goods sold', NULL, NULL),
                (6, 'inventory', 0, o.cost_total, 'Cost of goods sold', NULL, NULL)) x(k, account, debit, credit, description, party_type, party_id)
            WHERE j.source_type = 'web_order';
        INSERT INTO perf_jl
            SELECT j.id, j.branch_id, j.at, x.* FROM perf_j j JOIN payments p ON p.id = j.source_id
            CROSS JOIN LATERAL (VALUES
                (1, pg_temp.perf_money(p.method), p.amount, 0::numeric, pg_temp.perf_label(p.method), NULL::text, NULL::uuid),
                (2, 'receivables', 0, p.amount, 'Web order payment', CASE WHEN p.customer_id IS NOT NULL THEN 'customer' END, p.customer_id)) x(k, account, debit, credit, description, party_type, party_id)
            WHERE j.source_type = 'web_order_payment';
        INSERT INTO perf_jl
            SELECT j.id, j.branch_id, j.at, x.* FROM perf_j j JOIN goods_receipts r ON r.id = j.source_id
            CROSS JOIN LATERAL (VALUES
                (1, 'inventory', r.landed_total, 0::numeric, 'Goods received (landed cost)', NULL::text, NULL::uuid),
                (2, 'vat_input', r.tax_total + r.charges_tax_total, 0, 'Input VAT', NULL, NULL),
                (3, 'payables', 0, r.payable_total, 'Supplier invoice', 'supplier', r.supplier_id)) x(k, account, debit, credit, description, party_type, party_id)
            WHERE j.source_type = 'goods_receipt';
        INSERT INTO perf_jl
            SELECT j.id, j.branch_id, j.at, x.* FROM perf_j j JOIN supplier_payments sp ON sp.id = j.source_id
            CROSS JOIN LATERAL (VALUES
                (1, 'payables', sp.amount, 0::numeric, 'Paid to the supplier', 'supplier'::text, sp.supplier_id),
                (2, pg_temp.perf_money(sp.method), 0, sp.amount, pg_temp.perf_label(sp.method), NULL, NULL)) x(k, account, debit, credit, description, party_type, party_id)
            WHERE j.source_type = 'supplier_payment';
        INSERT INTO perf_jl
            SELECT j.id, j.branch_id, j.at, x.* FROM perf_j j JOIN expenses e ON e.id = j.source_id JOIN expense_categories c ON c.id = e.expense_category_id
            CROSS JOIN LATERAL (VALUES
                (1, 'expense_category:' || e.expense_category_id, e.amount, 0::numeric, c.name::text, NULL::text, NULL::uuid),
                (2, pg_temp.perf_money(e.method), 0, e.amount, pg_temp.perf_label(e.method), NULL, NULL)) x(k, account, debit, credit, description, party_type, party_id)
            WHERE j.source_type = 'expense';
        DELETE FROM perf_jl WHERE debit = 0 AND credit = 0;
        INSERT INTO journals (id, organization_id, branch_id, number, date, memo, source_type, source_id, source_number, kind, created_at)
            SELECT j.id, '{o}'::uuid, j.branch_id, 'JV-' || lpad(nextval('perf_jseq')::text, 6, '0'), j.date, j.memo, j.source_type, j.source_id, j.source_number, 'post',
                j.at + interval '1 minute'
            FROM perf_j j WHERE EXISTS (SELECT 1 FROM perf_jl l WHERE l.journal_id = j.id) ORDER BY j.at, j.source_number;
        INSERT INTO journal_lines (id, journal_id, organization_id, account_id, branch_id, debit, credit, description, party_type, party_id, position)
            SELECT uuidv7(l.at - clock_timestamp()), l.journal_id, '{o}'::uuid, a.id, l.branch_id, l.debit, l.credit, l.description, l.party_type, l.party_id,
                (row_number() OVER (PARTITION BY l.journal_id ORDER BY l.k) - 1)::int
            FROM perf_jl l JOIN perf_acct a ON a.key = l.account;
        CREATE TEMP TABLE perf_jr AS
            SELECT uuidv7(s.cancelled_at - clock_timestamp()) AS id, j.id AS orig, s.branch_id, (s.cancelled_at AT TIME ZONE '{tz}')::date AS date, s.id AS source_id,
                s.number, s.cancelled_at AS at
            FROM sales s JOIN journals j ON j.organization_id = '{o}'::uuid AND j.source_type = 'sale' AND j.source_id = s.id AND j.kind = 'post'
            WHERE s.organization_id = '{o}'::uuid AND s.status = 'cancelled' AND s.cancelled_at >= '{from}' AND s.cancelled_at < '{to}';
        INSERT INTO journals (id, organization_id, branch_id, number, date, memo, source_type, source_id, source_number, kind, reverses_journal_id, created_at)
            SELECT id, '{o}'::uuid, branch_id, 'JV-' || lpad(nextval('perf_jseq')::text, 6, '0'), date, 'Cancellation of sale ' || number, 'sale_cancellation', source_id,
                number, 'reversal', orig, at + interval '1 minute'
            FROM perf_jr ORDER BY at;
        INSERT INTO journal_lines (id, journal_id, organization_id, account_id, branch_id, debit, credit, description, party_type, party_id, position)
            SELECT uuidv7(r.at - clock_timestamp()), r.id, '{o}'::uuid, l.account_id, l.branch_id, l.credit, l.debit, l.description, l.party_type, l.party_id, l.position
            FROM perf_jr r JOIN journal_lines l ON l.journal_id = r.orig;
        SQL;

    /**
     * The next journal number, and ACC2 bank reconciliations of the bank account: one finished
     * per month (ticking every bank line of the month), a draft for this month.
     */
    private const BOOKS_FINISH_SQL = <<<'SQL'
        INSERT INTO document_sequences (organization_id, key, next_number, created_at, updated_at)
            VALUES ('{o}'::uuid, 'journal', nextval('perf_jseq'), now(), now())
            ON CONFLICT (organization_id, key) DO UPDATE SET next_number = GREATEST(document_sequences.next_number, EXCLUDED.next_number);
        DROP TABLE IF EXISTS perf_rec;
        CREATE TEMP TABLE perf_rec AS
            SELECT uuidv7(d::timestamptz - clock_timestamp()) AS id, d AS statement_date, date_trunc('month', d)::date AS month
            FROM (SELECT (date_trunc('month', timestamptz '{start}') + g * interval '1 month' - interval '1 day')::date AS d FROM generate_series(1, 30) g) x
            WHERE d < current_date - 5;
        INSERT INTO bank_reconciliations (id, organization_id, account_id, statement_date, statement_balance, status, finished_by, finished_at, created_by, created_at, updated_at)
            SELECT r.id, '{o}'::uuid, a.id, r.statement_date,
                (SELECT COALESCE(sum(l.debit - l.credit), 0) FROM journal_lines l JOIN journals j ON j.id = l.journal_id
                  WHERE l.organization_id = '{o}'::uuid AND l.account_id = a.id AND j.date <= r.statement_date),
                'finished', '{admin}'::uuid, r.statement_date + interval '3 days', '{admin}'::uuid, r.statement_date + interval '2 days', r.statement_date + interval '3 days'
            FROM perf_rec r JOIN perf_acct a ON a.key = 'bank' ORDER BY r.statement_date;
        INSERT INTO bank_reconciliation_lines (id, bank_reconciliation_id, journal_line_id)
            SELECT uuidv7(), r.id, l.id
            FROM journal_lines l JOIN journals j ON j.id = l.journal_id JOIN perf_acct a ON a.key = 'bank' AND a.id = l.account_id
            JOIN perf_rec r ON r.month = date_trunc('month', j.date)::date
            WHERE l.organization_id = '{o}'::uuid;
        INSERT INTO bank_reconciliations (id, organization_id, account_id, statement_date, statement_balance, status, created_by, created_at, updated_at)
            SELECT uuidv7(), '{o}'::uuid, a.id, current_date - 1,
                (SELECT COALESCE(sum(l.debit - l.credit), 0) FROM journal_lines l WHERE l.organization_id = '{o}'::uuid AND l.account_id = a.id),
                'draft', '{admin}'::uuid, now(), now()
            FROM perf_acct a WHERE a.key = 'bank';
        SQL;

    private const CLEANUP_SQL = <<<'SQL'
        DROP TABLE IF EXISTS perf_br, perf_cashier, perf_tax, perf_grp, perf_cat, perf_leaf, perf_brand, perf_prod, perf_var, perf_lv, perf_cust,
            perf_s, perf_sl, perf_o, perf_ol, perf_sup, perf_po, perf_bv, perf_gr, perf_pay, perf_loc, perf_kit, perf_kc, perf_asm, perf_adj, perf_stl,
            perf_acct, perf_j, perf_jl, perf_jr, perf_rec;
        DROP SEQUENCE IF EXISTS perf_jseq;
        SQL;

    /**
     * @param  array<string, mixed>  $p
     */
    private function sql(string $label, array $p, string $sql): void
    {
        $this->step($label, fn () => $this->run($p, $sql));
    }

    /**
     * Fills the {placeholders} (ids generated here, integers) and runs the statements.
     *
     * @param  array<string, mixed>  $p
     */
    private function run(array $p, string $sql): void
    {
        if (str_contains($sql, '{V}') || str_contains($sql, '{LV}')) {
            $p['V'] ??= (int) DB::selectOne('SELECT count(*) AS c FROM perf_var')->c;
            $p['LV'] ??= max(1, (int) DB::selectOne('SELECT count(*) AS c FROM perf_lv')->c);
        }
        $replace = [];
        foreach ($p as $key => $value) {
            $replace['{'.$key.'}'] = (string) $value;
        }
        DB::unprepared(strtr($sql, $replace));
    }

    private function step(string $label, Closure $work): void
    {
        $started = microtime(true);
        $work();
        ($this->log)(sprintf('  %-48s %7.1f s', $label, microtime(true) - $started));
    }
}
