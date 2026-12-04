import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { HOT_DEALS_LIMIT, useFlashSales, type HotDealsConfig } from '@/features/storefront/hot-deals'
import { useT } from '@/i18n/use-i18n'

const ALL = 'all'
const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i)

/** Config of the `hot_deals` homepage section. */
export function HotDealsFields({ config, onChange, errors }: { config: HotDealsConfig; onChange: (config: HotDealsConfig) => void; errors: Record<string, string> }) {
  const t = useT()
  const flash = useFlashSales()
  const current = config.promotion_id
  const missing = current !== null && !flash.isPending && !flash.items.some((p) => p.id === current)

  let hint = t('storeAdmin.hotDeals.hint')
  if (!flash.allowed) hint = t('storeAdmin.hotDeals.noAccess')
  else if (flash.error) hint = t('storeAdmin.hotDeals.loadFailed')
  else if (!flash.isPending && flash.items.length === 0) hint = t('storeAdmin.hotDeals.none')
  else if (current) hint = t('storeAdmin.hotDeals.one')

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField label={t('storeAdmin.hotDeals.flashSale')} error={errors['config.promotion_id']} hint={hint} className="sm:col-span-2">
        <Select value={current ?? ALL} onValueChange={(v) => onChange({ ...config, promotion_id: v === ALL ? null : v })}>
          <SelectTrigger className="w-full sm:w-96" aria-label={t('storeAdmin.hotDeals.flashSale')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('storeAdmin.hotDeals.all')}</SelectItem>
            {flash.items.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            {missing && current && <SelectItem value={current}>{t('storeAdmin.hotDeals.inactive')}</SelectItem>}
          </SelectContent>
        </Select>
      </FormField>
      <FormField label={t('storeAdmin.catalog.numberProducts')} error={errors['config.limit']}>
        <Select value={String(config.limit)} onValueChange={(v) => onChange({ ...config, limit: Number(v) })}>
          <SelectTrigger className="w-full" aria-label={t('storeAdmin.catalog.numberProducts')}><SelectValue /></SelectTrigger>
          <SelectContent>{range(HOT_DEALS_LIMIT.min, HOT_DEALS_LIMIT.max).map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
        </Select>
      </FormField>
      <FormField label={t('storeAdmin.catalog.viewAll')} error={errors['config.view_all_url']} hint={t('storeAdmin.hotDeals.viewAllHint')}>
        <Input spellCheck={false} maxLength={255} value={config.view_all_url ?? ''} onChange={(e) => onChange({ ...config, view_all_url: e.target.value || null })} />
      </FormField>
    </div>
  )
}

/** "All flash sales" or the chosen promotion's name, for the homepage section list. */
export function HotDealsSummary({ config }: { config: HotDealsConfig }) {
  const t = useT()
  const flash = useFlashSales()
  if (!config.promotion_id) return <> · {t('storeAdmin.hotDeals.all')}</>
  const name = flash.items.find((p) => p.id === config.promotion_id)?.name
  return <> · {name ?? t('storeAdmin.hotDeals.onePromotion')}</>
}
