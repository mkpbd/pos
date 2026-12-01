import type { SectionTab } from '@/features/inventory/sections'

export const STOREFRONT_TABS: SectionTab[] = [
  { to: '/storefront', label: 'nav.tab.storefront.settings', permission: 'storefront.view' },
  { to: '/storefront/theme', label: 'nav.tab.storefront.theme', permission: 'storefront.view' },
  { to: '/storefront/menus', label: 'nav.tab.storefront.menus', permission: 'storefront.view' },
  { to: '/storefront/homepage', label: 'nav.tab.storefront.homepage', permission: 'storefront.view' },
  { to: '/storefront/pages', label: 'nav.tab.storefront.pages', permission: 'storefront.view' },
  { to: '/storefront/festivals', label: 'nav.tab.storefront.festivals', permission: 'storefront.view' },
  { to: '/storefront/banners', label: 'nav.tab.storefront.banners', permission: 'storefront.view' },
  { to: '/storefront/shipping', label: 'nav.tab.storefront.shipping', permission: 'shipping.manage' },
  { to: '/storefront/payments', label: 'nav.tab.storefront.payments', permission: 'payment_gateways.manage' },
  { to: '/storefront/categories', label: 'nav.tab.storefront.categories', permission: 'online_catalog.view' },
  { to: '/storefront/brands', label: 'nav.tab.storefront.brands', permission: 'online_catalog.view' },
  { to: '/storefront/size-guides', label: 'nav.tab.storefront.sizeGuides', permission: 'online_catalog.view' },
  { to: '/storefront/redirects', label: 'nav.tab.storefront.redirects', permission: 'storefront.manage' },
]

/** AI2a: Online store → AI help; listed only while AI is on for the organization (see StorefrontHeader). */
export const STOREFRONT_AI_TAB: SectionTab = { to: '/storefront/ai', label: 'nav.tab.storefront.ai', permission: 'online_catalog.view' }

/** AI2b: Online store → Assistant; listed only while AI is on for the organization (see StorefrontHeader). */
export const STOREFRONT_ASSISTANT_TAB: SectionTab = { to: '/storefront/assistant', label: 'nav.tab.storefront.assistant', permission: 'storefront.manage' }
