import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { pageFrom, useBackTo, useListState, useUrlFilters } from '@/lib/use-url-filters'
import { ArrowLeftIcon, DownloadIcon, Loader2Icon, PlusIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { InDesignOrder, PageFields, PageForm, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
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
import { accountName } from '@/features/accounting/labels'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { exportErrorMessage } from '@/features/exports/errors'
import { isRetryable } from '@/features/returns/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { isZeroDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useSessionStore } from '@/stores/session-store'

const ALL = 'all'
const NONE = 'none'
const todayIso = () => new Date().toLocaleDateString('en-CA')
const monthStartIso = () => `${todayIso().slice(0, 8)}01`

/** Active accounts as "code name" options. */
export function AccountOptions({ accounts }: { accounts: AccountRow[] }) {
  const i18n = useI18n()
  return accounts.filter((a) => a.is_active).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {accountName(i18n, a)}</SelectItem>)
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
  const t = useT()
  const [busy, setBusy] = useState(false)
  const run = async (format: BookExportFormat) => {
    setBusy(true)
    try {
      const file = await exportBooks(format, query)
      toast.success(t('common.export.downloaded', { file: file.filename }))
    } catch (error) {
      // The server's EXPORT_TOO_LARGE text names the line count and limit of the books export.
      toast.error(error instanceof ApiError && error.code === 'EXPORT_TOO_LARGE' ? errorMessage(error) : exportErrorMessage(error, 'csv'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" disabled={busy} aria-busy={busy}>
          {busy ? <Loader2Icon data-icon="inline-start" className="animate-spin" aria-hidden /> : <DownloadIcon data-icon="inline-start" aria-hidden />}
          {t('accounting.export.books')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t('accounting.export.range', { from: query.date_from, to: query.date_to })}</DropdownMenuLabel>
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
  const i18n = useI18n()
  const { t, money: formatMoney } = i18n
  const currency = me.organization?.base_currency
  // AC-02: the filters live in the URL, so Back from a journal shows the same list.
  const [filters, setFilters] = useUrlFilters({ from: monthStartIso(), to: todayIso(), source: ALL, account: ALL, branch: ALL, q: '', page: '1' })
  const { from, to, source, account: accountId, branch: branchId, q: search } = filters
  const page = pageFrom(filters.page)
  const listState = useListState()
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
  const filter = (key: 'from' | 'to' | 'source' | 'account' | 'branch' | 'q') => (value: string) => setFilters({ [key]: value, page: '1' })
  const branchName = (id: string) => me.branches.find((b) => b.id === id)?.name ?? t('accounting.otherBranch')
  // UX-AC-06: a filter that matches nothing says so, and Clear filters keeps the date range.
  const filtered = search.trim() !== '' || source !== ALL || accountId !== ALL || branchId !== ALL
  const clearFilters = () => setFilters({ source: ALL, account: ALL, branch: ALL, q: '', page: '1' })

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader
        description={t('accounting.journals.description')}
        actions={(
          <>
            <PageItem id="export"><ExportBooksMenu query={{ date_from: from, date_to: to, branch_id: branch }} /></PageItem>
            {can('accounting.manage') && <PageItem id="create">{(words) => <Button asChild><Link to="/accounting/journals/new"><PlusIcon data-icon="inline-start" /> {words(t('accounting.journals.new'))}</Link></Button>}</PageItem>}
          </>
        )}
      />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="from">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="journals-from">{words(t('accounting.from'))}</Label>
                <Input id="journals-from" type="date" className="w-40" value={from} max={to} onChange={(e) => filter('from')(e.target.value || from)} />
              </div>
            )}
          </PageItem>
          <PageItem id="to">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="journals-to">{words(t('accounting.to'))}</Label>
                <Input id="journals-to" type="date" className="w-40" value={to} min={from} onChange={(e) => filter('to')(e.target.value || to)} />
              </div>
            )}
          </PageItem>
          <PageItem id="source">
            <Select value={source} onValueChange={filter('source')}>
              <SelectTrigger className="w-48" aria-label={t('accounting.journals.filterSource')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('accounting.journals.allSources')}</SelectItem>
                {Object.entries(SOURCE_TYPES).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="account">
            <Select value={accountId} onValueChange={filter('account')}>
              <SelectTrigger className="w-56" aria-label={t('accounting.journals.filterAccount')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('accounting.journals.allAccounts')}</SelectItem>
                {(accounts.data ?? []).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {accountName(i18n, a)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="branch">
            <Select value={branchId} onValueChange={filter('branch')}>
              <SelectTrigger className="w-48" aria-label={t('accounting.journals.filterBranch')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('accounting.allBranches')}</SelectItem>
                {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="search">
            {(words) => <Input aria-label={words(t('accounting.journals.search'))} placeholder={words(t('accounting.journals.searchPlaceholder'))} className="max-w-xs" value={search} onChange={(e) => filter('q')(e.target.value)} />}
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={6} label={t('accounting.journals.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filtered
            ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={clearFilters}>{t('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={t('accounting.journals.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('accounting.journals.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('accounting.col.number')}</TableHead>
                    <TableHead column="date">{t('accounting.col.date')}</TableHead>
                    <TableHead column="memo">{t('accounting.memo')}</TableHead>
                    <TableHead column="source" className="hidden md:table-cell">{t('accounting.col.source')}</TableHead>
                    <TableHead column="kind" className="hidden sm:table-cell">{t('accounting.col.kind')}</TableHead>
                    <TableHead column="amount" className="text-right">{t('accounting.col.amount')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((j) => (
                    <TableRow key={j.id}>
                      <TableCell column="number" className="font-mono text-sm"><Link to={`/accounting/journals/${j.id}`} state={listState} className="underline underline-offset-4">{j.number}</Link></TableCell>
                      <TableCell column="date" className="text-sm whitespace-nowrap">{j.date}{j.document_date && j.document_date !== j.date && <div className="text-xs text-muted-foreground">{t('accounting.journals.documentDate', { date: j.document_date })}</div>}</TableCell>
                      <TableCell column="memo" className="text-sm">{j.memo || '—'}{j.branch_id && <div className="text-xs text-muted-foreground">{branchName(j.branch_id)}</div>}</TableCell>
                      <TableCell column="source" className="hidden text-sm md:table-cell"><SourceCell source={j.source} /></TableCell>
                      <TableCell column="kind" className="hidden sm:table-cell">
                        <Badge variant="outline">{JOURNAL_KINDS[j.kind] ?? j.kind}</Badge>
                        {j.reversed_by_number && <div className="text-xs text-muted-foreground">{t('accounting.journals.reversedBy', { number: j.reversed_by_number })}</div>}
                      </TableCell>
                      <TableCell column="amount" className="text-right font-mono">{formatMoney(j.total, currency)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={(p) => setFilters({ page: String(p) })} /></PagePart>
          </>
        )}
      </PagePart>
    </div>
  )
}

/** /accounting/journals/:journalId — the lines, the source document, and Reverse for manual journals. */
export function JournalPage() {
  const { journalId = '' } = useParams()
  const me = useAuth()
  const can = useCan()
  const i18n = useI18n()
  const { t, money: formatMoney } = i18n
  const currency = me.organization?.base_currency
  const navigate = useNavigate()
  const journal = useJournalQuery(journalId)
  const reverse = useReverseJournalMutation()
  const backTo = useBackTo('/accounting/journals')
  const [reversing, setReversing] = useState(false)
  const [reverseDate, setReverseDate] = useState(todayIso)
  const reverseKey = useRef<{ fingerprint: string; key: string } | null>(null)

  if (journal.isPending) return <PagePart id="lines"><LoadingState rows={6} label={t('accounting.journal.loading')} /></PagePart>
  if (journal.error) return <PagePart id="lines"><ErrorState error={journal.error} onRetry={() => journal.refetch()} /></PagePart>
  const j = journal.data
  const lines = j.lines
  const original = j.reverses
  const reversal = j.reversed_by
  const canReverse = can('accounting.manage') && j.can_reverse
  const branch = j.branch_id ? (me.branches.find((b) => b.id === j.branch_id)?.name ?? t('accounting.otherBranch')) : t('accounting.noBranch')

  return (
    <PageLayout className="flex flex-col gap-6">
      <AccountingHeader
        description={t('accounting.journal.kindJournal', { kind: JOURNAL_KINDS[j.kind] ?? j.kind })}
        actions={canReverse && <PageItem id="reverse">{(words) => <Button variant="outline" onClick={() => { setReverseDate(todayIso()); reverse.reset(); setReversing(true) }}><Undo2Icon data-icon="inline-start" /> {words(t('accounting.journal.reverse'))}</Button>}</PageItem>}
      />
      <PagePart id="back">
        <PageItem id="link">
          {(words) => (
            <Link to={backTo} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              <ArrowLeftIcon className="size-4" aria-hidden /> {words(t('accounting.journals.all'))}
            </Link>
          )}
        </PageItem>
      </PagePart>
      <PagePart id="details">
        <Card size="sm">
          <CardContent>
            <PageItem id="number"><h2 className="font-mono text-lg font-bold">{j.number}</h2></PageItem>
            <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
              <InDesignOrder>
                <PageItem id="date">{(words) => <><dt className="text-muted-foreground">{words(t('accounting.col.date'))}</dt><dd>{j.date}</dd></>}</PageItem>
                {j.document_date && j.document_date !== j.date && <PageItem id="document_date">{(words) => <><dt className="text-muted-foreground">{words(t('accounting.journal.documentDate'))}</dt><dd data-testid="journal-document-date">{j.document_date} <span className="text-muted-foreground">{t('accounting.journal.lockedNote')}</span></dd></>}</PageItem>}
                <PageItem id="memo">{(words) => <><dt className="text-muted-foreground">{words(t('accounting.memo'))}</dt><dd>{j.memo || '—'}</dd></>}</PageItem>
                <PageItem id="branch">{(words) => <><dt className="text-muted-foreground">{words(t('accounting.branch'))}</dt><dd>{branch}</dd></>}</PageItem>
                <PageItem id="source">{(words) => <><dt className="text-muted-foreground">{words(t('accounting.col.source'))}</dt><dd data-testid="journal-source"><SourceCell source={j.source} /></dd></>}</PageItem>
                {original && <PageItem id="reverses">{(words) => <><dt className="text-muted-foreground">{words(t('accounting.journal.reverses'))}</dt><dd><Link to={`/accounting/journals/${original.id}`} className="font-mono underline underline-offset-4">{original.number}</Link></dd></>}</PageItem>}
                {reversal && <PageItem id="reversed_by">{(words) => <><dt className="text-muted-foreground">{words(t('accounting.journal.reversedBy'))}</dt><dd><Link to={`/accounting/journals/${reversal.id}`} className="font-mono underline underline-offset-4">{reversal.number}</Link></dd></>}</PageItem>}
                <PageItem id="recorded_by">{(words) => <><dt className="text-muted-foreground">{words(t('accounting.journal.recordedBy'))}</dt><dd>{j.created_by ?? t('accounting.journal.automatic')}</dd></>}</PageItem>
              </InDesignOrder>
            </dl>
          </CardContent>
        </Card>
      </PagePart>
      <PagePart id="lines">
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('accounting.journal.lines')}>
            <TableHeader>
              <TableRow>
                <TableHead column="account">{t('accounting.col.account')}</TableHead>
                <TableHead column="description" className="hidden md:table-cell">{t('accounting.col.description')}</TableHead>
                <TableHead column="debit" className="text-right">{t('accounting.col.debit')}</TableHead>
                <TableHead column="credit" className="text-right">{t('accounting.col.credit')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell column="account" className="text-sm"><span className="font-mono">{l.account.code}</span> {accountName(i18n, l.account)}{l.party?.name && <div className="text-xs text-muted-foreground">{l.party.name}</div>}</TableCell>
                  <TableCell column="description" className="hidden text-sm md:table-cell">{l.description ?? '—'}</TableCell>
                  <TableCell column="debit" className="text-right font-mono">{isZeroDecimal(l.debit) ? '' : formatMoney(l.debit)}</TableCell>
                  <TableCell column="credit" className="text-right font-mono">{isZeroDecimal(l.credit) ? '' : formatMoney(l.credit)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            {lines.length > 0 && (
              <TableFooter>
                <TableRow>
                  <TableCell column="account" colSpan={1} className="font-semibold">{currency ? t('accounting.journal.totalIn', { currency }) : t('accounting.journal.total')}</TableCell>
                  <TableCell column="description" className="hidden md:table-cell" />
                  <TableCell column="debit" className="text-right font-mono font-semibold">{formatMoney(j.total)}</TableCell>
                  <TableCell column="credit" className="text-right font-mono font-semibold">{formatMoney(j.total)}</TableCell>
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </div>
      </PagePart>

      <Dialog window="window.accounting.reverse-journal" open={reversing} onOpenChange={(o) => { if (!reverse.isPending) setReversing(o) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('accounting.journal.reverseTitle', { number: j.number })}</DialogTitle>
            <DialogDescription>{t('accounting.journal.reverseHint')}</DialogDescription>
          </DialogHeader>
          <PagePart id="form">
          <form
            id="reverse-journal-form"
            onSubmit={(e) => {
              e.preventDefault()
              const fingerprint = `${j.id}:${reverseDate}`
              if (reverseKey.current?.fingerprint !== fingerprint) reverseKey.current = { fingerprint, key: crypto.randomUUID() }
              reverse.mutate({ id: j.id, date: reverseDate, idempotencyKey: reverseKey.current.key }, {
                onSuccess: (r) => { reverseKey.current = null; toast.success(t('accounting.journal.reversed', { number: r.number, original: j.number })); setReversing(false); void navigate(`/accounting/journals/${r.id}`) },
                onError: (err) => { if (!isRetryable(err)) reverseKey.current = null; toast.error(err instanceof ApiError ? (bookErrors(err).form ?? errorMessage(err)) : t('accounting.journal.reverseFailed')) },
              })
            }}
          >
            <FormField name="date" label={t('accounting.journal.reverseDate')} error={bookErrors(reverse.error).date}>
              <Input type="date" value={reverseDate} onChange={(e) => setReverseDate(e.target.value || reverseDate)} />
            </FormField>
          </form>
          </PagePart>
          <DialogFooter>
            <PageItem id="cancel">{(words) => <Button variant="outline" onClick={() => setReversing(false)} disabled={reverse.isPending}>{words(t('accounting.journal.keep'))}</Button>}</PageItem>
            <PageItem id="submit">{(words) => <Button type="submit" form="reverse-journal-form" disabled={reverse.isPending}>{words(t('accounting.journal.reverse'))}</Button>}</PageItem>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageLayout>
  )
}

/** Debit / credit totals of a draft and what is still off. */
export function BalanceSummary({ totals, currency }: { totals: ReturnType<typeof draftTotals>; currency?: string }) {
  const { t, money: formatMoney } = useI18n()
  return (
    <PageItems role="status" aria-label={t('accounting.balance.label')} className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md border bg-muted/40 p-3 text-sm">
      <PageItem id="debits">{(words) => <span>{words(t('accounting.balance.debits'))} <span className="font-mono font-semibold" data-testid="total-debit">{formatMoney(totals.debit, currency)}</span></span>}</PageItem>
      <PageItem id="credits">{(words) => <span>{words(t('accounting.balance.credits'))} <span className="font-mono font-semibold" data-testid="total-credit">{formatMoney(totals.credit, currency)}</span></span>}</PageItem>
      <PageItem id="state">
        {totals.balanced ? (
          <Badge variant={isZeroDecimal(totals.debit) ? 'outline' : 'success'}>{t('accounting.balance.balanced')}</Badge>
        ) : (
          <Badge variant="destructive">{t('accounting.balance.off', { amount: formatMoney(totals.difference.replace(/^-/, '')) })}</Badge>
        )}
      </PageItem>
    </PageItems>
  )
}

/** /accounting/journals/new — a manual journal; Save stays off until it balances. */
export function NewJournalPage() {
  const me = useAuth()
  const navigate = useNavigate()
  const t = useT()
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
  // UX-AC-01: a typed journal is not left without a question; off once it is posted.
  const leavingRef = useRef(false)
  const dirty = memo.trim() !== '' || lines.some((l) => l.accountId !== '' || l.debit.trim() !== '' || l.credit.trim() !== '' || l.description.trim() !== '')
  const setLine = (i: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!totals.ready || !memo.trim()) return
    const input = { date, memo: memo.trim(), branch_id: branchId === NONE ? null : branchId, lines: draftInput(lines) }
    const fingerprint = JSON.stringify(input)
    if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() }
    create.mutate({ input, idempotencyKey: pending.current.key }, {
      onSuccess: (j) => { pending.current = null; leavingRef.current = true; toast.success(t('accounting.journal.posted', { number: j.number })); void navigate(`/accounting/journals/${j.id}`) },
      onError: (err) => { if (!isRetryable(err)) pending.current = null; setErrors(bookErrors(err)) },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description={t('accounting.journal.newDescription')} />
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <PageForm errors={errors} noValidate onSubmit={submit} className="flex flex-col gap-4">
        <PagePart id="required_note">
          <PageItem id="text">{(words) => <p className="-mb-2 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
        </PagePart>
        <PagePart id="details">
        <PageFields className="grid gap-4 sm:grid-cols-3">
          <FormField name="date" label={t('accounting.col.date')} error={errors.date}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value || date)} />
          </FormField>
          <FormField name="branch_id" label={t('accounting.branch')} error={errors.branch_id}>
            {(label) => (
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t('accounting.noBranch')}</SelectItem>
                  {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField name="memo" label={t('accounting.memo')} error={errors.memo} required>
            <Input maxLength={255} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder={t('accounting.journal.memoPlaceholder')} />
          </FormField>
        </PageFields>
        </PagePart>

        <PagePart id="lines">
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label={t('accounting.journal.linesShort')}>
            <TableHeader>
              <TableRow>
                <TableHead column="account" className="min-w-56">{t('accounting.col.account')}</TableHead>
                <TableHead column="debit" className="w-36 text-right">{t('accounting.col.debit')}</TableHead>
                <TableHead column="credit" className="w-36 text-right">{t('accounting.col.credit')}</TableHead>
                <TableHead column="description" className="min-w-40">{t('accounting.col.description')}</TableHead>
                <TableHead column="remove"><span className="sr-only">{t('accounting.journal.remove')}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((l, i) => (
                <TableRow key={i}>
                  <TableCell column="account">
                    <Select value={l.accountId} onValueChange={(v) => setLine(i, { accountId: v })}>
                      <SelectTrigger className="w-full" aria-label={t('accounting.journal.lineAccount', { n: i + 1 })}><SelectValue placeholder={accounts.isPending ? t('common.loadingEllipsis') : t('accounting.chooseAccount')} /></SelectTrigger>
                      <SelectContent><AccountOptions accounts={accounts.data ?? []} /></SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell column="debit"><Input aria-label={t('accounting.journal.lineDebit', { n: i + 1 })} inputMode="decimal" className="text-right font-mono" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value, credit: e.target.value.trim() ? '' : l.credit })} /></TableCell>
                  <TableCell column="credit"><Input aria-label={t('accounting.journal.lineCredit', { n: i + 1 })} inputMode="decimal" className="text-right font-mono" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value, debit: e.target.value.trim() ? '' : l.debit })} /></TableCell>
                  <TableCell column="description"><Input aria-label={t('accounting.journal.lineNote', { n: i + 1 })} maxLength={255} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /></TableCell>
                  <TableCell column="remove">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('accounting.journal.lineRemove', { n: i + 1 })} disabled={lines.length <= 2} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}><Trash2Icon /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <PageItem id="add_line">{(words) => <Button type="button" variant="outline" className="self-start" onClick={() => setLines((ls) => [...ls, emptyDraftLine()])}><PlusIcon data-icon="inline-start" /> {words(t('accounting.journal.addLine'))}</Button>}</PageItem>
        </PagePart>

        <PagePart id="balance">
          <BalanceSummary totals={totals} currency={currency} />
          {totals.invalid && <PageItem id="rule">{(words) => <p className="text-sm text-muted-foreground">{words(t('accounting.journal.lineRule'))}</p>}</PageItem>}
          {(errors.form || errors.lines) && <p role="alert" className="text-sm text-destructive">{errors.form ?? errors.lines}</p>}
        </PagePart>

        <PagePart id="actions">
          <PageItems className="flex flex-wrap items-center gap-2">
            <PageItem id="post">
              {(words) => (
                <Button type="submit" disabled={!totals.ready || !memo.trim() || create.isPending}>
                  {create.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('accounting.journal.post'))}
                </Button>
              )}
            </PageItem>
            <PageItem id="cancel">{(words) => <Button type="button" variant="outline" asChild><Link to="/accounting/journals">{words(t('common.cancel'))}</Link></Button>}</PageItem>
            {/* UX-AC-03: the one requirement the balance line does not explain. */}
            {totals.ready && !memo.trim() && <PageItem id="memo_needed">{(words) => <p className="text-sm text-muted-foreground" data-testid="journal-memo-needed">{words(t('accounting.journal.memoNeeded'))}</p>}</PageItem>}
          </PageItems>
        </PagePart>
      </PageForm>
    </div>
  )
}
