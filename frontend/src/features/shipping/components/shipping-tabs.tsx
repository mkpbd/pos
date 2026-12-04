import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import type { SectionTab } from '@/features/inventory/sections'
import { useT } from '@/i18n/use-i18n'

const SHIPPING_TABS: SectionTab[] = [
  { to: '/storefront/shipping', label: 'nav.tab.shipping.zones' },
  { to: '/storefront/shipping/couriers', label: 'nav.tab.shipping.couriers' },
]

/** Zones/methods and couriers: the two halves of the shipping settings, each with its own URL. */
export function ShippingTabs() {
  const t = useT()
  return <SectionTabs tabs={SHIPPING_TABS} label={t('shipping.tabsLabel')} />
}
