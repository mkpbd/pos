import { BookOpenIcon, PaletteIcon, SettingsIcon, SparklesIcon, TruckIcon, type LucideIcon } from 'lucide-react'
import type { SectionTab } from '@/features/inventory/sections'
import type { AdminMessageKey } from '@/i18n/types'

/** UX2: the Online store pages by what they are for. `ai`: listed only while AI is on for the organization. */
export type StorefrontGroup = { key: string; label: AdminMessageKey; icon: LucideIcon; ai?: boolean; pages: SectionTab[] }

export const STOREFRONT_GROUPS: StorefrontGroup[] = [
  {
    key: 'settings',
    label: 'nav.tab.storefront.group.settings',
    icon: SettingsIcon,
    pages: [
      { to: '/storefront', label: 'nav.tab.storefront.settings', permission: 'storefront.view' },
      { to: '/storefront/redirects', label: 'nav.tab.storefront.redirects', permission: 'storefront.manage' },
    ],
  },
  {
    key: 'design',
    label: 'nav.tab.storefront.group.design',
    icon: PaletteIcon,
    pages: [
      { to: '/storefront/theme', label: 'nav.tab.storefront.theme', permission: 'storefront.view' },
      { to: '/storefront/menus', label: 'nav.tab.storefront.menus', permission: 'storefront.view' },
      { to: '/storefront/homepage', label: 'nav.tab.storefront.homepage', permission: 'storefront.view' },
      { to: '/storefront/product-groups', label: 'nav.tab.storefront.productGroups', permission: 'storefront.view' },
      { to: '/storefront/pages', label: 'nav.tab.storefront.pages', permission: 'storefront.view' },
      { to: '/storefront/banners', label: 'nav.tab.storefront.banners', permission: 'storefront.view' },
      { to: '/storefront/festivals', label: 'nav.tab.storefront.festivals', permission: 'storefront.view' },
    ],
  },
  {
    key: 'catalogue',
    label: 'nav.tab.storefront.group.catalogue',
    icon: BookOpenIcon,
    pages: [
      { to: '/storefront/categories', label: 'nav.tab.storefront.categories', permission: 'online_catalog.view' },
      { to: '/storefront/brands', label: 'nav.tab.storefront.brands', permission: 'online_catalog.view' },
      { to: '/storefront/size-guides', label: 'nav.tab.storefront.sizeGuides', permission: 'online_catalog.view' },
    ],
  },
  {
    key: 'delivery',
    label: 'nav.tab.storefront.group.delivery',
    icon: TruckIcon,
    pages: [
      { to: '/storefront/shipping', label: 'nav.tab.shipping.zones', permission: 'shipping.manage' },
      { to: '/storefront/shipping/couriers', label: 'nav.tab.shipping.couriers', permission: 'shipping.manage' },
      { to: '/storefront/shipping/pickup-points', label: 'nav.tab.shipping.pickupPoints', permission: 'shipping.manage' },
      { to: '/storefront/payments', label: 'nav.tab.storefront.payments', permission: 'payment_gateways.manage' },
    ],
  },
  {
    key: 'ai',
    label: 'nav.tab.storefront.group.ai',
    icon: SparklesIcon,
    ai: true,
    pages: [
      // AI2a, AI2b.
      { to: '/storefront/ai', label: 'nav.tab.storefront.ai', permission: 'online_catalog.view' },
      { to: '/storefront/assistant', label: 'nav.tab.storefront.assistant', permission: 'storefront.manage' },
    ],
  },
]

/** The group whose page is at (or above) this address: the longest matching path wins, as every path starts with /storefront. */
export function storefrontGroupOf(pathname: string, groups: StorefrontGroup[]): StorefrontGroup | undefined {
  const depth = (group: StorefrontGroup) =>
    Math.max(0, ...group.pages.filter((page) => pathname === page.to || pathname.startsWith(`${page.to}/`)).map((page) => page.to.length))
  return groups.filter((group) => depth(group) > 0).sort((a, b) => depth(b) - depth(a))[0]
}
