import { useState } from 'react'
import { Loader2Icon, MapPinIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NO_LOCATION, useBulkAssignLocationMutation, useLocationsQuery, type LocationFilterValue } from '@/features/inventory/locations-api'

const ALL = 'all'

/** SC7: filter the stock list of one store by location, or to products with none. */
export function LocationFilter({ storeId, value, onChange }: { storeId: string; value: LocationFilterValue; onChange: (v: LocationFilterValue) => void }) {
  const { data } = useLocationsQuery(storeId)
  return (
    <div className="w-48">
      <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? '' : v)}>
        <SelectTrigger className="w-full" aria-label="Filter by location"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>All locations</SelectItem>
          <SelectItem value={NO_LOCATION}>No location</SelectItem>
          {(data ?? []).filter((l) => l.is_active).map((l) => <SelectItem key={l.id} value={l.id}>{l.code}{l.name ? ` · ${l.name}` : ''}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

/** SC7: bulk "Set location" for the selected stock rows of one store (primary where none, else overflow). */
export function SetLocationBar({ storeId, variantIds, onDone }: { storeId: string; variantIds: string[]; onDone: () => void }) {
  const { data } = useLocationsQuery(storeId)
  const assign = useBulkAssignLocationMutation()
  const [locationId, setLocationId] = useState('')
  const code = data?.find((l) => l.id === locationId)?.code

  const apply = () => {
    if (!locationId || variantIds.length === 0 || assign.isPending) return
    assign.mutate({ store_id: storeId, location_id: locationId, variant_ids: variantIds }, {
      onSuccess: () => {
        toast.success(`${variantIds.length} product${variantIds.length === 1 ? '' : 's'} set to ${code ?? 'the location'}.`)
        onDone()
      },
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <div role="toolbar" aria-label="Selected stock" className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2">
      <span className="px-1 text-sm font-medium" aria-live="polite">{variantIds.length} selected</span>
      <div className="w-48">
        <Select value={locationId || undefined} onValueChange={setLocationId}>
          <SelectTrigger className="w-full" aria-label="Set location to"><SelectValue placeholder="Choose a location" /></SelectTrigger>
          <SelectContent>
            {(data ?? []).filter((l) => l.is_active).map((l) => <SelectItem key={l.id} value={l.id}>{l.code}{l.name ? ` · ${l.name}` : ''}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <Button size="sm" onClick={apply} disabled={!locationId || assign.isPending}>
        {assign.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <MapPinIcon data-icon="inline-start" />} Set location
      </Button>
      <Button size="sm" variant="ghost" onClick={onDone}>Clear selection</Button>
    </div>
  )
}
