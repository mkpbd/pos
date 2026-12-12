<?php

namespace App\Modules\Users\Application\DTOs;

use App\Modules\Users\Domain\Enums\UserStatus;

final readonly class UserData
{
    /**
     * @param  list<string>  $roleIds
     * @param  list<string>  $branchIds
     * @param  array<string, list<string>>  $branchRoles  AC1: branch id => role ids held in that branch
     * @param  array<string, string>  $permissionOverrides  AC1: permission name => grant|deny
     */
    public function __construct(
        public string $name,
        public string $email,
        public string $password,
        public array $roleIds,
        public array $branchIds,
        public ?string $phone = null,
        public UserStatus $status = UserStatus::Active,
        public array $branchRoles = [],
        public array $permissionOverrides = [],
    ) {}

    /**
     * @param  array<string, mixed>  $data  validated request data
     */
    public static function fromArray(array $data): self
    {
        return new self(
            name: $data['name'],
            email: mb_strtolower($data['email']),
            password: $data['password'],
            roleIds: array_values($data['role_ids'] ?? []),
            branchIds: array_values($data['branch_ids'] ?? []),
            phone: $data['phone'] ?? null,
            status: isset($data['status']) ? UserStatus::from($data['status']) : UserStatus::Active,
            branchRoles: self::branchRoleMap($data['branch_roles'] ?? []),
            permissionOverrides: self::overrideMap($data['permission_overrides'] ?? []),
        );
    }

    /**
     * `[{branch_id, role_ids}]` (request shape) => branch id => role ids.
     *
     * @param  list<array{branch_id: string, role_ids?: list<string>}>  $entries
     * @return array<string, list<string>>
     */
    public static function branchRoleMap(array $entries): array
    {
        $map = [];
        foreach ($entries as $entry) {
            $map[(string) $entry['branch_id']] = array_values(array_unique($entry['role_ids'] ?? []));
        }

        return $map;
    }

    /**
     * `[{permission, effect}]` (request shape) => permission name => effect.
     *
     * @param  list<array{permission: string, effect: string}>  $entries
     * @return array<string, string>
     */
    public static function overrideMap(array $entries): array
    {
        $map = [];
        foreach ($entries as $entry) {
            $map[(string) $entry['permission']] = (string) $entry['effect'];
        }

        return $map;
    }
}
