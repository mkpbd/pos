<?php

namespace App\Modules\Hr\Infrastructure\Models;

use App\Modules\Shared\Infrastructure\Persistence\Concerns\BelongsToOrganization;
use App\Modules\Shared\Infrastructure\Persistence\Concerns\TracksAuthor;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

/**
 * HR3a: a duty shift (e.g. Morning 09:00–17:00). An end at or before the start ends the next
 * morning (a night shift, e.g. 22:00–06:00). branch_id NULL = every branch.
 *
 * @property string $id
 * @property string $organization_id
 * @property ?string $branch_id
 * @property string $name
 * @property string $code
 * @property string $starts_at H:i:s
 * @property string $ends_at H:i:s
 * @property int $break_minutes
 * @property ?string $color
 * @property bool $is_active
 */
#[Fillable(['organization_id', 'branch_id', 'name', 'code', 'starts_at', 'ends_at', 'break_minutes', 'color', 'is_active'])]
class Shift extends Model
{
    use BelongsToOrganization, HasUuids, TracksAuthor;

    protected $table = 'hr_shifts';

    protected function casts(): array
    {
        return ['break_minutes' => 'integer', 'is_active' => 'boolean'];
    }

    public function start(): string
    {
        return substr($this->starts_at, 0, 5);
    }

    public function end(): string
    {
        return substr($this->ends_at, 0, 5);
    }

    /** Ends the next day (end at or before the start). */
    public function crossesMidnight(): bool
    {
        return self::crosses($this->start(), $this->end());
    }

    /** Length from start to end, minutes (a night shift runs past midnight). */
    public function spanMinutes(): int
    {
        return self::span($this->start(), $this->end());
    }

    /** Paid working time: the span minus the break. */
    public function workMinutes(): int
    {
        return max(0, $this->spanMinutes() - $this->break_minutes);
    }

    /**
     * The shift's start and end instants on $date (Y-m-d, the day the shift starts) in $timezone.
     *
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    public function window(string $date, string $timezone): array
    {
        $start = CarbonImmutable::parse("{$date} {$this->start()}", $timezone);
        $end = CarbonImmutable::parse("{$date} {$this->end()}", $timezone);

        return [$start, $this->crossesMidnight() ? $end->addDay() : $end];
    }

    public static function crosses(string $start, string $end): bool
    {
        return $end <= $start;
    }

    public static function span(string $start, string $end): int
    {
        $minutes = fn (string $t) => ((int) substr($t, 0, 2)) * 60 + (int) substr($t, 3, 2);
        $span = $minutes($end) - $minutes($start);

        return $span <= 0 ? $span + 1440 : $span;
    }
}
