import { useMemo } from 'react'
import type { ListingController } from '../../catalog/listing-controller'
import { EMPTY_LISTING_STATE, type ListingScope } from '../../catalog/listing-params'
import { ListingPartView, LiveListingPart, useListingPartsDesign } from '../../catalog/listing-parts'
import { useLocale } from '../../i18n/locale'
import { useStorePage } from '../templates/runtime'
import { readSampleListing } from '../templates/sample'
import type { RenderElement } from '../types'
import { useIsCanvas } from './canvas-sample'

/*
 * LP1: a listing page's own parts (only in the shop, category, brand and search templates), drawn
 * by the store listing's own pieces (../../catalog/listing-parts) from the page's listing as the
 * server answers it — one request for all of them, never from a payload. The editor canvas gives
 * them its sample products (nothing fetched, nowhere to go). Each draws its root with `data-b={id}`.
 */

export function ListingPartContent({ element }: { element: RenderElement }) {
  return useIsCanvas() ? <CanvasListingPart element={element} /> : <LiveListingPart element={element} />
}

const noop = () => {}

/** The canvas: the sample's first page, drawn by the same pieces. */
function CanvasListingPart({ element }: { element: RenderElement }) {
  const runtime = useStorePage()
  const { t } = useLocale()
  const design = useListingPartsDesign()
  const listing = useMemo(() => readSampleListing(runtime?.sample?.listing), [runtime?.sample?.listing])
  const template = runtime?.context?.template
  const scope = useMemo<ListingScope>(
    () =>
      template === 'category'
        ? { kind: 'category', slug: runtime?.sample?.category?.slug ?? '' }
        : template === 'brand'
          ? { kind: 'brand', slug: runtime?.sample?.brand?.slug ?? '' }
          : { kind: template === 'search' ? 'search' : 'shop' },
    [template, runtime?.sample?.category?.slug, runtime?.sample?.brand?.slug],
  )
  // The page's header needs no products; the others wait for the sample.
  if (!listing && element.type !== 'listing_header') {
    return (
      <div data-b={element.id} className="flex min-h-24 flex-col gap-2 rounded-sf-card border-2 border-dashed border-sf-border p-4 text-sm text-sf-text" data-testid="template-outline">
        <p className="font-semibold text-sf-heading">{t('content.builder.template.listing')}</p>
        <p>{t('content.builder.template.noSample')}</p>
      </div>
    )
  }
  const controller: ListingController = {
    scope,
    state: { ...EMPTY_LISTING_STATE, sort: design.defaults.sort, perPage: design.defaults.perPage },
    defaults: design.defaults,
    needsTerm: false,
    results: { isPending: false, isError: false, isPlaceholderData: false, isLoadingMore: false, data: listing ?? undefined, error: null, refetch: noop },
    setState: noop,
    update: noop,
    clear: noop,
    hrefFor: () => '#',
    categoryHref: () => '#',
  }
  return <ListingPartView element={element} controller={controller} design={design} />
}
