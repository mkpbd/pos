import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCan } from '@/features/auth/use-auth'
import { homeLocationId, homeVariantId, locationCode, useLocationsQuery, useSetVariantLocationsMutation, useVariantLocationsQuery, type StorageLocation, type VariantLocation } from '@/features/inventory/locations-api'
import type { Product, ProductVariant } from '@/features/products/api'

const NONE = 'none'

const variantName = (v: ProductVariant) => v.name || (Object.keys(v.option_values).length ? Object.values(v.option_values).join(' / ') : null)

/** SC7: product page — where each variant lives in a store: one primary (home) location and overflow ones. */
export function VariantLocationsSection({ product }: { product: Product }) {
  const can = useCan()
  const variants = product.variants.filter((v) => v.is_active)
  const [variantId, setVariantId] = useState(variants[0]?.id ?? '')
  const [storeId, setStoreId] = useState<string | null>(null)
  const current = variants.find((v) => v.id === variantId) ?? variants[0]

  if (!can('inventory.view') || product.type !== 'standard' || !product.track_stock || !current) return null

  return (
    <Card className="mx-auto w-full max-w-5xl">
      <CardHeader>
        <CardTitle>Locations</CardTitle>
        <CardDescription>The shelf or bin where this product lives in each store. Pick, put-away and count lists follow it.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {variants.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="locations-variant">Variant</Label>
              <Select value={current.id} onValueChange={setVariantId}>
                <SelectTrigger id="locations-variant" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {variants.map((v) => <SelectItem key={v.id} value={v.id}>{variantName(v) ?? v.sku} <span className="font-mono text-muted-foreground">({v.sku})</span></SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Store</span>
            <StoreSelect value={storeId} onChange={setStoreId} aria-label="Location store" />
          </div>
        </div>
        {storeId ? <StoreLocations key={`${storeId}-${current.id}`} storeId={storeId} variantId={current.id} /> : <p className="text-sm text-muted-foreground">Choose a store to see or set its locations.</p>}
      </CardContent>
    </Card>
  )
}

function StoreLocations({ storeId, variantId }: { storeId: string; variantId: string }) {
  const can = useCan()
  const homes = useVariantLocationsQuery(storeId, variantId)
  const locations = useLocationsQuery(storeId)

  if (homes.isPending || locations.isPending) return <LoadingState rows={2} label="Loading locations" />
  if (homes.error || locations.error) return <ErrorState error={homes.error ?? locations.error} onRetry={() => { void homes.refetch(); void locations.refetch() }} />

  const mine = homes.data.filter((h) => homeVariantId(h) === variantId)
  if (!can('inventory.manage')) return <ReadOnly homes={mine} />
  if (locations.data.length === 0) {
    return <p className="text-sm text-muted-foreground">This store has no locations yet. <Link to={`/inventory/locations?store_id=${storeId}`} className="underline">Add them</Link>.</p>
  }
  return <Editor key={homes.dataUpdatedAt} storeId={storeId} variantId={variantId} homes={mine} locations={locations.data} />
}

function ReadOnly({ homes }: { homes: VariantLocation[] }) {
  const primary = homes.find((h) => h.is_primary)
  const overflow = homes.filter((h) => !h.is_primary)
  return (
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="text-muted-foreground">Primary</dt><dd className="font-mono" data-testid="primary-location">{primary ? locationCode(primary) : 'No location'}</dd></div>
      <div><dt className="text-muted-foreground">Overflow</dt><dd className="font-mono">{overflow.length ? overflow.map(locationCode).join(', ') : '—'}</dd></div>
    </dl>
  )
}

function Editor({ storeId, variantId, homes, locations }: { storeId: string; variantId: string; homes: VariantLocation[]; locations: StorageLocation[] }) {
  const save = useSetVariantLocationsMutation()
  const primaryHome = homes.find((h) => h.is_primary)
  const initialPrimary = primaryHome ? homeLocationId(primaryHome) : ''
  const initialOverflow = homes.filter((h) => !h.is_primary).map(homeLocationId)
  const [primary, setPrimary] = useState(initialPrimary)
  const [overflow, setOverflow] = useState<string[]>(initialOverflow)
  // Inactive locations stay listed while this variant still uses them.
  const options = locations.filter((l) => l.is_active || l.id === primary || overflow.includes(l.id))
  const dirty = primary !== initialPrimary || overflow.join() !== initialOverflow.join()

  const toggle = (id: string, on: boolean) => setOverflow(on ? [...overflow, id] : overflow.filter((v) => v !== id))

  const submit = () => {
    const set = [...(primary ? [{ location_id: primary, is_primary: true }] : []), ...overflow.filter((id) => id !== primary).map((id) => ({ location_id: id, is_primary: false }))]
    save.mutate({ variantId, storeId, locations: set }, {
      onSuccess: () => toast.success('Locations saved.'),
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5 sm:max-w-xs">
        <Label htmlFor="primary-location">Primary location</Label>
        <Select value={primary || NONE} onValueChange={(v) => { const id = v === NONE ? '' : v; setPrimary(id); setOverflow(overflow.filter((o) => o !== id)) }}>
          <SelectTrigger id="primary-location" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No location</SelectItem>
            {options.map((l) => <SelectItem key={l.id} value={l.id}>{l.code}{l.name ? ` · ${l.name}` : ''}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-sm font-medium">Overflow locations</legend>
        <div className="max-h-40 overflow-y-auto rounded-md border p-2">
          {options.filter((l) => l.id !== primary).map((l) => (
            <div key={l.id} className="flex items-center gap-2 py-1">
              <Checkbox id={`overflow-${l.id}`} checked={overflow.includes(l.id)} onCheckedChange={(on) => toggle(l.id, on === true)} />
              <Label htmlFor={`overflow-${l.id}`} className="font-normal">
                <span className="font-mono">{l.code}</span>{l.name && <span className="text-muted-foreground"> · {l.name}</span>}
                {!l.is_active && <Badge variant="outline" className="ml-2">Inactive</Badge>}
              </Label>
            </div>
          ))}
        </div>
      </fieldset>
      <div>
        <Button type="button" onClick={submit} disabled={!dirty || save.isPending}>
          {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />} Save locations
        </Button>
      </div>
    </div>
  )
}
