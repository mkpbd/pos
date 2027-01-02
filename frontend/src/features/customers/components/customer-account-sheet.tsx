import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ExportMenu } from '@/components/common/export-menu'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useCustomerStatementQuery, type Customer, type CustomerStatementEntry } from '@/features/customers/api'
import { DueReminderActions } from '@/features/customers/components/due-reminder-actions'
import { OnlineAccountCard } from '@/features/customers/components/online-account-card'
import { WebActivityCard } from '@/features/customers/components/web-activity-card'
import { ReceivePaymentDialog } from '@/features/customers/components/receive-payment-dialog'
import { StoreCreditCard } from '@/features/customers/components/store-credit-card'
import { LOYALTY_TRANSACTION_LABELS, pointsValue, useAdjustPointsMutation, useLoyaltyAccountQuery, useLoyaltySettingsQuery } from '@/features/loyalty/api'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

function entryLink(e: CustomerStatementEntry): string | null {
  if (e.type === 'sale' || e.type === 'sale_payment' || e.type === 'sale_cancellation') return `/sales/${e.id}`
  if (e.type === 'sale_return' || e.type === 'refund') return `/returns/${e.id}`
  if (e.type === 'web_order') return `/web-orders/${e.id}`
  if (e.type === 'web_order_return' || e.type === 'web_order_refund') return `/web-returns/${e.id}`
  return null
}

export function StatementTab({ customer, currency }: { customer: Customer; currency?: string }) {
  const can = useCan()
  const { t, money } = useI18n()
  const [receiving, setReceiving] = useState(false)
  const { data, error, isPending, refetch } = useCustomerStatementQuery(customer.id, {})

  if (isPending) return <LoadingState rows={4} label={t('customers.statement.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between rounded-md border p-3">
        <div>
          <div className="text-xs text-muted-foreground">{t(data.branch_limited ? 'customers.statement.branchBalance' : 'customers.statement.balance')}</div>
          <div className="font-mono text-xl font-semibold" data-testid="statement-balance">{money(data.closing_balance, currency)}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportMenu list="customerStatement" title={t('customers.statement.export')} pathParams={{ id: customer.id }} size="sm" />
          {can('payments.collect') && <Button size="sm" onClick={() => setReceiving(true)}>{t('customers.statement.receive')}</Button>}
        </div>
      </div>
      {data.branch_limited && <p className="text-sm text-muted-foreground" data-testid="statement-branch-limited">{t('customers.statement.branchLimited')}</p>}
      <DueReminderActions customer={customer} balance={data.closing_balance} />
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('customers.statement.col.date')}</TableHead>
            <TableHead>{t('customers.statement.col.entry')}</TableHead>
            <TableHead className="text-right">{t('customers.statement.col.amount')}</TableHead>
            <TableHead className="text-right">{t('customers.statement.col.balance')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell colSpan={3} className="text-sm text-muted-foreground">{t('customers.statement.opening')}</TableCell>
            <TableCell className="text-right font-mono">{money(data.opening_balance)}</TableCell>
          </TableRow>
          {data.entries.map((e) => {
            const link = entryLink(e)
            return (
              <TableRow key={`${e.type}-${e.id}`}>
                <TableCell className="text-sm whitespace-nowrap">{e.date.slice(0, 10)}</TableCell>
                <TableCell className="text-sm">
                  {enumLabel(t, 'customers.statement.entry', e.type)}{' '}
                  {link ? <Link to={link} className="font-mono text-xs underline-offset-4 hover:underline">{e.number}</Link> : <span className="font-mono text-xs text-muted-foreground">{e.number}</span>}
                </TableCell>
                <TableCell className={`text-right font-mono ${e.amount.startsWith('-') ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>{money(e.amount)}</TableCell>
                <TableCell className="text-right font-mono">{money(e.balance)}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      <ReceivePaymentDialog open={receiving} onOpenChange={setReceiving} customer={customer} />
    </div>
  )
}

export function LoyaltyTab({ customer, currency }: { customer: Customer; currency?: string }) {
  const can = useCan()
  const { t: tr, money, date } = useI18n()
  const settings = useLoyaltySettingsQuery()
  const { data, error, isPending, refetch } = useLoyaltyAccountQuery(customer.id)
  const adjust = useAdjustPointsMutation()
  const [points, setPoints] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  if (isPending) return <LoadingState rows={4} label={tr('customers.loyalty.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  // UX-CL-01: the balance this adjustment leads to, shown before it is posted (a missing minus adds).
  const typed = points.trim()
  const change = /^-?\d{1,9}$/.test(typed) && !/^-?0+$/.test(typed) ? Number(typed) : null
  const after = change === null ? null : data.balance + change

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^-?\d+$/.test(points.trim()) || /^-?0+$/.test(points.trim())) return setErrors({ points: tr('customers.loyalty.wholeNumber') })
    if (!notes.trim()) return setErrors({ notes: tr('customers.loyalty.sayWhy') })
    setErrors({})
    adjust.mutate({ customerId: customer.id, points: Number(points.trim()), notes: notes.trim() }, {
      onSuccess: (r) => { toast.success(tr('customers.loyalty.adjusted', { balance: String(r.balance) })); setPoints(''); setNotes('') },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {settings.data && !settings.data.is_enabled && <p className="text-sm text-muted-foreground">{tr('customers.loyalty.off')}</p>}
      <div className="grid grid-cols-3 gap-3 rounded-md border p-3 text-sm">
        <div>
          <div className="text-xs text-muted-foreground">{tr('customers.loyalty.points')}</div>
          <div className="font-mono text-xl font-semibold" data-testid="points-balance">{data.balance}</div>
          {settings.data && <div className="text-xs text-muted-foreground">{tr('customers.loyalty.worth', { amount: money(pointsValue(data.balance, settings.data.point_value), currency) })}</div>}
        </div>
        <div><div className="text-xs text-muted-foreground">{tr('customers.loyalty.earned')}</div><div className="font-mono">{data.lifetime_earned}</div></div>
        <div><div className="text-xs text-muted-foreground">{tr('customers.loyalty.redeemed')}</div><div className="font-mono">{data.lifetime_redeemed}</div></div>
      </div>
      {/* LOY2: tier, the next tier and points about to expire. */}
      {(data.tier || data.next_tier || data.expiring) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid="loyalty-standing">
          {data.tier && <span>{tr('customers.loyalty.tier', { name: data.tier.name, bonus: String(data.tier.bonus_percent) })}</span>}
          {data.next_tier && <span className="text-muted-foreground">{tr('customers.loyalty.nextTier', { points: String(data.next_tier.points_needed), name: data.next_tier.name })}</span>}
          {data.expiring && <span className="text-amber-700 dark:text-amber-400">{tr('customers.loyalty.expiring', { points: String(data.expiring.points), date: date(data.expiring.by) })}</span>}
        </div>
      )}

      {can('loyalty.manage') && !customer.merged_into && (
        <form onSubmit={submit} noValidate className="grid gap-2 rounded-md border p-3 sm:grid-cols-[7rem_1fr_auto] sm:items-end">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="adjust-points">{tr('customers.loyalty.adjustPoints')}</Label>
            <Input id="adjust-points" inputMode="numeric" className="font-mono" value={points} onChange={(e) => setPoints(e.target.value)} aria-invalid={errors.points ? true : undefined} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="adjust-notes">{tr('customers.loyalty.reason')}</Label>
            <Input id="adjust-notes" maxLength={255} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr('customers.loyalty.reasonPlaceholder')} aria-invalid={errors.notes ? true : undefined} />
          </div>
          <Button type="submit" variant="outline" disabled={adjust.isPending}>
            {adjust.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {tr('customers.loyalty.adjust')}
          </Button>
          {after === null || change === null ? (
            <p className="text-xs text-muted-foreground sm:col-span-3">{tr('customers.loyalty.negativeHint')}</p>
          ) : (
            <p className={`text-xs sm:col-span-3 ${after < 0 ? 'text-destructive' : change < 0 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`} data-testid="points-after">
              {tr('customers.balanceAfter', { from: String(data.balance), to: String(after) })}
            </p>
          )}
          {(errors.points || errors.notes || errors.form) && <p role="alert" className="text-sm text-destructive sm:col-span-3">{errors.points ?? errors.notes ?? errors.form}</p>}
        </form>
      )}

      {data.transactions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tr('customers.loyalty.none')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{tr('customers.loyalty.col.date')}</TableHead>
              <TableHead>{tr('customers.loyalty.col.activity')}</TableHead>
              <TableHead className="text-right">{tr('customers.loyalty.col.points')}</TableHead>
              <TableHead className="text-right">{tr('customers.loyalty.col.balance')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.transactions.map((t) => (
              <TableRow key={t.id}>
                <TableCell className="text-sm whitespace-nowrap">{date(t.created_at)}</TableCell>
                <TableCell className="text-sm">
                  {enumLabel(tr, 'customers.loyalty.type', t.type, LOYALTY_TRANSACTION_LABELS[t.type])} {t.source_number && <span className="font-mono text-xs text-muted-foreground">{t.source_number}</span>}
                  {t.notes && <div className="text-xs text-muted-foreground">{t.notes}</div>}
                </TableCell>
                <TableCell className={`text-right font-mono ${t.points < 0 ? 'text-destructive' : ''}`}>{t.points > 0 ? `+${t.points}` : t.points}</TableCell>
                <TableCell className="text-right font-mono">{t.balance_after}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}

/** A customer's account: running statement (what they owe) and loyalty points. */
export function CustomerAccountSheet({ customer, onOpenChange }: { customer: Customer | null; onOpenChange: (open: boolean) => void }) {
  const me = useAuth()
  const { t } = useI18n()
  const can = useCan()
  const currency = me.organization?.base_currency
  const canStatement = can('sales.view') || can('payments.view')

  return (
    <Sheet open={customer !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{customer?.name}</SheetTitle>
          {customer?.tax_number && <p className="text-sm" data-testid="customer-bin">{t('customers.sheet.bin', { number: customer.tax_number })}</p>}
          <SheetDescription>{t('customers.sheet.description')}</SheetDescription>
        </SheetHeader>
        {customer && (
          <div className="flex flex-col gap-4 px-4">
            {can('store_credit.view') && <StoreCreditCard customer={customer} />}
            <OnlineAccountCard customerId={customer.id} />
            <WebActivityCard customerId={customer.id} />
          </div>
        )}
        {customer && (
          <Tabs defaultValue={canStatement ? 'statement' : 'loyalty'} className="px-4 pb-4">
            <TabsList>
              {canStatement && <TabsTrigger value="statement">{t('customers.sheet.statement')}</TabsTrigger>}
              <TabsTrigger value="loyalty">{t('customers.sheet.loyalty')}</TabsTrigger>
            </TabsList>
            {canStatement && <TabsContent value="statement" className="pt-4"><StatementTab customer={customer} currency={currency} /></TabsContent>}
            <TabsContent value="loyalty" className="pt-4"><LoyaltyTab customer={customer} currency={currency} /></TabsContent>
          </Tabs>
        )}
      </SheetContent>
    </Sheet>
  )
}
