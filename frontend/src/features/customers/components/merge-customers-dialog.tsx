import { useState } from 'react'
import { AlertTriangleIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/features/auth/use-auth'
import { useCustomerDuplicatesQuery, useCustomersQuery, useMergeCustomersMutation, useMergePreviewQuery, type Customer, type MergePreview } from '@/features/customers/api'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { isZeroDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

export type MergePerson = Pick<Customer, 'id' | 'code' | 'name'>

const login = (c: Customer) => [c.online_account?.email, c.online_account?.phone].filter(Boolean).join(' · ')

/** One of the two customers, chosen as the one to keep. */
function Side({ c, kept, onKeep, currency }: { c: Customer; kept: boolean; onKeep: () => void; currency?: string }) {
  const { t, money, date } = useI18n()
  const row = (label: string, value: React.ReactNode) => value ? (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right break-words">{value}</dd>
    </div>
  ) : null

  return (
    <label className={cn('flex cursor-pointer flex-col gap-3 rounded-lg border p-3 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring', kept && 'border-primary bg-primary/5')}>
      <span className="flex items-start gap-2">
        <input type="radio" name="merge-keep" className="mt-1 accent-primary outline-none" checked={kept} onChange={onKeep} aria-label={t('customers.merge.keep', { name: `${c.name} (${c.code})` })} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium break-words">{c.name}</span>
          <span className="font-mono text-xs text-muted-foreground">{c.code}</span>
        </span>
        <Badge variant={kept ? 'success' : 'outline'}>{kept ? t('customers.merge.kept') : t('customers.merge.goes')}</Badge>
      </span>
      <dl className="flex flex-col gap-1">
        {row(t('customers.form.phone'), c.phone && <span className="font-mono">{c.phone}</span>)}
        {row(t('customers.form.email'), c.email)}
        {row(t('customers.form.address'), c.address)}
        {row(t('customers.page.joined'), c.created_at && date(c.created_at))}
        {row(t('customers.page.onlineAccount'), c.online_account && login(c))}
        {c.figures && row(t('customers.col.orders'), String(c.figures.orders_count))}
        {c.figures && row(t('customers.col.totalSpent'), money(c.figures.total_spent, currency))}
        {c.figures && row(t('customers.col.balance'), money(c.figures.due, currency))}
        {row(t('customers.col.storeCredit'), c.store_credit_balance && !isZeroDecimal(c.store_credit_balance) && money(c.store_credit_balance, currency))}
      </dl>
    </label>
  )
}

/** What the merge does, in words: what moves, and what the person should know before agreeing. */
function Outcome({ preview: { into, from, moves } }: { preview: MergePreview }) {
  const { t } = useI18n()
  const notes: string[] = []
  if (into.online_account && from.online_account) notes.push(t('customers.merge.twoLogins', { name: into.name, code: into.code }))
  else if (into.online_account || from.online_account) notes.push(t('customers.merge.oneLogin', { login: login(into.online_account ? into : from) }))
  for (const field of ['phone', 'email'] as const) {
    if (into[field] && from[field] && into[field] !== from[field]) notes.push(t('customers.merge.notKept', { value: from[field] }))
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div>
        <h3 className="mb-1 font-medium">{t('customers.merge.moves', { from: from.code, into: into.code })}</h3>
        {moves.length === 0 ? <p className="text-muted-foreground">{t('customers.merge.nothing')}</p> : (
          <ul className="flex flex-wrap gap-1.5" data-testid="merge-moves">
            {moves.map((m) => <li key={m.table}><Badge variant="secondary">{enumLabel(t, 'customers.merge.table', m.table, m.table)}: {m.count}</Badge></li>)}
          </ul>
        )}
      </div>
      <p className="text-muted-foreground">{t('customers.merge.rule', { into: into.code })}</p>
      {notes.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {notes.map((note) => <li key={note} className="flex gap-2"><AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden /> {note}</li>)}
        </ul>
      )}
    </div>
  )
}

/** Finding the other customer: likely duplicates first, else by name, phone or code. */
function PickOther({ customer, onPick }: { customer: MergePerson; onPick: (c: MergePerson) => void }) {
  const { t } = useI18n()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const likely = useCustomerDuplicatesQuery({ page: 1, customer_id: customer.id })
  const found = useCustomersQuery({ page: 1, per_page: 10, search: term }, term !== '')
  const suggestions = [...new Map((likely.data?.items ?? []).flatMap((g) => g.customers).map((c) => [c.id, c])).values()]
  const rows = (term ? (found.data?.items ?? []) : suggestions).filter((c) => c.id !== customer.id)
  const pending = term ? found.isPending : likely.isPending
  const error = term ? found.error : likely.error

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor="merge-search">{t('customers.merge.search')}</Label>
        <Input id="merge-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('customers.searchPlaceholder')} autoComplete="off" />
      </div>
      {pending ? <LoadingState rows={2} label={t('customers.loading')} />
        : error ? <ErrorState error={error} onRetry={() => (term ? found : likely).refetch()} />
          : rows.length === 0 ? <EmptyState title={term ? t('customers.empty') : t('customers.merge.noLikely')} />
            : (
              <div className="flex flex-col gap-2">
                {!term && <p className="text-sm text-muted-foreground">{t('customers.merge.likely')}</p>}
                <ul className="flex flex-col divide-y rounded-lg border">
                  {rows.map((c) => (
                    <li key={c.id}>
                      <button type="button" onClick={() => onPick(c)} className="flex w-full flex-col gap-0.5 px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="font-medium">{c.name}</span>
                        <span className="text-xs text-muted-foreground">{[c.code, c.phone, c.email].filter(Boolean).join(' · ')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
    </div>
  )
}

/**
 * CU1c: merges two customers who are the same person. Mount it while it is open: every opening
 * starts fresh. Without `other` it first asks who the duplicate is.
 */
export function MergeCustomersDialog({ customer, other: given, onClose, onMerged }: {
  customer: MergePerson
  other?: MergePerson
  onClose: () => void
  onMerged?: (kept: Customer) => void
}) {
  const me = useAuth()
  const { t } = useI18n()
  const [other, setOther] = useState(given)
  const [keepId, setKeepId] = useState(customer.id)
  const [agreed, setAgreed] = useState(false)
  const merge = useMergeCustomersMutation()
  const fromId = other && (keepId === customer.id ? other.id : customer.id)
  const { data: preview, error, isFetching, refetch } = useMergePreviewQuery(keepId, fromId)
  // While the other direction loads, the two cards stay where they are.
  const ready = preview?.into.id === keepId && preview.from.id === fromId && !isFetching
  const sides = preview ? [preview.into, preview.from].sort((a) => (a.id === customer.id ? -1 : 1)) : []

  const submit = () => {
    if (!fromId) return
    merge.mutate({ into: keepId, from: fromId }, {
      onSuccess: (kept) => {
        toast.success(t('customers.merge.done', { name: kept.name }))
        onClose()
        onMerged?.(kept)
      },
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !merge.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('customers.merge.title')}</DialogTitle>
          <DialogDescription>{other ? t('customers.merge.description') : t('customers.merge.pick', { name: customer.name })}</DialogDescription>
        </DialogHeader>
        {!other ? <PickOther customer={customer} onPick={setOther} />
          : error ? <ErrorState error={error} onRetry={() => refetch()} />
            : !preview ? <LoadingState rows={4} label={t('customers.merge.loading')} />
              : (
                <>
                  <fieldset className="grid gap-3 sm:grid-cols-2" disabled={merge.isPending}>
                    <legend className="mb-2 text-sm font-medium">{t('customers.merge.which')}</legend>
                    {sides.map((c) => <Side key={c.id} c={c} kept={c.id === keepId} onKeep={() => { setKeepId(c.id); setAgreed(false) }} currency={me.organization?.base_currency} />)}
                  </fieldset>
                  {ready ? <Outcome preview={preview} /> : <LoadingState rows={2} label={t('customers.merge.loading')} />}
                  <Label className="flex items-start gap-2 leading-snug font-normal">
                    <Checkbox checked={agreed} onCheckedChange={(on) => setAgreed(on === true)} disabled={!ready || merge.isPending} />
                    {t('customers.merge.agree')}
                  </Label>
                </>
              )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={merge.isPending}>{t('customers.merge.cancel')}</Button>
          {other && (
            <Button variant="destructive" onClick={submit} disabled={!ready || !agreed || merge.isPending}>
              {merge.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />} {t('customers.merge.confirm')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
