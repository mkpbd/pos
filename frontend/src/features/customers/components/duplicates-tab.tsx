import { useState } from 'react'
import { Link } from 'react-router'
import { MailIcon, MergeIcon, PhoneIcon } from 'lucide-react'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/use-auth'
import { useCustomerDuplicatesQuery, type Customer } from '@/features/customers/api'
import { MergeCustomersDialog } from '@/features/customers/components/merge-customers-dialog'
import { useI18n } from '@/i18n/use-i18n'

/** CU1c: customers who are probably the same person — each can be merged into the oldest of them. */
export function DuplicatesTab() {
  const me = useAuth()
  const { t, money, date } = useI18n()
  const [page, setPage] = useState(1)
  const [pair, setPair] = useState<{ first: Customer; other: Customer } | null>(null)
  const { data, error, isPending, refetch } = useCustomerDuplicatesQuery({ page })
  const currency = me.organization?.base_currency
  // The last group of the last page was merged: show the page that is there now.
  if (data && page > data.pagination.last_page) setPage(Math.max(1, data.pagination.last_page))

  if (isPending) return <LoadingState rows={4} label={t('customers.duplicates.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('customers.duplicates.hint')}</p>
      {data.items.length === 0 ? <EmptyState title={t('customers.duplicates.empty')} /> : data.items.map((group) => {
        const [first, ...others] = group.customers
        return (
          <section key={group.matches.map((m) => m.value).join()} className="rounded-lg border" data-testid="duplicate-group" aria-label={group.matches.map((m) => m.value).join(', ')}>
            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm">
              <span className="text-muted-foreground">{t('customers.duplicates.same')}</span>
              {group.matches.map((m) => (
                <Badge key={m.type} variant="outline" className="font-mono">
                  {m.type === 'phone' ? <PhoneIcon aria-label={t('customers.form.phone')} /> : <MailIcon aria-label={t('customers.form.email')} />} {m.value}
                </Badge>
              ))}
              {group.size > group.customers.length && <span className="text-xs text-muted-foreground">{t('customers.duplicates.more', { shown: group.customers.length, total: group.size })}</span>}
            </div>
            <ul className="divide-y">
              {group.customers.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/customers/${c.id}`} className="font-medium underline-offset-4 hover:underline">{c.name}</Link>
                      <span className="font-mono text-xs text-muted-foreground">{c.code}</span>
                      {c.has_online_account && <Badge variant="outline">{t('customers.page.onlineAccount')}</Badge>}
                    </div>
                    <div className="text-xs break-words text-muted-foreground">
                      {[c.phone, c.email, c.created_at && t('customers.page.since', { date: date(c.created_at, { month: 'short', year: 'numeric' }) })].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {c.figures && (
                    <div className="text-xs text-muted-foreground sm:text-right">
                      <div>{t('customers.col.orders')}: {c.figures.orders_count} · {money(c.figures.total_spent, currency)}</div>
                      <div>{t('customers.col.balance')}: {money(c.figures.due, currency)}</div>
                    </div>
                  )}
                  {first && others.includes(c)
                    ? <Button variant="outline" size="sm" onClick={() => setPair({ first, other: c })} aria-label={t('customers.duplicates.compareOne', { name: c.name, code: c.code })}><MergeIcon data-icon="inline-start" /> {t('customers.duplicates.compare')}</Button>
                    : <Badge variant="secondary">{t('customers.duplicates.oldest')}</Badge>}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {data.items.length > 0 && <PaginationBar pagination={data.pagination} onPageChange={setPage} />}
      {pair && <MergeCustomersDialog customer={pair.first} other={pair.other} onClose={() => setPair(null)} />}
    </div>
  )
}
