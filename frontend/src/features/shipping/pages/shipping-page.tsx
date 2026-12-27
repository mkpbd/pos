import { useState } from 'react'
import { MapPinIcon, MapPinOffIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { useDeleteMethodMutation, useDeleteZoneMutation, useDistrictsQuery, useShippingZonesQuery, type ShippingMethod, type ShippingZone } from '@/features/shipping/api'
import { AreasDialog } from '@/features/shipping/components/areas-dialog'
import { MethodDialog } from '@/features/shipping/components/method-dialog'
import { ZoneDialog } from '@/features/shipping/components/zone-dialog'
import { feeSummary, uncoveredDistricts, weightSummary } from '@/features/shipping/shipping'
import { etaLabel } from '@/features/web-orders/orders'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useI18n } from '@/i18n/use-i18n'

const MAX_LISTED_DISTRICTS = 8

/** A phone row: name, status and buttons, then (after the ::before line break) fee, cash on delivery and time. */
const ROW = "max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-4 max-md:gap-y-2 max-md:p-3 max-md:before:order-1 max-md:before:w-full max-md:before:content-['']"

function districtSummary(districts: { name: string }[]): string {
  if (districts.length === 0) return translate('shipping.zones.noDistricts')
  const names = districts.map((d) => d.name).sort((a, b) => a.localeCompare(b))
  const shown = names.slice(0, MAX_LISTED_DISTRICTS).join(', ')
  return names.length > MAX_LISTED_DISTRICTS ? translate('shipping.zones.andMore', { names: shown, count: names.length - MAX_LISTED_DISTRICTS }) : shown
}

type Deleting = { kind: 'zone'; zone: ShippingZone } | { kind: 'method'; method: ShippingMethod }

function ZoneCard({ zone, currency, onEdit, onAreas, onAddMethod, onEditMethod, onDelete }: {
  zone: ShippingZone
  currency: string | undefined
  onEdit: () => void
  onAreas: () => void
  onAddMethod: () => void
  onEditMethod: (m: ShippingMethod) => void
  onDelete: (d: Deleting) => void
}) {
  const { t, money } = useI18n()
  const methods = [...zone.methods].sort((a, b) => a.sort_order - b.sort_order)
  return (
    <Card>
      <CardHeader className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="flex items-center gap-2">
            {zone.name}
            <Badge variant={zone.is_active ? 'success' : 'outline'}>{zone.is_active ? t('shipping.active') : t('shipping.inactive')}</Badge>
          </CardTitle>
          <CardDescription>
            <span className="font-medium">{t('shipping.zones.districtCount', { count: zone.districts.length })}</span>
            {zone.districts.length > 0 && ': '}
            {districtSummary(zone.districts)}
          </CardDescription>
        </div>
        <PageItems className="flex gap-1">
          <PageItem id="edit_zone">{(words) => <Button variant="outline" size="sm" onClick={onEdit}><PencilIcon data-icon="inline-start" /> {words(t('shipping.zones.edit'))}</Button>}</PageItem>
          <PageItem id="areas"><Button variant="outline" size="sm" aria-label={t('shipping.zones.areasOf', { name: zone.name })} onClick={onAreas}><MapPinIcon data-icon="inline-start" /> {t('shipping.zones.areas')}</Button></PageItem>
          <PageItem id="delete_zone"><Button variant="ghost" size="icon-sm" aria-label={t('shipping.deleteName', { name: zone.name })} onClick={() => onDelete({ kind: 'zone', zone })}><Trash2Icon /></Button></PageItem>
        </PageItems>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {methods.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('shipping.zones.noMethods')}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('shipping.zones.methodsIn', { name: zone.name })} className="max-md:block">
              <TableHeader className="max-md:hidden">
                <TableRow>
                  <TableHead column="method">{t('shipping.zones.col.method')}</TableHead>
                  <TableHead column="fee">{t('shipping.zones.col.fee')}</TableHead>
                  <TableHead column="cod">{t('shipping.zones.col.cod')}</TableHead>
                  <TableHead column="eta">{t('shipping.zones.col.eta')}</TableHead>
                  <TableHead column="status">{t('shipping.status')}</TableHead>
                  <TableHead column="actions"><span className="sr-only">{t('shipping.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="max-md:block">
                {methods.map((m) => (
                  <TableRow key={m.id} className={ROW}>
                    <TableCell column="method" className="whitespace-normal max-md:min-w-0 max-md:flex-1 max-md:p-0">
                      <div className="font-medium">{m.name}</div>
                      {m.description && <div className="text-xs text-muted-foreground">{m.description}</div>}
                    </TableCell>
                    <TableCell column="fee" className="text-sm max-md:order-2 max-md:p-0 max-md:font-medium">
                      {feeSummary(m, currency)}
                      {weightSummary(m, currency) && <div className="text-xs font-normal text-muted-foreground">{weightSummary(m, currency)}</div>}
                    </TableCell>
                    <TableCell column="cod" className="text-sm max-md:order-2 max-md:p-0"><span className="text-muted-foreground md:hidden">{t('shipping.zones.codShort')} </span>{m.cod_allowed ? (/^0+(\.0+)?$/.test(m.cod_fee) ? t('shipping.yes') : t('shipping.zones.codFee', { fee: money(m.cod_fee) })) : t('shipping.no')}</TableCell>
                    <TableCell column="eta" className="text-sm max-md:order-2 max-md:p-0">{etaLabel(m.eta_min_days, m.eta_max_days)}</TableCell>
                    <TableCell column="status" className="max-md:p-0"><Badge variant={m.is_active ? 'success' : 'outline'}>{m.is_active ? t('shipping.active') : t('shipping.inactive')}</Badge></TableCell>
                    <TableCell column="actions" className="text-right max-md:p-0">
                      <Button variant="ghost" size="icon-sm" aria-label={t('shipping.edit', { name: m.name })} onClick={() => onEditMethod(m)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('shipping.deleteName', { name: m.name })} onClick={() => onDelete({ kind: 'method', method: m })}><Trash2Icon /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <PageItem id="add_method">
          {(words) => <Button variant="outline" size="sm" className="self-start" onClick={onAddMethod}><PlusIcon data-icon="inline-start" /> {words(t('shipping.zones.addMethod'))}</Button>}
        </PageItem>
      </CardContent>
    </Card>
  )
}

export function ShippingPage() {
  const { t } = useI18n()
  const me = useAuth()
  const currency = me.organization?.base_currency
  const zones = useShippingZonesQuery()
  const districts = useDistrictsQuery()
  const deleteZone = useDeleteZoneMutation()
  const deleteMethod = useDeleteMethodMutation()
  // undefined = closed, null = new.
  const [editingZone, setEditingZone] = useState<ShippingZone | null | undefined>(undefined)
  const [editingMethod, setEditingMethod] = useState<{ zone: ShippingZone; method: ShippingMethod | null } | null>(null)
  const [deleting, setDeleting] = useState<Deleting | null>(null)
  const [areasOf, setAreasOf] = useState<ShippingZone | null>(null)

  const list = [...(zones.data ?? [])].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
  const uncovered = zones.data && districts.data ? uncoveredDistricts(districts.data, zones.data) : []
  const deletingName = deleting ? (deleting.kind === 'zone' ? deleting.zone.name : deleting.method.name) : ''

  const confirmDelete = () => {
    if (!deleting) return
    const done = { onSuccess: () => toast.success(t('shipping.deleted', { name: deletingName })), onError: (e: Error) => toast.error(errorMessage(e)), onSettled: () => setDeleting(null) }
    if (deleting.kind === 'zone') deleteZone.mutate(deleting.zone.id, done)
    else deleteMethod.mutate(deleting.method.id, done)
  }

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="intro">
        <PageItems className="flex flex-wrap items-center justify-between gap-3">
          <PageItem id="note">{(words) => <p className="max-w-2xl text-sm text-muted-foreground">{words(t('shipping.zones.intro'))}</p>}</PageItem>
          <PageItem id="create">
            {(words) => <Button className="max-sm:w-full" onClick={() => setEditingZone(null)}><PlusIcon data-icon="inline-start" /> {words(t('shipping.zones.new'))}</Button>}
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="zones">
        {zones.isPending ? (
          <LoadingState rows={4} label={t('shipping.zones.loading')} />
        ) : zones.error ? (
          <ErrorState error={zones.error} onRetry={() => zones.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title={t('shipping.zones.empty')} description={t('shipping.zones.emptyHint')} />
        ) : (
          <div className="flex flex-col gap-4">
            {uncovered.length > 0 && (
              <PageItem id="uncovered">
                <p role="note" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                  <MapPinOffIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span><span className="font-medium">{t('shipping.zones.uncovered', { count: uncovered.length })}</span> {districtSummary(uncovered)}</span>
                </p>
              </PageItem>
            )}
            {list.map((zone) => (
              <ZoneCard
                key={zone.id}
                zone={zone}
                currency={currency}
                onEdit={() => setEditingZone(zone)}
                onAreas={() => setAreasOf(zone)}
                onAddMethod={() => setEditingMethod({ zone, method: null })}
                onEditMethod={(method) => setEditingMethod({ zone, method })}
                onDelete={setDeleting}
              />
            ))}
          </div>
        )}
      </PagePart>

      {editingZone !== undefined && <ZoneDialog key={editingZone?.id ?? 'new'} zone={editingZone} zones={list} onClose={() => setEditingZone(undefined)} />}
      {editingMethod && (
        <MethodDialog
          key={`${editingMethod.zone.id}:${editingMethod.method?.id ?? 'new'}`}
          zone={editingMethod.zone}
          method={editingMethod.method}
          currency={currency}
          onClose={() => setEditingMethod(null)}
        />
      )}
      {areasOf && <AreasDialog key={areasOf.id} zone={areasOf} currency={currency} onClose={() => setAreasOf(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('shipping.deleteTitle', { name: deletingName })}
        description={
          deleting?.kind === 'zone'
            ? t('shipping.zones.deleteZoneText')
            : t('shipping.zones.deleteMethodText')
        }
        confirmLabel={t('shipping.delete')}
        pending={deleteZone.isPending || deleteMethod.isPending}
        onConfirm={confirmDelete}
      />
    </div>
  )
}
