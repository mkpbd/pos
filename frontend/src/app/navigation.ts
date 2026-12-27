import type { LucideIcon } from 'lucide-react'
import { ActivityIcon, SparklesIcon, ChartColumnIcon, LayoutDashboardIcon, LayoutTemplateIcon, BadgePercentIcon, MegaphoneIcon, MessagesSquareIcon, MessageSquareTextIcon, MonitorSmartphoneIcon, BanknoteIcon, BoxesIcon, BuildingIcon, Building2Icon, ClipboardListIcon, ContactIcon, ContactRoundIcon, FileTextIcon, GiftIcon, GlobeIcon, HandCoinsIcon, ImagesIcon, LandmarkIcon, PackageCheckIcon, PackageIcon, PackageXIcon, PhoneOffIcon, ReceiptIcon, ReceiptTextIcon, ScanBarcodeIcon, ScrollTextIcon, ShieldCheckIcon, ShoppingBagIcon, ShoppingCartIcon, StarIcon, StoreIcon, TagsIcon, TicketIcon, TruckIcon, Undo2Icon, UsersIcon, WalletIcon, WebhookIcon } from 'lucide-react'
import { effectivePermissions } from '@/features/auth/permissions'
import type { CurrentUser } from '@/features/auth/types'
import type { AdminMessageKey } from '@/i18n/types'

export type NavItem = {
  to: string
  /** Dictionary key of the entry's name (BN1). */
  label: AdminMessageKey
  icon: LucideIcon
  /** Permission required to see the entry, or any of a list (mirrors the route guard and the API). */
  permission?: string | string[]
  /** Platform-admin only. */
  platform?: boolean
  /** U1: only while page designs are switched on for this server (auth/me `app_designs`). */
  appDesigns?: true
  /** LC1a: a live number beside the name. */
  badge?: 'live-chats'
  /** Hidden for users holding any of these (they reach the page through another entry). */
  unless?: string[]
}

/**
 * Sidebar entries. A module is listed here only once its pages are backed by
 * working API endpoints — no placeholder links.
 */
export const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'nav.dashboard', icon: LayoutDashboardIcon, permission: 'dashboard.view' },
  { to: '/pos', label: 'nav.pos', icon: ScanBarcodeIcon, permission: 'pos.sell' },
  { to: '/sales', label: 'nav.sales', icon: ReceiptTextIcon, permission: 'sales.view' },
  { to: '/web-orders', label: 'nav.webOrders', icon: ShoppingBagIcon, permission: 'web_orders.view' },
  { to: '/web-returns', label: 'nav.webReturns', icon: PackageXIcon, permission: 'web_orders.view' },
  // LC1a: shoppers' chats; the number beside it is how many wait.
  { to: '/live-chats', label: 'nav.liveChats', icon: MessagesSquareIcon, permission: 'live_chat.answer', badge: 'live-chats' },
  // BD1b: numbers that may not order with cash on delivery.
  { to: '/web-orders/blocked-numbers', label: 'nav.blockedNumbers', icon: PhoneOffIcon, permission: 'web_orders.view' },
  { to: '/cod-remittances', label: 'nav.codRemittances', icon: BanknoteIcon, permission: 'web_orders.remit' },
  { to: '/promotions', label: 'nav.promotions', icon: BadgePercentIcon, permission: 'promotions.view' },
  // P2a campaigns / short links (marketing.view), P2b social posts / product feeds (social.view).
  { to: '/marketing', label: 'nav.marketing', icon: MegaphoneIcon, permission: ['marketing.view', 'social.view'] },
  { to: '/reviews', label: 'nav.reviews', icon: StarIcon, permission: 'reviews.view' },
  { to: '/returns', label: 'nav.returns', icon: Undo2Icon, permission: 'returns.view' },
  // LAY1: layaways (deposits, goods set aside); the till opens them, sales viewers see them.
  { to: '/layaways', label: 'nav.layaways', icon: PackageCheckIcon, permission: ['pos.sell', 'sales.view'] },
  { to: '/cash-registers', label: 'nav.cashRegisters', icon: WalletIcon, permission: ['cash_registers.view', 'cash_registers.operate', 'cash_registers.manage'] },
  { to: '/payments', label: 'nav.payments', icon: HandCoinsIcon, permission: 'payments.view' },
  { to: '/expenses', label: 'nav.expenses', icon: ReceiptIcon, permission: 'expenses.view' },
  // HR1: employees, attendance, leave, holidays, HR settings (tabs inside follow each permission).
  { to: '/hr', label: 'nav.hr', icon: ContactRoundIcon, permission: ['hr.view', 'hr.manage', 'attendance.view', 'leave.request', 'leave.approve', 'payroll.view'] },
  // ACC1: chart of accounts, journals, ledger, opening balances and posting settings.
  { to: '/accounting', label: 'nav.accounting', icon: LandmarkIcon, permission: 'accounting.view' },
  { to: '/reports', label: 'nav.reports', icon: ChartColumnIcon, permission: ['reports.view', 'reports.financial', 'accounting.view'] },
  // Shown with the permission even when AI is off: the insight facts are deterministic (Phase 8).
  { to: '/ai', label: 'nav.ai', icon: SparklesIcon, permission: ['ai.insights', 'ai.ask'] },
  { to: '/products', label: 'nav.products', icon: PackageIcon, permission: 'products.view' },
  { to: '/catalog', label: 'nav.catalog', icon: TagsIcon, permission: 'products.view' },
  { to: '/inventory', label: 'nav.inventory', icon: BoxesIcon, permission: 'inventory.view' },
  { to: '/purchasing/orders', label: 'nav.purchasing', icon: ShoppingCartIcon, permission: 'purchases.view' },
  // Requesters and approvers without purchases.view (SC2); others reach requisitions from Purchasing.
  { to: '/purchasing/requisitions', label: 'nav.requisitions', icon: ClipboardListIcon, permission: ['purchases.request', 'purchases.approve', 'purchases.approve_high'], unless: ['purchases.view'] },
  { to: '/customers', label: 'nav.customers', icon: ContactIcon, permission: 'customers.view' },
  { to: '/suppliers', label: 'nav.suppliers', icon: TruckIcon, permission: 'suppliers.view' },
  { to: '/loyalty', label: 'nav.loyalty', icon: GiftIcon, permission: ['loyalty.view', 'loyalty.manage'] },
  // POS1b: gift cards sold at the till, vouchers and credit notes.
  { to: '/gift-cards', label: 'nav.giftCards', icon: TicketIcon, permission: 'gift_cards.view' },
  { to: '/storefront', label: 'nav.storefront', icon: GlobeIcon, permission: 'storefront.view' },
  { to: '/content', label: 'nav.content', icon: FileTextIcon, permission: ['cms.manage', 'forms.view'] },
  { to: '/media', label: 'nav.media', icon: ImagesIcon, permission: 'media.manage' },
  { to: '/branches', label: 'nav.branches', icon: StoreIcon, permission: 'branches.view' },
  { to: '/users', label: 'nav.users', icon: UsersIcon, permission: 'users.view' },
  { to: '/roles', label: 'nav.roles', icon: ShieldCheckIcon, permission: 'roles.view' },
  { to: '/organization', label: 'nav.organization', icon: BuildingIcon, permission: ['organization.view', 'ai.manage'] },
  // BD1a: SMS gateway, order message templates and the message log.
  { to: '/settings/sms', label: 'nav.sms', icon: MessageSquareTextIcon, permission: 'sms.view' },
  // WH1: outbound webhooks (sales, web orders, low stock) to other systems.
  { to: '/settings/webhooks', label: 'nav.webhooks', icon: WebhookIcon, permission: 'webhooks.manage' },
  // POS1a: till devices for PIN sign-in.
  { to: '/settings/tills', label: 'nav.tills', icon: MonitorSmartphoneIcon, permission: 'pos.terminals.manage' },
  // U1: how the admin's own pages look (the page builder on admin pages).
  { to: '/page-designs', label: 'nav.pageDesigns', icon: LayoutTemplateIcon, permission: 'app_design.manage', appDesigns: true },
  { to: '/audit-log', label: 'nav.auditLog', icon: ScrollTextIcon, permission: 'audit.view' },
  { to: '/platform/organizations', label: 'nav.platformOrganizations', icon: Building2Icon, platform: true },
  { to: '/system-status', label: 'nav.systemStatus', icon: ActivityIcon },
]

/** AC1: `activeBranchId` picks the branch's permissions for users with roles in specific branches. */
export function visibleNavItems(me: CurrentUser, activeBranchId: string | null = null): NavItem[] {
  const isPlatform = me.user.is_platform_admin
  const permissions = effectivePermissions(me, activeBranchId)

  return NAV_ITEMS.filter((item) => {
    if (item.platform) return isPlatform
    if (item.appDesigns && !me.app_designs) return false
    if (item.unless && (isPlatform || item.unless.some((p) => permissions.includes(p)))) return false
    // Tenant pages need an organization; platform admins without one only see platform pages.
    if (item.permission && !me.organization) return false
    const required = item.permission === undefined ? [] : Array.isArray(item.permission) ? item.permission : [item.permission]
    return required.length === 0 || isPlatform || required.some((p) => permissions.includes(p))
  })
}

/**
 * Where "/" lands: the first sidebar entry, except that till staff — who can sell but run no
 * reports — stay on the POS terminal even though they may open the dashboard.
 */
export function homePath(me: CurrentUser, activeBranchId: string | null = null): string {
  const items = visibleNavItems(me, activeBranchId)
  const permissions = effectivePermissions(me, activeBranchId)
  const can = (p: string) => me.user.is_platform_admin || permissions.includes(p)
  const tillOnly = can('pos.sell') && !can('reports.view') && !can('reports.financial')
  if (tillOnly && items.some((i) => i.to === '/pos')) return '/pos'
  return items[0]?.to ?? '/profile'
}
