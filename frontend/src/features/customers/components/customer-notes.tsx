import { useState } from 'react'
import { Loader2Icon, PencilIcon, PinIcon, PinOffIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { useCustomerNoteMutation, useCustomerNotesQuery, type CustomerNote } from '@/features/customers/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import { cn } from '@/lib/utils'

const MAX = 2000

/** CU1b: staff notes on a customer — internal, pinned ones on top; the author or a manager changes them. */
export function CustomerNotes({ customerId }: { customerId: string }) {
  const { t, dateTime } = useI18n()
  const can = useCan()
  const canWrite = can('customers.create') || can('customers.manage')
  const { data, error, isPending, refetch } = useCustomerNotesQuery(customerId)
  const save = useCustomerNoteMutation(customerId)
  const [body, setBody] = useState('')
  const [pinned, setPinned] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null)
  const [removing, setRemoving] = useState<CustomerNote | null>(null)

  const add = (e: React.FormEvent) => {
    e.preventDefault()
    if (!body.trim()) return setFormError(t('customers.notes.required'))
    setFormError(null)
    save.mutate({ add: { body: body.trim(), is_pinned: pinned } }, {
      onSuccess: () => { setBody(''); setPinned(false) },
      onError: (err) => setFormError(fieldErrorMap(err).body ?? errorMessage(err)),
    })
  }
  const change = (note: CustomerNote, input: { body?: string; is_pinned?: boolean }, done?: () => void) =>
    save.mutate({ id: note.id, input }, { onSuccess: done, onError: (err) => toast.error(errorMessage(err)) })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('customers.notes.title')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {canWrite && (
          <form onSubmit={add} noValidate className="flex flex-col gap-2">
            <Label htmlFor="customer-note" className="sr-only">{t('customers.notes.new')}</Label>
            <Textarea id="customer-note" rows={3} maxLength={MAX} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('customers.notes.placeholder')} aria-invalid={formError ? true : undefined} />
            {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
            <div className="flex items-center justify-between gap-2">
              <Label className="text-sm font-normal">
                <Checkbox checked={pinned} onCheckedChange={(v) => setPinned(v === true)} /> {t('customers.notes.pin')}
              </Label>
              <Button type="submit" size="sm" disabled={save.isPending}>
                {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('customers.notes.add')}
              </Button>
            </div>
          </form>
        )}

        {isPending ? (
          <LoadingState rows={2} label={t('customers.notes.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('customers.notes.none')}</p>
        ) : (
          <ul className="flex flex-col gap-3" aria-label={t('customers.notes.title')}>
            {data.map((note) => (
              <li key={note.id} className={cn('rounded-md border p-3', note.is_pinned && 'border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30')} data-testid="customer-note">
                {editing?.id === note.id ? (
                  <form
                    className="flex flex-col gap-2"
                    onSubmit={(e) => { e.preventDefault(); if (editing.body.trim()) change(note, { body: editing.body.trim() }, () => setEditing(null)) }}
                  >
                    <Label htmlFor={`note-${note.id}`} className="sr-only">{t('customers.notes.editLabel')}</Label>
                    <Textarea id={`note-${note.id}`} rows={3} maxLength={MAX} value={editing.body} onChange={(e) => setEditing({ id: note.id, body: e.target.value })} autoFocus />
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
                      <Button type="submit" size="sm" disabled={save.isPending || !editing.body.trim()}>{t('customers.notes.save')}</Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex items-start gap-2">
                      {note.is_pinned && <PinIcon className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-label={t('customers.notes.pinned')} />}
                      <p className="flex-1 text-sm break-words whitespace-pre-line">{note.body}</p>
                      {note.can_change && (
                        <div className="-mt-1 -mr-1 flex shrink-0">
                          <Button variant="ghost" size="icon-sm" aria-label={t(note.is_pinned ? 'customers.notes.unpin' : 'customers.notes.pin')} onClick={() => change(note, { is_pinned: !note.is_pinned })}>
                            {note.is_pinned ? <PinOffIcon /> : <PinIcon />}
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label={t('customers.notes.edit')} onClick={() => setEditing({ id: note.id, body: note.body })}><PencilIcon /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label={t('customers.notes.remove')} onClick={() => setRemoving(note)}><Trash2Icon /></Button>
                        </div>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {[note.author?.name, dateTime(note.created_at, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(' · ')}
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('customers.notes.removeTitle')}
        description={removing?.body}
        confirmLabel={t('customers.notes.remove')}
        pending={save.isPending}
        onConfirm={() => removing && save.mutate({ remove: removing.id }, { onError: (err) => toast.error(errorMessage(err)), onSettled: () => setRemoving(null) })}
      />
    </Card>
  )
}
