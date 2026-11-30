<?php

namespace App\Modules\Purchasing\Domain;

/**
 * SC5: a goods receipt is posted (stock, payable, journal) or, with two-step receiving, waits
 * for the quality check (nothing posted yet; inspect posts it, discard deletes it).
 */
enum GoodsReceiptStatus: string
{
    case Posted = 'posted';
    case AwaitingInspection = 'awaiting_inspection';
}
