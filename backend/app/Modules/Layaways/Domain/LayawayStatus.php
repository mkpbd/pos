<?php

namespace App\Modules\Layaways\Domain;

enum LayawayStatus: string
{
    case Open = 'open';
    case Completed = 'completed';
    case Cancelled = 'cancelled';
}
