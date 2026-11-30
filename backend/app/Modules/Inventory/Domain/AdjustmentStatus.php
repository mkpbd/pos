<?php

namespace App\Modules\Inventory\Domain;

/**
 * SC6: a stock adjustment is posted at once, or — a write-off above the organization's approval
 * limit — waits for a manager's approval (nothing posted yet) and is then posted or rejected.
 */
enum AdjustmentStatus: string
{
    case Posted = 'posted';
    case PendingApproval = 'pending_approval';
    case Rejected = 'rejected';
}
