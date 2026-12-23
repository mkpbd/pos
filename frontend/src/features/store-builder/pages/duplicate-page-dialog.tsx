import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { errorMessage } from '@/i18n/api-errors'
import { ApiError } from '@/lib/api/client'
import { useDuplicateDocumentMutation, type DocumentSummary } from '../api'
import { copyAddress, slugProblemKey } from './page-helpers'
import { useScreenText } from './screen-language'

/*
 * PB1: "Duplicate page" — the home page, a campaign page or a content page design copied into a
 * new campaign page (its draft only; nothing goes live). Name and address start as "<name> (copy)"
 * and "<address>-copy"; the editor opens on the copy. What the copy had to leave out is reported.
 * PB6: a popup or bar too — name only (no address); the copy is a new popup, switched off.
 * PB7: a global section the same way — a new global section for the same place, used by no page.
 */

const COPY_WORDS = {
  page: { text: 'copy.text', done: 'copy.done', dropped: 'copy.dropped' },
  popup: { text: 'copy.popupText', done: 'copy.popupDone', dropped: 'copy.popupDropped' },
  global: { text: 'copy.globalText', done: 'copy.globalDone', dropped: 'copy.globalDropped' },
} as const

export function DuplicatePageDialog({ source, onClose }: { source: DocumentSummary | null; onClose: () => void }) {
  // A fresh form for every source (the key resets the fields).
  return (
    <Dialog open={source !== null} onOpenChange={(open) => !open && onClose()}>
      {source && <DuplicateForm key={source.id} source={source} onClose={onClose} />}
    </Dialog>
  )
}

function DuplicateForm({ source, onClose }: { source: DocumentSummary; onClose: () => void }) {
  const { t, tc, lang } = useScreenText()
  const navigate = useNavigate()
  const duplicate = useDuplicateDocumentMutation()
  // PB6 / PB7: popups and global sections get a name only (the server makes their key).
  const named = source.kind === 'popup' || source.kind === 'global'
  const words = COPY_WORDS[source.kind === 'popup' ? 'popup' : source.kind === 'global' ? 'global' : 'page']
  const [title, setTitle] = useState(() => t('copy.defaultTitle', { name: source.title }).slice(0, 160))
  const [slug, setSlug] = useState(() => copyAddress(source))
  const [submitted, setSubmitted] = useState(false)

  const titleProblem = title.trim() ? null : t(named ? 'popups.nameProblem' : 'landing.titleProblem')
  const slugKey = slugProblemKey(slug)
  const slugError = !named && slugKey ? t(slugKey) : null
  const serverError = duplicate.error instanceof ApiError ? duplicate.error : null
  const otherError = duplicate.error ? (serverError?.code === 'DOCUMENT_EXISTS' ? t('landing.exists') : errorMessage(duplicate.error)) : null

  return (
    <DialogContent lang={lang} className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{t('copy.title', { name: source.title })}</DialogTitle>
        <DialogDescription>{t(words.text)}</DialogDescription>
      </DialogHeader>
      <form
        id="duplicate-page"
        className="flex min-w-0 flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          setSubmitted(true)
          if (titleProblem || slugError || duplicate.isPending) return
          duplicate.mutate(
            { id: source.id, title: title.trim(), key: named ? undefined : `landing:${slug}` },
            {
              onSuccess: (result) => {
                const left = result.dropped_elements.reduce((sum, item) => sum + item.count, 0)
                toast.success(t(words.done), left > 0 ? { description: tc(words.dropped, left) } : undefined)
                onClose()
                void navigate(`/storefront/builder/${result.document.id}`)
              },
            },
          )
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="duplicate-title">{t(named ? 'popups.nameLabel' : 'landing.titleLabel')}</Label>
          <Input
            id="duplicate-title"
            value={title}
            maxLength={160}
            onChange={(e) => setTitle(e.target.value)}
            aria-invalid={submitted && !!titleProblem}
            aria-describedby={submitted && titleProblem ? 'duplicate-title-error' : undefined}
          />
          {submitted && titleProblem && (
            <p id="duplicate-title-error" className="text-sm text-destructive">
              {titleProblem}
            </p>
          )}
        </div>
        {!named && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="duplicate-slug">{t('landing.addressLabel')}</Label>
          <Input
            id="duplicate-slug"
            value={slug}
            maxLength={60}
            onChange={(e) => {
              setSlug(e.target.value.toLowerCase())
              if (serverError?.code === 'DOCUMENT_EXISTS') duplicate.reset()
            }}
            aria-invalid={!!slugError}
            aria-describedby="duplicate-slug-preview"
          />
          <p id="duplicate-slug-preview" className="text-sm text-muted-foreground">
            {t('landing.addressHelp')} <span className="font-mono text-foreground">/p/{slug || '…'}</span>
          </p>
          {slugError && <p className="text-sm text-destructive">{slugError}</p>}
        </div>
        )}
        {otherError && (
          <p role="alert" className="text-sm text-destructive">
            {otherError}
          </p>
        )}
      </form>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="duplicate-page" disabled={duplicate.isPending}>
          {duplicate.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
          {t('copy.submit')}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
