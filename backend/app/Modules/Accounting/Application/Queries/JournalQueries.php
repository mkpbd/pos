<?php

namespace App\Modules\Accounting\Application\Queries;

use App\Modules\Accounting\Infrastructure\Models\Journal;
use App\Modules\Shared\Domain\ValueObjects\Decimal;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * ACC1: the journal list (filters, branch scope) and one journal with its lines.
 */
class JournalQueries
{
    /**
     * @param  array{date_from?: ?string, date_to?: ?string, source_type?: ?string, account_id?: ?string, search?: ?string, kind?: ?string}  $filters
     * @param  list<string>|null  $branchIds
     */
    public function paginate(string $organizationId, ?array $branchIds, array $filters, int $perPage): LengthAwarePaginator
    {
        $search = trim((string) ($filters['search'] ?? ''));

        return Journal::query()
            ->where('journals.organization_id', $organizationId)
            ->when($branchIds !== null, fn (Builder $q) => $q->whereIn('journals.branch_id', $branchIds))
            ->when($filters['date_from'] ?? null, fn (Builder $q, string $d) => $q->where('journals.date', '>=', $d))
            ->when($filters['date_to'] ?? null, fn (Builder $q, string $d) => $q->where('journals.date', '<=', $d))
            ->when($filters['source_type'] ?? null, fn (Builder $q, string $t) => $q->where('journals.source_type', $t))
            ->when($filters['kind'] ?? null, fn (Builder $q, string $k) => $q->where('journals.kind', $k))
            ->when($filters['account_id'] ?? null, fn (Builder $q, string $a) => $q->whereExists(fn ($s) => $s->from('journal_lines as al')
                ->whereColumn('al.journal_id', 'journals.id')->where('al.account_id', $a)))
            ->when($search !== '', function (Builder $q) use ($search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $q->where(fn (Builder $w) => $w->where('journals.number', 'ilike', $like)
                    ->orWhere('journals.memo', 'ilike', $like)->orWhere('journals.source_number', 'ilike', $like));
            })
            ->select('journals.*')
            ->selectSub(fn ($s) => $s->from('journal_lines as tl')->whereColumn('tl.journal_id', 'journals.id')->selectRaw('SUM(tl.debit)'), 'total')
            ->selectSub(fn ($s) => $s->from('journals as rv')->whereColumn('rv.reverses_journal_id', 'journals.id')->select('rv.number')->limit(1), 'reversed_by_number')
            ->orderByDesc('journals.date')->orderByDesc('journals.number')
            ->paginate($perPage);
    }

    /**
     * @return array<string, mixed>
     */
    public function summary(Journal $journal): array
    {
        return [
            'id' => $journal->id,
            'number' => $journal->number,
            'date' => $journal->date->toDateString(),
            'document_date' => $journal->document_date?->toDateString(),
            'memo' => $journal->memo,
            'kind' => $journal->kind,
            'branch_id' => $journal->branch_id,
            'source' => $journal->source_type === null ? null : [
                'type' => $journal->source_type, 'id' => $journal->source_id, 'number' => $journal->source_number,
            ],
            'reverses_journal_id' => $journal->reverses_journal_id,
            'reversed_by_number' => $journal->getAttributes()['reversed_by_number'] ?? null,
            'total' => Decimal::round((string) ($journal->getAttributes()['total'] ?? '0'), 2),
            'created_at' => $journal->created_at->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function detail(Journal $journal): array
    {
        $lines = DB::table('journal_lines as l')->join('accounts as a', 'a.id', '=', 'l.account_id')
            ->where('l.journal_id', $journal->id)->orderBy('l.position')
            ->get(['l.id', 'l.account_id', 'a.code as account_code', 'a.name as account_name', 'a.type as account_type',
                'l.debit', 'l.credit', 'l.description', 'l.branch_id', 'l.party_type', 'l.party_id']);

        $parties = [];
        foreach (['customer' => 'customers', 'supplier' => 'suppliers'] as $type => $table) {
            $ids = $lines->where('party_type', $type)->pluck('party_id')->filter()->unique()->values()->all();
            if ($ids !== []) {
                $parties[$type] = DB::table($table)->where('organization_id', $journal->organization_id)->whereIn('id', $ids)->pluck('name', 'id')->all();
            }
        }

        $reverses = $journal->reverses_journal_id === null ? null
            : DB::table('journals')->where('id', $journal->reverses_journal_id)->first(['id', 'number']);
        $reversedBy = DB::table('journals')->where('reverses_journal_id', $journal->id)->first(['id', 'number']);
        $createdBy = $journal->created_by === null ? null : DB::table('users')->where('id', $journal->created_by)->value('name');

        return [
            ...$this->summary($journal),
            'total' => array_reduce($lines->all(), fn (string $sum, $l) => Decimal::add($sum, (string) $l->debit, 2), '0.00'),
            'reverses' => $reverses === null ? null : ['id' => $reverses->id, 'number' => $reverses->number],
            'reversed_by' => $reversedBy === null ? null : ['id' => $reversedBy->id, 'number' => $reversedBy->number],
            'reversed_by_number' => $reversedBy?->number,
            'can_reverse' => $journal->kind === 'manual' && $reversedBy === null,
            'created_by' => $createdBy,
            'lines' => $lines->map(fn ($l) => [
                'id' => $l->id,
                'account' => ['id' => $l->account_id, 'code' => $l->account_code, 'name' => $l->account_name, 'type' => $l->account_type],
                'debit' => Decimal::round((string) $l->debit, 2),
                'credit' => Decimal::round((string) $l->credit, 2),
                'description' => $l->description,
                'branch_id' => $l->branch_id,
                'party' => $l->party_type === null ? null : [
                    'type' => $l->party_type, 'id' => $l->party_id, 'name' => $parties[$l->party_type][$l->party_id] ?? null,
                ],
            ])->all(),
        ];
    }
}
