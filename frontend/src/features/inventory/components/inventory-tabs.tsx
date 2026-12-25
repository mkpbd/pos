import { NavLink, useLocation } from 'react-router'
import { PagePart } from '@/components/common/page-part'
import { useCan } from '@/features/auth/use-auth'
import { useActiveInView } from '@/lib/use-active-in-view'
import { cn } from '@/lib/utils'
import type { SectionTab } from '@/features/inventory/sections'
import { useT } from '@/i18n/use-i18n'

/** Secondary navigation inside a module area (rendered as links, so every view has its own URL). It is the page's `tabs` part. */
export function SectionTabs({ tabs, label }: { tabs: SectionTab[]; label: string }) {
  const can = useCan()
  const t = useT()
  const row = useActiveInView<HTMLElement>(useLocation().pathname)

  return (
    <PagePart id="tabs">
      <nav ref={row} aria-label={label} className="relative flex gap-1 overflow-x-auto border-b">
        {tabs.filter((tab) => !tab.permission || (Array.isArray(tab.permission) ? tab.permission.some(can) : can(tab.permission))).map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end
            className={({ isActive }) =>
              cn('-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors', isActive ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')
            }
          >
            {t(tab.label)}
          </NavLink>
        ))}
      </nav>
    </PagePart>
  )
}
