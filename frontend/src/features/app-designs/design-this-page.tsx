import { matchRoutes, useLocation } from 'react-router'
import { AppWindowIcon, PaintbrushIcon } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { useAuth } from '@/features/auth/use-auth'
import { useI18n } from '@/i18n/use-i18n'
import { useAppDesignsQuery } from './api'
import type { AppPageDefinition } from './define-page'
import { rememberRecord } from './record-address'
import { APP_PAGES, appPage } from './registry'
import { useDesignPage } from './use-design-page'

// A window has the address of the page it is opened from: the address means the page.
const ROUTES = APP_PAGES.filter((page) => !page.window).map(({ id, route }) => ({ id, path: route }))

/** U1: "Design this page" in the user menu, on a page that can be designed. */
export default function DesignThisPage() {
  const { pathname } = useLocation()
  const page = appPage(matchRoutes(ROUTES, pathname)?.at(-1)?.route.id)
  return page ? <Item page={page} address={pathname} /> : null
}

function Item({ page, address }: { page: AppPageDefinition; address: string }) {
  const { t, locale } = useI18n()
  const organization = useAuth().organization?.id ?? ''
  const design = useDesignPage()
  // The server knows which pages this person may open, and so design.
  const { data, isPending } = useAppDesignsQuery()
  if (!isPending && !data?.some((entry) => entry.page === page.id)) return null
  // U5b: the windows opened from it, each with a design of its own.
  const windows = APP_PAGES.filter((one) => one.window?.page === page.id && data?.some((entry) => entry.page === one.id))
  const start = (id: string) => {
    // U2: a page of one record is designed with the one that is open.
    rememberRecord(page, organization, address)
    design.mutate(id)
  }

  return (
    <>
      <DropdownMenuItem disabled={isPending || design.isPending} onSelect={() => start(page.id)}>
        <PaintbrushIcon /> {t('appDesigns.menu')}
      </DropdownMenuItem>
      {windows.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={design.isPending}>
            <AppWindowIcon /> {t('appDesigns.menuWindows')}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {windows.map((one) => (
              <DropdownMenuItem key={one.id} onSelect={() => start(one.id)}>
                {typeof one.title === 'string' ? t(one.title) : one.title[locale]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
    </>
  )
}
