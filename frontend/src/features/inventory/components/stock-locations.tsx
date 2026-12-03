import { useState } from 'react'
import { Loader2Icon, MapPinIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NO_LOCATION, useBulkAssignLocationMutation, useLocationsQuery, type LocationFilterValue } from '@/features/inventory/locations-api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

const ALL = 'all'

/** SC7: filter the stock list of one store by location, or to products with none. */
export function LocationFilter({ storeId, value, onChange }: { storeId: string; value: LocationFilterValue; onChange: (v: LocationFilterValue) => void }) {
  const t = useT()
  const { data } = useLocationsQuery(storeId)
  return (
    <div className="w-48">
      <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? '' : v)}>
        <SelectTrigger className="w-full" aria-label={t('inventory.locationFilter.label')}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{t('inventory.locationFilter.all')}</SelectItem>
          <SelectItem value={NO_LOCATION}>{t('inventory.noLocation')}</SelectItem>
          {(data ?? []).filter((l) => l.is_active).map((l) => <SelectItem key={l.id} value={l.id}>{l.code}{l.name ? ` · ${l.name}` : ''}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

/** SC7: bulk "Set location" for the selected stock rows of one store (primary where none, else overflow). */
export function SetLocationBar({ storeId, variantIds, onDone }: { storeId: string; variantIds: string[]; onDone: () => void }) {
  const t = useT()
  const { data } = useLocationsQuery(storeId)
  const assign = useBulkAssignLocationMutation()
  const [locationId, setLocationId] = useState('')
  const code = data?.find((l) => l.id === locationId)?.code

  const apply = () => {
    if (!locationId || variantIds.length === 0 || assign.isPending) return
    assign.mutate({ store_id: storeId, location_id: locationId, variant_ids: variantIds }, {
      onSuccess: () => {
        toast.success(code ? t('inventory.setLocation.done', { count: variantIds.length, code }) : t('inventory.setLocation.doneNoCode', { count: variantIds.length }))
        onDone()
      },
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  return (
    <div role="toolbar" aria-label={t('inventory.setLocation.toolbar')} className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
      <span className="px-1 text-sm font-medium" aria-live="polite">{t('inventory.setLocation.selected', { count: variantIds.length })}</span>
      <div className="w-48">
        <Select value={locationId || undefined} onValueChange={setLocationId}>
          <SelectTrigger className="w-full" aria-label={t('inventory.setLocation.to')}><SelectValue placeholder={t('inventory.setLocation.choose')} /></SelectTrigger>
          <SelectContent>
            {(data ?? []).filter((l) => l.is_active).map((l) => <SelectItem key={l.id} value={l.id}>{l.code}{l.name ? ` · ${l.name}` : ''}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Button size="sm" onClick={apply} disabled={!locationId || assign.isPending}>
        {assign.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <MapPinIcon data-icon="inline-start" />} {t('inventory.setLocation.apply')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onDone}>{t('inventory.setLocation.clear')}</Button>
    </div>
  )
}
