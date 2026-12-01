import { useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useCan } from '@/features/auth/use-auth'
import { DRAWER_REASON_MAX, useOpenDrawerMutation, type DrawerOpeningInput } from '@/features/pos/drawer-api'
import { useManagerApproval } from '@/features/pos/manager-approval-context'
import { hasDirectPrinter, loadPrinterSettings } from '@/features/pos/printing/printer-settings'
import { kickDrawer } from '@/features/pos/printing/till-printer'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

/**
 * POS1d: "Open drawer" without a sale. The cashier gives a reason; without `pos.no_sale` a manager
 * approves by PIN. The opening is recorded on the register session, then the printer kicks the
 * drawer (no printer: the cashier opens it by hand).
 */
export function OpenDrawerDialog({ storeId, onClose }: { storeId: string | null; onClose: () => void }) {
  const can = useCan()
  const t = useT()
  const requestApproval = useManagerApproval()
  const open = useOpenDrawerMutation()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // The same request (after a timeout) reuses its key, so one opening is recorded once.
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)

  const trimmed = reason.trim()
  const reasonError = trimmed === '' ? t('till.drawer.reasonRequired') : trimmed.length > DRAWER_REASON_MAX ? t('till.drawer.reasonTooLong', { max: String(DRAWER_REASON_MAX) }) : null
  const busy = asking || open.isPending

  const afterRecorded = async () => {
    onClose()
    const settings = loadPrinterSettings()
    if (!hasDirectPrinter(settings)) {
      toast.success(t('till.drawer.recordedByHand'))
      return
    }
    try {
      await kickDrawer(settings)
      toast.success(t('till.drawer.opened'))
    } catch (error) {
      toast.error(`${t('till.drawer.printerFailed')} ${error instanceof Error ? error.message : ''}`.trim())
    }
  }

  const submit = async (forceApproval = false) => {
    if (reasonError || busy || !storeId) return
    setProblem(null)
    let approvalId: string | null = null
    if (forceApproval || !can('pos.no_sale')) {
      setAsking(true)
      const approval = await requestApproval({
        action: 'no_sale',
        description: `${forceApproval ? `${t('till.drawer.approvalNeeded')} ` : ''}${t('till.drawer.approvalRequest', { reason: trimmed })}`,
      }).finally(() => setAsking(false))
      if (!approval) return
      approvalId = approval.id
    }
    const input: DrawerOpeningInput = { store_id: storeId, reason: trimmed, ...(approvalId ? { approval_id: approvalId } : {}) }
    const fingerprint = JSON.stringify(input)
    const key = pending.current?.fingerprint === fingerprint ? pending.current.key : crypto.randomUUID()
    pending.current = { fingerprint, key }
    open.mutate({ input, idempotencyKey: key }, {
      onSuccess: () => {
        pending.current = null
        void afterRecorded()
      },
      onError: (error) => {
        const retryable = !(error instanceof ApiError) || error.status === 0 || error.status >= 500
        if (!retryable) pending.current = null
        if (error instanceof ApiError && error.code === 'APPROVAL_REQUIRED' && !forceApproval) {
          // The server wants a manager after all (or the approval expired): ask once more.
          void submit(true)
          return
        }
        setProblem(error instanceof ApiError && error.code === 'CASH_SESSION_REQUIRED' ? t('till.drawer.openSessionFirst') : errorMessage(error))
      },
    })
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('till.drawer.title')}</DialogTitle>
          <DialogDescription>
            {can('pos.no_sale') ? t('till.drawer.description') : t('till.drawer.descriptionApproval')}
          </DialogDescription>
        </DialogHeader>
        <form id="open-drawer-form" noValidate onSubmit={(e) => { e.preventDefault(); setTouched(true); void submit() }}>
          <FormField label={t('till.drawer.reason')} error={touched ? reasonError ?? undefined : undefined}>
            <Input autoFocus maxLength={DRAWER_REASON_MAX} placeholder={t('till.drawer.reasonPlaceholder')} value={reason} onChange={(e) => setReason(e.target.value)} />
          </FormField>
          {!storeId && <p role="alert" className="mt-2 text-sm text-destructive">{t('till.drawer.chooseStore')}</p>}
          {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="open-drawer-form" disabled={busy || !storeId}>
            {busy && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('till.drawer.title')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
