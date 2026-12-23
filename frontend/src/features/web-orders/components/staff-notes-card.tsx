import { useState, type Ref } from 'react'
import { LockIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import type { StaffNote } from '@/features/web-orders/api'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

const MAX = 1000

/** The add-note mutation of an order (WO3) or a return (WR1). */
export type AddNote = {
  isPending: boolean
  mutate: (input: { id: string; body: string; idempotencyKey: string }, options: { onSuccess: () => void; onError: (error: Error) => void }) => void
}

/**
 * WO3: internal notes on an order or (WR1) a return ("called, no answer"), newest first, with
 * who wrote them and when. The customer never sees them. Staff who may work on it add one; a
 * note stays.
 */
export function StaffNotesCard({ subjectId, notes, add, timeZone, canManage, noteRef }: { subjectId: string; notes: StaffNote[] | undefined; add: AddNote; timeZone: string | undefined; canManage: boolean; noteRef?: Ref<HTMLTextAreaElement> }) {
  const t = useT()
  const [body, setBody] = useState('')
  const idempotency = useIdempotencyKey()
  const list = notes ?? []
  const text = body.trim()

  const submit = () => {
    if (!text || text.length > MAX || add.isPending) return
    add.mutate(
      { id: subjectId, body: text, idempotencyKey: idempotency.keyFor({ id: subjectId, body: text }) },
      {
        onSuccess: () => {
          idempotency.settle()
          setBody('')
          toast.success(t('webOrders.notes.added'))
        },
        onError: (e) => {
          idempotency.settle(e)
          toast.error(errorMessage(e))
          if (isRetryable(e)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }

  return (
    <Card data-testid="staff-notes">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">{t('webOrders.notes.title')}</CardTitle>
        <p className="flex items-center gap-1 text-xs text-muted-foreground"><LockIcon className="size-3" aria-hidden /> {t('webOrders.notes.private')}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {canManage && (
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <Textarea
              ref={noteRef}
              aria-label={t('webOrders.notes.new')}
              placeholder={t('webOrders.notes.placeholder')}
              rows={2}
              maxLength={MAX}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                // Ctrl / Cmd + Enter adds it; Enter alone is a new line.
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  submit()
                }
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{body.length > MAX - 100 ? t('webOrders.notes.left', { count: MAX - body.length }) : t('webOrders.notes.hint')}</span>
              <Button type="submit" size="sm" disabled={!text || add.isPending}>{t('webOrders.notes.add')}</Button>
            </div>
          </form>
        )}
        {list.length === 0 ? (
          <p className="text-muted-foreground">{t('webOrders.notes.none')}</p>
        ) : (
          <ul className="flex flex-col gap-2" aria-label={t('webOrders.notes.title')}>
            {list.map((n) => (
              <li key={n.id} className="rounded-md border bg-muted/40 p-2">
                <p className="break-words whitespace-pre-line">{n.body}</p>
                <p className="mt-1 text-xs text-muted-foreground">{formatDateTime(n.at, timeZone)} · {n.author?.name ?? t('webOrders.actor.staff')}</p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
