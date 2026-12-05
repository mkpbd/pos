import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { ct } from '../builder-text'
import type { DocumentContext, Section } from '@/storefront/builder/types'
import { useSaveTemplateMutation, useUpdateTemplateMutation, type BuilderTemplate } from './api'
import { categoryLabel, SAVED_CATEGORY } from './model'

/*
 * Save as template (B5): a section of this document becomes one of the organization's own
 * templates (Templates → Mine). Its images and banners stay the store's own, so it is only offered
 * to this store (B23c: "Download" in Mine moves it to another store as a file). B23c: the whole
 * page as a page template (`sections`), and editing an own template's name, description and
 * category.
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

function NameAndDescription({ name, description, onName, onDescription, problem }: { name: string; description: string; onName: (v: string) => void; onDescription: (v: string) => void; problem: string | null }) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="template-name">{ct('templates.name')}</Label>
        <Input id="template-name" value={name} maxLength={TEMPLATE_NAME_MAX} onChange={(e) => onName(e.target.value)} aria-invalid={!!problem} placeholder={ct('templates.namePlaceholder')} autoFocus />
        {problem && <p className="text-sm text-destructive">{problem}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="template-description">{ct('templates.description')}</Label>
        <Textarea id="template-description" value={description} maxLength={TEMPLATE_DESCRIPTION_MAX} rows={2} onChange={(e) => onDescription(e.target.value)} placeholder={ct('templates.descriptionPlaceholder')} />
      </div>
    </>
  )
}

/** `section`: save one section; `sections` (B23c): save the whole page as a page template. */
export function SaveTemplateDialog({ section, sections = null, context, onClose }: { section: Section | null; sections?: Section[] | null; context: DocumentContext; onClose: () => void }) {
  const save = useSaveTemplateMutation()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [submitted, setSubmitted] = useState(false)
  useI18n()
  const page = sections !== null
  const nameProblem = name.trim() ? null : ct('templates.nameRequired')

  const close = () => {
    setName('')
    setDescription('')
    setSubmitted(false)
    save.reset()
    onClose()
  }

  return (
    <Dialog open={section !== null || page} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{page ? ct('templates.savePageTitle') : ct('templates.saveTitle')}</DialogTitle>
          <DialogDescription>{page ? ct('templates.savePageText') : ct('templates.saveText')}</DialogDescription>
        </DialogHeader>
        <form
          id="save-template"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setSubmitted(true)
            if (nameProblem || (!section && !sections)) return
            const trimmed = name.trim()
            const common = { name: trimmed, description: description.trim() || null, context }
            save.mutate(sections ? { ...common, scope: 'page', sections } : { ...common, scope: 'section', section: section! }, {
              onSuccess: () => {
                toast.success(ct('templates.saved', { name: trimmed }))
                close()
              },
            })
          }}
        >
          <NameAndDescription name={name} description={description} onName={setName} onDescription={setDescription} problem={submitted ? nameProblem : null} />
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

/** B23c: an own template's name, description and category (`saved` or one of the categories offered here). */
export function EditTemplateDialog({ template, categories, onClose }: { template: BuilderTemplate; categories: readonly string[]; onClose: () => void }) {
  const update = useUpdateTemplateMutation()
  const [name, setName] = useState(template.name)
  const [description, setDescription] = useState(template.description ?? '')
  const [category, setCategory] = useState(template.category ?? SAVED_CATEGORY)
  useI18n()
  const nameProblem = name.trim() ? null : ct('templates.nameRequired')
  const options = [...new Set([SAVED_CATEGORY, category, ...categories])]

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{ct('templates.editTitle')}</DialogTitle>
          <DialogDescription className="sr-only">{ct('templates.editTitle')}</DialogDescription>
        </DialogHeader>
        <form
          id="edit-template"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (nameProblem) return
            const trimmed = name.trim()
            update.mutate(
              { id: template.id, details: { name: trimmed, description: description.trim() || null, category } },
              {
                onSuccess: () => {
                  toast.success(ct('templates.updated', { name: trimmed }))
                  onClose()
                },
              },
            )
          }}
        >
          <NameAndDescription name={name} description={description} onName={setName} onDescription={setDescription} problem={nameProblem} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="template-category">{ct('templates.category')}</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger id="template-category" className="h-8 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((c) => (
                  <SelectItem key={c} value={c}>
                    {categoryLabel(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {update.error && (
            <p role="alert" className="text-sm text-destructive">
              {serverMessage(update.error)}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {ct('templates.cancel')}
          </Button>
          <Button type="submit" form="edit-template" disabled={update.isPending || !!nameProblem}>
            {update.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
            {ct('templates.saveChanges')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
