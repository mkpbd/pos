import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { ct } from '../builder-text'
import type { DocumentContext, Section } from '@/storefront/builder/types'
import { useSaveTemplateMutation } from './api'

/*
 * Save as template (B5): a section of this document becomes one of the organization's own
 * templates (Templates → Mine). Its images and banners stay the store's own, so it is only offered
 * to this store.
 */

export const TEMPLATE_NAME_MAX = 120
export const TEMPLATE_DESCRIPTION_MAX = 300

function serverMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : ct('templates.saveFailed')
  if (error.code === 'TEMPLATE_LIMIT_REACHED') return ct('templates.limitReached')
  if (error.code === 'TEMPLATE_TOO_LARGE') return ct('templates.tooLarge')
  const field = Object.values(error.fieldErrors)[0]?.[0]
  return field ?? errorMessage(error)
}

export function SaveTemplateDialog({ section, context, onClose }: { section: Section | null; context: DocumentContext; onClose: () => void }) {
  const save = useSaveTemplateMutation()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [submitted, setSubmitted] = useState(false)
  useI18n()
  const nameProblem = name.trim() ? null : ct('templates.nameRequired')

  const close = () => {
    setName('')
    setDescription('')
    setSubmitted(false)
    save.reset()
    onClose()
  }

  return (
    <Dialog open={section !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{ct('templates.saveTitle')}</DialogTitle>
          <DialogDescription>{ct('templates.saveText')}</DialogDescription>
        </DialogHeader>
        <form
          id="save-template"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setSubmitted(true)
            if (nameProblem || !section) return
            const trimmed = name.trim()
            save.mutate(
              { name: trimmed, description: description.trim() || null, scope: 'section', context, section },
              {
                onSuccess: () => {
                  toast.success(ct('templates.saved', { name: trimmed }))
                  close()
                },
              },
            )
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="template-name">{ct('templates.name')}</Label>
            <Input id="template-name" value={name} maxLength={TEMPLATE_NAME_MAX} onChange={(e) => setName(e.target.value)} aria-invalid={submitted && !!nameProblem} placeholder={ct('templates.namePlaceholder')} autoFocus />
            {submitted && nameProblem && <p className="text-sm text-destructive">{nameProblem}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="template-description">{ct('templates.description')}</Label>
            <Textarea id="template-description" value={description} maxLength={TEMPLATE_DESCRIPTION_MAX} rows={2} onChange={(e) => setDescription(e.target.value)} placeholder={ct('templates.descriptionPlaceholder')} />
          </div>
          {save.error && (
            <p role="alert" className="text-sm text-destructive">
              {serverMessage(save.error)}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            {ct('templates.cancel')}
          </Button>
          <Button type="submit" form="save-template" disabled={save.isPending}>
            {save.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
            {ct('templates.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
