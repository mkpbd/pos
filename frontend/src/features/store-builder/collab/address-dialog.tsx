import { useId, useState, type FormEvent } from 'react'
import { Loader2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { changeAddress, lockedBy, slugify } from './collab-api'

/*
 * B16 "Change address…" for a campaign page (/p/<slug>): the new address with a preview of the
 * full link; the old address keeps working — it forwards to the new one (an automatic 301).
 */

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  documentId: string
  /** The current slug (`landing:<slug>`). */
  slug: string
  storeUrl: string | null
  onChanged: (result: { key: string; path: string | null; preview_url: string | null }) => void
}

export function AddressDialog({ open, onOpenChange, ...rest }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">{open && <AddressForm {...rest} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function AddressForm({ documentId, slug, storeUrl, onChanged, onClose }: Omit<Props, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const [value, setValue] = useState(slug)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const t = useT()
  const next = slugify(value)
  const preview = `${storeUrl ?? ''}/p/${next || '…'}`

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!next) {
      setError(t('builderPanels.address.invalid'))
      return
    }
    if (next === slug) {
      onClose()
      return
    }
    setBusy(true)
    setError(null)
    try {
      onChanged(await changeAddress(documentId, next))
      onClose()
    } catch (e) {
      const holder = lockedBy(e)
      setError(
        holder
          ? t('builderPanels.address.locked', { name: holder.name })
          : e instanceof ApiError && e.code === 'DOCUMENT_EXISTS'
            ? t('builderPanels.address.taken')
            : e instanceof Error
              ? errorMessage(e)
              : t('builderPanels.address.failed'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{t('builderPanels.address.title')}</DialogTitle>
        <DialogDescription>{t('builderPanels.address.text')}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{t('builderPanels.address.label')}</Label>
        <div className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground" aria-hidden>
            /p/
          </span>
          <Input
            id={id}
            value={value}
            maxLength={120}
            autoFocus
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-preview${error ? ` ${id}-error` : ''}`}
            onChange={(e) => {
              setValue(e.target.value)
              setError(null)
            }}
            data-testid="address-input"
          />
        </div>
        <p id={`${id}-preview`} className="text-xs break-all text-muted-foreground" data-testid="address-preview">
          {t('builderPanels.address.preview', { url: preview })}
        </p>
        {error && (
          <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Loader2Icon className="animate-spin" aria-hidden />} {t('builderPanels.address.submit')}
        </Button>
      </DialogFooter>
    </form>
  )
}
