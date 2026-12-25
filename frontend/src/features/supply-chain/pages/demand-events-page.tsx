import { useEffect, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import {
  DEMAND_EVENT_PRESETS,
  upliftLabel,
  useDeleteDemandEventMutation,
  useDemandEventsQuery,
  useSaveDemandEventMutation,
  type DemandEvent,
} from '@/features/supply-chain/forecast'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'
import { compareDecimal, trimDecimal } from '@/lib/money'

const UPLIFT = /^-?\d{1,3}(\.\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** The presets in the language on screen (the name filled in is the one shown). */
const PRESET_KEYS: Record<(typeof DEMAND_EVENT_PRESETS)[number], AdminMessageKey> = {
  Ramadan: 'supplyChain.events.preset.ramadan',
  'Eid-ul-Fitr': 'supplyChain.events.preset.eidUlFitr',
  'Eid-ul-Adha': 'supplyChain.events.preset.eidUlAdha',
  'Pohela Boishakh': 'supplyChain.events.preset.pohelaBoishakh',
  'Durga Puja': 'supplyChain.events.preset.durgaPuja',
  Winter: 'supplyChain.events.preset.winter',
}

// Messages are dictionary keys (translated where shown).
const schema = z
  .object({
    name: z.string().trim().min(1, 'supplyChain.events.nameRequired').max(100, 'supplyChain.events.max100'),
    starts_on: z.string().regex(DATE, 'supplyChain.events.required'),
    ends_on: z.string().regex(DATE, 'supplyChain.events.required'),
    uplift_percent: z
      .string()
      .trim()
      .regex(UPLIFT, 'supplyChain.events.upliftInvalid')
      .refine((v) => !UPLIFT.test(v) || (compareDecimal(v, '-90') >= 0 && compareDecimal(v, '500') <= 0), 'supplyChain.events.upliftInvalid'),
    all_categories: z.boolean(),
    category_ids: z.array(z.string()),
    notes: z.string().max(500, 'supplyChain.events.max500'),
  })
  .superRefine((v, ctx) => {
    if (DATE.test(v.starts_on) && DATE.test(v.ends_on) && v.ends_on < v.starts_on) ctx.addIssue({ code: 'custom', path: ['ends_on'], message: 'supplyChain.events.endBeforeStart' })
    if (!v.all_categories && v.category_ids.length === 0) ctx.addIssue({ code: 'custom', path: ['category_ids'], message: 'supplyChain.events.categoryRequired' })
  })
type Values = z.infer<typeof schema>

const FIELDS = ['name', 'starts_on', 'ends_on', 'uplift_percent', 'category_ids', 'notes'] as const

const toValues = (e: DemandEvent | null): Values => ({
  name: e?.name ?? '',
  starts_on: e?.starts_on ?? '',
  ends_on: e?.ends_on ?? '',
  uplift_percent: e ? trimDecimal(e.uplift_percent) || '0' : '',
  all_categories: !e?.category_ids,
  category_ids: e?.category_ids ?? [],
  notes: e?.notes ?? '',
})

function CategoryChoice({ value, onChange, error }: { value: string[]; onChange: (ids: string[]) => void; error?: string }) {
  const { t, message } = useI18n()
  const categories = useCatalogList('categories')
  const rows = flattenCategoryTree((categories.data ?? []).filter((c) => c.is_active || value.includes(c.id)))
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((v) => v !== id))

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="sr-only">{t('supplyChain.events.categories')}</legend>
      <div className="max-h-48 overflow-y-auto rounded-md border p-2" aria-invalid={error ? true : undefined}>
        {categories.isPending ? (
          <p className="text-sm text-muted-foreground">{t('supplyChain.events.loadingCategories')}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('supplyChain.events.noCategories')}</p>
        ) : (
          rows.map((c) => (
            <div key={c.id} className="flex items-center gap-2 py-1" style={{ paddingLeft: `${c.depth}rem` }}>
              <Checkbox id={`event-cat-${c.id}`} checked={value.includes(c.id)} onCheckedChange={(on) => toggle(c.id, on === true)} />
              <Label htmlFor={`event-cat-${c.id}`} className="font-normal">{c.name}</Label>
            </div>
          ))
        )}
      </div>
      {error && <p className="text-sm text-destructive">{message(error)}</p>}
    </fieldset>
  )
}

function DemandEventDialog({ event, open, onOpenChange }: { event: DemandEvent | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT()
  const save = useSaveDemandEventMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(event) })
  const { errors } = form.formState
  const allCategories = useWatch({ control: form.control, name: 'all_categories' })

  useEffect(() => {
    if (open) form.reset(toValues(event))
  }, [open, event, form])

  const onSubmit = form.handleSubmit((v) =>
    save.mutate(
      {
        id: event?.id,
        input: {
          name: v.name.trim(),
          starts_on: v.starts_on,
          ends_on: v.ends_on,
          uplift_percent: v.uplift_percent.trim(),
          category_ids: v.all_categories ? null : v.category_ids,
          notes: v.notes.trim() || null,
        },
      },
      {
        onSuccess: (saved) => {
          toast.success(t('supplyChain.events.saved', { name: saved.name }))
          onOpenChange(false)
        },
        onError: (error) => handleFormError(error, form.setError, FIELDS),
      },
    ),
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{event ? t('supplyChain.events.editTitle', { name: event.name }) : t('supplyChain.events.addTitle')}</DialogTitle>
          <DialogDescription>{t('supplyChain.events.dialogDescription')}</DialogDescription>
        </DialogHeader>
        <form id="demand-event-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2 sm:col-span-2">
            <FormField label={t('supplyChain.events.name')} error={errors.name?.message}>
              <Input {...form.register('name')} />
            </FormField>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('supplyChain.events.presets')}>
              {DEMAND_EVENT_PRESETS.map((preset) => {
                const label = t(PRESET_KEYS[preset])
                return (
                  <Button key={preset} type="button" size="sm" variant="outline" className="h-7" onClick={() => form.setValue('name', label, { shouldDirty: true, shouldValidate: !!errors.name })}>
                    {label}
                  </Button>
                )
              })}
            </div>
          </div>
          <FormField label={t('supplyChain.events.startsOn')} error={errors.starts_on?.message}><Input type="date" {...form.register('starts_on')} /></FormField>
          <FormField label={t('supplyChain.events.endsOn')} error={errors.ends_on?.message}><Input type="date" {...form.register('ends_on')} /></FormField>
          <FormField label={t('supplyChain.events.uplift')} error={errors.uplift_percent?.message} hint={t('supplyChain.events.upliftHint')}>
            <Input inputMode="decimal" {...form.register('uplift_percent')} />
          </FormField>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Controller
              control={form.control}
              name="all_categories"
              render={({ field }) => (
                <div className="flex items-center gap-2">
                  <Switch id="event-all-categories" checked={field.value} onCheckedChange={field.onChange} />
                  <Label htmlFor="event-all-categories">{t('supplyChain.events.allCategories')}</Label>
                </div>
              )}
            />
            {!allCategories && (
              <Controller control={form.control} name="category_ids" render={({ field }) => <CategoryChoice value={field.value} onChange={field.onChange} error={errors.category_ids?.message} />} />
            )}
          </div>
          <FormField label={t('supplyChain.events.notes')} error={errors.notes?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('notes')} /></FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="demand-event-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {event ? t('supplyChain.events.saveChanges') : t('supplyChain.events.add')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Purchasing → Demand events: festival and season dates that lift (or lower) reorder forecasts. */
export function DemandEventsPage() {
  const can = useCan()
  const t = useT()
  const canEdit = can('purchases.settings')
  const { data, error, isPending, refetch } = useDemandEventsQuery()
  const remove = useDeleteDemandEventMutation()
  const [editing, setEditing] = useState<DemandEvent | null | undefined>(undefined)
  const [removing, setRemoving] = useState<DemandEvent | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('supplyChain.purchasing')}
        description={t('supplyChain.events.description')}
        actions={canEdit && <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('supplyChain.events.add'))}</Button>}</PageItem>}
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('supplyChain.purchasingSections')} />

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={4} label={t('supplyChain.events.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('supplyChain.events.emptyTitle')} description={canEdit ? t('supplyChain.events.emptyHint') : undefined} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="event">{t('supplyChain.events.col.event')}</TableHead>
                  <TableHead column="dates">{t('supplyChain.events.col.dates')}</TableHead>
                  <TableHead column="uplift" className="text-right">{t('supplyChain.events.col.uplift')}</TableHead>
                  <TableHead column="categories" className="hidden md:table-cell">{t('supplyChain.events.col.categories')}</TableHead>
                  {canEdit && <TableHead column="actions" className="w-24"><span className="sr-only">{t('supplyChain.col.actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell column="event">
                      <div className="font-medium">{e.name}</div>
                      {e.notes && <div className="text-xs text-muted-foreground">{e.notes}</div>}
                    </TableCell>
                    <TableCell column="dates" className="whitespace-nowrap">{e.starts_on} – {e.ends_on}</TableCell>
                    <TableCell column="uplift" className="text-right font-mono">{upliftLabel(e.uplift_percent) ?? '0 %'}</TableCell>
                    <TableCell column="categories" className="hidden md:table-cell">
                      {e.category_ids === null ? (
                        <span className="text-muted-foreground">{t('supplyChain.events.all')}</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {e.category_ids.map((id) => <Badge key={id} variant="outline">{e.categories?.find((c) => c.id === id)?.name ?? t('supplyChain.events.unknownCategory')}</Badge>)}
                        </div>
                      )}
                    </TableCell>
                    {canEdit && (
                      <TableCell column="actions" className="text-right whitespace-nowrap">
                        <Button variant="ghost" size="icon-sm" aria-label={t('supplyChain.events.editAria', { name: e.name })} onClick={() => setEditing(e)}><PencilIcon /></Button>
                        <Button variant="ghost" size="icon-sm" aria-label={t('supplyChain.events.deleteAria', { name: e.name })} onClick={() => setRemoving(e)}><Trash2Icon /></Button>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>

      {canEdit && <DemandEventDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} event={editing ?? null} />}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('supplyChain.events.deleteTitle', { name: removing?.name ?? t('supplyChain.events.thisEvent') })}
        description={t('supplyChain.events.deleteDescription')}
        confirmLabel={t('supplyChain.events.delete')}
        destructive
        pending={remove.isPending}
        onConfirm={() =>
          removing &&
          remove.mutate(removing.id, {
            onSuccess: () => toast.success(t('supplyChain.events.deleted', { name: removing.name })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setRemoving(null),
          })
        }
      />
    </div>
  )
}
