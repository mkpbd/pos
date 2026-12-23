import { TOOL_LABEL } from '@/features/pos/till-view'
import { useState } from 'react'
import { ClockIcon, MonitorCogIcon, PrinterIcon, VaultIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useCan } from '@/features/auth/use-auth'
import { ClockDialog } from '@/features/hr/components/clock'
import { CLOCK_PERMISSIONS } from '@/features/hr/helpers'
import { OpenDrawerDialog } from '@/features/pos/components/open-drawer-dialog'
import { PrinterSetupDialog } from '@/features/pos/printing/printer-setup-dialog'
import { useT } from '@/i18n/use-i18n'

/**
 * POS1d: the till menu — this device's receipt printer, and opening the cash drawer without a sale
 * (needs the cashier's open register session in this branch), and clocking in / out (HR1).
 */
export function TillMenu({ storeId, sessionReady, shop }: { storeId: string | null; sessionReady: boolean; shop: string | null }) {
  const can = useCan()
  const t = useT()
  const [action, setAction] = useState<'printer' | 'drawer' | 'clock' | null>(null)
  const canOpenDrawer = can('pos.sell') && can('cash_registers.operate')

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" title={t('till.menu.till')}>
            <MonitorCogIcon data-icon="inline-start" /> <span className={TOOL_LABEL}>{t('till.menu.till')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setAction('printer')}>
            <PrinterIcon /> {t('till.menu.printer')}
          </DropdownMenuItem>
          {canOpenDrawer && (
            <DropdownMenuItem disabled={!sessionReady} onSelect={() => setAction('drawer')}>
              <VaultIcon />
              <span className="flex flex-col">
                {t('till.drawer.title')}
                {!sessionReady && <span className="text-xs text-muted-foreground">{t('till.menu.openSessionFirst')}</span>}
              </span>
            </DropdownMenuItem>
          )}
          {/* HR1: clock in / out (yourself, or a colleague with their PIN). */}
          {CLOCK_PERMISSIONS.some(can) && (
            <DropdownMenuItem onSelect={() => setAction('clock')}>
              <ClockIcon /> {t('hr.clock.title')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <PrinterSetupDialog open={action === 'printer'} onOpenChange={(o) => { if (!o) setAction(null) }} shop={shop} />
      {action === 'clock' && <ClockDialog onClose={() => setAction(null)} />}
      {action === 'drawer' && <OpenDrawerDialog storeId={storeId} onClose={() => setAction(null)} />}
    </>
  )
}
