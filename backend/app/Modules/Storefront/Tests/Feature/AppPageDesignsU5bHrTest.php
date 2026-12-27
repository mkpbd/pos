<?php

namespace App\Modules\Storefront\Tests\Feature;

use App\Modules\Hr\Tests\Concerns\InteractsWithHr;
use App\Modules\OnlineCatalog\Tests\Concerns\BuildsOnlineCatalog;
use App\Modules\Shared\Tests\Concerns\InteractsWithTenancy;
use App\Modules\Storefront\Domain\Builder\AppPages;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use App\Modules\Users\Infrastructure\Models\Role;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * U5b, second group: the windows of the HR pages (an employee, a salary, a shift, a leave request,
 * a holiday, a payroll run). Each is a page of its own for the server, with the address and the
 * permission of the page it is opened from; the employee's window has three blocks in one form.
 */
class AppPageDesignsU5bHrTest extends TestCase
{
    use BuildsOnlineCatalog, InteractsWithHr, InteractsWithTenancy, RefreshDatabase;

    private const DOCS = '/api/v1/storefront/builder/documents';

    private const DESIGNS = '/api/v1/app-designs';

    /** The window, the page it is opened from, and its blocks between its title and its buttons. */
    private const WINDOWS = [
        'window.hr.employee' => ['hr.employees', ['personal', 'job', 'pay']],
        'window.hr.leave-company' => ['hr.employees.employee', ['form']],
        'window.hr.salary' => ['hr.employees.employee', ['form']],
        'window.hr.shift' => ['hr.shifts', ['form']],
        'window.hr.leave-request' => ['hr.leave', ['form']],
        'window.hr.leave-for-staff' => ['hr.leave.requests', ['form']],
        'window.hr.holiday' => ['hr.holidays', ['form']],
        'window.hr.holidays-bulk' => ['hr.holidays', ['form']],
        'window.hr.payroll-run' => ['hr.payroll', ['form']],
        'window.hr.leave-type' => ['hr.settings', ['form']],
    ];

    /** @var array<string, mixed> */
    private array $t;

    protected function setUp(): void
    {
        parent::setUp();
        $this->t = $this->openStore('Berry Kids', 'berry.test');
    }

    /** @param  list<string>  $permissions */
    private function staff(array $permissions): User
    {
        $organization = $this->t['organization'];

        return $this->createUserWithRole($organization, $this->inTenant($organization, function () use ($permissions) {
            $role = Role::query()->create(['name' => 'Designer '.Str::random(4)]);
            $role->permissions()->sync($permissions);

            return $role;
        }));
    }

    public function test_each_window_of_hr_can_be_designed_and_goes_live(): void
    {
        $live = [];
        foreach (self::WINDOWS as $window => [$page, $blocks]) {
            $definition = AppPages::find($window);
            $host = AppPages::find($page);
            $this->assertNotNull($definition, $window);
            $this->assertSame($host['route'], $definition['route'], $window);
            $this->assertSame($host['permissions'], $definition['permissions'], $window);

            $id = $this->postJson(self::DOCS, ['kind' => 'app', 'key' => 'app:'.$window, 'title' => $window, 'from' => 'starter'])->assertCreated()->json('data.id');
            $elements = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.content.sections.0.columns.0.elements');
            $parts = ['header', ...$blocks, 'footer'];
            $this->assertSame(array_map(fn (string $part) => $window.':'.$part, $parts), array_map(fn (array $e) => $e['props']['part'], $elements), $window);
            foreach ($parts as $at => $part) {
                $this->assertSame(array_column($definition['parts'][$part]['fields'], 'id'), array_column($elements[$at]['props']['fields'], 'id'), "{$window}: {$part}");
            }

            $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
            $live[$window] = 1;
            $this->assertEquals($live, $this->getJson('/api/v1/auth/me')->assertOk()->json('data.app_designs'), $window);

            // Who opens the page it is on gets the design.
            $this->actingAsUser($this->staff($host['permissions'][0] ?? []));
            $this->getJson(self::DESIGNS.'/'.$window)->assertOk()->assertJsonPath('data.document.version', 1);
            $this->actingAsUser($this->t['admin']);
        }
    }

    /** To design a window takes the permission of the page it is opened from, beside the one to design. */
    public function test_the_permission_of_the_page_decides_who_designs_a_window(): void
    {
        $id = $this->postJson(self::DOCS, ['kind' => 'app', 'key' => 'app:window.hr.employee', 'title' => 'Employee', 'from' => 'starter'])->assertCreated()->json('data.id');

        $this->actingAsUser($this->staff(['app_design.manage', 'app_design.publish', 'leave.request']));
        $this->getJson(self::DOCS."/{$id}")->assertForbidden();
        $this->assertNotContains('window.hr.employee', array_column($this->getJson(self::DESIGNS)->assertOk()->json('data'), 'page'));

        $this->actingAsUser($this->staff(['app_design.manage', 'app_design.publish', 'hr.view']));
        $this->getJson(self::DOCS."/{$id}")->assertOk();
        $this->postJson(self::DOCS."/{$id}/publish")->assertOk();
    }

    public function test_what_the_employee_window_needs_stays(): void
    {
        $window = 'window.hr.employee';
        $id = $this->postJson(self::DOCS, ['kind' => 'app', 'key' => 'app:'.$window, 'title' => 'Employee', 'from' => 'starter'])->assertCreated()->json('data.id');
        $starter = $this->getJson(self::DOCS."/{$id}")->assertOk()->json('data.content');
        $save = fn (array $content) => $this->putJson(self::DOCS."/{$id}/draft", [
            'revision' => $this->inTenant($this->t['organization'], fn () => BuilderDocument::query()->findOrFail($id)->draft_revision),
            'content' => $content,
        ]);

        // The name, the branch and the button that saves cannot be left out.
        foreach ([[1, 'name'], [2, 'branch_id'], [4, 'submit']] as [$part, $field]) {
            $content = $starter;
            $fields = &$content['sections'][0]['columns'][0]['elements'][$part]['props']['fields'];
            $fields = array_map(fn (array $entry) => $entry['id'] === $field ? ['hidden' => true] + $entry : $entry, $fields);
            unset($fields);
            $this->assertStringContainsString('cannot be hidden', $save($content)->assertStatus(422)->json('error.details.errors.0.message'), $field);
        }

        // Nor the block of the person or of the job; the block of the salary payment may go.
        foreach ([1 => 422, 2 => 422, 3 => 200] as $part => $status) {
            $content = $starter;
            array_splice($content['sections'][0]['columns'][0]['elements'], $part, 1);
            $save($content)->assertOk();
            $this->postJson(self::DOCS."/{$id}/publish")->assertStatus($status);
        }
    }

    /** What the server asks for when a window's form is sent empty has an input the window needs. */
    public function test_what_a_window_has_to_send_cannot_be_left_out(): void
    {
        // The leave request of somebody who is an employee; the salary and the last day of an employee there is.
        $employee = $this->hireEmployee($this->t['branch']->id, ['user_id' => $this->t['admin']->id]);
        $forms = [
            'window.hr.employee' => 'hr/employees',
            'window.hr.leave-company' => "hr/employees/{$employee['id']}/leave-company",
            'window.hr.salary' => "hr/employees/{$employee['id']}/salary",
            'window.hr.shift' => 'hr/shifts',
            'window.hr.leave-request' => 'hr/leave-requests',
            'window.hr.leave-for-staff' => 'hr/leave-requests',
            'window.hr.holiday' => 'hr/holidays',
            'window.hr.holidays-bulk' => 'hr/holidays/bulk',
            'window.hr.payroll-run' => 'hr/payroll-runs',
            'window.hr.leave-type' => 'hr/leave-types',
        ];
        foreach ($forms as $window => $path) {
            $parts = AppPages::find($window)['parts'];
            $needed = [];
            foreach ($parts as $part) {
                $needed = [...$needed, ...array_column(array_filter($part['fields'] ?? [], fn (array $field) => $field['required'] ?? false), 'id')];
            }
            $asked = array_keys($this->postJson("/api/v1/{$path}", [])->assertStatus(422)->json('error.details'));
            $this->assertNotSame([], $asked, $window);
            foreach ($asked as $name) {
                // An error of a line (`holidays.0.name`) is one of the input that holds the lines.
                $name = explode('.', (string) $name, 2)[0];
                $this->assertContains($name, $needed, "{$window}: \"{$name}\" can be left out");
            }
        }
    }
}
