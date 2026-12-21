import { Link, useParams, useSearchParams } from 'react-router'
import { useState } from 'react'
import { ArrowLeftIcon, PencilIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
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

/** One supplier: contact details and (with purchasing access) the catalog of what it sells and its performance. */
export function SupplierPage() {
  const { supplierId } = useParams()
  const can = useCan()
  const me = useAuth()
  const t = useT()
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState(false)
  const { data, error, isPending, refetch } = useSupplierQuery(supplierId)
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
        {/* SU-08: edit here instead of going back to the list (archived suppliers are restored from the list first). */}
        {canManage && !data.archived_at && (
          <Button variant="outline" size="sm" className="ms-auto" onClick={() => setEditing(true)}>
            <PencilIcon data-icon="inline-start" /> {t('supplyChain.supplier.edit')}
          </Button>
        )}
      </div>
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
