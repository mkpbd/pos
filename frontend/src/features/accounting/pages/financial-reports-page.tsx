import { Fragment } from 'react'
import { Link } from 'react-router'
import { useUrlFilters } from '@/lib/use-url-filters'
import { AlertTriangleIcon, CheckCircle2Icon, PrinterIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { InDesignOrder, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  sourceLabel,
  STATEMENT_COMPARES,
  statementQuery,
  TRIAL_COLUMNS,
  useAccountsQuery,
  useStatementQuery,
  type Statement,
  type StatementCheck,
  type StatementCompare,
  type StatementKind,
  type StatementLevel,
  type StatementParams,
  type StatementPeriod,
  type StatementRow,
  type TrialBalanceRow,
} from '@/features/accounting/api'
import { accountName } from '@/features/accounting/labels'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { useAuth } from '@/features/auth/use-auth'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n, type I18n } from '@/i18n/use-i18n'
import { isZeroDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

const ALL = 'all'
const todayIso = () => new Date().toLocaleDateString('en-CA')

const STATEMENTS: StatementKind[] = ['financial_position', 'profit_and_loss', 'cash_flow', 'trial_balance', 'general_ledger', 'day_book']
const LEVELS: StatementLevel[] = ['summary', 'standard', 'detailed']
const COMPARES: StatementCompare[] = ['none', 'previous_year', 'previous_period', 'custom']
/** Statements laid out in heads and accounts (view level and hide zero apply). */
const LEVELLED: StatementKind[] = ['financial_position', 'profit_and_loss', 'cash_flow', 'trial_balance']

// Only the statement sheet goes to paper.
const PRINT_CSS = `
@page { size: A4; margin: 12mm; }
@media print {
  body * { visibility: hidden !important; }
  .statement-sheet, .statement-sheet * { visibility: visible !important; }
  .statement-sheet { position: absolute; inset: 0 auto auto 0; width: 100%; border: 0 !important; box-shadow: none !important; padding: 0 !important; color: #000; background: #fff; }
  .statement-sheet tr { break-inside: avoid; page-break-inside: avoid; }
}
`

type Row = { kind: string; depth: number }

/** Rows shown at a view level — the same rule as the server's exports (StatementExport / TrialBalanceExport::shown). */
function shownRows<R extends Row>(rows: R[], level: StatementLevel, hideZero: boolean, summaryKinds: string[], isZero: (row: R) => boolean): R[] {
  return rows.filter((row) => {
    if (level === 'summary') return summaryKinds.includes(row.kind)
    if (row.kind !== 'account') return true
    if (level === 'standard' && row.depth > 0) return false
    return !(hideZero && isZero(row))
  })
}

const zero = (v: string | null) => v === null || isZeroDecimal(v)

function rowLabel(i18n: I18n, row: { kind: string; label_key: string | null; label: string; account: { code: string; name: string; system_key: string | null } | null }, headLabel: (key: string) => string): string {
  if (row.kind === 'account' && row.account) return `${row.account.code} ${accountName(i18n, row.account)}`
  if (!row.label_key) return row.label
  if (row.kind === 'head_total') return i18n.t('accounting.statement.totalOf', { head: headLabel(row.label_key).toLocaleLowerCase() })
  return headLabel(row.label_key)
}

function periodText(i18n: I18n, period: StatementPeriod): string {
  return period.as_of ? i18n.t('accounting.statement.asOf', { date: period.as_of }) : i18n.t('accounting.statement.range', { from: period.date_from ?? '', to: period.date_to ?? '' })
}

/** Where an account opens its ledger: the statement's period and branch. */
function ledgerLink(accountId: string, data: Statement): string {
  const q = new URLSearchParams({ account: accountId, from: data.period.date_from ?? data.fiscal_year_start, to: data.period.as_of ?? data.period.date_to ?? '' })
  if (data.branch_id) q.set('branch', data.branch_id)
  return `/accounting/ledger?${q.toString()}`
}

function Checks({ checks, data }: { checks: StatementCheck[]; data: Statement }) {
  const i18n = useI18n()
  const { t, money } = i18n
  const failing = checks.filter((c) => !c.ok)
  if (failing.length === 0) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-success-soft-foreground print:hidden">
        <CheckCircle2Icon className="size-4" aria-hidden /> {t('accounting.statement.check.allOk')}
      </p>
    )
  }
  return (
    <div role="alert" className="rounded-md border border-warning/50 bg-warning/10 p-3 text-sm text-warning-soft-foreground print:hidden">
      <div className="mb-1 flex items-center gap-2 font-medium"><AlertTriangleIcon className="size-4" aria-hidden /> {t('accounting.statement.check.title')}</div>
      <ul className="flex list-disc flex-col gap-1 pl-6">
        {failing.map((c) => (
          <li key={c.key} data-testid={`check-${c.key}`}>
            {c.key === 'balanced' && t(data.statement === 'cash_flow' ? 'accounting.statement.check.cashBalanced' : data.statement === 'trial_balance' ? 'accounting.statement.check.trialBalanced' : 'accounting.statement.check.balanced', { difference: money(c.difference) })}
            {c.key === 'suspense' && (
              <>
                {t('accounting.statement.check.suspense', { amount: money(c.amount) })}{' '}
                {c.account_id && <Link className="underline underline-offset-4" to={ledgerLink(c.account_id, data)}>{t('accounting.statement.check.openLedger')}</Link>}
              </>
            )}
            {c.key === 'wrong_side' && (
              <>
                {t('accounting.statement.check.wrongSide', { count: c.count })}{' '}
                {c.accounts.map((a, i) => (
                  <span key={a.id}>
                    {i > 0 && ', '}
                    <Link className="underline underline-offset-4" to={ledgerLink(a.id, data)}>{a.code} {accountName(i18n, a)}</Link> ({money(a.amount)})
                  </span>
                ))}
              </>
            )}
            {c.key === 'unposted' && t('accounting.statement.check.unposted', { count: c.count })}
            {c.key === 'posting_enabled' && t('accounting.statement.check.postingOff')}
          </li>
        ))}
      </ul>
    </div>
  )
}

const rowClass = (kind: string) => cn(
  kind === 'section' && 'bg-muted/50 text-xs font-bold tracking-wide uppercase',
  (kind === 'head' || kind === 'head_total') && 'font-semibold',
  kind === 'head_total' && 'border-t',
  (kind === 'total' || kind === 'result') && 'border-t font-bold',
  kind === 'result' && 'bg-muted/30',
  kind === 'grand_total' && 'border-y-4 border-double font-bold',
)
const num = 'py-1.5 pl-3 text-right font-mono whitespace-nowrap'
const th = 'py-2 pl-3 text-right font-medium'

function Particulars({ row, data, label }: { row: { kind: string; depth: number; account: { id: string } | null }; data: Statement; label: string }) {
  const indent = (row.kind === 'account' || row.kind === 'line' ? 1 : 0) + row.depth
  return (
    <th scope="row" className="py-1.5 pr-4 text-left font-[inherit]" style={{ paddingLeft: `${indent * 1.25}rem` }}>
      {row.kind === 'account' && row.account ? <Link to={ledgerLink(row.account.id, data)} className="hover:underline">{label}</Link> : label}
    </th>
  )
}

function AmountTable({ data, rows, level, hideZero }: { data: Statement; rows: StatementRow[]; level: StatementLevel; hideZero: boolean }) {
  const i18n = useI18n()
  const { t, money } = i18n
  const comparing = data.compare !== null
  const headLabel = (key: string) => t(`accounting.statement.label.${key}` as AdminMessageKey)
  const shown = shownRows(rows, level, hideZero, ['section', 'head', 'total', 'result', 'grand_total'], (r) => zero(r.amount) && zero(r.compare_amount))
  const amount = (v: string | null) => (v === null ? '' : money(v))

  return (
    <table className="w-full text-sm" data-testid="statement-table">
      <thead>
        <tr className="border-b text-xs text-muted-foreground">
          <th scope="col" className="py-2 text-left font-medium">{t('accounting.statement.col.particulars')}</th>
          <th scope="col" className={th}>{periodText(i18n, data.period)}</th>
          {data.compare && (
            <>
              <th scope="col" className={th}>{periodText(i18n, data.compare)}</th>
              <th scope="col" className={th}>{t('accounting.statement.col.change')}</th>
              <th scope="col" className={th}>{t('accounting.statement.col.changePercent')}</th>
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {shown.map((row) => {
          // Above its accounts a head is a title; its total row follows them.
          const blank = row.kind === 'section' || (row.kind === 'head' && level !== 'summary')
          return (
            <tr key={row.key} data-kind={row.kind} className={rowClass(row.kind)}>
              <Particulars row={row} data={data} label={rowLabel(i18n, row, headLabel)} />
              {blank ? <td colSpan={comparing ? 4 : 1} /> : (
                <>
                  <td className={num}>{amount(row.amount)}</td>
                  {comparing && (
                    <>
                      <td className={num}>{amount(row.compare_amount)}</td>
                      <td className={num}>{amount(row.change)}</td>
                      <td className={num}>{row.change_percent === null ? '—' : `${row.change_percent} %`}</td>
                    </>
                  )}
                </>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function TrialTable({ data, rows, level, hideZero }: { data: Statement; rows: TrialBalanceRow[]; level: StatementLevel; hideZero: boolean }) {
  const i18n = useI18n()
  const { t, money } = i18n
  const headLabel = (key: string) => t(`accounting.statement.label.${key}` as AdminMessageKey)
  const shown = shownRows(rows, level, hideZero, ['head', 'grand_total'], (r) => TRIAL_COLUMNS.every((c) => zero(r[c])))

  return (
    <table className="w-full text-sm" data-testid="statement-table">
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th scope="col" rowSpan={2} className="py-2 text-left align-bottom font-medium">{t('accounting.statement.col.particulars')}</th>
          <th scope="colgroup" colSpan={2} className="pt-2 pl-3 text-center font-medium">{t('accounting.statement.col.opening')}</th>
          <th scope="colgroup" colSpan={2} className="pt-2 pl-3 text-center font-medium">{t('accounting.statement.col.period')}</th>
          <th scope="colgroup" colSpan={2} className="pt-2 pl-3 text-center font-medium">{t('accounting.statement.col.closing')}</th>
        </tr>
        <tr className="border-b text-xs text-muted-foreground">
          {[0, 1, 2].map((i) => (
            <Fragment key={i}>
              <th scope="col" className={th}>{t('accounting.col.debit')}</th>
              <th scope="col" className={th}>{t('accounting.col.credit')}</th>
            </Fragment>
          ))}
        </tr>
      </thead>
      <tbody>
        {shown.map((row) => {
          const blank = row.kind === 'head' && level !== 'summary'
          return (
            <tr key={row.key} data-kind={row.kind} className={rowClass(row.kind)}>
              <Particulars row={row} data={data} label={rowLabel(i18n, row, headLabel)} />
              {blank ? <td colSpan={6} /> : TRIAL_COLUMNS.map((c) => (
                <td key={c} className={num}>{row.kind !== 'grand_total' && isZeroDecimal(row[c]) ? '' : money(row[c])}</td>
              ))}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function GeneralLedgerTable({ data }: { data: Extract<Statement, { statement: 'general_ledger' }> }) {
  const i18n = useI18n()
  const { t, money } = i18n
  const amount = (v: string) => (isZeroDecimal(v) ? '' : money(v))
  if (data.accounts.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{t('accounting.statement.noEntries')}</p>

  return (
    <table className="w-full text-sm" data-testid="statement-table">
      <thead>
        <tr className="border-b text-xs text-muted-foreground">
          <th scope="col" className="py-2 text-left font-medium">{t('accounting.col.date')}</th>
          <th scope="col" className="py-2 pl-3 text-left font-medium">{t('accounting.col.journal')}</th>
          <th scope="col" className="py-2 pl-3 text-left font-medium">{t('accounting.col.details')}</th>
          <th scope="col" className={th}>{t('accounting.col.debit')}</th>
          <th scope="col" className={th}>{t('accounting.col.credit')}</th>
          <th scope="col" className={th}>{t('accounting.col.balance')}</th>
        </tr>
      </thead>
      {data.accounts.map((a) => (
        <tbody key={a.account.id} data-testid={`ledger-account-${a.account.code}`}>
          <tr className="bg-muted/50 font-semibold">
            <th scope="rowgroup" colSpan={6} className="py-1.5 text-left">
              <Link to={ledgerLink(a.account.id, data)} className="hover:underline">{a.account.code} {accountName(i18n, a.account)}</Link>
            </th>
          </tr>
          <tr>
            <td colSpan={5} className="py-1.5 pl-5 text-muted-foreground">{t('accounting.ledger.opening')}</td>
            <td className={num}>{money(a.opening_balance)}</td>
          </tr>
          {a.lines.map((l) => (
            <tr key={l.id}>
              <td className="py-1.5 pl-5 whitespace-nowrap">{l.date}</td>
              <td className="py-1.5 pl-3 font-mono"><Link to={`/accounting/journals/${l.journal.id}`} className="hover:underline">{l.journal.number}</Link></td>
              <td className="py-1.5 pl-3">
                {l.description || l.memo || '—'}
                {l.source && <span className="text-xs text-muted-foreground"> · {sourceLabel(l.source.type)} {l.source.number}</span>}
              </td>
              <td className={num}>{amount(l.debit)}</td>
              <td className={num}>{amount(l.credit)}</td>
              <td className={num}>{money(l.balance)}</td>
            </tr>
          ))}
          <tr className="border-t font-semibold">
            <td colSpan={3} className="py-1.5 pl-5">{t('accounting.ledger.closing')}</td>
            <td className={num}>{money(a.total_debit)}</td>
            <td className={num}>{money(a.total_credit)}</td>
            <td className={num}>{money(a.closing_balance)}</td>
          </tr>
        </tbody>
      ))}
      <tfoot>
        <tr className="border-y-4 border-double font-bold">
          <th scope="row" colSpan={3} className="py-1.5 text-left">{t('accounting.statement.label.total')}</th>
          <td className={num}>{money(data.total_debit)}</td>
          <td className={num}>{money(data.total_credit)}</td>
          <td />
        </tr>
      </tfoot>
    </table>
  )
}

function DayBookTable({ data }: { data: Extract<Statement, { statement: 'day_book' }> }) {
  const i18n = useI18n()
  const { t, money } = i18n
  const amount = (v: string) => (isZeroDecimal(v) ? '' : money(v))
  if (data.journals.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{t('accounting.statement.noEntries')}</p>

  return (
    <table className="w-full text-sm" data-testid="statement-table">
      <thead>
        <tr className="border-b text-xs text-muted-foreground">
          <th scope="col" className="py-2 text-left font-medium">{t('accounting.col.date')}</th>
          <th scope="col" className="py-2 pl-3 text-left font-medium">{t('accounting.col.journal')}</th>
          <th scope="col" className="py-2 pl-3 text-left font-medium">{t('accounting.statement.col.accountDetails')}</th>
          <th scope="col" className={th}>{t('accounting.col.debit')}</th>
          <th scope="col" className={th}>{t('accounting.col.credit')}</th>
        </tr>
      </thead>
      {data.journals.map((j) => (
        <tbody key={j.id} className="border-b" data-testid={`day-book-${j.number}`}>
          <tr className="font-semibold">
            <td className="pt-2 pb-1 whitespace-nowrap">{j.date}</td>
            <td className="pt-2 pb-1 pl-3 font-mono"><Link to={`/accounting/journals/${j.id}`} className="hover:underline">{j.number}</Link></td>
            <td colSpan={3} className="pt-2 pb-1 pl-3">
              {j.memo || '—'}
              {j.source && <span className="text-xs font-normal text-muted-foreground"> · {sourceLabel(j.source.type)} {j.source.number}</span>}
            </td>
          </tr>
          {j.lines.map((l) => (
            <tr key={l.id}>
              <td colSpan={2} />
              <td className="py-1 pl-6">
                <Link to={ledgerLink(l.account.id, data)} className="hover:underline">{l.account.code} {accountName(i18n, l.account)}</Link>
                {l.description && <span className="text-xs text-muted-foreground"> · {l.description}</span>}
              </td>
              <td className={num}>{amount(l.debit)}</td>
              <td className={num}>{amount(l.credit)}</td>
            </tr>
          ))}
        </tbody>
      ))}
      <tfoot>
        <tr className="border-y-4 border-double font-bold">
          <th scope="row" colSpan={3} className="py-1.5 text-left">{t('accounting.statement.label.total')}</th>
          <td className={num}>{money(data.total_debit)}</td>
          <td className={num}>{money(data.total_credit)}</td>
        </tr>
      </tfoot>
    </table>
  )
}

function Sheet({ data, level, hideZero, branchName }: { data: Statement; level: StatementLevel; hideZero: boolean; branchName: string }) {
  const me = useAuth()
  const i18n = useI18n()
  const { t } = i18n
  const org = data.organization

  return (
    <article className="statement-sheet mx-auto w-full max-w-5xl rounded-md border bg-card p-6 shadow-sm" aria-label={t(`accounting.statement.kind.${data.statement}`)}>
      <header className="flex items-start gap-3 border-b pb-3">
        {org.logo_url && /^https?:\/\//i.test(org.logo_url) && <img src={org.logo_url} alt="" className="h-12 w-auto object-contain" />}
        <div className="text-xs leading-snug">
          <div className="text-base font-bold" data-testid="letterhead-name">{org.legal_name || org.name}</div>
          {org.address && <div className="whitespace-pre-line">{org.address}</div>}
          {(org.phone || org.email) && <div>{[org.phone, org.email].filter(Boolean).join(' · ')}</div>}
          {org.tax_number && <div>{t('accounting.statement.taxNumber', { number: org.tax_number })}</div>}
        </div>
      </header>
      <div className="py-4 text-center">
        <h2 className="text-lg font-bold">{t(`accounting.statement.kind.${data.statement}`)}</h2>
        <p className="text-sm text-muted-foreground">{periodText(i18n, data.period)} · {branchName}</p>
      </div>
      <div className="overflow-x-auto">
        {me.organization?.base_currency && <p className="sr-only">{t('accounting.amountsIn', { currency: me.organization.base_currency })}</p>}
        {data.statement === 'trial_balance' ? <TrialTable data={data} rows={data.rows} level={level} hideZero={hideZero} />
          : data.statement === 'general_ledger' ? <GeneralLedgerTable data={data} />
            : data.statement === 'day_book' ? <DayBookTable data={data} />
              : <AmountTable data={data} rows={data.rows} level={level} hideZero={hideZero} />}
      </div>
      <footer className="mt-16 grid grid-cols-3 gap-6 text-center text-xs">
        {(['prepared', 'checked', 'approved'] as const).map((who) => (
          <div key={who} className="flex flex-col gap-1">
            <div className="min-h-4">{who === 'prepared' ? me.user.name : ''}</div>
            <div className="border-t pt-1 font-medium">{t(`accounting.statement.sign.${who}`)}</div>
          </div>
        ))}
      </footer>
    </article>
  )
}

const statementParam = (value: string | null): StatementKind => (STATEMENTS as string[]).includes(value ?? '') ? value as StatementKind : 'financial_position'

/** /accounting/statements?statement= — the financial statements and books from the journals (ACC3b/c). */
export function FinancialReportsPage() {
  const me = useAuth()
  const i18n = useI18n()
  const { t } = i18n
  // AC-02: every filter lives in the URL, so Back from a ledger or journal shows the same statement.
  // `from` blank: the statement's own default start (fiscal year, month or today).
  const [filters, setFilters] = useUrlFilters({
    statement: 'financial_position', as_of: todayIso(), from: '', to: todayIso(), compare: 'previous_year',
    compare_as_of: '', compare_from: '', compare_to: '', branch: ALL, account: ALL, level: 'standard', hide_zero: '1',
  })
  const statement = statementParam(filters.statement)
  const { as_of: asOf, from, to, compare_as_of: compareAsOf, compare_from: compareFrom, compare_to: compareTo, branch: branchId, account: accountId } = filters
  const compare = (COMPARES.includes(filters.compare as StatementCompare) ? filters.compare : 'previous_year') as StatementCompare
  const level = (LEVELS.includes(filters.level as StatementLevel) ? filters.level : 'standard') as StatementLevel
  const hideZero = filters.hide_zero !== '0'
  const accounts = useAccountsQuery()

  const position = statement === 'financial_position'
  const compares = STATEMENT_COMPARES[statement]
  const effectiveCompare: StatementCompare = compares.includes(compare) ? compare : 'none'
  const levelled = LEVELLED.includes(statement)
  const params: StatementParams = {
    as_of: asOf,
    date_from: from || undefined,
    date_to: to,
    compare: effectiveCompare,
    compare_as_of: compareAsOf,
    compare_from: compareFrom,
    compare_to: compareTo,
    branch_id: branchId === ALL ? undefined : branchId,
    account_id: accountId === ALL ? undefined : accountId,
  }
  // A custom comparison waits for its dates.
  const ready = effectiveCompare !== 'custom' || (position ? compareAsOf !== '' : compareFrom !== '' && compareTo !== '')
  const result = useStatementQuery(statement, params, ready)
  const data = result.data
  const shownFrom = from || (data && !position ? data.period.date_from ?? '' : '')
  const branchName = branchId === ALL ? t('accounting.allBranches') : me.branches.find((b) => b.id === branchId)?.name ?? ''

  const choose = (s: StatementKind) => {
    // Each statement starts from its own default period.
    setFilters({ statement: s, from: '' })
  }

  return (
    <div className="flex flex-col gap-6">
      {/* React 19 hoists it into <head>, once. */}
      <style href="statement-print" precedence="default">{PRINT_CSS}</style>
      <AccountingHeader
        description={t('accounting.statement.description')}
        actions={(
          <>
            <PageItem id="export">
              <ExportMenu
                list="financialStatement"
                title={t(`accounting.statement.kind.${statement}`)}
                pathParams={{ statement }}
                query={{ ...statementQuery(statement, params), ...(levelled ? { level, hide_zero: hideZero ? 1 : 0 } : {}) }}
                disabled={!data || result.isFetching || !ready}
              />
            </PageItem>
            <PageItem id="print">{(words) => <Button variant="outline" onClick={() => window.print()} disabled={!data || result.isFetching}><PrinterIcon data-icon="inline-start" /> {words(t('accounting.statement.print'))}</Button>}</PageItem>
          </>
        )}
      />
      <PageLayout className="flex flex-col gap-6 lg:flex-row">
        <PagePart id="statements">
          <nav aria-label={t('accounting.statement.list')} className="flex flex-wrap gap-2 lg:w-56 lg:shrink-0 lg:flex-col print:hidden">
            <InDesignOrder>
              {STATEMENTS.map((s) => (
                <PageItem key={s} id={s}>
                  <Button variant={s === statement ? 'secondary' : 'ghost'} className="justify-start" aria-current={s === statement ? 'page' : undefined} onClick={() => choose(s)}>
                    {t(`accounting.statement.kind.${s}`)}
                  </Button>
                </PageItem>
              ))}
            </InDesignOrder>
          </nav>
        </PagePart>

        <PageLayout className="flex min-w-0 flex-1 flex-col gap-4">
          <PagePart id="filters">
            <PageItems className="flex flex-wrap items-end gap-3 print:hidden">
              {position ? (
                <PageItem id="as_of">
                  {(words) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="statement-as-of">{words(t('accounting.statement.asOfLabel'))}</Label>
                      <Input id="statement-as-of" type="date" className="w-40" value={asOf} onChange={(e) => setFilters({ as_of: e.target.value || asOf })} />
                    </div>
                  )}
                </PageItem>
              ) : (
                <>
                  <PageItem id="from">
                    {(words) => (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="statement-from">{words(t('accounting.from'))}</Label>
                        <Input id="statement-from" type="date" className="w-40" value={shownFrom} max={to} onChange={(e) => setFilters({ from: e.target.value })} />
                      </div>
                    )}
                  </PageItem>
                  <PageItem id="to">
                    {(words) => (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="statement-to">{words(t('accounting.to'))}</Label>
                        <Input id="statement-to" type="date" className="w-40" value={to} min={shownFrom || undefined} onChange={(e) => setFilters({ to: e.target.value || to })} />
                      </div>
                    )}
                  </PageItem>
                </>
              )}
              {compares.length > 0 && (
                <PageItem id="compare">
                  {(words) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="statement-compare">{words(t('accounting.statement.compare'))}</Label>
                      <Select value={effectiveCompare} onValueChange={(v) => setFilters({ compare: v })}>
                        <SelectTrigger id="statement-compare" className="w-48"><SelectValue /></SelectTrigger>
                        <SelectContent>{compares.map((c) => <SelectItem key={c} value={c}>{t(`accounting.statement.compareWith.${c}`)}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                  )}
                </PageItem>
              )}
              {effectiveCompare === 'custom' && (position ? (
                <PageItem id="compare_as_of">
                  {(words) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="statement-compare-as-of">{words(t('accounting.statement.compareAsOf'))}</Label>
                      <Input id="statement-compare-as-of" type="date" className="w-40" value={compareAsOf} onChange={(e) => setFilters({ compare_as_of: e.target.value })} />
                    </div>
                  )}
                </PageItem>
              ) : (
                <>
                  <PageItem id="compare_from">
                    {(words) => (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="statement-compare-from">{words(t('accounting.statement.compareFrom'))}</Label>
                        <Input id="statement-compare-from" type="date" className="w-40" value={compareFrom} max={compareTo || undefined} onChange={(e) => setFilters({ compare_from: e.target.value })} />
                      </div>
                    )}
                  </PageItem>
                  <PageItem id="compare_to">
                    {(words) => (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor="statement-compare-to">{words(t('accounting.statement.compareTo'))}</Label>
                        <Input id="statement-compare-to" type="date" className="w-40" value={compareTo} min={compareFrom || undefined} onChange={(e) => setFilters({ compare_to: e.target.value })} />
                      </div>
                    )}
                  </PageItem>
                </>
              ))}
              {statement === 'general_ledger' && (
                <PageItem id="account">
                  <Select value={accountId} onValueChange={(account) => setFilters({ account })}>
                    <SelectTrigger className="w-64" aria-label={t('accounting.ledger.account')}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>{t('accounting.statement.allAccounts')}</SelectItem>
                      {(accounts.data ?? []).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {accountName(i18n, a)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </PageItem>
              )}
              <PageItem id="branch">
                <Select value={branchId} onValueChange={(branch) => setFilters({ branch })}>
                  <SelectTrigger className="w-48" aria-label={t('accounting.branch')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t('accounting.allBranches')}</SelectItem>
                    {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </PageItem>
            </PageItems>
          </PagePart>

          {levelled && (
            <PagePart id="view">
              <PageItems className="flex flex-wrap items-center gap-4 print:hidden">
                <PageItem id="level">
                  <div role="group" aria-label={t('accounting.statement.view')} className="inline-flex rounded-md border p-0.5">
                    {LEVELS.map((l) => (
                      <Button key={l} size="sm" variant={l === level ? 'secondary' : 'ghost'} aria-pressed={l === level} onClick={() => setFilters({ level: l })}>
                        {t(`accounting.statement.level.${l}`)}
                      </Button>
                    ))}
                  </div>
                </PageItem>
                <PageItem id="hide_zero">
                  {(words) => (
                    <div className="flex items-center gap-2">
                      <Switch id="statement-hide-zero" checked={hideZero} disabled={level === 'summary'} onCheckedChange={(on) => setFilters({ hide_zero: on ? '1' : '0' })} />
                      <Label htmlFor="statement-hide-zero" className="font-normal">{words(t('accounting.statement.hideZero'))}</Label>
                    </div>
                  )}
                </PageItem>
              </PageItems>
            </PagePart>
          )}

          <PagePart id="sheet">
            {!ready ? (
              <p className="text-sm text-muted-foreground">{t('accounting.statement.pickCompare')}</p>
            ) : result.isPending ? (
              <LoadingState rows={10} label={t('accounting.statement.loading')} />
            ) : result.error ? (
              <ErrorState error={result.error} onRetry={() => result.refetch()} />
            ) : data && (
              <>
                <Checks checks={data.checks} data={data} />
                <div className={cn(result.isFetching && 'opacity-60')}>
                  <Sheet data={data} level={level} hideZero={hideZero} branchName={branchName} />
                </div>
              </>
            )}
          </PagePart>
        </PageLayout>
      </PageLayout>
    </div>
  )
}
