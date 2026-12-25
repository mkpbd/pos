import { useState } from 'react'
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowDownIcon, ArrowUpIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { attributeFormSchema, HEX_PATTERN, MAX_ATTRIBUTE_VALUES, toAttributeFormValues, toAttributeInput, type AttributeFormValues } from '@/features/catalog/attribute-form'
import { matchesSearch, useAttributesQuery, useDeleteAttributeMutation, useSaveAttributeMutation, type Attribute, type AttributeDisplay, type CatalogUse } from '@/features/catalog/api'
import { CatalogSearch } from '@/features/catalog/components/catalog-search'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'

/** Named in `catalog.attributes.display.<display>`. */
const DISPLAYS: AttributeDisplay[] = ['button', 'swatch', 'text']

const FIELDS = ['name', 'slug', 'display', 'is_filterable', 'values'] as const

function AttributeForm({ attribute, onDone }: { attribute: Attribute | null; onDone: () => void }) {
  const t = useT()
  const save = useSaveAttributeMutation()
  const form = useForm<AttributeFormValues>({ resolver: zodResolver(attributeFormSchema), defaultValues: toAttributeFormValues(attribute) })
  const { errors } = form.formState
  const values = useFieldArray({ control: form.control, name: 'values' })
  const display = useWatch({ control: form.control, name: 'display' })

  const submit = form.handleSubmit((v) =>
    save.mutate(
      { id: attribute?.id, input: toAttributeInput(v) },
      {
        onSuccess: (saved) => {
          toast.success(t('catalog.saved', { name: saved.name }))
          onDone()
        },
        onError: (error) => handleFormError(error, form.setError, FIELDS, { nested: true }),
      },
    ),
  )

  return (
    <>
      <DialogHeader>
        <DialogTitle>{attribute ? t('catalog.attributes.edit', { name: attribute.name }) : t('catalog.attributes.new')}</DialogTitle>
        <DialogDescription>{t('catalog.attributes.formDescription')}</DialogDescription>
      </DialogHeader>
      <PagePart id="form">
      <form id="attribute-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
        <PageFields className="grid gap-4 sm:grid-cols-2">
          <FormField name="name" label={t('catalog.attributes.name')} error={errors.name?.message} hint={t('catalog.attributes.nameHint')}>
            <Input maxLength={60} {...form.register('name')} />
          </FormField>
          <FormField name="slug" label={t('catalog.attributes.slug')} error={errors.slug?.message} hint={t('catalog.attributes.slugHint')}>
            <Input maxLength={80} spellCheck={false} autoCapitalize="none" {...form.register('slug', { setValueAs: (v: string) => v.trim().toLowerCase() })} />
          </FormField>
          <FormField name="display" label={t('catalog.attributes.shownAs')} error={errors.display?.message}>
            <Controller control={form.control} name="display" render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger className="w-full" aria-label={t('catalog.attributes.shownAs')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DISPLAYS.map((d) => <SelectItem key={d} value={d}>{t(`catalog.attributes.display.${d}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            )} />
          </FormField>
          <PageItem id="is_filterable">
            {(words, help) => (
              <div className="flex items-center justify-between gap-3 rounded-md border p-3 sm:mt-6">
                <div>
                  <Label htmlFor="attribute-filterable">{words(t('catalog.attributes.filterable'))}</Label>
                  <p className="text-xs text-muted-foreground">{help(t('catalog.attributes.filterableHint'))}</p>
                </div>
                <Controller control={form.control} name="is_filterable" render={({ field }) => <Switch id="attribute-filterable" checked={field.value} onCheckedChange={field.onChange} />} />
              </div>
            )}
          </PageItem>
        </PageFields>

        <PageItem id="values">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t('catalog.attributes.values')}</legend>
          {values.fields.length === 0 && <p className="text-sm text-muted-foreground">{t('catalog.attributes.noValues')}</p>}
          {values.fields.map((row, i) => {
            const error = errors.values?.[i]?.value?.message ?? errors.values?.[i]?.swatch_hex?.message
            return (
              <div key={row.id} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  {display === 'swatch' && (
                    <Controller control={form.control} name={`values.${i}.swatch_hex`} render={({ field }) => (
                      <input
                        type="color"
                        aria-label={t('catalog.attributes.valueColour', { n: i + 1 })}
                        value={HEX_PATTERN.test(field.value) ? field.value.toLowerCase() : '#000000'}
                        onChange={(e) => field.onChange(e.target.value)}
                        className="h-9 w-11 shrink-0 cursor-pointer rounded-md border bg-transparent p-1"
                      />
                    )} />
                  )}
                  <Input aria-label={t('catalog.attributes.value', { n: i + 1 })} placeholder={t('catalog.attributes.valuePlaceholder')} maxLength={60} aria-invalid={error ? true : undefined} className="min-w-0 flex-1" {...form.register(`values.${i}.value`)} />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('catalog.attributes.moveUp', { n: i + 1 })} disabled={i === 0} onClick={() => values.move(i, i - 1)}><ArrowUpIcon /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('catalog.attributes.moveDown', { n: i + 1 })} disabled={i === values.fields.length - 1} onClick={() => values.move(i, i + 1)}><ArrowDownIcon /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('catalog.attributes.removeValue', { n: i + 1 })} onClick={() => values.remove(i)}><Trash2Icon /></Button>
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
              </div>
            )
          })}
          {(errors.values?.message ?? errors.values?.root?.message) && <p className="text-sm text-destructive">{errors.values?.message ?? errors.values?.root?.message}</p>}
          {values.fields.length < MAX_ATTRIBUTE_VALUES && (
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => values.append({ value: '', swatch_hex: display === 'swatch' ? '#000000' : '' })}>
              <PlusIcon data-icon="inline-start" /> {t('catalog.attributes.addValue')}
            </Button>
          )}
        </fieldset>
        </PageItem>
      </form>
      </PagePart>
      <DialogFooter>
        <PageItem id="cancel">{(words) => <Button type="button" variant="outline" onClick={onDone}>{words(t('common.cancel'))}</Button>}</PageItem>
        <PageItem id="submit">
          <Button type="submit" form="attribute-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {attribute ? t('catalog.saveChanges') : t('catalog.attributes.create')}
          </Button>
        </PageItem>
      </DialogFooter>
    </>
  )
}

function ValuePreview({ attribute }: { attribute: Attribute }) {
  const shown = attribute.values.slice(0, 8)
  if (shown.length === 0) return <span className="text-muted-foreground">—</span>
  return (
    <span className="flex flex-wrap items-center gap-1">
      {shown.map((v) => (
        <Badge key={v.id} variant="outline">
          {attribute.display === 'swatch' && v.swatch_hex && <span className="size-3 rounded-full border" style={{ backgroundColor: v.swatch_hex }} aria-hidden />}
          {v.value}
        </Badge>
      ))}
      {attribute.values.length > shown.length && <span className="text-xs text-muted-foreground">+{attribute.values.length - shown.length}</span>}
    </span>
  )
}

/** Catalog settings tab: the attribute dictionary (attributes.manage). */
/** `usage`: products with an option named like each attribute (undefined while loading). */
export function AttributesSection({ usage }: { usage?: Record<string, CatalogUse> }) {
  const t = useT()
  const attributes = useAttributesQuery()
  const remove = useDeleteAttributeMutation()
  const [editing, setEditing] = useState<Attribute | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<Attribute | null>(null)
  const deletingUse = deleting ? usage?.[deleting.id] : undefined
  // Audit PC-05: by name, filter address or any value.
  const [search, setSearch] = useState('')
  const shown = (attributes.data ?? []).filter((a) => matchesSearch(search, a.name, a.slug, ...a.values.map((v) => v.value)))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <PageItem id="create">
          {(words) => (
            <Button variant="outline" onClick={() => setEditing(null)}>
              <PlusIcon data-icon="inline-start" /> {words(t('catalog.attributes.new'))}
            </Button>
          )}
        </PageItem>
        {!!attributes.data?.length && <PageItem id="search">{(words) => <CatalogSearch words={words} value={search} onChange={setSearch} />}</PageItem>}
      </div>

      {attributes.isPending ? (
        <LoadingState rows={4} label={t('catalog.attributes.loading')} />
      ) : attributes.error ? (
        <ErrorState error={attributes.error} onRetry={() => attributes.refetch()} />
      ) : attributes.data.length === 0 ? (
        <EmptyState title={t('catalog.attributes.empty')} description={t('catalog.attributes.emptyHint')} />
      ) : !shown.length ? (
        <EmptyState title={t('catalog.noMatch', { search: search.trim() })} action={<Button variant="outline" onClick={() => setSearch('')}>{t('catalog.clearSearch')}</Button>} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead column="name">{t('catalog.col.name')}</TableHead>
                <TableHead column="shown_as" className="hidden md:table-cell">{t('catalog.attributes.shownAs')}</TableHead>
                <TableHead column="values">{t('catalog.attributes.col.values')}</TableHead>
                <TableHead column="filter" className="hidden sm:table-cell">{t('catalog.attributes.col.filter')}</TableHead>
                <TableHead column="products" className="text-right">{t('catalog.col.products')}</TableHead>
                <TableHead column="actions" className="w-24"><span className="sr-only">{t('catalog.actions')}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((a) => (
                <TableRow key={a.id}>
                  <TableCell column="name">
                    <span className="font-medium">{a.name}</span>
                    <span className="block font-mono text-xs text-muted-foreground">{a.slug}</span>
                  </TableCell>
                  <TableCell column="shown_as" className="hidden md:table-cell">{t(`catalog.attributes.display.${a.display}`)}</TableCell>
                  <TableCell column="values"><ValuePreview attribute={a} /></TableCell>
                  <TableCell column="filter" className="hidden sm:table-cell">{a.is_filterable ? <Badge variant="success">{t('common.yes')}</Badge> : <Badge variant="outline">{t('common.no')}</Badge>}</TableCell>
                  <TableCell column="products" className={`text-right tabular-nums ${usage?.[a.id]?.products ? '' : 'text-muted-foreground'}`}>{usage ? (usage[a.id]?.products ?? 0) : '…'}</TableCell>
                  <TableCell column="actions" className="text-right whitespace-nowrap">
                    <Button variant="ghost" size="icon-sm" aria-label={t('catalog.edit', { name: a.name })} onClick={() => setEditing(a)}><PencilIcon /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label={t('catalog.delete', { name: a.name })} onClick={() => setDeleting(a)}><Trash2Icon /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog window="window.catalog.attribute" open={editing !== undefined} onOpenChange={(open) => !open && setEditing(undefined)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          {/* U5b: on the page builder's canvas of this window it shows the form for a new attribute. */}
          {(editing !== undefined || isOpenForDesign('window.catalog.attribute')) && <AttributeForm key={editing?.id ?? 'new'} attribute={editing ?? null} onDone={() => setEditing(undefined)} />}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('catalog.deleteTitle', { name: deleting?.name ?? '' })}
        description={[deletingUse ? t('catalog.attributes.used', { count: deletingUse.products + deletingUse.archived }) : '', t('catalog.attributes.deleteDescription')].filter(Boolean).join(' ')}
        confirmLabel={t('catalog.deleteConfirm')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => toast.success(t('catalog.deleted', { name: deleting.name })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setDeleting(null),
          })
        }
      />
    </div>
  )
}
