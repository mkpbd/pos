import { useState } from 'react'
import { MessageSquareIcon, UsersIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ExportMenu } from '@/components/common/export-menu'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  customerListQuery,
  useAssignCustomerGroupMutation,
  useSendCustomerMessagesMutation,
  type CustomerGroup,
} from '@/features/customers/api'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'

const NO_GROUP = 'none'
/** The server's limit on one message (GSM-7: three parts; Bangla takes more parts). */
export const MESSAGE_MAX = 480

type Props = {
  selected: string[]
  groups: CustomerGroup[]
  /** customers.manage: group and text message; export is open to anyone who sees the list. */
  canManage: boolean
  onClear: () => void
}

/** CU1: what can be done to the selected customers: put them in a group, text them, export them. */
export function CustomerBulkActions({ selected, groups, canManage, onClear }: Props) {
  const t = useT()
  const [open, setOpen] = useState<'group' | 'message' | null>(null)

  return (
    <div role="toolbar" aria-label={t('customers.bulk.toolbar')} className="sticky top-topbar z-10 flex flex-wrap items-center gap-2 rounded-md border bg-card p-2 shadow-sm">
      <span className="px-1 text-sm font-medium whitespace-nowrap" aria-live="polite">{t('customers.bulk.selected', { count: selected.length })}</span>
      {canManage && (
        <>
          <Button size="sm" variant="outline" onClick={() => setOpen('group')}><UsersIcon data-icon="inline-start" /> {t('customers.bulk.group')}</Button>
          <Button size="sm" variant="outline" onClick={() => setOpen('message')}><MessageSquareIcon data-icon="inline-start" /> {t('customers.bulk.message')}</Button>
        </>
      )}
      <ExportMenu list="customers" size="sm" title={t('customers.bulk.export')} query={customerListQuery({ ids: selected })} />
      <Button size="sm" variant="ghost" className="ms-auto" onClick={onClear}><XIcon data-icon="inline-start" /> {t('customers.bulk.clear')}</Button>

      <GroupDialog open={open === 'group'} onOpenChange={(o) => setOpen(o ? 'group' : null)} selected={selected} groups={groups} onDone={onClear} />
      <MessageDialog open={open === 'message'} onOpenChange={(o) => setOpen(o ? 'message' : null)} selected={selected} onDone={onClear} />
    </div>
  )
}

function GroupDialog({ open, onOpenChange, selected, groups, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; selected: string[]; groups: CustomerGroup[]; onDone: () => void }) {
  const t = useT()
  const assign = useAssignCustomerGroupMutation()
  const [groupId, setGroupId] = useState(NO_GROUP)

  const submit = () => {
    if (assign.isPending) return
    assign.mutate(
      { customer_ids: selected, customer_group_id: groupId === NO_GROUP ? null : groupId },
      {
        onSuccess: ({ changed }) => {
          toast.success(t('customers.bulk.groupDone', { count: changed }))
          onOpenChange(false)
          onDone()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('customers.bulk.groupTitle', { count: selected.length })}</DialogTitle>
          <DialogDescription>{t('customers.bulk.groupHint')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="bulk-group">{t('customers.col.group')}</Label>
          <Select value={groupId} onValueChange={setGroupId}>
            <SelectTrigger id="bulk-group"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_GROUP}>{t('customers.bulk.noGroup')}</SelectItem>
              {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button disabled={assign.isPending} onClick={submit}>{t('customers.bulk.groupSave')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MessageDialog({ open, onOpenChange, selected, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; selected: string[]; onDone: () => void }) {
  const t = useT()
  const send = useSendCustomerMessagesMutation()
  const idempotency = useIdempotencyKey()
  const [message, setMessage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const text = message.trim()

  const submit = () => {
    if (send.isPending || text === '') return
    const input = { customer_ids: selected, message: text }
    setError(null)
    send.mutate(
      { input, idempotencyKey: idempotency.keyFor(input) },
      {
        onSuccess: ({ queued, skipped }) => {
          idempotency.settle()
          toast.success(t('customers.bulk.messageDone', { queued, skipped }))
          setMessage('')
          onOpenChange(false)
          onDone()
        },
        onError: (e) => {
          idempotency.settle(e)
          setError(e instanceof ApiError && e.code === 'SMS_NOT_READY' ? t('customers.reminder.smsNotReady') : e instanceof ApiError && e.status === 429 ? t('customers.reminder.tooMany') : errorMessage(e))
          if (isRetryable(e)) toast.message(t('customers.bulk.retrySafely'))
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('customers.bulk.messageTitle', { count: selected.length })}</DialogTitle>
          <DialogDescription>{t('customers.bulk.messageHint', { name: '{name}' })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="bulk-message">{t('customers.bulk.messageLabel')}</Label>
          <Textarea id="bulk-message" rows={4} maxLength={MESSAGE_MAX} value={message} aria-invalid={!!error} onChange={(e) => setMessage(e.target.value)} />
          <p className="text-right text-xs text-muted-foreground">{t('customers.bulk.characters', { count: message.length, max: MESSAGE_MAX })}</p>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button disabled={send.isPending || text === ''} onClick={submit}>{t('customers.bulk.messageSend')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
