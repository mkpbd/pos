import { useEffect } from 'react'
import { Controller, useForm, type FieldValues, type Path, type RegisterOptions } from 'react-hook-form'
import { Loader2Icon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { handleFormError } from '@/lib/forms'
import { useT } from '@/i18n/use-i18n'

const NONE = '__none__'

export type FieldConfig<T extends FieldValues> =
  | { name: Path<T>; label: string; type: 'text'; rules?: RegisterOptions<T>; hint?: string; inputMode?: 'decimal' | 'numeric' }
  | { name: Path<T>; label: string; type: 'switch'; hint?: string }
  | { name: Path<T>; label: string; type: 'select'; options: { value: string; label: string }[]; noneLabel?: string; hint?: string; disabled?: boolean }

type Props<T extends FieldValues> = {
  /** U5b: which window it is on its page, so it can have a design of its own (components/common/page-window.tsx). */
  window?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  fields: FieldConfig<T>[]
  defaultValues: T
  submitLabel: string
  isPending: boolean
  /** Returns a promise that rejects with the API error, so it can be mapped onto fields. */
  onSubmit: (values: T) => Promise<unknown>
}

/**
 * Small create/edit dialog for catalog reference records (brands, units, tax rates, …).
 * Empty select/text values are sent as null so optional fields can be cleared.
 */
export function CatalogRecordDialog<T extends FieldValues>({ window, open, onOpenChange, title, description, fields, defaultValues, submitLabel, isPending, onSubmit }: Props<T>) {
  const t = useT()
  const form = useForm<T>({ defaultValues: defaultValues as never })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset(defaultValues as never)
  }, [open, defaultValues, form])

  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values)
      onOpenChange(false)
    } catch (error) {
      handleFormError(error, form.setError, fields.map((f) => f.name))
    }
  })

  return (
    <Dialog window={window} open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="catalog-record-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {fields.some((f) => f.type === 'text' && f.rules?.required) && <p className="text-sm text-muted-foreground">{t('common.requiredNote')}</p>}
          {fields.map((field) => {
            const error = (errors as Record<string, { message?: string } | undefined>)[field.name]?.message

            if (field.type === 'switch') {
              return (
                <PageItem key={field.name} id={field.name}>
                  {(words, help) => (
                    <Controller
                      control={form.control}
                      name={field.name}
                      render={({ field: f }) => (
                        <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                          <div>
                            <Label htmlFor={`field-${field.name}`}>{words(field.label)}</Label>
                            {help(field.hint) && <p className="text-xs text-muted-foreground">{help(field.hint)}</p>}
                          </div>
                          <Switch id={`field-${field.name}`} checked={!!f.value} onCheckedChange={f.onChange} />
                        </div>
                      )}
                    />
                  )}
                </PageItem>
              )
            }

            if (field.type === 'select') {
              // The list is named by its label, in a design's words too.
              return (
                <FormField key={field.name} name={field.name} label={field.label} error={error} hint={field.hint}>
                  {(label) => (
                  <Controller
                    control={form.control}
                    name={field.name}
                    render={({ field: f }) => (
                      <Select value={(f.value as string | null) ?? NONE} onValueChange={(v) => f.onChange(v === NONE ? null : v)} disabled={field.disabled}>
                        <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>{field.noneLabel ?? t('catalog.none')}</SelectItem>
                          {field.options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  )}
                </FormField>
              )
            }

            return (
              <FormField key={field.name} name={field.name} required={!!field.rules?.required} label={field.label} error={error} hint={field.hint}>
                <Input inputMode={field.inputMode} {...form.register(field.name, { ...field.rules, setValueAs: (v: string) => (typeof v === 'string' && v.trim() === '' ? null : typeof v === 'string' ? v.trim() : v) })} />
              </FormField>
            )
          })}
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={() => onOpenChange(false)}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">
            <Button type="submit" form="catalog-record-form" disabled={isPending}>
              {isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {submitLabel}
            </Button>
          </PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
