import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, SettingsIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import {
  useCancelLayawayMutation, useCompleteLayawayMutation, useLayawayDepositMutation, useLayawayQuery, useLayawaySettingsQuery, useLayawaysQuery, useSaveLayawaySettingsMutation,
  type Layaway, type LayawayFilter, type LayawaySettings, type LayawaySummary,
} from '@/features/layaways/api'
import { TenderForm } from '@/features/layaways/components/tender-form'
import { emptyTender, percentOf, tendersProblem, tendersTotal, toTenders, type TenderRow } from '@/features/layaways/tenders'
import { useCurrentSessionQuery } from '@/features/registers/api'
import { errorMessage } from '@/i18n/api-errors'
import { methodLabel, walletLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal, isZeroDecimal, MONEY_PATTERN, subtractDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useUrlFilters } from '@/lib/use-url-filters'
import { useSessionStore } from '@/stores/session-store'

/** LAY1: layaways — list, detail, deposits, pickup, cancellation and the program settings. */

type Action = 'deposit' | 'complete' | 'cancel'

/** An idempotency key that stays the same while the same payload is retried. */
function useIdempotencyKey() {
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)
  return {
    keyFor: (payload: unknown) => {
      const fingerprint = JSON.stringify(payload)
      const key = pending.current?.fingerprint === fingerprint ? pending.current.key : crypto.randomUUID()
      pending.current = { fingerprint, key }
      return key
    },
    clear: () => { pending.current = null },
  }
}

/** The cashier's register session is open in the active branch (cash needs it). */
function useCashReady(): boolean {
  const branchId = useSessionStore((s) => s.activeBranchId)
  const session = useCurrentSessionQuery()
  return !!session.data && session.data.branch?.id === branchId
}

function StatusBadge({ l }: { l: LayawaySummary }) {
  const { t } = useI18n()
  if (l.status === 'open' && l.overdue) return <Badge variant="destructive">{t('layaways.overdue')}</Badge>
  return <Badge variant={l.status === 'open' ? 'info' : l.status === 'completed' ? 'secondary' : 'outline'}>{t(`layaways.status.${l.status}`)}</Badge>
}

function DepositDialog({ layaway, onClose }: { layaway: Layaway; onClose: () => void }) {
  const { t, money } = useI18n()
  const deposit = useLayawayDepositMutation(layaway.id)
  const cashReady = useCashReady()
  const idem = useIdempotencyKey()
  const [rows, setRows] = useState<TenderRow[]>([emptyTender()])
  const [touched, setTouched] = useState(false)
  const paying = tendersTotal(rows)
  const error = tendersProblem(rows, cashReady) ?? (compareDecimal(paying, layaway.balance) > 0 ? t('layaways.deposit.tooMuch', { balance: money(layaway.balance, layaway.currency) }) : null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (error || deposit.isPending) return
    const payments = toTenders(rows)
    deposit.mutate({ payments, idempotencyKey: idem.keyFor(payments) }, {
      onSuccess: (updated) => { idem.clear(); toast.success(t('layaways.deposit.done', { balance: money(updated.balance, updated.currency) })); onClose() },
    })
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !deposit.isPending) onClose() }}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('layaways.deposit.title')}</DialogTitle>
          <DialogDescription>{t('layaways.deposit.description', { number: layaway.number, name: layaway.customer?.name ?? '—', balance: money(layaway.balance, layaway.currency) })}</DialogDescription>
        </DialogHeader>
        <form id="layaway-deposit-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
          <TenderForm rows={rows} onChange={setRows} idPrefix="deposit" />
          <p className="text-sm">{t('layaways.tender.sum', { amount: money(paying, layaway.currency) })}</p>
          {touched && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {deposit.error && <p role="alert" className="text-sm text-destructive">{errorMessage(deposit.error)}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={deposit.isPending}>{t('common.cancel')}</Button>
          <Button type="submit" form="layaway-deposit-form" disabled={deposit.isPending}>
            {deposit.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('layaways.deposit.take')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function CompleteDialog({ layaway, onClose }: { layaway: Layaway; onClose: () => void }) {
  const { t, money } = useI18n()
  const complete = useCompleteLayawayMutation(layaway.id)
  const cashReady = useCashReady()
  const idem = useIdempotencyKey()
  const nothingDue = isZeroDecimal(layaway.balance)
  const [rows, setRows] = useState<TenderRow[]>(nothingDue ? [] : [emptyTender(layaway.balance)])
  const [touched, setTouched] = useState(false)
  const paying = tendersTotal(rows)
  const short = compareDecimal(paying, layaway.balance) < 0 ? subtractDecimal(layaway.balance, paying, 2) : null
  const error = tendersProblem(rows, cashReady) ?? (short ? t('layaways.complete.short', { amount: money(short, layaway.currency) }) : null)
  const [done, setDone] = useState<{ id: string; number: string } | null>(null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (error || complete.isPending) return
    const payments = toTenders(rows)
    complete.mutate({ payments, idempotencyKey: idem.keyFor(payments) }, {
      onSuccess: (result) => { idem.clear(); toast.success(t('layaways.complete.done', { number: result.sale.number })); setDone({ id: result.sale.id, number: result.sale.number }) },
    })
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !complete.isPending) onClose() }}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('layaways.complete.title')}</DialogTitle>
          <DialogDescription>{t('layaways.complete.description', { number: layaway.number, name: layaway.customer?.name ?? '—', balance: money(layaway.balance, layaway.currency) })}</DialogDescription>
        </DialogHeader>
        {done ? (
          <DialogFooter>
            <Button asChild variant="outline"><Link to={`/sales/${done.id}`}>{t('layaways.complete.viewSale')}</Link></Button>
            <Button autoFocus onClick={onClose}>{t('common.done')}</Button>
          </DialogFooter>
        ) : (
          <>
            <form id="layaway-complete-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
              {nothingDue && <p className="text-sm text-muted-foreground">{t('layaways.complete.nothingDue')}</p>}
              <TenderForm rows={rows} onChange={setRows} idPrefix="complete" allowEmpty />
              <p className="text-sm">{t('layaways.tender.sum', { amount: money(paying, layaway.currency) })}</p>
              {touched && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              {complete.error && <p role="alert" className="text-sm text-destructive">{errorMessage(complete.error)}</p>}
            </form>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={complete.isPending}>{t('common.cancel')}</Button>
              <Button type="submit" form="layaway-complete-form" disabled={complete.isPending}>
                {complete.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('layaways.complete.confirm')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function CancelDialog({ layaway, settings, onClose }: { layaway: Layaway; settings: LayawaySettings | undefined; onClose: () => void }) {
  const { t, money } = useI18n()
  const cancel = useCancelLayawayMutation(layaway.id)
  const cashReady = useCashReady()
  const idem = useIdempotencyKey()
  const defaultForfeit = percentOf(layaway.deposit_total, settings?.forfeit_percent ?? 0)
  const [reason, setReason] = useState('')
  const [forfeit, setForfeit] = useState('')
  const kept = forfeit.trim() === '' ? defaultForfeit : forfeit.trim()
  const forfeitError = forfeit.trim() !== '' && !MONEY_PATTERN.test(forfeit.trim()) ? t('layaways.tender.decimals') : compareDecimal(kept, layaway.deposit_total) > 0 ? t('layaways.cancel.forfeitTooMuch') : null
  const refundDue = forfeitError ? '0.00' : subtractDecimal(layaway.deposit_total, kept, 2)
  const [rows, setRows] = useState<TenderRow[]>([])
  const [rowsSeeded, setRowsSeeded] = useState<string | null>(null)
  // Seed one refund row with the amount due when it changes (the cashier may still split it).
  if (rowsSeeded !== refundDue) {
    setRowsSeeded(refundDue)
    setRows(isZeroDecimal(refundDue) ? [] : [emptyTender(refundDue)])
  }
  const [touched, setTouched] = useState(false)
  const refunding = tendersTotal(rows)
  const error =
    (reason.trim() === '' ? t('layaways.cancel.reasonRequired') : null)
    ?? forfeitError
    ?? tendersProblem(rows, cashReady)
    ?? (compareDecimal(refunding, refundDue) !== 0 ? t('layaways.cancel.refundMismatch', { amount: money(refundDue, layaway.currency) }) : null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (error || cancel.isPending) return
    const input = { reason: reason.trim(), forfeit_amount: forfeit.trim() === '' ? null : forfeit.trim(), refunds: toTenders(rows) }
    cancel.mutate({ input, idempotencyKey: idem.keyFor(input) }, {
      onSuccess: () => { idem.clear(); toast.success(t('layaways.cancel.done')); onClose() },
    })
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !cancel.isPending) onClose() }}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('layaways.cancel.title')}</DialogTitle>
          <DialogDescription>{t('layaways.cancel.description', { number: layaway.number, name: layaway.customer?.name ?? '—', deposits: money(layaway.deposit_total, layaway.currency) })}</DialogDescription>
        </DialogHeader>
        <form id="layaway-cancel-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
          <FormField label={t('layaways.cancel.reason')} error={touched && reason.trim() === '' ? t('layaways.cancel.reasonRequired') : undefined}>
            <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {!isZeroDecimal(layaway.deposit_total) && (
            <FormField label={t('layaways.cancel.forfeit')} hint={t('layaways.cancel.forfeitHint', { percent: String(settings?.forfeit_percent ?? 0), amount: money(defaultForfeit, layaway.currency) })} error={forfeitError ?? undefined}>
              <Input inputMode="decimal" className="w-40 font-mono" placeholder={defaultForfeit} value={forfeit} onChange={(e) => setForfeit(e.target.value)} />
            </FormField>
          )}
          <p className="text-sm font-medium">{isZeroDecimal(refundDue) ? t('layaways.cancel.noRefund') : t('layaways.cancel.refund', { amount: money(refundDue, layaway.currency) })}</p>
          {!isZeroDecimal(refundDue) && <TenderForm rows={rows} onChange={setRows} idPrefix="refund" />}
          {touched && error && error !== forfeitError && reason.trim() !== '' && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {cancel.error && <p role="alert" className="text-sm text-destructive">{errorMessage(cancel.error)}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={cancel.isPending}>{t('common.cancel')}</Button>
          <Button type="submit" variant="destructive" form="layaway-cancel-form" disabled={cancel.isPending}>
            {cancel.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('layaways.cancel.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LayawaySheet({ id, onClose }: { id: string; onClose: () => void }) {
  const can = useCan()
  const { t, money, date, dateTime, number } = useI18n()
  const { data: l, error, isPending, refetch } = useLayawayQuery(id)
  const settings = useLayawaySettingsQuery()
  const [action, setAction] = useState<Action | null>(null)
  const canOperate = can('pos.sell')
  const canCancel = can('sales.cancel')

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2 font-mono">{l?.number ?? '…'} {l && <StatusBadge l={l} />}</SheetTitle>
          <SheetDescription>
            {l ? `${l.customer?.name ?? '—'}${l.customer?.phone ? ` · ${l.customer.phone}` : ''} · ${l.store?.name ?? l.branch.name ?? ''}` : t('layaways.detail.loading')}
          </SheetDescription>
        </SheetHeader>
        {isPending ? (
          <LoadingState rows={4} label={t('layaways.detail.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : (
          <div className="flex flex-col gap-4 px-4 pb-4">
            <p className="text-sm text-muted-foreground">
              {t('layaways.detail.dueDate', { date: date(l.due_date) })}
              {l.created_by?.name && <> · {t('layaways.detail.createdBy', { name: l.created_by.name, date: date(l.created_at) })}</>}
            </p>
            {l.status === 'completed' && l.completed_sale && (
              <p className="text-sm">
                {t('layaways.detail.completed', { date: l.completed_at ? dateTime(l.completed_at) : '—', number: l.completed_sale.number ?? '' })}{' '}
                <Link to={`/sales/${l.completed_sale.id}`} className="underline-offset-4 hover:underline">{t('layaways.complete.viewSale')}</Link>
              </p>
            )}
            {l.cancellation && (
              <p className="text-sm">
                {t('layaways.detail.cancelled', { date: dateTime(l.cancellation.at), by: l.cancellation.by ? t('layaways.detail.cancelledBy', { name: l.cancellation.by }) : '', reason: l.cancellation.reason ?? '' })}{' '}
                {t('layaways.detail.forfeited', { amount: money(l.cancellation.forfeit_total, l.currency), refund: money(l.cancellation.refund_total, l.currency) })}
              </p>
            )}

            <section aria-label={t('layaways.detail.items')} className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t('layaways.detail.items')}</h3>
              <ul className="divide-y rounded-md border text-sm">
                {l.lines.map((line) => (
                  <li key={line.id} className="flex items-start justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate">{line.product_name}{line.variant_name ? ` — ${line.variant_name}` : ''}</div>
                      <div className="font-mono text-xs text-muted-foreground">{number(line.quantity)}{line.unit_code ? ` ${line.unit_code}` : ''} × {money(line.unit_price)}{!isZeroDecimal(line.discount_amount) ? ` − ${money(line.discount_amount)}` : ''}</div>
                    </div>
                    <span className="font-mono">{money(line.line_total)}</span>
                  </li>
                ))}
              </ul>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">{t('layaways.detail.subtotal')}</dt><dd className="text-right font-mono">{money(l.subtotal)}</dd>
                {(!isZeroDecimal(l.item_discount_total) || !isZeroDecimal(l.invoice_discount_total)) && (
                  <><dt className="text-muted-foreground">{t('layaways.detail.discounts')}</dt><dd className="text-right font-mono">− {money(l.item_discount_total)}{!isZeroDecimal(l.invoice_discount_total) ? ` − ${money(l.invoice_discount_total)}` : ''}</dd></>
                )}
                {!isZeroDecimal(l.tax_total) && <><dt className="text-muted-foreground">{t('layaways.detail.tax')}</dt><dd className="text-right font-mono">{money(l.tax_total)}</dd></>}
                <dt className="font-semibold">{t('layaways.detail.total')}</dt><dd className="text-right font-mono font-semibold">{money(l.total, l.currency)}</dd>
                <dt className="text-muted-foreground">{t('layaways.detail.paid')}</dt><dd className="text-right font-mono">{money(l.deposit_total)}</dd>
                <dt className="font-semibold">{t('layaways.detail.balance')}</dt><dd className="text-right font-mono font-semibold" data-testid="layaway-balance">{money(l.balance, l.currency)}</dd>
              </dl>
              {l.notes && <p className="text-sm text-muted-foreground"><span className="font-medium">{t('layaways.detail.notes')}:</span> {l.notes}</p>}
            </section>

            <section aria-label={t('layaways.detail.payments')} className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t('layaways.detail.payments')}</h3>
              {l.payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('layaways.detail.noPayments')}</p>
              ) : (
                <ul className="divide-y rounded-md border text-sm">
                  {l.payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div>
                        <div>
                          {t(`layaways.kind.${p.kind}`)}
                          {p.method && <> · {methodLabel(t, p.method)}{p.wallet ? ` (${walletLabel(t, p.wallet, p.wallet_label)})` : ''}{p.reference ? ` ${p.reference}` : ''}</>}
                        </div>
                        <div className="text-xs text-muted-foreground">{dateTime(p.created_at)}{p.created_by ? ` · ${p.created_by}` : ''}</div>
                      </div>
                      <span className={`font-mono ${p.kind === 'deposit' ? '' : 'text-destructive'}`}>{p.kind === 'deposit' ? '' : '− '}{money(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {l.status === 'open' && (canOperate || canCancel) && (
              <div className="flex flex-wrap gap-2">
                {canOperate && !isZeroDecimal(l.balance) && <Button type="button" variant="outline" onClick={() => setAction('deposit')}>{t('layaways.action.deposit')}</Button>}
                {canOperate && <Button type="button" onClick={() => setAction('complete')}>{t('layaways.action.complete')}</Button>}
                {canCancel && <Button type="button" variant="destructive" className="ml-auto" onClick={() => setAction('cancel')}>{t('layaways.action.cancel')}</Button>}
              </div>
            )}
          </div>
        )}
        {l && action === 'deposit' && <DepositDialog layaway={l} onClose={() => setAction(null)} />}
        {l && action === 'complete' && <CompleteDialog layaway={l} onClose={() => setAction(null)} />}
        {l && action === 'cancel' && <CancelDialog layaway={l} settings={settings.data} onClose={() => setAction(null)} />}
      </SheetContent>
    </Sheet>
  )
}

const INT = /^\d+$/

function SettingsDialog({ settings, onClose }: { settings: LayawaySettings; onClose: () => void }) {
  const { t } = useI18n()
  const save = useSaveLayawaySettingsMutation()
  const [form, setForm] = useState({
    is_enabled: settings.is_enabled,
    min_deposit_percent: String(settings.min_deposit_percent),
    max_days: String(settings.max_days),
    forfeit_percent: String(settings.forfeit_percent),
    reminder_days: String(settings.reminder_days),
  })
  const [touched, setTouched] = useState(false)
  const range = (value: string, min: number, max: number) => (!INT.test(value.trim()) || Number(value) < min || Number(value) > max ? t('layaways.settings.range', { min: String(min), max: String(max) }) : null)
  const errors = {
    min_deposit_percent: range(form.min_deposit_percent, 0, 100),
    max_days: range(form.max_days, 1, 365),
    forfeit_percent: range(form.forfeit_percent, 0, 100),
    reminder_days: range(form.reminder_days, 0, 60),
  }
  const invalid = Object.values(errors).some(Boolean)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (invalid || save.isPending) return
    save.mutate({
      is_enabled: form.is_enabled,
      min_deposit_percent: Number(form.min_deposit_percent),
      max_days: Number(form.max_days),
      forfeit_percent: Number(form.forfeit_percent),
      reminder_days: Number(form.reminder_days),
    }, { onSuccess: () => { toast.success(t('layaways.settings.saved')); onClose() } })
  }

  const field = (key: 'min_deposit_percent' | 'max_days' | 'forfeit_percent' | 'reminder_days', label: string, hint?: string) => (
    <FormField label={label} hint={hint} error={touched ? errors[key] ?? undefined : undefined}>
      <Input inputMode="numeric" className="w-28 font-mono" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </FormField>
  )

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !save.isPending) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('layaways.settings.title')}</DialogTitle>
          <DialogDescription>{t('layaways.settings.description')}</DialogDescription>
        </DialogHeader>
        <form id="layaway-settings-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Switch id="layaway-enabled" checked={form.is_enabled} onCheckedChange={(v) => setForm({ ...form, is_enabled: v })} />
            <Label htmlFor="layaway-enabled">{t('layaways.settings.enabled')}</Label>
          </div>
          {field('min_deposit_percent', t('layaways.settings.minDeposit'), t('layaways.settings.minDepositHint'))}
          {field('max_days', t('layaways.settings.maxDays'))}
          {field('forfeit_percent', t('layaways.settings.forfeit'), t('layaways.settings.forfeitHint'))}
          {field('reminder_days', t('layaways.settings.reminderDays'), t('layaways.settings.reminderHint'))}
          {save.error && <p role="alert" className="text-sm text-destructive">{errorMessage(save.error)}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>{t('common.cancel')}</Button>
          <Button type="submit" form="layaway-settings-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function LayawaysPage() {
  const can = useCan()
  const { t, money, date } = useI18n()
  // PS-02: search, status and page live in the URL, so a reload or a shared link keeps them.
  const [params, setFilters] = useUrlFilters({ search: '', status: 'open', page: '1' })
  const { search } = params
  const status = params.status as LayawayFilter | 'all'
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const [selected, setSelected] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const term = useDebouncedValue(search.trim())
  const { data, error, isPending, refetch } = useLayawaysQuery({ page, q: term || undefined, status: status === 'all' ? undefined : status })
  const canManage = can('organization.update')
  const settings = useLayawaySettingsQuery(canManage)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('layaways.title')}
        description={t('layaways.description')}
        actions={canManage && settings.data ? (
          <Button type="button" variant="outline" onClick={() => setSettingsOpen(true)}>
            <SettingsIcon data-icon="inline-start" /> {t('layaways.settings')}
          </Button>
        ) : undefined}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Input aria-label={t('layaways.search')} placeholder={t('layaways.searchPlaceholder')} className="max-w-xs" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />
        <Select value={status} onValueChange={(v) => setFilters({ status: v, page: '1' })}>
          <SelectTrigger className="w-40" aria-label={t('layaways.filterStatus')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('layaways.filter.all')}</SelectItem>
            <SelectItem value="open">{t('layaways.filter.open')}</SelectItem>
            <SelectItem value="overdue">{t('layaways.filter.overdue')}</SelectItem>
            <SelectItem value="completed">{t('layaways.filter.completed')}</SelectItem>
            <SelectItem value="cancelled">{t('layaways.filter.cancelled')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isPending ? (
        <LoadingState rows={5} label={t('layaways.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title={t('layaways.empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('layaways.col.number')}</TableHead>
                  <TableHead>{t('layaways.col.customer')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('layaways.col.store')}</TableHead>
                  <TableHead>{t('layaways.col.dueDate')}</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">{t('layaways.col.total')}</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">{t('layaways.col.paid')}</TableHead>
                  <TableHead className="text-right">{t('layaways.col.balance')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>
                      <button type="button" className="font-mono text-sm underline-offset-4 hover:underline" aria-label={t('layaways.open', { number: l.number })} onClick={() => setSelected(l.id)}>{l.number}</button>
                      <span className="ml-2"><StatusBadge l={l} /></span>
                    </TableCell>
                    <TableCell className="text-sm">{l.customer?.name ?? '—'}</TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{l.store?.name ?? '—'}</TableCell>
                    <TableCell className="text-sm">{date(l.due_date)}</TableCell>
                    <TableCell className="hidden text-right font-mono sm:table-cell">{money(l.total, l.currency)}</TableCell>
                    <TableCell className="hidden text-right font-mono sm:table-cell">{money(l.deposit_total)}</TableCell>
                    <TableCell className="text-right font-mono">{l.status === 'open' ? money(l.balance) : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}

      {selected && <LayawaySheet id={selected} onClose={() => setSelected(null)} />}
      {settingsOpen && settings.data && <SettingsDialog settings={settings.data} onClose={() => setSettingsOpen(false)} />}
    </div>
  )
}
