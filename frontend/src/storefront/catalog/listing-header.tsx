import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { LayoutGridIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MediaImage } from '../components/media-image'
import { RichText } from '../components/rich-text'
import { useLocale } from '../i18n/locale'
import type { Breadcrumb, StoreBrand, StoreCategory } from '../types'
import { Breadcrumbs } from './breadcrumbs'
import { STANDARD_LISTING_HEADER, type ListingHeaderParts } from './listing-header-parts'

/*
 * The header of a listing page (/shop, /search, /category/:slug, /brand/:slug): breadcrumbs, the
 * category's banner, the heading (with a brand's logo), the description and the links to the
 * subcategories. The standard page shows every part; the store builder's product listing (CAT1)
 * chooses which ones it draws above its products (listing-header-parts.ts).
 */

/**
 * `embedded`: inside a store builder listing (no page container of its own, the banner in the
 * column's width); otherwise the standard page's header, the banner across the screen.
 */
export function ListingHeader({
  heading,
  breadcrumbs,
  category,
  brand,
  parts = STANDARD_LISTING_HEADER,
  embedded = false,
}: {
  heading: string
  breadcrumbs: Breadcrumb[]
  category?: StoreCategory | null
  brand?: StoreBrand | null
  parts?: ListingHeaderParts
  embedded?: boolean
}) {
  const banner = parts.banner ? (category?.banner ?? null) : null
  const html = parts.description !== 'none' ? (category?.description_html ?? null) : null
  const text = parts.description !== 'none' ? (brand?.description ?? null) : null
  const children = parts.subcategories !== 'none' ? (category?.children ?? []) : []
  const showHeading = parts.heading && heading !== ''
  const showBreadcrumbs = parts.breadcrumbs && breadcrumbs.length > 0
  const short = parts.description === 'short'

  if (!banner && !html && !text && children.length === 0 && !showHeading && !showBreadcrumbs) return null

  const content = (
    <>
      {showHeading && (
        <div className="flex items-center gap-4">
          {brand?.logo && <MediaImage media={brand.logo} alt="" sizes="96px" className="h-14 w-auto max-w-32 object-contain" />}
          <h1 className="text-3xl font-extrabold lg:text-4xl">{heading}</h1>
        </div>
      )}
      {html && <Description short={short} html={html} />}
      {text && <Description short={short} text={text} />}
      {children.length > 0 && <Subcategories items={children} tiles={parts.subcategories === 'tiles'} bleed={!embedded} />}
    </>
  )

  if (embedded) {
    return (
      <header className="mb-6 flex flex-col gap-3" data-testid="listing-header">
        {showBreadcrumbs && <Breadcrumbs items={breadcrumbs} />}
        {banner && <MediaImage media={banner} alt="" sizes="(min-width: 1280px) 1200px, 100vw" priority className="h-40 w-full rounded-sf-card object-cover md:h-56" />}
        {content}
      </header>
    )
  }
  return (
    <header className="bg-sf-surface" data-testid="listing-header">
      {banner && <MediaImage media={banner} alt="" sizes="100vw" priority className="h-40 w-full object-cover md:h-56" />}
      <div className="mx-auto flex max-w-sf flex-col gap-3 px-4 py-8">
        {showBreadcrumbs && <Breadcrumbs items={breadcrumbs} />}
        {content}
      </div>
    </header>
  )
}

/**
 * The description: all of it, or (`short`) its first lines with "Read more" when there is more —
 * the whole text stays in the page either way (search engines, screen readers).
 */
function Description({ html, text, short }: { html?: string; text?: string; short: boolean }) {
  const { t } = useLocale()
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [long, setLong] = useState(false)
  const cut = short && !expanded

  useEffect(() => {
    const element = ref.current
    if (!short || !element || typeof ResizeObserver === 'undefined') return
    // Measured only while it is cut short, so the button stays after "Read more".
    const observer = new ResizeObserver(() => {
      if (element.dataset.cut === 'true') setLong(element.scrollHeight > element.clientHeight + 1)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [short])

  return (
    <div className="max-w-3xl" data-testid="listing-description">
      <div
        ref={ref}
        id={id}
        data-cut={cut}
        className={cn(cut && 'max-h-[4.75rem] overflow-hidden', cut && long && '[mask-image:linear-gradient(to_bottom,black_55%,transparent)]')}
      >
        {html ? <RichText html={html} /> : <p className="whitespace-pre-line">{text}</p>}
      </div>
      {short && long && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
          className="mt-1 text-sm font-semibold text-sf-link underline-offset-4 hover:underline"
          data-testid="listing-description-toggle"
        >
          {expanded ? t('catalog.listing.showLess') : t('catalog.listing.readMore')}
        </button>
      )}
    </div>
  )
}

/**
 * Links to the subcategories. On phones both styles are one row that scrolls sideways (many
 * subcategories do not push the products down); from tablets up chips wrap and tiles form a grid.
 * `bleed`: the row runs to the screen's edges inside the standard page's padding.
 */
function Subcategories({ items, tiles, bleed }: { items: StoreCategory['children']; tiles: boolean; bleed: boolean }) {
  const { t, formatNumber } = useLocale()
  const href = (slug: string) => `/category/${encodeURIComponent(slug)}`
  const row = cn('mt-2 flex overflow-x-auto pb-1 sm:overflow-visible sm:pb-0', bleed && '-mx-4 px-4 sm:mx-0 sm:px-0')

  if (tiles) {
    return (
      <ul className={cn(row, 'gap-3 sm:grid sm:grid-cols-4 lg:grid-cols-6')} aria-label={t('catalog.listing.subcategories')} data-style="tiles" data-testid="subcategories">
        {items.map((child) => (
          <li key={child.slug} className="w-28 shrink-0 sm:w-auto">
            <Link to={href(child.slug)} className="group flex h-full flex-col items-center gap-2 rounded-sf-card border-2 bg-sf-surface p-3 text-center transition hover:border-sf-accent">
              {child.image ? (
                <MediaImage media={child.image} alt="" sizes="(min-width: 1024px) 160px, 112px" className="aspect-square w-full rounded-lg object-cover" />
              ) : (
                <span aria-hidden className="grid aspect-square w-full place-items-center rounded-lg bg-sf-canvas text-sf-text">
                  <LayoutGridIcon className="size-7" />
                </span>
              )}
              <span className="text-sm font-semibold text-sf-heading group-hover:text-sf-accent">
                {child.name} <span className="font-normal text-sf-text">({formatNumber(child.product_count)})</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <ul className={cn(row, 'gap-2 sm:flex-wrap')} aria-label={t('catalog.listing.subcategories')} data-style="chips" data-testid="subcategories">
      {items.map((child) => (
        <li key={child.slug} className="shrink-0">
          <Link
            to={href(child.slug)}
            className="inline-flex items-center gap-2 rounded-full border-2 bg-sf-surface py-1 pr-4 pl-1 text-sm font-semibold whitespace-nowrap text-sf-heading transition hover:border-sf-accent hover:text-sf-accent"
          >
            {child.image ? <MediaImage media={child.image} alt="" sizes="32px" className="size-8 rounded-full object-cover" /> : <span aria-hidden className="size-2" />}
            {child.name}
            <span className="font-normal text-sf-text">({formatNumber(child.product_count)})</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
