<?php

namespace App\Modules\Hr\Application\Services;

use App\Modules\Hr\Infrastructure\Models\Employee;
use App\Modules\Hr\Infrastructure\Models\LeaveRequest;
use App\Modules\Hr\Infrastructure\Models\LeaveType;
use App\Modules\Hr\Infrastructure\Notifications\HrNotification;
use App\Modules\Shared\Application\Localization\LocalizedText;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;

/**
 * Leave notifications, sent after the transaction commits: a new request → the `leave.approve`
 * holders of the employee's branch (not the requester); a decision → the employee's user.
 */
class HrNotifier
{
    public function __construct(private readonly UserDirectory $users) {}

    public function leaveRequested(LeaveRequest $request, Employee $employee, LeaveType $type): void
    {
        $recipients = $this->users->withPermissionInBranch($request->organization_id, 'leave.approve', $employee->branch_id)
            ->reject(fn (Authenticatable $user) => in_array((string) $user->getAuthIdentifier(), [$request->requested_by, $employee->user_id], true))
            ->values();
        $this->send($recipients, 'hr.leave_requested', [
            'title' => new LocalizedText('notifications.hr.leave_requested.title', ['name' => $employee->name]),
            'message' => new LocalizedText('notifications.hr.leave_requested.message', [
                'name' => $employee->name, 'days' => (string) $request->days, 'type' => $type->name,
                'from' => $request->starts_on->toDateString(), 'to' => $request->ends_on->toDateString(),
            ]),
            'leave_request_id' => $request->id,
            'employee_id' => $employee->id,
            'link' => '/hr/leave?request='.$request->id,
        ]);
    }

    public function leaveDecided(LeaveRequest $request, Employee $employee, LeaveType $type): void
    {
        if ($employee->user_id === null || $employee->user_id === $request->decided_by) {
            return;
        }
        $approved = $request->status === 'approved';
        $this->send($this->users->active($request->organization_id, [$employee->user_id]), $approved ? 'hr.leave_approved' : 'hr.leave_rejected', [
            'title' => new LocalizedText('notifications.hr.leave_'.($approved ? 'approved' : 'rejected').'.title', ['type' => $type->name]),
            'message' => new LocalizedText(match (true) {
                $approved => 'notifications.hr.leave_approved.message',
                (bool) $request->decision_note => 'notifications.hr.leave_rejected.message_with_note',
                default => 'notifications.hr.leave_rejected.message',
            }, [
                'type' => $type->name, 'from' => $request->starts_on->toDateString(), 'to' => $request->ends_on->toDateString(),
                'note' => (string) $request->decision_note,
            ]),
            'leave_request_id' => $request->id,
            'link' => '/hr/leave?request='.$request->id,
        ]);
    }

    /**
     * @param  iterable<mixed>  $recipients
     * @param  array<string, mixed>  $payload
     */
    private function send(iterable $recipients, string $type, array $payload): void
    {
        $recipients = collect($recipients);
        if ($recipients->isNotEmpty()) {
            DB::afterCommit(fn () => Notification::send($recipients, new HrNotification($type, $payload)));
        }
    }
}
