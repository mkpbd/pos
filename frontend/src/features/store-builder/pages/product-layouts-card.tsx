import { useMemo } from 'react'
import { LayoutTemplateIcon, Loader2Icon, Trash2Icon, WandSparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ZONE_VERSION_LIMIT, type DocumentSummary } from '../api'
import { parseProductLayoutKey, PRODUCT_LAYOUT_KEY } from '../document-kind'
import type { RemoveRequest } from './builder-parts'
import { lastEdited, sortVersions, toVersion, type Version } from './page-helpers'
import { EditLink, ListRow, StatusBadges, ViewLink } from './page-rows'
import { CategoryPicker, ProductPicker, VersionRow } from './product-zones-card'
import { useScreenText } from './screen-language'
import { useStartDocument } from './use-start-document'

/*
 * B22b: the product page designed in the builder, on the start screen (Shop pages) — the design
 * for all products and its versions for one category or one product (the P1b zone pickers). Each
 * starts from today's product page (POST …/product-layouts/start); an existing one opens in the
 * editor. On a product page the most specific published design shows; none = the standard page.
 */

function groupLayouts(documents: DocumentSummary[]): { all: DocumentSummary | undefined; versions: Version[] } {
  let all: DocumentSummary | undefined
  const versions: Version[] = []
  for (const summary of documents) {
    const target = parseProductLayoutKey(summary.key)
    if (target === undefined) continue
    if (target === null) all = summary
    else versions.push(toVersion(summary, target))
  }
  return { all, versions: sortVersions(versions) }
}

export function ProductLayoutsCard({ documents, canManage, onRemove }: { documents: DocumentSummary[]; canManage: boolean; onRemove: (request: RemoveRequest) => void }) {
  const { t, lang } = useScreenText()
  const { startLayout, pendingKey, pending } = useStartDocument()
  const { all, versions } = useMemo(() => groupLayouts(documents), [documents])
  const name = t('productLayout.name')
  const taken = (type: Version['target']['type']) => new Set(versions.filter((v) => v.target.type === type).map((v) => v.target.id))
  const addDisabled = pending || versions.length >= ZONE_VERSION_LIMIT

  return (
    <Card data-testid="product-layouts">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <LayoutTemplateIcon className="size-5" aria-hidden /> {t('productLayout.title')}
        </CardTitle>
        <CardDescription>{t('productLayout.text')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ul className="divide-y" aria-label={t('productLayout.listLabel')}>
          <ListRow
            testId={`page-row-${PRODUCT_LAYOUT_KEY}`}
            title={t('productZones.all')}
            detail={all ? `${t('productLayout.allDetail')} ${lastEdited(all, lang)}` : t('productLayout.allEmpty')}
            status={all ? <StatusBadges summary={all} /> : undefined}
          >
            {all ? (
              <>
                {canManage && <EditLink summary={all} name={name} />}
                <ViewLink summary={all} name={name} />
                {canManage && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('productLayout.removeAria')}
                    title={t('productLayout.removeHint')}
                    onClick={() =>
                      onRemove({ summary: all, title: t('productLayout.removeTitle'), description: t('productLayout.removeText'), confirmLabel: t('productLayout.removeConfirm'), done: t('productLayout.removed') })
                    }
                  >
                    <Trash2Icon />
                  </Button>
                )}
              </>
            ) : (
              canManage && (
                <Button size="sm" variant="outline" disabled={pending} aria-label={t('productLayout.startAria')} title={t('productLayout.startHint')} onClick={() => startLayout(null)}>
                  {pendingKey === PRODUCT_LAYOUT_KEY ? <Loader2Icon className="animate-spin" aria-hidden /> : <WandSparklesIcon aria-hidden />}
                  {t('productLayout.start')}
                </Button>
              )
            )}
          </ListRow>
          {versions.map((version) => (
            <VersionRow key={version.summary.id} zoneTitle={name} version={version} canManage={canManage} onRemove={onRemove} />
          ))}
        </ul>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <CategoryPicker zoneTitle={name} taken={taken('category')} disabled={addDisabled} busy={pendingKey?.startsWith(`${PRODUCT_LAYOUT_KEY}@category:`) === true} onPick={(c) => startLayout({ type: 'category', id: c.id })} />
            <ProductPicker zoneTitle={name} taken={taken('product')} disabled={addDisabled} busy={pendingKey?.startsWith(`${PRODUCT_LAYOUT_KEY}@product:`) === true} onPick={(p) => startLayout({ type: 'product', id: p.id })} />
          </div>
        )}
        <p className="text-xs text-muted-foreground">{t('productLayout.rule')}</p>
      </CardContent>
    </Card>
  )
}
