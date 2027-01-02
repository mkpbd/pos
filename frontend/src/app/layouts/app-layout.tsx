import { useState } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { MenuIcon, StoreIcon } from 'lucide-react'
import { ThemeToggle } from '@/components/common/theme-toggle'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { BranchSwitcher } from '@/app/layouts/branch-switcher'
import { UserMenu } from '@/app/layouts/user-menu'
import { NotificationBell } from '@/features/notifications/notification-bell'
import { visibleNavItems } from '@/app/navigation'
import { WaitingBadge } from '@/features/live-chat/components/waiting-badge'
import { useTillLockStore } from '@/features/pos/till-lock'
import { useTillViewStore } from '@/features/pos/till-view'
import { useAuth } from '@/features/auth/use-auth'
import { JobsStoppedNotice } from '@/features/system/components/jobs-stopped-notice'
import { useSessionStore } from '@/stores/session-store'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n/use-i18n'

function Brand({ subtitle, className }: { subtitle?: string; className?: string }) {
  const t = useT()
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5', className)}>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white/15">
        <StoreIcon className="size-5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col leading-tight">
        <span className="font-heading text-base font-bold tracking-wide">{t('shell.brand')}</span>
        {subtitle && <span className="truncate text-xs opacity-80">{subtitle}</span>}
      </div>
    </div>
  )
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const me = useAuth()
  const t = useT()
  const { pathname } = useLocation()
  const activeBranchId = useSessionStore((s) => s.activeBranchId)
  const items = visibleNavItems(me, activeBranchId)
  const within = (to: string) => pathname === to || pathname.startsWith(`${to}/`)
  // The most specific entry wins: /web-orders/blocked-numbers lights "Blocked numbers", not "Web orders" too.
  const activeTo = items.filter((item) => within(item.to)).sort((a, b) => b.to.length - a.to.length)[0]?.to

  return (
    <nav aria-label={t('shell.mainNav')} className="flex flex-col gap-0.5 py-3 pr-3">
      {items.map(({ to, label, icon: Icon, badge }) => (
        <Link
          key={to}
          to={to}
          onClick={onNavigate}
          aria-current={to === activeTo ? 'page' : undefined}
          className={cn(
            'group/nav flex items-center gap-1 rounded-md text-xs font-semibold tracking-wide uppercase transition-colors',
            to === activeTo ? 'font-bold text-sidebar-accent-foreground' : 'text-sidebar-foreground hover:text-sidebar-accent-foreground',
          )}
        >
          <span
            className={cn(
              'mx-2.5 flex size-10 shrink-0 items-center justify-center rounded-[5px] transition-colors',
              to === activeTo ? 'bg-sidebar-primary text-sidebar-primary-foreground' : 'group-hover/nav:bg-sidebar-accent',
            )}
          >
            <Icon className="size-5" aria-hidden />
          </span>
          <span className="truncate">{t(label)}</span>
          {badge === 'live-chats' && <WaitingBadge />}
        </Link>
      ))}
    </nav>
  )
}

export function AppLayout() {
  const me = useAuth()
  const t = useT()
  const [mobileOpen, setMobileOpen] = useState(false)
  const { pathname } = useLocation()
  // POS1a: while this cashier's till is locked, every other page leads back to the lock screen on the POS.
  const tillLocked = useTillLockStore((s) => s.lockedUserId === me.user.id)
  // PT1: a full-screen till has no sidebar; the menu (top left) still opens it as a drawer.
  const tillFullScreen = useTillViewStore((s) => s.fullScreen) && pathname === '/pos'
  if (tillLocked && pathname !== '/pos') return <Navigate to="/pos" replace />

  return (
    <div className="min-h-svh bg-canvas text-foreground">
      <header className="sticky top-0 z-20 flex h-topbar items-center bg-topbar text-topbar-foreground shadow-card">
        <div className="hidden h-full w-sidebar shrink-0 items-center px-5 text-topbar-strong md:flex">
          <Brand subtitle={me.organization?.name} />
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-2 px-3 md:px-6 [&_[data-slot=button]:hover]:bg-topbar-accent [&_[data-slot=button]:hover]:text-topbar-hover [&_[data-slot=button][aria-expanded=true]]:bg-topbar-accent [&_[data-slot=button][aria-expanded=true]]:text-topbar-hover">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className={tillFullScreen ? undefined : 'md:hidden'} aria-label={t('shell.openNav')}>
                <MenuIcon />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 gap-0 bg-sidebar p-0 [&>[data-slot=sheet-close]]:top-5 [&>[data-slot=sheet-close]]:text-topbar-strong [&>[data-slot=sheet-close]:hover]:bg-topbar-accent [&>[data-slot=sheet-close]:hover]:text-topbar-hover dark:[&>[data-slot=sheet-close]]:text-topbar-foreground">
              <SheetHeader className="bg-topbar p-4">
                <SheetTitle asChild className="text-topbar-strong">
                  <div>
                    <Brand subtitle={me.organization?.name} />
                  </div>
                </SheetTitle>
              </SheetHeader>
              <SidebarNav onNavigate={() => setMobileOpen(false)} />
            </SheetContent>
          </Sheet>
          <Brand className="hidden text-topbar-strong sm:flex md:hidden" />
          <div className="ml-auto flex min-w-0 items-center gap-1">
            <BranchSwitcher />
            <NotificationBell />
            <ThemeToggle />
            <UserMenu />
          </div>
        </div>
      </header>

      {!tillFullScreen && (
        <aside className="fixed top-topbar bottom-0 left-0 z-10 hidden w-sidebar overflow-y-auto bg-sidebar shadow-card md:block">
          <SidebarNav />
        </aside>
      )}

      <main className={cn('min-w-0 p-4 md:p-6', !tillFullScreen && 'md:ml-sidebar')}>
        {pathname !== '/pos' && <JobsStoppedNotice />}
        <Outlet />
      </main>
    </div>
  )
}
