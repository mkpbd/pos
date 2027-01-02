import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArchiveIcon, ArchiveRestoreIcon, ArrowLeftIcon, BanknoteIcon, MergeIcon, MessageCircleIcon, MoreHorizontalIcon, PencilIcon, PhoneIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageFields, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { DEFAULT_CREDIT_DAYS, useArchiveCustomerMutation, useCustomerGroupsQuery, useCustomerQuery, type Customer } from '@/features/customers/api'
import { LoyaltyTab, StatementTab } from '@/features/customers/components/customer-account-sheet'
import { CustomerDialog } from '@/features/customers/components/customer-dialog'
import { CustomerNotes } from '@/features/customers/components/customer-notes'
import { CustomerTimeline } from '@/features/customers/components/customer-timeline'
import { MergeCustomersDialog } from '@/features/customers/components/merge-customers-dialog'
import { OnlineAccountCard } from '@/features/customers/components/online-account-card'
import { ReceivePaymentDialog } from '@/features/customers/components/receive-payment-dialog'
import { StoreCreditCard } from '@/features/customers/components/store-credit-card'
import { WebActivityCard } from '@/features/customers/components/web-activity-card'
import { useLoyaltyBalancesQuery, useLoyaltySettingsQuery } from '@/features/loyalty/api'
import { whatsappNumber } from '@/features/web-orders/order-shortcuts'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { isZeroDecimal } from '@/lib/money'
import { useBackTo } from '@/lib/use-url-filters'
import { cn } from '@/lib/utils'

/** A label and its value. The `<div>` around them is the item's own: a page design sets its width there. */
function Value({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children || '—'}</dd>
    </div>
  )
}

/** One of the figures at the top. */
function Figure({ label, children, warn = false }: { label: string; children: React.ReactNode; warn?: boolean }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('font-mono text-lg font-semibold', warn && 'text-amber-700 dark:text-amber-400')}>{children}</div>
    </div>
  )
}

function Details({ c, currency }: { c: Customer; currency?: string }) {
  const { t, money, date } = useI18n()
  return (
    <PageFields as="dl" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <PageItem id="phone">{(words) => <Value label={words(t('customers.form.phone'))}><span className="font-mono">{c.phone}</span></Value>}</PageItem>
      <PageItem id="email">{(words) => <Value label={words(t('customers.form.email'))}>{c.email}</Value>}</PageItem>
      <PageItem id="tax_number">{(words) => <Value label={words(t('customers.form.bin'))}>{c.tax_number}</Value>}</PageItem>
      <PageItem id="date_of_birth">{(words) => <Value label={words(t('customers.form.dateOfBirth'))}>{c.date_of_birth && date(c.date_of_birth)}</Value>}</PageItem>
      <PageItem id="group">{(words) => <Value label={words(t('customers.form.group'))}>{c.group?.name}</Value>}</PageItem>
      <PageItem id="credit_limit">{(words) => <Value label={words(t('customers.form.creditLimit'))}>{isZeroDecimal(c.credit_limit) ? t('customers.noCredit') : (
        <>
          <span className="font-mono">{money(c.credit_limit, currency)}</span>
          {c.credit_limit_from === 'group' && ` · ${t('customers.credit.fromGroup')}`}
          {` · ${t('customers.credit.days', { days: String(c.group?.credit_days ?? DEFAULT_CREDIT_DAYS) })}`}
        </>
      )}</Value>}</PageItem>
      <PageItem id="opening_balance">{(words) => <Value label={words(t('customers.page.openingBalance'))}><span className="font-mono">{money(c.opening_balance, currency)}</span></Value>}</PageItem>
      <PageItem id="joined">{(words) => <Value label={words(t('customers.page.joined'))}>{c.created_at && date(c.created_at)}</Value>}</PageItem>
      <PageItem id="address">{(words) => <Value label={words(t('customers.form.address'))}>{c.address}</Value>}</PageItem>
      <PageItem id="notes">{(words) => <Value label={words(t('customers.form.notes'))}>{c.notes && <span className="whitespace-pre-line">{c.notes}</span>}</Value>}</PageItem>
    </PageFields>
  )
}

/** CU1b: /customers/:customerId — one customer: figures, one timeline, statement, points, online side and staff notes. */
export function CustomerPage() {
  const { customerId = '' } = useParams()
  const backTo = useBackTo('/customers')
  const me = useAuth()
  const can = useCan()
  const { t, money, date } = useI18n()
  const currency = me.organization?.base_currency
  const canManage = can('customers.manage')
  const canCollect = can('payments.collect')
  const canStatement = can('sales.view') || can('payments.view')
  const { data: c, error, isPending, refetch } = useCustomerQuery(customerId)
  const groups = useCustomerGroupsQuery()
  const archive = useArchiveCustomerMutation()
  const loyaltyOn = useLoyaltySettingsQuery().data?.is_enabled === true
  const points = useLoyaltyBalancesQuery(customerId ? [customerId] : [], loyaltyOn).data?.[customerId]
  const [editing, setEditing] = useState(false)
  const [receiving, setReceiving] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [merging, setMerging] = useState(false)
  const navigate = useNavigate()

  const archived = !!c?.archived_at
  const chat = whatsappNumber(c?.phone ?? null)
  const restore = () => c && archive.mutate({ id: c.id, restore: true }, { onSuccess: () => toast.success(t('customers.restored', { name: c.name })), onError: (e) => toast.error(errorMessage(e)) })
  const credit = c?.store_credit_balance

  return (
    <PageLayout className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        title={c?.name ?? t('customers.title')}
        description={c ? [c.code, c.phone].filter(Boolean).join(' · ') : undefined}
        actions={
          <>
            <PageItem id="back">{(words) => <Button variant="ghost" asChild><Link to={backTo}><ArrowLeftIcon data-icon="inline-start" /> {words(t('customers.page.back'))}</Link></Button>}</PageItem>
            {c && canCollect && !archived && <PageItem id="receive">{(words) => <Button variant="outline" onClick={() => setReceiving(true)}><BanknoteIcon data-icon="inline-start" /> {words(t('customers.statement.receive'))}</Button>}</PageItem>}
            {c && canManage && !archived && <PageItem id="edit">{(words) => <Button variant="outline" onClick={() => setEditing(true)}><PencilIcon data-icon="inline-start" /> {words(t('customers.page.edit'))}</Button>}</PageItem>}
            {c && (c.phone || chat || (canManage && !c.merged_into)) && (
              <PageItem id="more">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label={t('customers.more', { name: c.name })}><MoreHorizontalIcon /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-max">
                    {c.phone && <DropdownMenuItem asChild><a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}><PhoneIcon /> {t('customers.call')}</a></DropdownMenuItem>}
                    {chat && <DropdownMenuItem asChild><a href={`https://wa.me/${chat}`} target="_blank" rel="noopener noreferrer"><MessageCircleIcon /> WhatsApp</a></DropdownMenuItem>}
                    {canManage && !c.merged_into && (
                      <>
                        {(c.phone || chat) && <DropdownMenuSeparator />}
                        {!archived && <DropdownMenuItem onSelect={() => setMerging(true)}><MergeIcon /> {t('customers.merge.item')}</DropdownMenuItem>}
                        {archived
                          ? <DropdownMenuItem onSelect={restore}><ArchiveRestoreIcon /> {t('customers.restoreItem')}</DropdownMenuItem>
                          : <DropdownMenuItem onSelect={() => setArchiving(true)}><ArchiveIcon /> {t('customers.archiveItem')}</DropdownMenuItem>}
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </PageItem>
            )}
          </>
        }
      />
      {isPending ? (
        <PagePart id="timeline"><LoadingState rows={4} label={t('customers.page.loading')} /></PagePart>
      ) : error ? (
        <PagePart id="timeline"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
      ) : (
        <>
          <PagePart id="status">
            <PageItems className="flex flex-wrap items-center gap-2">
              <PageItem id="status">
                {archived ? <Badge variant="outline">{t('customers.archived')}</Badge> : <Badge variant={c.is_active ? 'success' : 'outline'}>{c.is_active ? t('customers.active') : t('customers.inactive')}</Badge>}
              </PageItem>
              {/* CU1c: the page of a merged duplicate leads to the customer who was kept. */}
              {c.merged_into && <Link to={`/customers/${c.merged_into.id}`} className="text-sm font-medium underline underline-offset-4">{t('customers.merge.mergedInto', { name: c.merged_into.name, code: c.merged_into.code })}</Link>}
              {c.group && <PageItem id="group"><Badge variant="secondary">{c.group.name}</Badge></PageItem>}
              {c.has_online_account && <PageItem id="online"><Badge variant="outline">{t('customers.page.onlineAccount')}</Badge></PageItem>}
              {c.created_at && <PageItem id="joined"><span className="text-sm text-muted-foreground">{t('customers.page.since', { date: date(c.created_at, { month: 'short', year: 'numeric' }) })}</span></PageItem>}
            </PageItems>
          </PagePart>

          {(c.figures || (loyaltyOn && points !== undefined) || (credit !== undefined && credit !== null)) && (
            <PagePart id="figures">
              <PageItems className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {c.figures && (
                  <>
                    <PageItem id="due">{(words) => <Figure label={words(t('customers.col.balance'))} warn={!isZeroDecimal(c.figures!.due) && !c.figures!.due.startsWith('-')}>{money(c.figures!.due, currency)}</Figure>}</PageItem>
                    {c.figures.overdue && !isZeroDecimal(c.figures.overdue) && (
                      <PageItem id="overdue">
                        {(words) => <Figure label={words(t('customers.filter.overdue'))} warn>{money(c.figures!.overdue!, currency)}{c.figures!.pay_by && <span className="block font-sans text-xs font-normal text-muted-foreground">{t('customers.credit.payBy', { date: date(c.figures!.pay_by) })}</span>}</Figure>}
                      </PageItem>
                    )}
                    <PageItem id="total_spent">{(words) => <Figure label={words(t('customers.col.totalSpent'))}>{money(c.figures!.total_spent, currency)}</Figure>}</PageItem>
                    <PageItem id="orders">{(words) => <Figure label={words(t('customers.col.orders'))}>{c.figures!.orders_count}</Figure>}</PageItem>
                    <PageItem id="last_purchase">{(words) => <Figure label={words(t('customers.col.lastPurchase'))}>{c.figures!.last_purchase_at ? date(c.figures!.last_purchase_at, { day: 'numeric', month: 'short', year: 'numeric' }) : t('customers.never')}</Figure>}</PageItem>
                  </>
                )}
                {loyaltyOn && points !== undefined && <PageItem id="points">{(words) => <Figure label={words(t('customers.col.points'))}>{points}</Figure>}</PageItem>}
                {credit !== undefined && credit !== null && <PageItem id="store_credit">{(words) => <Figure label={words(t('customers.col.storeCredit'))}>{money(credit, currency)}</Figure>}</PageItem>}
              </PageItems>
            </PagePart>
          )}

          <PageLayout className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <Tabs defaultValue="timeline" className="min-w-0">
              <PagePart id="profile_tabs">
                <TabsList className="flex-wrap">
                  <InDesignOrder>
                    <PageItem id="timeline">{(words) => <TabsTrigger value="timeline">{words(t('customers.page.tab.timeline'))}</TabsTrigger>}</PageItem>
                    {canStatement && <PageItem id="statement">{(words) => <TabsTrigger value="statement">{words(t('customers.sheet.statement'))}</TabsTrigger>}</PageItem>}
                    <PageItem id="loyalty">{(words) => <TabsTrigger value="loyalty">{words(t('customers.sheet.loyalty'))}</TabsTrigger>}</PageItem>
                    <PageItem id="online">{(words) => <TabsTrigger value="online">{words(t('customers.page.tab.online'))}</TabsTrigger>}</PageItem>
                    <PageItem id="details">{(words) => <TabsTrigger value="details">{words(t('customers.page.tab.details'))}</TabsTrigger>}</PageItem>
                  </InDesignOrder>
                </TabsList>
              </PagePart>
              <TabsContent value="timeline" className="pt-4"><PagePart id="timeline"><CustomerTimeline customerId={c.id} /></PagePart></TabsContent>
              {canStatement && <TabsContent value="statement" className="pt-4"><PagePart id="statement"><StatementTab customer={c} currency={currency} /></PagePart></TabsContent>}
              <TabsContent value="loyalty" className="pt-4"><PagePart id="loyalty"><LoyaltyTab customer={c} currency={currency} /></PagePart></TabsContent>
              <TabsContent value="online" className="pt-4">
                <PagePart id="online">
                  <div className="flex flex-col gap-4">
                    <OnlineAccountCard customerId={c.id} />
                    <WebActivityCard customerId={c.id} />
                  </div>
                </PagePart>
              </TabsContent>
              <TabsContent value="details" className="pt-4"><PagePart id="details"><Details c={c} currency={currency} /></PagePart></TabsContent>
            </Tabs>
            {/* The notes and store credit of a merged duplicate are with the customer who was kept. */}
            {!c.merged_into && (
              <aside className="flex flex-col gap-4">
                <PagePart id="notes"><CustomerNotes customerId={c.id} /></PagePart>
                {can('store_credit.view') && <PagePart id="store_credit"><StoreCreditCard customer={c} /></PagePart>}
              </aside>
            )}
          </PageLayout>

          {canManage && (
            <CustomerDialog open={editing} onOpenChange={setEditing} customer={c} groups={groups.data ?? []} canSetTerms={canManage} currency={currency} />
          )}
          {merging && <MergeCustomersDialog customer={c} onClose={() => setMerging(false)} onMerged={(kept) => kept.id !== c.id && void navigate(`/customers/${kept.id}`)} />}
          {canCollect && <ReceivePaymentDialog open={receiving} onOpenChange={setReceiving} customer={receiving ? c : null} />}
          <ConfirmDialog
            open={archiving}
            onOpenChange={setArchiving}
            title={t('customers.archiveTitle', { name: c.name })}
            description={
              <>
                {t('customers.archiveDescription')}
                {c.figures && !isZeroDecimal(c.figures.due) && <span className="mt-2 block font-medium text-foreground">{t('customers.archiveDue', { amount: money(c.figures.due, currency) })}</span>}
                {credit && !isZeroDecimal(credit) && <span className="mt-2 block font-medium text-foreground">{t('customers.archiveStoreCredit', { amount: money(credit, currency) })}</span>}
              </>
            }
            confirmLabel={t('customers.archiveConfirm')}
            pending={archive.isPending}
            onConfirm={() => archive.mutate({ id: c.id }, { onSuccess: () => toast.success(t('customers.archivedDone', { name: c.name })), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setArchiving(false) })}
          />
        </>
      )}
    </PageLayout>
  )
}
