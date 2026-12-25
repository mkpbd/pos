<?php

namespace App\Modules\Customers\Application\Queries;

use App\Modules\Customers\Application\Contracts\CustomerTimelineSource;
use App\Modules\Customers\Infrastructure\Models\Customer;
use App\Modules\Users\Application\Contracts\UserDirectory;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Contracts\Auth\Access\Authorizable;
use Illuminate\Contracts\Container\Container;

/**
 * CU1b: everything that happened with a customer, newest first, from the modules that own it
 * (CustomerTimelineSource) — only the sources the viewer may see.
 *
 * Pages: `before` is inclusive. A page never splits events of the same moment: when the next
 * event shares the last shown one's time, those are left for the next page, whose `before` is
 * that time.
 */
class CustomerTimeline
{
    public const AT_FORMAT = 'Y-m-d\TH:i:s.uP';

    public function __construct(private readonly Container $container, private readonly UserDirectory $users) {}

    /**
     * @param  list<string>|null  $branchIds
     * @return array{events: list<array<string, mixed>>, next_before: ?string}
     */
    public function page(Customer $customer, Authorizable $viewer, ?CarbonImmutable $before, int $limit, ?array $branchIds): array
    {
        $events = [];
        foreach ($this->container->tagged(CustomerTimelineSource::TAG) as $source) {
            /** @var CustomerTimelineSource $source */
            $permissions = $source->permissions();
            if ($permissions !== [] && ! $this->canAny($viewer, $permissions)) {
                continue;
            }
            array_push($events, ...$source->events($customer, $before, $limit + 1, $branchIds));
        }
        usort($events, fn (array $a, array $b) => $b['at'] <=> $a['at']);

        $next = null;
        if (count($events) > $limit) {
            $cut = $events[$limit]['at'];
            $page = array_values(array_filter(array_slice($events, 0, $limit), fn (array $e) => $e['at'] > $cut));
            if ($page === []) {
                // More than a page at one moment: show a page of them and step past it.
                $page = array_slice($events, 0, $limit);
                $cut = CarbonImmutable::instance($cut)->subMicrosecond();
            }
            $next = CarbonImmutable::instance($cut)->format(self::AT_FORMAT);
            $events = $page;
        }

        $names = $this->users->names($customer->organization_id, array_values(array_unique(array_filter(array_column($events, 'actor_id')))));

        return [
            'events' => array_map(function (array $event) use ($names) {
                /** @var CarbonInterface $at */
                $at = $event['at'];
                $actor = $event['actor_id'] ?? null;
                unset($event['actor_id']);
                $event['at'] = $at->format(self::AT_FORMAT);

                return ['key' => $event['type'].':'.($event['id'] ?? $at->format('U.u'))] + $event + [
                    'actor' => $actor === null ? null : ['id' => $actor, 'name' => $names[$actor] ?? null],
                ];
            }, $events),
            'next_before' => $next,
        ];
    }

    /** @param list<string> $permissions */
    private function canAny(Authorizable $viewer, array $permissions): bool
    {
        foreach ($permissions as $permission) {
            if ($viewer->can($permission)) {
                return true;
            }
        }

        return false;
    }
}
