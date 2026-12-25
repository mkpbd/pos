import { Link, useParams } from 'react-router'
import { ArrowLeftIcon } from 'lucide-react'
import { PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { useProductListingQuery } from '@/features/online-catalog/api'
import { OnlineListingSection } from '@/features/online-catalog/components/online-listing-section'
import { useT } from '@/i18n/use-i18n'

/**
 * The web listing of one product on its own page, for online store staff who may not edit
 * the product itself (product editors find the same section at the end of the product editor).
 */
export function ProductListingPage() {
  const t = useT()
  const { productId = '' } = useParams()
  const query = useProductListingQuery(productId)

  return (
    <PageLayout className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PagePart id="header">
        <div className="flex items-center gap-2">
          <PageItem id="back">
            <Button asChild variant="ghost" size="icon" aria-label={t('onlineCatalog.listing.back')}>
              <Link to="/products"><ArrowLeftIcon /></Link>
            </Button>
          </PageItem>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{query.data?.product.name ?? t('onlineCatalog.listing.title')}</h1>
        </div>
      </PagePart>
      <PagePart id="online"><OnlineListingSection productId={productId} /></PagePart>
    </PageLayout>
  )
}
