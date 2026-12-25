import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Loader2Icon, PencilIcon, PlusIcon, TagIcon, Trash2Icon, WandSparklesIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import {
  fetchVariantsAt,
  generateCodes,
  generateCount,
  GENERATE_MAX,
  productsHere,
  useDeleteLocationMutation,
  useGenerateLocationsMutation,
  useLocationsQuery,
  useSaveLocationMutation,
  type GenerateInput,
  type StorageLocation,
} from '@/features/inventory/locations-api'
import { INVENTORY_TABS } from '@/features/inventory/sections'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'

/** Field errors of a 422, first message per field (`aisles.0` → `aisles`). */
function fieldErrors(err: unknown): Record<string, string> | null {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_FAILED') return null
  const out: Record<string, string> = {}
  for (const [key, messages] of Object.entries(err.fieldErrors)) out[key.split('.')[0] as string] ??= messages[0] ?? err.message
  return out
}

/** SC7: /inventory/locations — the shelves / bins of a store in walking order. */
export function LocationsPage() {
  const t = useT()
  const can = useCan()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const storeId = params.get('store_id')
  const canManage = can('inventory.manage')
  const { data, error, isPending, refetch } = useLocationsQuery(storeId)
  const [editing, setEditing] = useState<StorageLocation | null | undefined>(undefined)
  const [generating, setGenerating] = useState(false)
  const [removing, setRemoving] = useState<StorageLocation | null>(null)
  const [labelling, setLabelling] = useState<string | null>(null)
  const remove = useDeleteLocationMutation(storeId ?? '')

  const printLabels = async (location: StorageLocation) => {
    if (!storeId) return
    setLabelling(location.id)
    try {
      const ids = await fetchVariantsAt(storeId, location.id)
      if (ids.length === 0) toast.info(t('inventory.locations.noProducts', { code: location.code }))
      else navigate(`/products/labels?variant_ids=${ids.join(',')}&store_id=${storeId}`)
    } catch (e) {
      toast.error(e instanceof Error ? errorMessage(e) : t('inventory.locations.loadFailed'))
    } finally {
      setLabelling(null)
    }
  }

  const confirmRemove = () => {
    if (!removing) return
    remove.mutate(removing.id, {
      onSuccess: (outcome) => {
        toast.success(outcome === 'deleted' ? t('inventory.locations.deleted', { code: removing.code }) : t('inventory.locations.deactivated', { code: removing.code }))
        setRemoving(null)
      },
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('inventory.title')}
        description={t('inventory.locations.description')}
        actions={storeId && canManage ? (
          <>
            <PageItem id="generate">
              {(words) => <Button variant="outline" onClick={() => setGenerating(true)}><WandSparklesIcon data-icon="inline-start" /> {words(t('inventory.locations.generate'))}</Button>}
            </PageItem>
            <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('inventory.locations.add'))}</Button>}</PageItem>
          </>
        ) : undefined}
      />
      <SectionTabs tabs={INVENTORY_TABS} label={t('inventory.sections')} />
      <PagePart id="filters">
        <PageItem id="store">
          <div className="w-full sm:w-64">
            <StoreSelect value={storeId} onChange={(id) => setParams({ store_id: id }, { replace: true })} aria-label={t('inventory.col.store')} />
          </div>
        </PageItem>
      </PagePart>

      <PagePart id="table">
        {!storeId ? (
          <EmptyState title={t('inventory.locations.chooseStore')} description={t('inventory.locations.chooseStoreHint')} />
        ) : isPending ? (
          <LoadingState rows={5} label={t('inventory.locations.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.length === 0 ? (
          <EmptyState title={t('inventory.locations.empty')} description={canManage ? t('inventory.locations.emptyHint') : undefined} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('inventory.locations.table')}>
              <TableHeader>
                <TableRow>
                  <TableHead column="code">{t('inventory.locations.code')}</TableHead>
                  <TableHead column="name" className="hidden sm:table-cell">{t('inventory.locations.name')}</TableHead>
                  <TableHead column="zone" className="hidden sm:table-cell">{t('inventory.locations.zone')}</TableHead>
                  <TableHead column="order" className="hidden text-right md:table-cell">{t('inventory.locations.order')}</TableHead>
                  <TableHead column="products_here" className="text-right">{t('inventory.locations.productsHere')}</TableHead>
                  <TableHead column="actions"><span className="sr-only">{t('inventory.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((l) => (
                  <TableRow key={l.id} data-inactive={l.is_active ? undefined : 'true'}>
                    <TableCell column="code" className="font-mono font-medium">
                      {l.code}
                      {!l.is_active && <Badge variant="outline" className="ml-2 font-sans">{t('inventory.inactive')}</Badge>}
                    </TableCell>
                    <TableCell column="name" className="hidden text-sm sm:table-cell">{l.name ?? '—'}</TableCell>
                    <TableCell column="zone" className="hidden text-sm sm:table-cell">{l.zone ?? '—'}</TableCell>
                    <TableCell column="order" className="hidden text-right font-mono md:table-cell">{l.sort_order}</TableCell>
                    <TableCell column="products_here" className="text-right font-mono">
                      {productsHere(l) > 0 ? <Link to={`/inventory?store_id=${storeId}&location_id=${l.id}`} className="underline-offset-4 hover:underline">{productsHere(l)}</Link> : 0}
                    </TableCell>
                    <TableCell column="actions">
                      <div className="flex justify-end gap-1">
                        {can('products.view') && (
                          <Button size="sm" variant="ghost" aria-label={t('inventory.locations.labels', { code: l.code })} disabled={labelling === l.id} onClick={() => void printLabels(l)}>
                            {labelling === l.id ? <Loader2Icon className="animate-spin" /> : <TagIcon />}
                          </Button>
                        )}
                        {canManage && <Button size="sm" variant="ghost" aria-label={t('inventory.locations.edit', { code: l.code })} onClick={() => setEditing(l)}><PencilIcon /></Button>}
                        {canManage && <Button size="sm" variant="ghost" aria-label={t('inventory.locations.remove', { code: l.code })} onClick={() => setRemoving(l)}><Trash2Icon /></Button>}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>

      {storeId && editing !== undefined && <LocationDialog storeId={storeId} location={editing} next={(data ?? []).reduce((max, l) => Math.max(max, l.sort_order), 0) + 10} onClose={() => setEditing(undefined)} />}
      {storeId && generating && <GenerateDialog storeId={storeId} onClose={() => setGenerating(false)} />}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing ? t('inventory.locations.removeTitle', { code: removing.code }) : t('inventory.locations.removeTitleAny')}
        description={t('inventory.locations.removeDescription')}
        confirmLabel={t('inventory.locations.removeConfirm')}
        pending={remove.isPending}
        onConfirm={confirmRemove}
      />
    </div>
  )
}

function LocationDialog({ storeId, location, next, onClose }: { storeId: string; location: StorageLocation | null; next: number; onClose: () => void }) {
  const t = useT()
  const save = useSaveLocationMutation(storeId)
  const [code, setCode] = useState(location?.code ?? '')
  const [name, setName] = useState(location?.name ?? '')
  const [zone, setZone] = useState(location?.zone ?? '')
  const [order, setOrder] = useState(String(location?.sort_order ?? next))
  const [active, setActive] = useState(location?.is_active ?? true)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!code.trim()) local.code = t('inventory.locations.codeRequired')
    if (!/^\d+$/.test(order)) local.sort_order = t('inventory.locations.orderInvalid')
    setErrors(local)
    if (Object.keys(local).length) return
    save.mutate(
      { id: location?.id, input: { code: code.trim(), name: name.trim() || null, zone: zone.trim() || null, sort_order: Number(order), is_active: active } },
      {
        onSuccess: (l) => {
          toast.success(location ? t('inventory.locations.saved', { code: l.code }) : t('inventory.locations.added', { code: l.code }))
          onClose()
        },
        onError: (err) => setErrors(fieldErrors(err) ?? { form: errorMessage(err) }),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{location ? t('inventory.locations.edit', { code: location.code }) : t('inventory.locations.add')}</DialogTitle>
          <DialogDescription>{t('inventory.locations.orderHint')}</DialogDescription>
        </DialogHeader>
        <form id="location-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('inventory.locations.code')} error={errors.code}><Input maxLength={30} value={code} onChange={(e) => setCode(e.target.value)} /></FormField>
          <FormField label={t('inventory.locations.order')} error={errors.sort_order}><Input inputMode="numeric" value={order} onChange={(e) => setOrder(e.target.value.replace(/\D/g, ''))} /></FormField>
          <FormField label={t('inventory.locations.name')} error={errors.name}><Input maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></FormField>
          <FormField label={t('inventory.locations.zone')} error={errors.zone}><Input maxLength={30} value={zone} onChange={(e) => setZone(e.target.value)} /></FormField>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Switch id="location-active" checked={active} onCheckedChange={setActive} />
            <Label htmlFor="location-active" className="font-normal">{t('inventory.active')}</Label>
          </div>
          {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>{t('common.cancel')}</Button>
          <Button type="submit" form="location-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />} {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type RangeText = [string, string]

/** A whole-number range from low to high (as the server builds it). */
const toRange = ([from, to]: RangeText): [number, number] | null => (/^\d{1,3}$/.test(from) && /^\d{1,3}$/.test(to) && Number(from) <= Number(to) ? [Number(from), Number(to)] : null)

function RangeFields({ legend, value, onChange, optional }: { legend: string; value: RangeText; onChange: (v: RangeText) => void; optional?: boolean }) {
  const t = useT()
  const digits = (s: string) => s.replace(/\D/g, '').slice(0, 3)
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-sm font-medium">{legend}{optional && <span className="font-normal text-muted-foreground"> ({t('common.optional')})</span>}</legend>
      <div className="flex items-center gap-2">
        <Input aria-label={t('inventory.locations.rangeFrom', { legend })} inputMode="numeric" className="w-20" value={value[0]} onChange={(e) => onChange([digits(e.target.value), value[1]])} />
        <span className="text-muted-foreground">{t('inventory.locations.rangeTo')}</span>
        <Input aria-label={t('inventory.locations.rangeToLabel', { legend })} inputMode="numeric" className="w-20" value={value[1]} onChange={(e) => onChange([value[0], digits(e.target.value)])} />
      </div>
    </fieldset>
  )
}

function GenerateDialog({ storeId, onClose }: { storeId: string; onClose: () => void }) {
  const t = useT()
  const generate = useGenerateLocationsMutation(storeId)
  const [prefix, setPrefix] = useState('A')
  const [aisles, setAisles] = useState<RangeText>(['1', '1'])
  const [shelves, setShelves] = useState<RangeText>(['1', '5'])
  const [levels, setLevels] = useState<RangeText>(['', ''])
  const [error, setError] = useState<string | null>(null)

  const a = toRange(aisles)
  const s = toRange(shelves)
  const useLevels = levels[0] !== '' || levels[1] !== ''
  const l = useLevels ? toRange(levels) : null
  const input: GenerateInput | null = a && s && (!useLevels || l) ? { prefix: prefix.trim(), aisles: a, shelves: s, ...(l ? { levels: l } : {}) } : null
  const count = input ? generateCount(input) : 0
  const tooMany = count > GENERATE_MAX
  const preview = input && !tooMany ? generateCodes(input, 6) : []

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!input || tooMany) return
    setError(null)
    generate.mutate(input, {
      onSuccess: (r) => {
        toast.success(r.skipped ? t('inventory.locations.generatedSkipped', { count: r.created, skipped: r.skipped }) : t('inventory.locations.generated', { count: r.created }))
        onClose()
      },
      onError: (err) => setError(errorMessage(err)),
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('inventory.locations.generateTitle')}</DialogTitle>
          <DialogDescription>{t('inventory.locations.generateDescription', { max: GENERATE_MAX })}</DialogDescription>
        </DialogHeader>
        <form id="generate-form" onSubmit={submit} noValidate className="grid gap-4">
          <FormField label={t('inventory.locations.prefix')}><Input className="w-32" maxLength={10} value={prefix} onChange={(e) => setPrefix(e.target.value)} /></FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <RangeFields legend={t('inventory.locations.aisles')} value={aisles} onChange={setAisles} />
            <RangeFields legend={t('inventory.locations.shelves')} value={shelves} onChange={setShelves} />
            <RangeFields legend={t('inventory.locations.levels')} value={levels} onChange={setLevels} optional />
          </div>
          <div role="status" className="rounded-md border bg-muted/40 p-3 text-sm" data-testid="generate-preview">
            {!input ? (
              t('inventory.locations.rangeHint')
            ) : tooMany ? (
              <span className="text-destructive">{t('inventory.locations.tooMany', { count, max: GENERATE_MAX })}</span>
            ) : (
              <>
                <span className="font-medium">{t('inventory.locations.codes', { count })}</span> <span className="font-mono">{preview.join(', ')}{count > preview.length ? ', …' : ''}</span>
              </>
            )}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={generate.isPending}>{t('common.cancel')}</Button>
          <Button type="submit" form="generate-form" disabled={!input || tooMany || generate.isPending}>
            {generate.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />} {t('inventory.locations.generate')} {input && !tooMany ? count : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
