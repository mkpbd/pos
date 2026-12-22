<?php

namespace App\Modules\Audit\Tests\Feature;

use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Module audit 16, AP-01: the audit log's and the SMS log's `from` / `to` are days of the
 * organization's timezone (Asia/Dhaka, UTC+6 by default), like the sales and payments lists.
 */
class AuditLogDayFilterTest extends TestCase
{
    use InteractsWithTenancy, RefreshDatabase;

    /** UTC instants around Dhaka's 22 December: 21 Dec 23:59, 22 Dec 00:00, 22 Dec 23:59:59, 23 Dec 00:00. */
    private const TIMES = ['before' => '2026-12-21 17:59:00+00', 'first' => '2026-12-21 18:00:00+00', 'last' => '2026-12-22 17:59:59+00', 'after' => '2026-12-22 18:00:00+00'];

    public function test_audit_log_days_are_the_organizations_days(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        $this->assertSame('Asia/Dhaka', DB::table('organizations')->where('id', $org->id)->value('timezone'));
        foreach (self::TIMES as $name => $at) {
            DB::table('audit_logs')->insert(['id' => (string) Str::uuid7(), 'organization_id' => $org->id, 'user_id' => $admin->id, 'action' => "probe.{$name}", 'created_at' => $at]);
        }
        $this->actingAsUser($admin);

        $actions = fn (string $query) => collect($this->getJson("/api/v1/audit-logs?action=probe.*&{$query}")->assertOk()->json('data'))->pluck('action')->sort()->values()->all();
        $this->assertSame(['probe.first', 'probe.last'], $actions('from=2026-12-22&to=2026-12-22'));
        $this->assertSame(['probe.after', 'probe.first', 'probe.last'], $actions('from=2026-12-22'));
        $this->assertSame(['probe.before', 'probe.first', 'probe.last'], $actions('to=2026-12-22'));

        // The export takes the same filter.
        $this->get('/api/v1/audit-logs?action=probe.*&from=2026-12-22&to=2026-12-22&export=csv')->assertOk()->assertHeader('X-Export-Rows', '2');
    }

    public function test_sms_log_days_are_the_organizations_days(): void
    {
        ['admin' => $admin, 'organization' => $org] = $this->provisionTenant();
        foreach (self::TIMES as $name => $at) {
            DB::table('sms_messages')->insert([
                'id' => (string) Str::uuid7(), 'organization_id' => $org->id, 'to_phone' => '01711112222', 'purpose' => 'test',
                'body' => $name, 'segments' => 1, 'encoding' => 'gsm', 'driver' => 'log', 'status' => 'sent', 'created_at' => $at, 'updated_at' => $at,
            ]);
        }
        $this->actingAsUser($admin);

        $bodies = collect($this->getJson('/api/v1/sms/messages?from=2026-12-22&to=2026-12-22')->assertOk()->json('data'))->pluck('body')->sort()->values()->all();
        $this->assertSame(['first', 'last'], $bodies);
    }
}
