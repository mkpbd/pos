import { useState, type ReactNode } from 'react'
import { errorMessage } from '@/i18n/api-errors'
import { useNavigate, useSearchParams } from 'react-router'
import { ChevronRightIcon, FilePlusIcon, FileUpIcon, HouseIcon, Loader2Icon, MegaphoneIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { InDesignOrder, PageItem, PagePart } from '@/components/common/page-part'
import type { Words } from '@/components/common/page-part-context'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCan } from '@/features/auth/use-auth'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { isPhone } from '@/lib/folds'
import { cn } from '@/lib/utils'
import { documentPath, useCreateDocumentMutation, useDeleteDocumentMutation, useDocumentsQuery, type DocumentSummary } from '../api'
import { isProductZone, parseZoneKey } from '../document-kind'
import { CmsPagesCard, SitePartsCard, ZonesCard, type RemoveRequest } from './builder-parts'
import { DemoLooksCard } from './demo-looks'
import { GlobalSectionsCard } from './global-sections-card'
import { ImportPageDialog } from './import-page-dialog'
import { importWord } from './import-words'
import { ListingColumnsCard } from './listing-columns-card'
import { PopupsCard } from './popups-card'
import { ProductLayoutsCard } from './product-layouts-card'
import { ProductZonesCard } from './product-zones-card'
import { Later, onDemand } from '../on-demand'
import { useReviewsQuery } from '../publishing-api'
import { ReviewsCard } from './reviews-card'
import { NewLandingDialog } from './new-landing-dialog'
import { DuplicatePageDialog } from './duplicate-page-dialog'
import { lastEdited } from './page-helpers'
import { DuplicateButton, EditLink, ListRow, PageStats, SortSelect, StatusBadges, ViewLink } from './page-rows'
import { PageStatsContext, sortRows, type PageSort } from './page-stats'
import { useInsightsSummaryQuery } from '../insights/insights-api'
import { presetPeriod } from '../insights/insights-model'
import { useCurrentUserQuery } from '@/features/auth/api'
import { useScreenText } from './screen-language'
import { ScreenConfirm } from './screen-ui'
import { StartGuide } from './start-guide'
import { StorePagesCard } from './store-pages-card'
import { BuildForMeButton } from '../wizard/wizard-dialog'
import { useGlobalsQuery } from '../global-api'
import type { MessageKey } from './messages'

/*
 * Online store → Page builder (/admin/storefront/pages), in three groups (B4):
 *  - Your pages: the home page, campaign (landing) pages and content pages (CMS) designed with the builder;
 *  - Header & footer: the store's header and footer;
 *  - Shop pages: the areas around the product grid, the products per row of the listings (theme
 *    `layout.listing_columns`) and, P1b, the product page areas with their versions for one
 *    category or one product; B22b, the product page designs (./product-layouts-card.tsx).
 * Status, creating, editing and deleting (back to the classic rendering) for each. B5: above the
 * groups, the demo looks (drafts → review → publish all).
 * B7: a state-aware 3-step guide on (BN3c: in the admin's language)
 * top, the looks with a preview, live demos and "use and publish now", and plain wording.
 * B8b: Popups & bars (list, on / off, new from a template, delete).
 * B9: Global sections (what each is for, where it is used, edit, delete when unused).
 * P2a: a new campaign page may start from a landing page template (new-landing-dialog.tsx).
 * B11: rows show planned publishes and approval states; people who may publish get a
 * "Waiting for approval" tab (with its count) and open a request in the review screen
 * (`?review=<id>` opens one directly, e.g. from a notification; `?tab=reviews` the tab).
 * B14: Store pages — designs of the shop's own pages (shop, category, …; ./store-pages-card.tsx).
 * B16: "Import a page…" brings in a page copy (.json) as a new campaign page or over a draft (./import-page-dialog.tsx).
 * PB1: home, campaign and content-page-design rows can be duplicated into a new campaign page (./duplicate-page-dialog.tsx).
 */

/** U4: loaded with the first request opened. It checks designs, so it brings the parts of every admin page. */
const ReviewScreen = onDemand(() => import('../publishing/review-dialogs').then((m) => m.ReviewScreen))

function PageRow({ summary, canManage, onDelete, onDuplicate }: { summary: DocumentSummary; canManage: boolean; onDelete?: () => void; onDuplicate?: () => void }) {
  const { t, lang } = useScreenText()
  const path = documentPath(summary)
  return (
    <ListRow
      testId={`page-row-${summary.key}`}
      title={summary.title}
      detail={
        <>
          <span className="font-mono">{path}</span> · {lastEdited(summary, lang)}
        </>
      }
      status={<StatusBadges summary={summary} />}
      stats={<PageStats id={summary.id} name={summary.title} />}
    >
      {canManage && <EditLink summary={summary} name={summary.title} />}
      <ViewLink summary={summary} name={summary.title} />
      {canManage && onDuplicate && <DuplicateButton name={summary.title} onClick={onDuplicate} />}
      {canManage && onDelete && (
        <Button variant="ghost" size="icon-sm" aria-label={t('landing.deleteAria', { name: summary.title })} title={t('landing.deleteHint')} onClick={onDelete}>
          <Trash2Icon />
        </Button>
      )}
    </ListRow>
  )
}

function HomeCard({ home, canManage, onDuplicate }: { home: DocumentSummary | undefined; canManage: boolean; onDuplicate: (summary: DocumentSummary) => void }) {
  const { t } = useScreenText()
  const create = useCreateDocumentMutation()
  const navigate = useNavigate()
  const start = (from: 'blank' | 'homepage') =>
    create.mutate(
      { kind: 'page', key: 'home', title: 'Home', from },
      {
        onSuccess: (created) => void navigate(`/storefront/builder/${created.id}`),
        onError: (error) => toast.error(errorMessage(error)),
      },
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HouseIcon className="size-5" aria-hidden /> {t('home.title')}
        </CardTitle>
        <CardDescription>{t('home.text')}</CardDescription>
      </CardHeader>
      <CardContent>
        {home ? (
          <ul className="divide-y">
            <PageRow summary={home} canManage={canManage} onDuplicate={() => onDuplicate(home)} />
          </ul>
        ) : canManage ? (
          <div className="flex flex-col gap-3 rounded-md border border-dashed p-4">
            <p className="text-sm">{t('home.empty')}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={create.isPending} onClick={() => start('homepage')}>
                {create.isPending && create.variables?.from === 'homepage' ? <Loader2Icon className="animate-spin" aria-hidden /> : <FilePlusIcon aria-hidden />}
                {t('home.copy')}
              </Button>
              <Button variant="outline" disabled={create.isPending} onClick={() => start('blank')}>
                {create.isPending && create.variables?.from === 'blank' ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
                {t('home.blank')}
              </Button>
              {/* B21: the wizard builds the home page draft. */}
              <BuildForMeButton initialType="home" />
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t('home.none')}</p>
        )}
      </CardContent>
    </Card>
  )
}

/** B11: "All pages | Waiting for approval (n)" for people who review (edit and publish); the plain list for everyone else. */
function PagesTabs({ canReview, tab, onTab, count, reviews, children }: { canReview: boolean; tab: 'all' | 'reviews'; onTab: (tab: 'all' | 'reviews') => void; count: number | null; reviews: ReactNode; children: ReactNode }) {
  const { t, num } = useScreenText()
  if (!canReview) return children
  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as 'all' | 'reviews')} className="flex flex-col gap-6">
      <TabsList aria-label={t('tabs.label')} className="w-fit">
        <TabsTrigger value="all">{t('tabs.all')}</TabsTrigger>
        <TabsTrigger value="reviews" data-testid="reviews-tab">
          {t('tabs.reviews')}
          {count !== null && count > 0 && (
            <Badge variant="warning" data-testid="reviews-count" className="ml-1.5 tabular-nums">
              {num(count)}
            </Badge>
          )}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="all" className="flex flex-col gap-6">
        {children}
      </TabsContent>
      <TabsContent value="reviews" className="flex flex-col gap-6">
        {reviews}
      </TabsContent>
    </Tabs>
  )
}

/* B23b: the screen's groups — jump chips with counts under the title, and each group can collapse (for the session). */
const GROUPS = [
  { id: 'group-pages', item: 'pages', title: 'group.pages.title', text: 'group.pages.text' },
  { id: 'group-store', item: 'store', title: 'group.store.title', text: 'group.store.text' },
  { id: 'group-parts', item: 'parts', title: 'group.parts.title', text: 'group.parts.text' },
  { id: 'group-globals', item: 'globals', title: 'group.globals.title', text: 'group.globals.text' },
  { id: 'group-shop', item: 'shop', title: 'group.shop.title', text: 'group.shop.text' },
  { id: 'group-popups', item: 'popups', title: 'group.popups.title', text: 'group.popups.text' },
] as const satisfies readonly { id: string; item: string; title: MessageKey; text: MessageKey }[]
type GroupId = (typeof GROUPS)[number]['id']
let closedGroups: Set<GroupId> | null = null
/** On phones the groups start closed, so the screen is short. */
const groupsClosed = () => (closedGroups ??= new Set(isPhone() ? GROUPS.map((group) => group.id) : []))

function Group({ id, open, onToggle, words, children }: { id: GroupId; open: boolean; onToggle: () => void; words: Words; children: ReactNode }) {
  const { t } = useScreenText()
  const group = GROUPS.find((g) => g.id === id)!
  return (
    <section aria-labelledby={id} className="flex scroll-mt-32 flex-col gap-4" data-testid={id}>
      <div>
        <h2 id={id} className="scroll-mt-32 text-lg font-semibold">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? `${id}-body` : undefined}
            onClick={onToggle}
            className="-ml-1 flex items-center gap-1.5 rounded-lg px-1 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
            {words(t(group.title))}
          </button>
        </h2>
        <p className="text-sm text-muted-foreground">{t(group.text)}</p>
      </div>
      {open && (
        <div id={`${id}-body`} className="flex flex-col gap-4">
          {children}
        </div>
      )}
    </section>
  )
}

function GroupChips({ counts, onJump }: { counts: Record<GroupId, number | null>; onJump: (id: GroupId) => void }) {
  const { t, num } = useScreenText()
  return (
    <nav aria-label={t('screen.jump')} className="sticky top-topbar z-10 -my-2 bg-background/95 py-2 backdrop-blur" data-testid="group-chips">
      <ul className="flex gap-1.5 max-sm:overflow-x-auto sm:flex-wrap">
        <InDesignOrder>
          {GROUPS.map((group) => (
            <PageItem key={group.id} id={group.item}>
              {(words) => (
                <li className="shrink-0">
                  <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => onJump(group.id)}>
                    {words(t(group.title))}{' '}
                    {counts[group.id] !== null && (
                      <Badge variant="secondary" className="tabular-nums">
                        {num(counts[group.id]!)}
                      </Badge>
                    )}
                  </Button>
                </li>
              )}
            </PageItem>
          ))}
        </InDesignOrder>
      </ul>
    </nav>
  )
}

/** BN3c: in the admin's language (the screen's own English / বাংলা switch is gone). */
export function StoreBuilderPagesPage() {
  return <PagesScreen />
}

function PagesScreen() {
  const { lang, t } = useScreenText()
  const can = useCan()
  const canManage = can('storefront.manage')
  const canPublish = can('storefront.publish')
  const canManageContent = can('cms.manage')
  const documents = useDocumentsQuery()
  const remove = useDeleteDocumentMutation()
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [removing, setRemoving] = useState<RemoveRequest | null>(null)
  const [duplicating, setDuplicating] = useState<DocumentSummary | null>(null)
  // B11: approval requests — AC0: for publishers who may also edit (the review API needs storefront.manage too).
  const canReview = canManage && canPublish
  const reviews = useReviewsQuery('pending', canReview)
  const [params, setParams] = useSearchParams()
  const openReview = canReview ? params.get('review') : null
  const [tab, setTab] = useState<'all' | 'reviews'>(() => (params.get('tab') === 'reviews' || params.get('review') ? 'reviews' : 'all'))
  const reviewCount = reviews.data?.length ?? 0
  // B15: views and orders of the last 30 days per page (store calendar); no columns when they can't be loaded.
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
  const [statsRange] = useState(() => presetPeriod('30', timeZone))
  const stats = useInsightsSummaryQuery(statsRange, can('storefront.view'))
  const [landingSort, setLandingSort] = useState<PageSort>('name')
  const globals = useGlobalsQuery()
  const [closed, setClosed] = useState<ReadonlySet<GroupId>>(() => new Set(groupsClosed()))
  const setOpen = (id: GroupId, open: boolean) => {
    const next = groupsClosed()
    if (open) next.delete(id)
    else next.add(id)
    setClosed(new Set(next))
  }
  const group = (id: GroupId) => ({ id, open: !closed.has(id), onToggle: () => setOpen(id, closed.has(id)) })
  // A chip opens its group and goes to it (the heading's button gets the focus).
  const jump = (id: GroupId) => {
    setOpen(id, true)
    requestAnimationFrame(() => {
      const heading = document.getElementById(id)
      heading?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
      heading?.querySelector('button')?.focus({ preventScroll: true })
    })
  }
  const setReview = (id: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (id) next.set('review', id)
        else next.delete('review')
        return next
      },
      { replace: id === null },
    )

  const all = documents.data ?? []
  const pages = all.filter((d) => d.kind === 'page')
  const home = pages.find((d) => d.key === 'home')
  const landings = sortRows(pages.filter((d) => d.key.startsWith('landing:')), landingSort, (d) => d.title, (d) => d.id, stats.data ?? null)
  const cmsDocs = pages.filter((d) => d.key.startsWith('cms:'))
  const parts = all.filter((d) => d.kind === 'header' || d.kind === 'footer')
  const zones = all.filter((d) => d.kind === 'zone')
  // P1b: the product page areas and their versions for a category or a product.
  const productZones = zones.filter((d) => {
    const parsed = parseZoneKey(d.key)
    return parsed !== null && isProductZone(parsed.zone)
  })
  // B22b: the product page designs (all products, and versions for a category or a product).
  const productLayouts = all.filter((d) => d.kind === 'product_layout')
  const popups = all.filter((d) => d.kind === 'popup')
  const storePages = pages.filter((d) => d.key.startsWith('template:'))
  const counts: Record<GroupId, number | null> = {
    'group-pages': (home ? 1 : 0) + cmsDocs.length + landings.length,
    'group-store': storePages.length,
    'group-parts': parts.length,
    'group-globals': globals.data?.length ?? null,
    'group-shop': zones.length + productLayouts.length,
    'group-popups': popups.length,
  }

  const deleteLanding = (summary: DocumentSummary) =>
    setRemoving({
      summary,
      title: t('landing.deleteTitle', { name: summary.title }),
      description: t('landing.deleteText'),
      confirmLabel: t('landing.deleteConfirm'),
      done: t('landing.deleted'),
    })

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      {/* The screen's own language (B7): `lang` lets the browser pick Bangla fonts and line breaks. */}
      <PagePart id="table">
        <div lang={lang} className={cn('flex flex-col gap-6', lang === 'bn' && 'leading-relaxed')} data-testid="pages-screen">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex max-w-3xl flex-col gap-1">
              <PageItem id="heading">{(words) => <h2 className="text-xl font-semibold">{words(t('screen.title'))}</h2>}</PageItem>
              <PageItem id="note">{(words) => <p className="text-sm text-muted-foreground">{words(t('screen.intro'))}</p>}</PageItem>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canManage && (
                <PageItem id="import">
                  {(words) => (
                    <Button variant="outline" onClick={() => setImporting(true)} disabled={!documents.data}>
                      <FileUpIcon aria-hidden /> {words(importWord(lang, 'open'))}
                    </Button>
                  )}
                </PageItem>
              )}
            </div>
          </div>
          {documents.isPending ? (
            <LoadingState rows={3} label={t('screen.loading')} />
          ) : documents.error ? (
            <ErrorState title={t('screen.error')} error={documents.error} onRetry={() => void documents.refetch()} />
          ) : (
            <PageStatsContext value={stats.data ?? null}>
            <PagesTabs canReview={canReview} tab={tab} onTab={setTab} count={reviews.data ? reviewCount : null} reviews={<ReviewsCard reviews={reviews} onOpen={(review) => setReview(review.id)} />}>
              <InDesignOrder>
              <GroupChips counts={counts} onJump={jump} />
              {canManage && <PageItem id="guide"><StartGuide documents={all} canPublish={canPublish} /></PageItem>}
              <PageItem id="looks"><DemoLooksCard documents={all} canManage={canManage} canPublish={canPublish} /></PageItem>
              <PageItem id="pages">
                {(words) => (
                  <Group {...group('group-pages')} words={words}>
                    <HomeCard home={home} canManage={canManage} onDuplicate={setDuplicating} />
                    <CmsPagesCard documents={cmsDocs} canManage={canManage} canManageContent={canManageContent} onRemove={setRemoving} onDuplicate={setDuplicating} />
                    <Card>
                      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                        <div>
                          <CardTitle className="flex items-center gap-2">
                            <MegaphoneIcon className="size-5" aria-hidden /> {t('landing.title')}
                          </CardTitle>
                          <CardDescription>{t('landing.text')}</CardDescription>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          {landings.length > 1 && <SortSelect id="landing-sort" value={landingSort} onChange={setLandingSort} />}
                          {canManage && <BuildForMeButton initialType="sale" />}
                          {canManage && (
                            <Button onClick={() => setCreating(true)}>
                              <PlusIcon aria-hidden /> {t('landing.new')}
                            </Button>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent>
                        {landings.length === 0 ? (
                          <p className="text-sm text-muted-foreground">{t('landing.empty')}</p>
                        ) : (
                          <ul className="divide-y" aria-label={t('landing.listLabel')}>
                            {landings.map((summary) => (
                              <PageRow key={summary.id} summary={summary} canManage={canManage} onDelete={() => deleteLanding(summary)} onDuplicate={() => setDuplicating(summary)} />
                            ))}
                          </ul>
                        )}
                      </CardContent>
                    </Card>
                  </Group>
                )}
              </PageItem>
              <PageItem id="store">
                {(words) => (
                  <Group {...group('group-store')} words={words}>
                    <StorePagesCard documents={storePages} canManage={canManage} canPublish={canPublish} />
                  </Group>
                )}
              </PageItem>
              <PageItem id="parts">
                {(words) => (
                  <Group {...group('group-parts')} words={words}>
                    <SitePartsCard documents={parts} canManage={canManage} onRemove={setRemoving} />
                  </Group>
                )}
              </PageItem>
              <PageItem id="globals">
                {(words) => (
                  <Group {...group('group-globals')} words={words}>
                    <GlobalSectionsCard canManage={canManage} />
                  </Group>
                )}
              </PageItem>
              <PageItem id="shop">
                {(words) => (
                  <Group {...group('group-shop')} words={words}>
                    <ZonesCard documents={zones} canManage={canManage} onRemove={setRemoving}>
                      <ListingColumnsCard canManage={canManage} canPublish={canPublish} />
                    </ZonesCard>
                    <ProductLayoutsCard documents={productLayouts} canManage={canManage} onRemove={setRemoving} />
                    <ProductZonesCard documents={productZones} canManage={canManage} onRemove={setRemoving} />
                  </Group>
                )}
              </PageItem>
              <PageItem id="popups">
                {(words) => (
                  <Group {...group('group-popups')} words={words}>
                    <PopupsCard documents={popups} canManage={canManage} canPublish={canPublish} onRemove={setRemoving} onDuplicate={setDuplicating} />
                  </Group>
                )}
              </PageItem>
              </InDesignOrder>
            </PagesTabs>
            </PageStatsContext>
          )}
        </div>
      </PagePart>
      <NewLandingDialog open={creating} onOpenChange={setCreating} />
      {canManage && <DuplicatePageDialog source={duplicating} onClose={() => setDuplicating(null)} />}
      {canManage && <ImportPageDialog open={importing} onOpenChange={setImporting} documents={all} />}
      <Later when={openReview !== null}>
        <ReviewScreen reviewId={openReview} onClose={() => setReview(null)} />
      </Later>
      <ScreenConfirm
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={removing?.title ?? ''}
        description={removing?.description ?? ''}
        confirmLabel={removing?.confirmLabel ?? ''}
        pending={remove.isPending}
        onConfirm={() => {
          if (!removing) return
          const done = removing.done
          remove.mutate(removing.summary.id, {
            onSuccess: () => {
              toast.success(done)
              setRemoving(null)
            },
            onError: (error) => toast.error(errorMessage(error)),
          })
        }}
      />
    </div>
  )
}
