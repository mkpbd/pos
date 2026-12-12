<?php

namespace App\Modules\Hr\Application\Actions;

use App\Modules\Branches\Application\Contracts\BranchDirectory;
use App\Modules\Hr\Domain\SensitiveNumbers;
use App\Modules\Hr\Infrastructure\Models\Department;
use App\Modules\Hr\Infrastructure\Models\Designation;
use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\SequenceGenerator;
use App\Modules\Shared\Application\Contracts\TenantUser;
use App\Modules\Shared\Application\Support\Changes;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Creates or updates an employee (code `EMP-000001` on creation). A linked sign-in user must be
 * of the organization and is linked to at most one employee. Audits never carry the full NID,
 * bank account or phone numbers.
 */
class SaveEmployee
{
    public function __construct(
        private readonly TenantContext $tenant,
        private readonly BranchDirectory $branches,
        private readonly UserDirectory $users,
        private readonly SequenceGenerator $sequences,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array<string, mixed>  $data  validated attributes
     */
    public function __invoke(TenantUser $actor, ?Employee $employee, array $data): Employee
    {
        $organizationId = $this->tenant->requireOrganization();
        $creating = $employee === null;
        $employee ??= new Employee(['organization_id' => $organizationId]);

        if (array_key_exists('branch_id', $data) && $data['branch_id'] !== $employee->branch_id
            && (! $this->branches->isActiveBranchOf($data['branch_id'], $organizationId) || ! $actor->canAccessBranch($data['branch_id']))) {
            throw ValidationException::withMessages(['branch_id' => ['The selected branch does not exist.']]);
        }
        foreach (['department_id' => Department::class, 'designation_id' => Designation::class] as $key => $model) {
            if (filled($data[$key] ?? null) && ! $model::query()->whereKey($data[$key])->exists()) {
                throw ValidationException::withMessages([$key => ['The selected '.str_replace('_id', '', $key).' does not exist.']]);
            }
        }
        if (filled($data['user_id'] ?? null) && $data['user_id'] !== $employee->user_id) {
            if (! array_key_exists($data['user_id'], $this->users->names($organizationId, [$data['user_id']]))) {
                throw ValidationException::withMessages(['user_id' => ['The selected user does not exist.']]);
            }
            if (Employee::query()->where('user_id', $data['user_id'])->when($employee->exists, fn ($q) => $q->whereKeyNot($employee->id))->exists()) {
                throw ValidationException::withMessages(['user_id' => ['This user is already linked to another employee.']]);
            }
        }

        $employee->fill($data);
        $this->checkPayment($employee);

        return DB::transaction(function () use ($employee, $creating, $organizationId) {
            $before = $creating ? [] : self::audited(Employee::query()->findOrFail($employee->id));
            if ($creating) {
                $employee->code = $this->sequences->next($organizationId, 'employee', 'EMP-');
            }
            $employee->save();

            [$old, $new] = Changes::between($before, self::audited($employee));
            if ($creating || $new !== []) {
                $this->audit->record($creating ? 'employee.created' : 'employee.updated', $employee, $old, $new);
            }

            return $employee;
        });
    }

    /**
     * What an audit entry shows of an employee — the sensitive numbers masked.
     *
     * @return array<string, mixed>
     */
    public static function audited(Employee $employee): array
    {
        return [
            'code' => $employee->code,
            'name' => $employee->name,
            'name_bn' => $employee->name_bn,
            'branch_id' => $employee->branch_id,
            'user_id' => $employee->user_id,
            'phone' => SensitiveNumbers::phone($employee->phone),
            'email' => $employee->email,
            'nid' => SensitiveNumbers::lastFour($employee->nid),
            'date_of_birth' => $employee->date_of_birth?->toDateString(),
            'gender' => $employee->gender,
            'emergency_contact_name' => $employee->emergency_contact_name,
            'emergency_contact_phone' => SensitiveNumbers::phone($employee->emergency_contact_phone),
            'department_id' => $employee->department_id,
            'designation_id' => $employee->designation_id,
            'employment_type' => $employee->employment_type,
            'joined_on' => $employee->joined_on?->toDateString(),
            'confirmed_on' => $employee->confirmed_on?->toDateString(),
            'left_on' => $employee->left_on?->toDateString(),
            'status' => $employee->status,
            'payment_method' => $employee->payment_method,
            'bank_name' => $employee->bank_name,
            'bank_account' => SensitiveNumbers::lastFour($employee->bank_account),
            'mobile_wallet' => SensitiveNumbers::phone($employee->mobile_wallet),
            'commission_percent' => $employee->commission_percent,
        ];
    }

    private function checkPayment(Employee $employee): void
    {
        $missing = match ($employee->payment_method) {
            'bank' => array_filter(['bank_name', 'bank_account'], fn (string $key) => blank($employee->{$key})),
            'mobile' => blank($employee->mobile_wallet) ? ['mobile_wallet'] : [],
            default => [],
        };
        if ($missing !== []) {
            throw ValidationException::withMessages(array_fill_keys(array_values($missing), ['Required for this payment method.']));
        }
    }
}
