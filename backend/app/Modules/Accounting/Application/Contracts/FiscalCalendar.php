<?php

namespace App\Modules\Accounting\Application\Contracts;

/**
 * BR1: the organization's fiscal year (start month from the accounting settings) for modules
 * that number documents per year.
 */
interface FiscalCalendar
{
    /** First day (Y-m-d) of the fiscal year containing $date (Y-m-d). */
    public function fiscalYearStart(string $organizationId, string $date): string;
}
