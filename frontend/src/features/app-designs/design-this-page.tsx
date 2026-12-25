import { matchRoutes, useLocation } from 'react-router'
import { PaintbrushIcon } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useAuth } from '@/features/auth/use-auth'
import { useT } from '@/i18n/use-i18n'
import { useAppDesignsQuery } from './api'
import type { AppPageDefinition } from './define-page'
import { rememberRecord } from './record-address'
import { APP_PAGES, appPage } from './registry'
import { useDesignPage } from './use-design-page'

const ROUTES = APP_PAGES.map(({ id, route }) => ({ id, path: route }))

/** U1: "Design this page" in the user menu, on a page that can be designed. */
export default function DesignThisPage() {
  const { pathname } = useLocation()
  const page = appPage(matchRoutes(ROUTES, pathname)?.at(-1)?.route.id)
  return page ? <Item page={page} address={pathname} /> : null
}

function Item({ page, address }: { page: AppPageDefinition; address: string }) {
  const t = useT()
  const organization = useAuth().organization?.id ?? ''
  const design = useDesignPage()
  // The server knows which pages this person may open, and so design.
  const { data, isPending } = useAppDesignsQuery()
  if (!isPending && !data?.some((entry) => entry.page === page.id)) return null

  return (
    <DropdownMenuItem
      disabled={isPending || design.isPending}
      onSelect={() => {
        // U2: a page of one record is designed with the one that is open.
        rememberRecord(page, organization, address)
        design.mutate(page.id)
      }}
    >
      <PaintbrushIcon /> {t('appDesigns.menu')}
    </DropdownMenuItem>
  )
}
