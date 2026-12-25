import { Link, NavLink, useLocation } from 'react-router'
import { PageHeader } from '@/components/common/page-header'
import { PagePart } from '@/components/common/page-part'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { aiSwitchedOn } from '@/features/online-catalog/ai-help/model'
import { STOREFRONT_GROUPS, storefrontGroupOf } from '@/features/storefront/sections'
import { useT } from '@/i18n/use-i18n'
import { useActiveInView } from '@/lib/use-active-in-view'
import { cn } from '@/lib/utils'

/** UX2: the Online store's groups of pages, and under them the pages of the group you are in. */
function StorefrontNav() {
  const me = useAuth()
  const can = useCan()
  const t = useT()
  const { pathname } = useLocation()
  // AI2a / AI2b: AI help and Assistant only while AI is on for the organization (no placeholder UI).
  const groups = STOREFRONT_GROUPS.filter((group) => !group.ai || aiSwitchedOn(me))
    .map((group) => ({ ...group, pages: group.pages.filter((page) => !page.permission || [page.permission].flat().some(can)) }))
    .filter((group) => group.pages.length > 0)
  const current = storefrontGroupOf(pathname, groups)
  const groupRow = useActiveInView<HTMLDivElement>(pathname)
  const pageRow = useActiveInView<HTMLDivElement>(pathname)

  return (
    <nav aria-label={t('storeAdmin.header.tabs')} className="flex flex-col gap-2">
      {groups.length > 1 && (
        <div ref={groupRow} className="relative flex gap-1.5 overflow-x-auto">
          {groups.map((group) => {
            const Icon = group.icon
            const active = group.key === current?.key
            return (
              <Link
                key={group.key}
                to={group.pages[0]!.to}
                aria-current={active || undefined}
                className={cn(
                  'inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm whitespace-nowrap transition-colors',
                  active ? 'border-primary bg-primary/10 font-medium text-foreground' : 'bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden /> {t(group.label)}
              </Link>
            )
          })}
        </div>
      )}
      {current && (
        <div ref={pageRow} className="relative flex gap-1 overflow-x-auto border-b">
          {current.pages.map((page) => (
            <NavLink
              key={page.to}
              to={page.to}
              end
              className={({ isActive }) =>
                cn('-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors', isActive ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')
              }
            >
              {t(page.label)}
            </NavLink>
          ))}
        </div>
      )}
    </nav>
  )
}

export function StorefrontHeader() {
  const t = useT()
  return (
    <>
      <PageHeader title={t('storeAdmin.header.title')} description={t('storeAdmin.header.description')} />
      <PagePart id="tabs">
        <StorefrontNav />
      </PagePart>
    </>
  )
}
