<?php

namespace App\Modules\Hr\Tests\Concerns;

/**
 * HR1 test helpers (the caller is signed in with `hr.manage`).
 */
trait InteractsWithHr
{
    /**
     * @param  array<string, mixed>  $attributes
     * @return array<string, mixed> the created employee (detail shape)
     */
    protected function hireEmployee(string $branchId, array $attributes = []): array
    {
        return $this->postJson('/api/v1/hr/employees', $attributes + [
            'branch_id' => $branchId,
            'name' => 'Karim Uddin',
            'phone' => '01712345678',
            'employment_type' => 'permanent',
            'joined_on' => '2025-01-01',
            'gender' => 'male',
        ])->assertCreated()->json('data');
    }
}
