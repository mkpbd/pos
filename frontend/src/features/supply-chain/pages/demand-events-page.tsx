import { useEffect, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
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
import { handleFormError } from '@/lib/forms'
import { compareDecimal, trimDecimal } from '@/lib/money'

const UPLIFT = /^-?\d{1,3}(\.\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

const schema = z
  .object({
    name: z.string().trim().min(1, 'Give the event a name.').max(100, 'At most 100 characters.'),
    starts_on: z.string().regex(DATE, 'Required.'),
    ends_on: z.string().regex(DATE, 'Required.'),
    uplift_percent: z
      .string()
      .trim()
      .regex(UPLIFT, 'A percentage from −90 to 500.')
      .refine((v) => !UPLIFT.test(v) || (compareDecimal(v, '-90') >= 0 && compareDecimal(v, '500') <= 0), 'A percentage from −90 to 500.'),
    all_categories: z.boolean(),
    category_ids: z.array(z.string()),
    notes: z.string().max(500, 'At most 500 characters.'),
  })
  .superRefine((v, ctx) => {
    if (DATE.test(v.starts_on) && DATE.test(v.ends_on) && v.ends_on < v.starts_on) ctx.addIssue({ code: 'custom', path: ['ends_on'], message: 'On or after the start.' })
    if (!v.all_categories && v.category_ids.length === 0) ctx.addIssue({ code: 'custom', path: ['category_ids'], message: 'Choose at least one category.' })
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
  const categories = useCatalogList('categories')
  const rows = flattenCategoryTree((categories.data ?? []).filter((c) => c.is_active || value.includes(c.id)))
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((v) => v !== id))

  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="sr-only">Categories</legend>
      <div className="max-h-48 overflow-y-auto rounded-md border p-2" aria-invalid={error ? true : undefined}>
        {categories.isPending ? (
          <p className="text-sm text-muted-foreground">Loading categories…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No categories yet.</p>
        ) : (
          rows.map((c) => (
            <div key={c.id} className="flex items-center gap-2 py-1" style={{ paddingLeft: `${c.depth}rem` }}>
              <Checkbox id={`event-cat-${c.id}`} checked={value.includes(c.id)} onCheckedChange={(on) => toggle(c.id, on === true)} />
              <Label htmlFor={`event-cat-${c.id}`} className="font-normal">{c.name}</Label>
            </div>
          ))
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  )
}

function DemandEventDialog({ event, open, onOpenChange }: { event: DemandEvent | null; open: boolean; onOpenChange: (open: boolean) => void }) {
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
          toast.success(`${saved.name} saved.`)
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
          <DialogTitle>{event ? `Edit ${event.name}` : 'Add demand event'}</DialogTitle>
          <DialogDescription>Reorder suggestions raise (or lower) the daily demand of the days this event covers.</DialogDescription>
        </DialogHeader>
        <form id="demand-event-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2 sm:col-span-2">
            <FormField label="Name" error={errors.name?.message}>
              <Input {...form.register('name')} />
            </FormField>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Presets">
              {DEMAND_EVENT_PRESETS.map((preset) => (
                <Button key={preset} type="button" size="sm" variant="outline" className="h-7" onClick={() => form.setValue('name', preset, { shouldDirty: true, shouldValidate: !!errors.name })}>
                  {preset}
                </Button>
              ))}
            </div>
          </div>
          <FormField label="Starts on" error={errors.starts_on?.message}><Input type="date" {...form.register('starts_on')} /></FormField>
          <FormField label="Ends on" error={errors.ends_on?.message}><Input type="date" {...form.register('ends_on')} /></FormField>
          <FormField label="Uplift (%)" error={errors.uplift_percent?.message} hint="E.g. 40 sells 40 % more a day; −20 sells less.">
            <Input inputMode="decimal" {...form.register('uplift_percent')} />
          </FormField>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Controller
              control={form.control}
              name="all_categories"
              render={({ field }) => (
                <div className="flex items-center gap-2">
                  <Switch id="event-all-categories" checked={field.value} onCheckedChange={field.onChange} />
                  <Label htmlFor="event-all-categories">All categories</Label>
                </div>
              )}
            />
            {!allCategories && (
              <Controller control={form.control} name="category_ids" render={({ field }) => <CategoryChoice value={field.value} onChange={field.onChange} error={errors.category_ids?.message} />} />
            )}
          </div>
          <FormField label="Notes" error={errors.notes?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('notes')} /></FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="demand-event-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {event ? 'Save changes' : 'Add event'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Purchasing → Demand events: festival and season dates that lift (or lower) reorder forecasts. */
export function DemandEventsPage() {
  const can = useCan()
  const canEdit = can('purchases.settings')
  const { data, error, isPending, refetch } = useDemandEventsQuery()
  const remove = useDeleteDemandEventMutation()
  const [editing, setEditing] = useState<DemandEvent | null | undefined>(undefined)
  const [removing, setRemoving] = useState<DemandEvent | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Purchasing"
        description="Festivals and seasons with their dates each year. Reorder suggestions order more for the days they cover."
        actions={canEdit && <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> Add event</Button>}
      />
      <SectionTabs tabs={PURCHASING_TABS} label="Purchasing sections" />

      {isPending ? (
        <LoadingState rows={4} label="Loading demand events" />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title="No demand events yet" description={canEdit ? 'Add Ramadan, Eid or other busy periods with this year’s dates.' : undefined} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Event</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead className="text-right">Uplift</TableHead>
                <TableHead className="hidden md:table-cell">Categories</TableHead>
                {canEdit && <TableHead className="w-24"><span className="sr-only">Actions</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <div className="font-medium">{e.name}</div>
                    {e.notes && <div className="text-xs text-muted-foreground">{e.notes}</div>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{e.starts_on} – {e.ends_on}</TableCell>
                  <TableCell className="text-right font-mono">{upliftLabel(e.uplift_percent) ?? '0 %'}</TableCell>
                  <TableCell className="hidden md:table-cell">
                    {e.category_ids === null ? (
                      <span className="text-muted-foreground">All</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {e.category_ids.map((id) => <Badge key={id} variant="outline">{e.categories?.find((c) => c.id === id)?.name ?? 'Unknown category'}</Badge>)}
                      </div>
                    )}
                  </TableCell>
                  {canEdit && (
                    <TableCell className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${e.name}`} onClick={() => setEditing(e)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${e.name}`} onClick={() => setRemoving(e)}><Trash2Icon /></Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {canEdit && <DemandEventDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} event={editing ?? null} />}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Delete ${removing?.name ?? 'this event'}?`}
        description="Reorder suggestions stop counting it."
        confirmLabel="Delete"
        destructive
        pending={remove.isPending}
        onConfirm={() =>
          removing &&
          remove.mutate(removing.id, {
            onSuccess: () => toast.success(`${removing.name} deleted.`),
            onError: (e) => toast.error(e.message),
            onSettled: () => setRemoving(null),
          })
        }
      />
    </div>
  )
}
