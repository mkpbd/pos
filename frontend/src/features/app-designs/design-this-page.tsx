import { useLocation } from 'react-router'
import { PaintbrushIcon } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useCan } from '@/features/auth/use-auth'
import { useT } from '@/i18n/use-i18n'
import { APP_PAGES } from './registry'
import { useDesignPage } from './use-design-page'

/** U1: "Design this page" in the user menu, on a page that can be designed. */
export default function DesignThisPage() {
  const t = useT()
  const can = useCan()
  const { pathname } = useLocation()
  const design = useDesignPage()
  const page = APP_PAGES.find((entry) => entry.route === pathname.replace(/\/$/, ''))
  if (!page || !can(page.permission)) return null
  return (
    <DropdownMenuItem disabled={design.isPending} onSelect={() => design.mutate(page.id)}>
      <PaintbrushIcon /> {t('appDesigns.menu')}
    </DropdownMenuItem>
  )
}
