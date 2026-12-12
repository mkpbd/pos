<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A staff member (HR1), optionally linked to a sign-in user.
 *
 * @property string $id
 * @property string $organization_id
 * @property string $branch_id
 * @property string $code
 * @property ?string $user_id
 * @property string $name
 * @property ?string $name_bn
 * @property string $phone
 * @property ?string $email
 * @property ?string $nid
 * @property ?Carbon $date_of_birth
 * @property ?string $gender
 * @property ?string $address
 * @property ?string $emergency_contact_name
 * @property ?string $emergency_contact_phone
 * @property ?string $department_id
 * @property ?string $designation_id
 * @property string $employment_type
 * @property Carbon $joined_on
 * @property ?Carbon $confirmed_on
 * @property ?Carbon $left_on
 * @property ?string $leaving_reason
 * @property string $status
 * @property string $payment_method
 * @property ?string $bank_name
 * @property ?string $bank_account
 * @property ?string $mobile_wallet
 * @property ?string $notes
 * @property ?string $created_by
 * @property Carbon $created_at
 */
#[Fillable([
    'organization_id', 'branch_id', 'code', 'user_id', 'name', 'name_bn', 'phone', 'email', 'nid', 'date_of_birth', 'gender', 'address',
    'emergency_contact_name', 'emergency_contact_phone', 'department_id', 'designation_id', 'employment_type', 'joined_on', 'confirmed_on',
    'left_on', 'leaving_reason', 'status', 'payment_method', 'bank_name', 'bank_account', 'mobile_wallet', 'commission_percent', 'notes',
])]
class Employee extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    public const EMPLOYMENT_TYPES = ['permanent', 'probation', 'contract', 'part_time', 'daily'];

    public const STATUSES = ['active', 'on_leave', 'resigned', 'terminated'];

    public const PAYMENT_METHODS = ['cash', 'bank', 'mobile'];

    public const GENDERS = ['male', 'female', 'other'];

    protected $attributes = [
        'status' => 'active',
        'payment_method' => 'cash',
    ];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date',
            'joined_on' => 'date',
            'confirmed_on' => 'date',
            'left_on' => 'date',
        ];
    }

    public function isEmployed(): bool
    {
        return in_array($this->status, ['active', 'on_leave'], true);
    }
}
