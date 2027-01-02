<?php

namespace App\Modules\Organizations\Domain;

use App\Modules\Shared\Domain\ValueObjects\Decimal;

/**
 * R1: scheduled alerts and due reminders, kept in `organizations.settings.alerts`.
 *
 * - daily_summary / daily_summary_hour: the owners' daily summary from that local hour;
 * - expiry_alert_days: batches expiring within that many days (0 = off);
 * - register_open_hours: register sessions open longer than that (0 = off);
 * - due_reminders (off | weekly | monthly | CT1 pay_by: around each customer's pay-by date), due_reminder_min (amount), due_reminder_weekday
 *   (ISO 1 = Monday … 7 = Sunday): scheduled SMS reminders to customers who owe money;
 * - SC4a: supplier_bills_due / supplier_bills_days_ahead (1–14): the daily "Supplier bills due"
 *   alert (bills overdue and due within that many days) to users who pay suppliers;
 * - SC5: purchase_orders_overdue: the daily "Overdue purchase orders" alert to users who manage purchases;
 * - SC6: write_offs_pending: the daily "Write-offs waiting for approval" alert (waiting over 24 h) to approvers.
 */
final class AlertSettings
{
    public const DUE_REMINDER_SCHEDULES = ['off', 'weekly', 'monthly', 'pay_by'];

    public const DEFAULTS = [
        'daily_summary' => true,
        'daily_summary_hour' => 21,
        'expiry_alert_days' => 30,
        'register_open_hours' => 14,
        'due_reminders' => 'off',
        'due_reminder_min' => '100.00',
        'due_reminder_weekday' => 6,
        'supplier_bills_due' => true,
        'supplier_bills_days_ahead' => 3,
        'purchase_orders_overdue' => true,
        'write_offs_pending' => true,
    ];

    /**
     * The saved settings over the defaults, typed (an unknown key is dropped).
     *
     * @return array{daily_summary: bool, daily_summary_hour: int, expiry_alert_days: int, register_open_hours: int, due_reminders: string, due_reminder_min: string, due_reminder_weekday: int, supplier_bills_due: bool, supplier_bills_days_ahead: int, purchase_orders_overdue: bool, write_offs_pending: bool}
     */
    public static function effective(mixed $saved): array
    {
        $values = array_replace(self::DEFAULTS, array_intersect_key(is_array($saved) ? $saved : [], self::DEFAULTS));
        $schedule = (string) $values['due_reminders'];
        $min = is_numeric($values['due_reminder_min']) ? Decimal::round((string) $values['due_reminder_min'], 2) : self::DEFAULTS['due_reminder_min'];

        return [
            'daily_summary' => (bool) $values['daily_summary'],
            'daily_summary_hour' => (int) $values['daily_summary_hour'],
            'expiry_alert_days' => (int) $values['expiry_alert_days'],
            'register_open_hours' => (int) $values['register_open_hours'],
            'due_reminders' => in_array($schedule, self::DUE_REMINDER_SCHEDULES, true) ? $schedule : 'off',
            'due_reminder_min' => $min,
            'due_reminder_weekday' => (int) $values['due_reminder_weekday'],
            'supplier_bills_due' => (bool) $values['supplier_bills_due'],
            'supplier_bills_days_ahead' => max(1, min(14, (int) $values['supplier_bills_days_ahead'])),
            'purchase_orders_overdue' => (bool) $values['purchase_orders_overdue'],
            'write_offs_pending' => (bool) $values['write_offs_pending'],
        ];
    }
}
