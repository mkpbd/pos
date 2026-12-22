import { Link, useParams, useSearchParams } from 'react-router'
import { useState } from 'react'
import { ArrowLeftIcon, FileTextIcon, MailIcon, PencilIcon, PhoneIcon, ShoppingCartIcon, UserIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useSupplierBalancesQuery } from '@/features/purchasing/api'
import { SupplierStatementSheet } from '@/features/purchasing/pages/payment-pages'
import { useSupplierQuery, type Supplier } from '@/features/suppliers/api'
import { SupplierDialog } from '@/features/suppliers/components/supplier-dialog'
import { SUPPLY_PERMISSIONS } from '@/features/supply-chain/api'
import { SupplierCatalog } from '@/features/supply-chain/components/supplier-catalog'
import { SupplierBillsTab } from '@/features/supply-chain/components/supplier-bills-tab'
import { SupplierPerformanceTab } from '@/features/supplier-performance/components/supplier-performance-tab'
import { useI18n, useT } from '@/i18n/use-i18n'

const SECONDARY_TABS = ['bills', 'performance', 'details'] as const

function Details({ supplier, currency }: { supplier: Supplier; currency: string | undefined }) {
  const { t, money } = useI18n()
  const rows: [string, string | null][] = [
    [t('supplyChain.supplier.contactPerson'), supplier.contact_person],
    [t('supplyChain.supplier.phone'), supplier.phone],
    [t('supplyChain.supplier.email'), supplier.email],
    [t('supplyChain.supplier.bin'), supplier.tax_number],
    [t('supplyChain.supplier.paymentTerms'), supplier.payment_terms_days ? t('supplyChain.supplier.termsDays', { days: String(supplier.payment_terms_days) }) : t('supplyChain.supplier.cash')],
    [t('supplyChain.supplier.openingBalance'), money(supplier.opening_balance, currency)],
    [t('supplyChain.supplier.address'), supplier.address],
    [t('supplyChain.supplier.notes'), supplier.notes],
  ]
  return (
    <Card>
      <CardContent className="grid gap-3 pt-6 text-sm sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label}>
            <div className="text-muted-foreground">{label}</div>
            <div className="font-medium whitespace-pre-line">{value || '—'}</div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

/** UX-SU-02: how to reach the supplier, on every tab; the phone and e-mail open the phone or mail app. */
function ContactLine({ supplier }: { supplier: Supplier }) {
  const t = useT()
  const phone = supplier.phone?.replace(/[^\d+]/g, '')
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label={t('supplyChain.supplier.contact')}>
      {supplier.contact_person && <li className="flex items-center gap-1"><UserIcon className="size-4" aria-hidden /> {supplier.contact_person}</li>}
      {supplier.phone && (
        <li><a href={`tel:${phone}`} className="flex items-center gap-1 text-foreground underline-offset-4 hover:underline"><PhoneIcon className="size-4" aria-hidden /> {supplier.phone}</a></li>
      )}
      {supplier.email && (
        <li className="min-w-0"><a href={`mailto:${supplier.email}`} className="flex items-center gap-1 text-foreground underline-offset-4 hover:underline"><MailIcon className="size-4" aria-hidden /> <span className="truncate">{supplier.email}</span></a></li>
      )}
      <li>{t('supplyChain.supplier.paymentTerms')}: {supplier.payment_terms_days ? t('supplyChain.supplier.termsDays', { days: String(supplier.payment_terms_days) }) : t('supplyChain.supplier.cash')}</li>
    </ul>
  )
}

/** One supplier: contact details and (with purchasing access) the catalog of what it sells and its performance. */
export function SupplierPage() {
  const { supplierId } = useParams()
  const can = useCan()
  const me = useAuth()
  const { t, money } = useI18n()
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState(false)
  const [statement, setStatement] = useState(false)
  const { data, error, isPending, refetch } = useSupplierQuery(supplierId)
  // UX-SU-03: what is owed, from the server as on the list.
  const canViewAccounts = can('purchases.view')
  const balances = useSupplierBalancesQuery(data ? [data.id] : [], canViewAccounts)
  const balance = data ? balances.data?.[data.id] : undefined
  const canCatalog = can(SUPPLY_PERMISSIONS.viewPurchasing)
  const canManage = can('suppliers.manage')
  const currency = me.organization?.base_currency
  const requested = params.get('tab')
  const tab = !canCatalog ? 'details' : (SECONDARY_TABS as readonly string[]).includes(requested ?? '') ? (requested as string) : 'catalog'

  if (isPending) return <LoadingState rows={6} label={t('supplyChain.supplier.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="icon" aria-label={t('supplyChain.supplier.back')}><Link to="/suppliers"><ArrowLeftIcon /></Link></Button>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{data.name}</h1>
        <span className="font-mono text-sm text-muted-foreground">{data.code}</span>
        {data.archived_at ? <Badge variant="outline">{t('supplyChain.supplier.archived')}</Badge> : !data.is_active && <Badge variant="outline">{t('supplyChain.inactive')}</Badge>}
        <div className="ms-auto flex flex-wrap gap-2">
          {canViewAccounts && (
            <Button variant="outline" size="sm" onClick={() => setStatement(true)}>
              <FileTextIcon data-icon="inline-start" /> {t('supplyChain.supplier.statement')}
            </Button>
          )}
          {/* UX-SU-04: the new order starts with this supplier; nothing is created until it is saved. */}
          {can('purchases.manage') && data.is_active && !data.archived_at && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/purchasing/orders/new?supplier_id=${data.id}`}><ShoppingCartIcon data-icon="inline-start" /> {t('supplyChain.supplier.newOrder')}</Link>
            </Button>
          )}
          {/* SU-08: edit here instead of going back to the list (archived suppliers are restored from the list first). */}
          {canManage && !data.archived_at && (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
              <PencilIcon data-icon="inline-start" /> {t('supplyChain.supplier.edit')}
            </Button>
          )}
        </div>
      </div>
      <div className="-mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <ContactLine supplier={data} />
        {canViewAccounts && (
          <div className="text-sm" role="status">
            <span className="text-muted-foreground">{t('supplyChain.supplier.balanceOwed')}: </span>
            <span className="font-mono font-semibold">{balance !== undefined ? money(balance, currency) : '…'}</span>
          </div>
        )}
      </div>
      {canViewAccounts && <SupplierStatementSheet supplierId={statement ? data.id : null} onOpenChange={(o) => !o && setStatement(false)} />}
      {canManage && !data.archived_at && <SupplierDialog supplier={data} open={editing} onOpenChange={setEditing} />}
      {canCatalog ? (
        <Tabs value={tab} onValueChange={(v) => setParams(v === 'catalog' ? {} : { tab: v }, { replace: true })}>
          <TabsList>
            <TabsTrigger value="catalog">{t('supplyChain.supplier.tab.catalog')}</TabsTrigger>
            <TabsTrigger value="bills">{t('supplyChain.supplier.tab.bills')}</TabsTrigger>
            <TabsTrigger value="performance">{t('supplyChain.supplier.tab.performance')}</TabsTrigger>
            <TabsTrigger value="details">{t('supplyChain.supplier.tab.details')}</TabsTrigger>
          </TabsList>
          <TabsContent value="catalog" className="pt-4">
            <SupplierCatalog supplierId={data.id} supplierName={data.name} currency={currency} />
          </TabsContent>
          <TabsContent value="bills" className="pt-4">
            {tab === 'bills' && <SupplierBillsTab supplierId={data.id} currency={currency} />}
          </TabsContent>
          <TabsContent value="performance" className="pt-4">
            {tab === 'performance' && <SupplierPerformanceTab supplierId={data.id} />}
          </TabsContent>
          <TabsContent value="details" className="pt-4">
            <Details supplier={data} currency={currency} />
          </TabsContent>
        </Tabs>
      ) : (
        <Details supplier={data} currency={currency} />
      )}
    </div>
  )
}
