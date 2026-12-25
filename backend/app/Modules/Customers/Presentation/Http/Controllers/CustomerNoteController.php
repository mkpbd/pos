<?php

namespace App\Modules\Customers\Presentation\Http\Controllers;

use App\Modules\Customers\Application\Actions\CustomerNotes;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Customers\Infrastructure\Models\CustomerNote;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * CU1b: staff notes on a customer — internal remarks, never shown to the customer.
 */
class CustomerNoteController
{
    public function __construct(private readonly UserDirectory $users) {}

    /**
     * Customer notes
     *
     * Pinned first, then newest: `[{id, body, is_pinned, created_at, updated_at, author: {id,
     * name} | null, can_change}]` (`can_change`: the author, or a user with customers.manage).
     */
    public function index(Request $request, Customer $customer): JsonResponse
    {
        $notes = CustomerNote::query()->where('customer_id', $customer->id)
            ->orderByDesc('is_pinned')->orderByDesc('created_at')->orderByDesc('id')
            ->limit(200)->get();
        $names = $this->users->names($customer->organization_id, array_values(array_unique(array_filter($notes->pluck('created_by')->all()))));

        return ApiResponse::success($notes->map(fn (CustomerNote $n) => $this->present($request, $n, $names))->values()->all());
    }

    /**
     * Add a customer note
     *
     * `{body (≤ 2000), is_pinned?}`. customers.create or customers.manage → 201 the note.
     */
    public function store(Request $request, Customer $customer, CustomerNotes $notes): JsonResponse
    {
        if (! $request->user()->canAny(['customers.create', 'customers.manage'])) {
            throw new AuthorizationException;
        }
        $data = $request->validate([
            'body' => ['required', 'string', 'max:2000'],
            'is_pinned' => ['sometimes', 'boolean'],
        ]);
        $note = $notes->add($customer, $data['body'], $request->boolean('is_pinned'));

        return ApiResponse::created($this->present($request, $note, $this->users->names($customer->organization_id, array_filter([$note->created_by]))));
    }

    /**
     * Change a customer note
     *
     * `{body? (≤ 2000), is_pinned?}`. The author or customers.manage, else 403.
     */
    public function update(Request $request, CustomerNote $customerNote, CustomerNotes $notes): JsonResponse
    {
        $this->authorizeChange($request, $customerNote);
        $data = $request->validate([
            'body' => ['sometimes', 'required', 'string', 'max:2000'],
            'is_pinned' => ['sometimes', 'boolean'],
        ]);
        if (array_key_exists('is_pinned', $data)) {
            $data['is_pinned'] = $request->boolean('is_pinned');
        }
        $note = $notes->update($customerNote, $data);

        return ApiResponse::success($this->present($request, $note, $this->users->names($note->organization_id, array_filter([$note->created_by]))));
    }

    /**
     * Remove a customer note
     *
     * The author or customers.manage, else 403 → 204.
     */
    public function destroy(Request $request, CustomerNote $customerNote, CustomerNotes $notes): JsonResponse
    {
        $this->authorizeChange($request, $customerNote);
        $notes->delete($customerNote);

        return ApiResponse::noContent();
    }

    private function authorizeChange(Request $request, CustomerNote $note): void
    {
        if (! $this->canChange($request, $note)) {
            throw new AuthorizationException;
        }
    }

    private function canChange(Request $request, CustomerNote $note): bool
    {
        $user = $request->user();

        return $user !== null && (($note->created_by !== null && $note->created_by === $user->getAuthIdentifier()) || $user->can('customers.manage'));
    }

    /**
     * @param  array<string, string>  $names
     * @return array<string, mixed>
     */
    private function present(Request $request, CustomerNote $note, array $names): array
    {
        return [
            'id' => $note->id,
            'body' => $note->body,
            'is_pinned' => $note->is_pinned,
            'created_at' => $note->created_at->toIso8601String(),
            'updated_at' => $note->updated_at->toIso8601String(),
            'author' => $note->created_by === null ? null : ['id' => $note->created_by, 'name' => $names[$note->created_by] ?? null],
            'can_change' => $this->canChange($request, $note),
        ];
    }
}
