<?php

namespace App\Modules\Customers\Application\Queries;

use App\Modules\Customers\Application\Contracts\CustomerOnlineAccounts;
use App\Modules\Customers\Infrastructure\Models\Customer;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

/**
 * CU1c: customers that are probably the same person — the same mobile number or e-mail address,
 * on the customer or on their online account.
 *
 * Two live customers never share `customers.phone` (unique), so a shared number is nearly always
 * a shop customer who signed up online later: the new customer then has no phone of its own and
 * the number stands on the account (ADR-018). Numbers are compared by their last ten digits.
 */
class CustomerDuplicates
{
    /** A group shows at most this many customers (`size` has the full number). */
    public const GROUP_LIMIT = 10;

    public function __construct(private readonly CustomerOnlineAccounts $accounts) {}

    /**
     * @param  string|null  $customerId  only the groups this customer is in
     * @return LengthAwarePaginator<int, object{ids: list<string>, size: int, matches: list<array{type: 'phone'|'email', value: string}>}>
     */
    public function groups(string $organizationId, int $perPage, ?string $customerId = null): LengthAwarePaginator
    {
        $live = Customer::query()->where('organization_id', $organizationId)->select('id')->toBase();
        $contacts = Customer::query()->where('organization_id', $organizationId)->select(['id as customer_id', 'phone', 'email'])->toBase();
        $online = $this->accounts->contacts();
        if ($online !== null) {
            $contacts->unionAll($online->where('organization_id', $organizationId)->whereIn('customer_id', $live));
        }

        $digits = "right(regexp_replace(phone, '\\D', '', 'g'), 10)";
        $keys = DB::query()->fromSub($contacts, 'p')->whereRaw("length({$digits}) = 10")
            ->selectRaw("customer_id, 'phone' as type, {$digits} as value, phone as shown")
            ->unionAll(DB::query()->fromSub($contacts, 'e')->whereRaw("coalesce(trim(email), '') <> ''")
                ->selectRaw("customer_id, 'email' as type, lower(trim(email)) as value, lower(trim(email)) as shown"));
        $matches = DB::query()->fromSub($keys, 'k')->groupBy('type', 'value')->havingRaw('count(DISTINCT customer_id) > 1')
            ->selectRaw('type, max(shown) as shown, array_agg(DISTINCT customer_id ORDER BY customer_id) as ids');
        $groups = DB::query()->fromSub($matches, 'm')->groupBy('ids')
            ->selectRaw("array_to_json(ids[1:?]) as ids, cardinality(ids) as size, json_agg(json_build_object('type', type, 'value', shown) ORDER BY type DESC) as matches", [self::GROUP_LIMIT])
            ->when($customerId !== null, fn ($q) => $q->whereRaw('?::uuid = ANY(ids)', [$customerId]))
            ->orderByRaw('ids[cardinality(ids)] DESC'); // the newest customer first (ids are UUIDv7)

        /** @var LengthAwarePaginator<int, object{ids: list<string>, size: int, matches: list<array{type: 'phone'|'email', value: string}>}> */
        return $groups->paginate($perPage)->through(fn (object $g) => (object) [
            'ids' => json_decode($g->ids, true),
            'size' => (int) $g->size,
            'matches' => json_decode($g->matches, true),
        ]);
    }
}
