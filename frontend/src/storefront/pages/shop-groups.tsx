import { ArrowRightIcon } from 'lucide-react'
import { ProductCard } from '../catalog/product-card'
import { PRODUCT_RAIL_ITEM, Rail } from '../catalog/product-rail'
import { MenuLink } from '../components/menu-link'
import { ProductRowsSkeleton } from '../components/page-skeletons'
import { useLocale } from '../i18n/locale'
import type { ShopGroup } from '../types'

/** Room kept while the groups load: as many rows as a screen shows, as empty groups are left out. */
const LOADING_ROWS = 2
/** Cards of the first row that are in view at once: their photos load right away. */
const EAGER_CARDS = 4

/**
 * SGP1: the product groups above the full list of the shop page ("Popular products", "New
 * arrivals", …), a row each, then the heading of the list itself. Nothing when none has products
 * or they could not be loaded: the list below is the page.
 */
export function ShopGroups({ count, groups, pending }: { count: number; groups: ShopGroup[] | undefined; pending: boolean }) {
  const { t } = useLocale()

  if (pending) return <ProductRowsSkeleton label={t('catalog.listing.loadingProducts')} rows={Math.min(count, LOADING_ROWS)} />
  if (!groups || groups.length === 0) return null

  return (
    <div data-testid="shop-groups">
      {groups.map((group, i) => (
        <GroupRow key={group.id} group={group} first={i === 0} />
      ))}
      <h2 className="sf-heading-case mx-auto max-w-sf px-4 pt-10 text-2xl font-extrabold lg:text-3xl">{t('catalog.listing.allProducts')}</h2>
    </div>
  )
}

function GroupRow({ group, first }: { group: ShopGroup; first: boolean }) {
  const { t } = useLocale()
  return (
    <section className="mx-auto w-full max-w-sf px-4 pt-8" aria-label={group.title}>
      <header className="mb-5 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="sf-heading-case text-2xl font-extrabold lg:text-3xl">{group.title}</h2>
          {group.subtitle && <p className="mt-1">{group.subtitle}</p>}
        </div>
        {group.view_all_url && (
          <MenuLink
            url={group.view_all_url}
            aria-label={`${t('content.section.viewAll')}: ${group.title}`}
            className="inline-flex shrink-0 items-center gap-1 py-1 text-sm font-semibold text-sf-link underline-offset-4 hover:underline"
          >
            {t('content.section.viewAll')}
            <ArrowRightIcon aria-hidden className="size-4" />
          </MenuLink>
        )}
      </header>
      <Rail label={group.title} count={group.products.length} itemClassName={PRODUCT_RAIL_ITEM}>
        {group.products.map((product, i) => (
          <ProductCard key={product.id} product={product} eager={first && i < EAGER_CARDS} />
        ))}
      </Rail>
    </section>
  )
}
