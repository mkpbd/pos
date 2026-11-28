import type { LucideIcon } from 'lucide-react'
import { ActivityIcon, SparklesIcon, ChartColumnIcon, LayoutDashboardIcon, BadgePercentIcon, MegaphoneIcon, MessageSquareTextIcon, MonitorSmartphoneIcon, BanknoteIcon, BoxesIcon, BuildingIcon, Building2Icon, ClipboardListIcon, ContactIcon, FileTextIcon, GiftIcon, GlobeIcon, HandCoinsIcon, ImagesIcon, LandmarkIcon, PackageIcon, PackageXIcon, PhoneOffIcon, ReceiptIcon, ReceiptTextIcon, ScanBarcodeIcon, ScrollTextIcon, ShieldCheckIcon, ShoppingBagIcon, ShoppingCartIcon, StarIcon, StoreIcon, TagsIcon, TicketIcon, TruckIcon, Undo2Icon, UsersIcon, WalletIcon } from 'lucide-react'
import type { CurrentUser } from '@/features/auth/types'

export type NavItem = {
  to: string
  label: string
  icon: LucideIcon
  /** Permission required to see the entry, or any of a list (mirrors the route guard and the API). */
  permission?: string | string[]
  /** Platform-admin only. */
  platform?: boolean
  /** Hidden for users holding any of these (they reach the page through another entry). */
  unless?: string[]
}

/**
 * Sidebar entries. A module is listed here only once its pages are backed by
 * working API endpoints — no placeholder links.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboardIcon, permission: 'dashboard.view' },
  { to: '/pos', label: 'POS Terminal', icon: ScanBarcodeIcon, permission: 'pos.sell' },
  { to: '/sales', label: 'Sales', icon: ReceiptTextIcon, permission: 'sales.view' },
  { to: '/web-orders', label: 'Web orders', icon: ShoppingBagIcon, permission: 'web_orders.view' },
  { to: '/web-returns', label: 'Web returns', icon: PackageXIcon, permission: 'web_orders.view' },
  // BD1b: numbers that may not order with cash on delivery.
  { to: '/web-orders/blocked-numbers', label: 'Blocked numbers', icon: PhoneOffIcon, permission: 'web_orders.view' },
  { to: '/cod-remittances', label: 'COD remittances', icon: BanknoteIcon, permission: 'web_orders.remit' },
  { to: '/promotions', label: 'Promotions', icon: BadgePercentIcon, permission: 'promotions.view' },
  // P2a campaigns / short links (marketing.view), P2b social posts / product feeds (social.view).
  { to: '/marketing', label: 'Marketing', icon: MegaphoneIcon, permission: ['marketing.view', 'social.view'] },
  { to: '/reviews', label: 'Reviews', icon: StarIcon, permission: 'reviews.view' },
  { to: '/returns', label: 'Returns', icon: Undo2Icon, permission: 'returns.view' },
  { to: '/cash-registers', label: 'Cash registers', icon: WalletIcon, permission: ['cash_registers.view', 'cash_registers.operate', 'cash_registers.manage'] },
  { to: '/payments', label: 'Payments', icon: HandCoinsIcon, permission: 'payments.view' },
  { to: '/expenses', label: 'Expenses', icon: ReceiptIcon, permission: 'expenses.view' },
  // ACC1: chart of accounts, journals, ledger, opening balances and posting settings.
  { to: '/accounting', label: 'Accounting', icon: LandmarkIcon, permission: 'accounting.view' },
  { to: '/reports', label: 'Reports', icon: ChartColumnIcon, permission: ['reports.view', 'reports.financial', 'accounting.view'] },
  // Shown with the permission even when AI is off: the insight facts are deterministic (Phase 8).
  { to: '/ai', label: 'AI Insights', icon: SparklesIcon, permission: ['ai.insights', 'ai.ask'] },
  { to: '/products', label: 'Products', icon: PackageIcon, permission: 'products.view' },
  { to: '/catalog', label: 'Catalog', icon: TagsIcon, permission: 'products.view' },
  { to: '/inventory', label: 'Inventory', icon: BoxesIcon, permission: 'inventory.view' },
  { to: '/purchasing/orders', label: 'Purchasing', icon: ShoppingCartIcon, permission: 'purchases.view' },
  // Requesters and approvers without purchases.view (SC2); others reach requisitions from Purchasing.
  { to: '/purchasing/requisitions', label: 'Requisitions', icon: ClipboardListIcon, permission: ['purchases.request', 'purchases.approve', 'purchases.approve_high'], unless: ['purchases.view'] },
  { to: '/customers', label: 'Customers', icon: ContactIcon, permission: 'customers.view' },
  { to: '/suppliers', label: 'Suppliers', icon: TruckIcon, permission: 'suppliers.view' },
  { to: '/loyalty', label: 'Loyalty', icon: GiftIcon, permission: ['loyalty.view', 'loyalty.manage'] },
  // POS1b: gift cards sold at the till, vouchers and credit notes.
  { to: '/gift-cards', label: 'Gift cards', icon: TicketIcon, permission: 'gift_cards.view' },
  { to: '/storefront', label: 'Online store', icon: GlobeIcon, permission: 'storefront.view' },
  { to: '/content', label: 'Content', icon: FileTextIcon, permission: ['cms.manage', 'forms.view'] },
  { to: '/media', label: 'Media library', icon: ImagesIcon, permission: 'media.manage' },
  { to: '/branches', label: 'Branches', icon: StoreIcon, permission: 'branches.view' },
  { to: '/users', label: 'Users', icon: UsersIcon, permission: 'users.view' },
  { to: '/roles', label: 'Roles & permissions', icon: ShieldCheckIcon, permission: 'roles.view' },
  { to: '/organization', label: 'Organization', icon: BuildingIcon, permission: ['organization.view', 'ai.manage'] },
  // BD1a: SMS gateway, order message templates and the message log.
  { to: '/settings/sms', label: 'SMS', icon: MessageSquareTextIcon, permission: 'sms.view' },
  // POS1a: till devices for PIN sign-in.
  { to: '/settings/tills', label: 'Tills', icon: MonitorSmartphoneIcon, permission: 'pos.terminals.manage' },
  { to: '/audit-log', label: 'Audit log', icon: ScrollTextIcon, permission: 'audit.view' },
  { to: '/platform/organizations', label: 'All organizations', icon: Building2Icon, platform: true },
  { to: '/system-status', label: 'System status', icon: ActivityIcon },
]

export function visibleNavItems(me: CurrentUser): NavItem[] {
  const isPlatform = me.user.is_platform_admin

  return NAV_ITEMS.filter((item) => {
    if (item.platform) return isPlatform
    if (item.unless && (isPlatform || item.unless.some((p) => me.permissions.includes(p)))) return false
    // Tenant pages need an organization; platform admins without one only see platform pages.
    if (item.permission && !me.organization) return false
    const required = item.permission === undefined ? [] : Array.isArray(item.permission) ? item.permission : [item.permission]
    return required.length === 0 || isPlatform || required.some((p) => me.permissions.includes(p))
  })
}

/**
 * Where "/" lands: the first sidebar entry, except that till staff — who can sell but run no
 * reports — stay on the POS terminal even though they may open the dashboard.
 */
export function homePath(me: CurrentUser): string {
  const items = visibleNavItems(me)
  const can = (p: string) => me.user.is_platform_admin || me.permissions.includes(p)
  const tillOnly = can('pos.sell') && !can('reports.view') && !can('reports.financial')
  if (tillOnly && items.some((i) => i.to === '/pos')) return '/pos'
  return items[0]?.to ?? '/profile'
}
