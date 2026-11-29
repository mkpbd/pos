import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, DownloadIcon, Loader2Icon, PlusIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  BOOK_EXPORTS,
  bookErrors,
  draftInput,
  draftTotals,
  emptyDraftLine,
  exportBooks,
  JOURNAL_KINDS,
  SOURCE_TYPES,
  sourceLabel,
  sourceLink,
  useAccountsQuery,
  useCreateJournalMutation,
  useJournalQuery,
  useJournalsQuery,
  useReverseJournalMutation,
  type AccountRow,
  type BookExportFormat,
  type DraftLine,
  type JournalSource,
} from '@/features/accounting/api'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { exportErrorMessage } from '@/features/exports/errors'
import { isRetryable } from '@/features/returns/api'
import { ApiError } from '@/lib/api/client'
import { formatMoney, isZeroDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useSessionStore } from '@/stores/session-store'

const ALL = 'all'
const NONE = 'none'
const todayIso = () => new Date().toLocaleDateString('en-CA')
const monthStartIso = () => `${todayIso().slice(0, 8)}01`

/** Active accounts as "code name" options. */
export function AccountOptions({ accounts }: { accounts: AccountRow[] }) {
  return accounts.filter((a) => a.is_active).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)
}

/** The source document, linked to its page when the user may open it ("Manual" for hand-entered journals). */
export function SourceCell({ source }: { source: JournalSource }) {
  const can = useCan()
  const link = sourceLink(source?.type, source?.id)
  const text = source?.number ? `${sourceLabel(source.type)} ${source.number}` : sourceLabel(source?.type)
  return link && can(link.permission) ? <Link to={link.to} className="underline underline-offset-4">{text}</Link> : <>{text}</>
}

/** "Export books": the journals of the range as Tally XML, QuickBooks CSV or a flat CSV (GET /accounting/export). */
export function ExportBooksMenu({ query }: { query: { date_from: string; date_to: string; branch_id?: string } }) {
  const [busy, setBusy] = useState(false)
  const run = async (format: BookExportFormat) => {
    setBusy(true)
    try {
      const file = await exportBooks(format, query)
      toast.success(`Downloaded ${file.filename}`)
    } catch (error) {
      // The server's EXPORT_TOO_LARGE text names the line count and limit of the books export.
      toast.error(error instanceof ApiError && error.code === 'EXPORT_TOO_LARGE' ? error.message : exportErrorMessage(error, 'csv'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={busy} aria-busy={busy}>
          {busy ? <Loader2Icon data-icon="inline-start" className="animate-spin" aria-hidden /> : <DownloadIcon data-icon="inline-start" aria-hidden />}
          Export books
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Journals {query.date_from} – {query.date_to}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {BOOK_EXPORTS.map((f) => <DropdownMenuItem key={f.format} onSelect={() => void run(f.format)}>{f.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** /accounting/journals — every journal, newest first. */
export function JournalsPage() {
  const me = useAuth()
  const can = useCan()
  const currency = me.organization?.base_currency
  const [page, setPage] = useState(1)
  const [from, setFrom] = useState(monthStartIso)
  const [to, setTo] = useState(todayIso)
  const [source, setSource] = useState(ALL)
  const [accountId, setAccountId] = useState(ALL)
  const [search, setSearch] = useState('')
  const [branchId, setBranchId] = useState(ALL)
  const term = useDebouncedValue(search.trim())
  const accounts = useAccountsQuery()
  const branch = branchId === ALL ? undefined : branchId
  const { data, error, isPending, refetch } = useJournalsQuery({
    page,
    date_from: from,
    date_to: to,
    source_type: source === ALL ? undefined : source,
    account_id: accountId === ALL ? undefined : accountId,
    search: term || undefined,
    ...(branch ? { branch_id: branch } : {}),
  })
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1) }
  const branchName = (id: string) => me.branches.find((b) => b.id === id)?.name ?? 'Other branch'

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader
        description="Double-entry journals: posted automatically from sales, purchases, payments, expenses and stock, or entered by hand."
        actions={(
          <>
            <ExportBooksMenu query={{ date_from: from, date_to: to, branch_id: branch }} />
            {can('accounting.manage') && <Button asChild><Link to="/accounting/journals/new"><PlusIcon data-icon="inline-start" /> New journal</Link></Button>}
          </>
        )}
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="journals-from">From</Label>
          <Input id="journals-from" type="date" className="w-40" value={from} max={to} onChange={(e) => reset(setFrom)(e.target.value || from)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="journals-to">To</Label>
          <Input id="journals-to" type="date" className="w-40" value={to} min={from} onChange={(e) => reset(setTo)(e.target.value || to)} />
        </div>
        <Select value={source} onValueChange={reset(setSource)}>
          <SelectTrigger className="w-48" aria-label="Filter by source document"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All sources</SelectItem>
            {Object.entries(SOURCE_TYPES).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={accountId} onValueChange={reset(setAccountId)}>
          <SelectTrigger className="w-56" aria-label="Filter by account"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All accounts</SelectItem>
            {(accounts.data ?? []).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={branchId} onValueChange={reset(setBranchId)}>
          <SelectTrigger className="w-48" aria-label="Filter by branch"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All branches</SelectItem>
            {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Input aria-label="Search journals" placeholder="Number, memo or document" className="max-w-xs" value={search} onChange={(e) => reset(setSearch)(e.target.value)} />
      </div>

      {isPending ? (
        <LoadingState rows={6} label="Loading journals" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No journals in this period" />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label="Journals">
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Memo</TableHead>
                  <TableHead className="hidden md:table-cell">Source</TableHead>
                  <TableHead className="hidden sm:table-cell">Kind</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell className="font-mono text-sm"><Link to={`/accounting/journals/${j.id}`} className="underline underline-offset-4">{j.number}</Link></TableCell>
                    <TableCell className="text-sm whitespace-nowrap">{j.date}{j.document_date && j.document_date !== j.date && <div className="text-xs text-muted-foreground">Document date {j.document_date}</div>}</TableCell>
                    <TableCell className="text-sm">{j.memo || '—'}{j.branch_id && <div className="text-xs text-muted-foreground">{branchName(j.branch_id)}</div>}</TableCell>
                    <TableCell className="hidden text-sm md:table-cell"><SourceCell source={j.source} /></TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Badge variant="outline">{JOURNAL_KINDS[j.kind] ?? j.kind}</Badge>
                      {j.reversed_by_number && <div className="text-xs text-muted-foreground">Reversed by {j.reversed_by_number}</div>}
                    </TableCell>
                    <TableCell className="text-right font-mono">{formatMoney(j.total, currency)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  )
}

/** /accounting/journals/:journalId — the lines, the source document, and Reverse for manual journals. */
export function JournalPage() {
  const { journalId = '' } = useParams()
  const me = useAuth()
  const can = useCan()
  const currency = me.organization?.base_currency
  const navigate = useNavigate()
  const journal = useJournalQuery(journalId)
  const reverse = useReverseJournalMutation()
  const [reversing, setReversing] = useState(false)
  const [reverseDate, setReverseDate] = useState(todayIso)
  const reverseKey = useRef<{ fingerprint: string; key: string } | null>(null)

  if (journal.isPending) return <LoadingState rows={6} label="Loading journal" />
  if (journal.error) return <ErrorState error={journal.error} onRetry={() => journal.refetch()} />
  const j = journal.data
  const lines = j.lines
  const canReverse = can('accounting.manage') && j.can_reverse
  const branch = j.branch_id ? (me.branches.find((b) => b.id === j.branch_id)?.name ?? 'Other branch') : 'No branch (organization)'

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader
        description={`${JOURNAL_KINDS[j.kind] ?? j.kind} journal`}
        actions={canReverse && <Button variant="outline" onClick={() => { setReverseDate(todayIso()); setReversing(true) }}><Undo2Icon data-icon="inline-start" /> Reverse</Button>}
      />
      <Link to="/accounting/journals" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <ArrowLeftIcon className="size-4" aria-hidden /> All journals
      </Link>
      <Card size="sm">
        <CardContent>
          <h2 className="font-mono text-lg font-bold">{j.number}</h2>
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-muted-foreground">Date</dt><dd>{j.date}</dd>
            {j.document_date && j.document_date !== j.date && <><dt className="text-muted-foreground">Document date</dt><dd data-testid="journal-document-date">{j.document_date} <span className="text-muted-foreground">— the books were locked, so it posted on the first open day</span></dd></>}
            <dt className="text-muted-foreground">Memo</dt><dd>{j.memo || '—'}</dd>
            <dt className="text-muted-foreground">Branch</dt><dd>{branch}</dd>
            <dt className="text-muted-foreground">Source</dt><dd data-testid="journal-source"><SourceCell source={j.source} /></dd>
            {j.reverses && <><dt className="text-muted-foreground">Reverses</dt><dd><Link to={`/accounting/journals/${j.reverses.id}`} className="font-mono underline underline-offset-4">{j.reverses.number}</Link></dd></>}
            {j.reversed_by && <><dt className="text-muted-foreground">Reversed by</dt><dd><Link to={`/accounting/journals/${j.reversed_by.id}`} className="font-mono underline underline-offset-4">{j.reversed_by.number}</Link></dd></>}
            <dt className="text-muted-foreground">Recorded by</dt><dd>{j.created_by ?? 'Automatic posting'}</dd>
          </dl>
        </CardContent>
      </Card>
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label="Journal lines">
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead className="hidden md:table-cell">Description</TableHead>
              <TableHead className="text-right">Debit</TableHead>
              <TableHead className="text-right">Credit</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="text-sm"><span className="font-mono">{l.account.code}</span> {l.account.name}{l.party?.name && <div className="text-xs text-muted-foreground">{l.party.name}</div>}</TableCell>
                <TableCell className="hidden text-sm md:table-cell">{l.description ?? '—'}</TableCell>
                <TableCell className="text-right font-mono">{isZeroDecimal(l.debit) ? '' : formatMoney(l.debit)}</TableCell>
                <TableCell className="text-right font-mono">{isZeroDecimal(l.credit) ? '' : formatMoney(l.credit)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          {lines.length > 0 && (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={1} className="font-semibold">Total{currency ? ` (${currency})` : ''}</TableCell>
                <TableCell className="hidden md:table-cell" />
                <TableCell className="text-right font-mono font-semibold">{formatMoney(j.total)}</TableCell>
                <TableCell className="text-right font-mono font-semibold">{formatMoney(j.total)}</TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>

      <Dialog open={reversing} onOpenChange={(o) => { if (!reverse.isPending) setReversing(o) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reverse {j.number}?</DialogTitle>
            <DialogDescription>A new journal with every debit and credit swapped is posted on the date below. The original stays as it is.</DialogDescription>
          </DialogHeader>
          <form
            id="reverse-journal-form"
            className="flex flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              const fingerprint = `${j.id}:${reverseDate}`
              if (reverseKey.current?.fingerprint !== fingerprint) reverseKey.current = { fingerprint, key: crypto.randomUUID() }
              reverse.mutate({ id: j.id, date: reverseDate, idempotencyKey: reverseKey.current.key }, {
                onSuccess: (r) => { reverseKey.current = null; toast.success(`${r.number} reverses ${j.number}.`); setReversing(false); void navigate(`/accounting/journals/${r.id}`) },
                onError: (err) => { if (!isRetryable(err)) reverseKey.current = null; toast.error(err instanceof ApiError ? (bookErrors(err).form ?? err.message) : 'Could not reverse the journal.') },
              })
            }}
          >
            <Label htmlFor="reverse-date">Reversal date</Label>
            <Input id="reverse-date" type="date" value={reverseDate} onChange={(e) => setReverseDate(e.target.value || reverseDate)} />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReversing(false)} disabled={reverse.isPending}>Keep</Button>
            <Button type="submit" form="reverse-journal-form" disabled={reverse.isPending}>Reverse</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Debit / credit totals of a draft and what is still off. */
export function BalanceSummary({ totals, currency }: { totals: ReturnType<typeof draftTotals>; currency?: string }) {
  return (
    <div role="status" aria-label="Journal balance" className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md border bg-muted/40 p-3 text-sm">
      <span>Debits <span className="font-mono font-semibold" data-testid="total-debit">{formatMoney(totals.debit, currency)}</span></span>
      <span>Credits <span className="font-mono font-semibold" data-testid="total-credit">{formatMoney(totals.credit, currency)}</span></span>
      {totals.balanced ? (
        <Badge variant={isZeroDecimal(totals.debit) ? 'outline' : 'success'}>Balanced</Badge>
      ) : (
        <Badge variant="destructive">Out of balance by {formatMoney(totals.difference.replace(/^-/, ''))}</Badge>
      )}
    </div>
  )
}

/** /accounting/journals/new — a manual journal; Save stays off until it balances. */
export function NewJournalPage() {
  const me = useAuth()
  const navigate = useNavigate()
  const currency = me.organization?.base_currency
  const activeBranch = useSessionStore((s) => s.activeBranchId)
  const accounts = useAccountsQuery()
  const create = useCreateJournalMutation()
  const [date, setDate] = useState(todayIso)
  const [memo, setMemo] = useState('')
  const [branchId, setBranchId] = useState(activeBranch ?? NONE)
  const [lines, setLines] = useState<DraftLine[]>(() => [emptyDraftLine(), emptyDraftLine()])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)
  const totals = draftTotals(lines)
  const setLine = (i: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!totals.ready || !memo.trim()) return
    const input = { date, memo: memo.trim(), branch_id: branchId === NONE ? null : branchId, lines: draftInput(lines) }
    const fingerprint = JSON.stringify(input)
    if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() }
    create.mutate({ input, idempotencyKey: pending.current.key }, {
      onSuccess: (j) => { pending.current = null; toast.success(`${j.number} posted.`); void navigate(`/accounting/journals/${j.id}`) },
      onError: (err) => { if (!isRetryable(err)) pending.current = null; setErrors(bookErrors(err)) },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description="A manual journal: corrections, accruals, owner's money in or out. It posts only when debits equal credits." />
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField label="Date" error={errors.date}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value || date)} />
          </FormField>
          <FormField label="Branch" error={errors.branch_id}>
            <Select value={branchId} onValueChange={setBranchId}>
              <SelectTrigger className="w-full" aria-label="Branch"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No branch (organization)</SelectItem>
                {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Memo" error={errors.memo}>
            <Input maxLength={255} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="What this journal records" />
          </FormField>
        </div>

        <div className="overflow-x-auto rounded-md border">
          <Table aria-label="Lines">
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-56">Account</TableHead>
                <TableHead className="w-36 text-right">Debit</TableHead>
                <TableHead className="w-36 text-right">Credit</TableHead>
                <TableHead className="min-w-40">Description</TableHead>
                <TableHead><span className="sr-only">Remove</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((l, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <Select value={l.accountId} onValueChange={(v) => setLine(i, { accountId: v })}>
                      <SelectTrigger className="w-full" aria-label={`Account of line ${i + 1}`}><SelectValue placeholder={accounts.isPending ? 'Loading…' : 'Choose an account'} /></SelectTrigger>
                      <SelectContent><AccountOptions accounts={accounts.data ?? []} /></SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell><Input aria-label={`Debit of line ${i + 1}`} inputMode="decimal" className="text-right font-mono" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value, credit: e.target.value.trim() ? '' : l.credit })} /></TableCell>
                  <TableCell><Input aria-label={`Credit of line ${i + 1}`} inputMode="decimal" className="text-right font-mono" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value, debit: e.target.value.trim() ? '' : l.debit })} /></TableCell>
                  <TableCell><Input aria-label={`Note on line ${i + 1}`} maxLength={255} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></TableCell>
                  <TableCell>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove line ${i + 1}`} disabled={lines.length <= 2} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}><Trash2Icon /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <Button type="button" variant="outline" className="self-start" onClick={() => setLines((ls) => [...ls, emptyDraftLine()])}><PlusIcon data-icon="inline-start" /> Add line</Button>

        <BalanceSummary totals={totals} currency={currency} />
        {totals.invalid && <p className="text-sm text-muted-foreground">Each line needs an account and an amount on one side only (up to 2 decimals).</p>}
        {(errors.form || errors.lines) && <p role="alert" className="text-sm text-destructive">{errors.form ?? errors.lines}</p>}

        <div className="flex gap-2">
          <Button type="submit" disabled={!totals.ready || !memo.trim() || create.isPending}>
            {create.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            Post journal
          </Button>
          <Button type="button" variant="outline" asChild><Link to="/accounting/journals">Cancel</Link></Button>
        </div>
      </form>
    </div>
  )
}
