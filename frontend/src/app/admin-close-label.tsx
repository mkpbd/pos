import { Outlet } from 'react-router'
import { CloseLabelContext } from '@/components/ui/close-label'
import { useT } from '@/i18n/use-i18n'

/** BN3a: the shared dialog / sheet X button reads "Close" in the admin's language (the storefront keeps the default). */
export function AdminCloseLabel() {
  const t = useT()
  return (
    <CloseLabelContext.Provider value={t('common.close')}>
      <Outlet />
    </CloseLabelContext.Provider>
  )
}
