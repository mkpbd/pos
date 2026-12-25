import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ArchiveIcon, ArchiveRestoreIcon, ArrowLeftIcon, Link2Icon, PencilIcon, PlusIcon } from 'lucide-react'
import { toast } from 'sonner'
import { InDesignOrder, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCan } from '@/features/auth/use-auth'
import {
  useCampaignQuery,
  useCampaignsQuery,
  useMarketingStatsQuery,
  useSaveCampaignMutation,
  useShortLinksQuery,
  type Campaign,
  type CampaignRow,
  type CampaignStatus,
  type MarketingStats,
} from '@/features/marketing/api'
import { CampaignDialog } from '@/features/marketing/components/campaign-dialog'
import { MarketingHeader } from '@/features/marketing/components/marketing-header'
import { useStatsRange } from '@/features/marketing/components/use-stats-range'
import { ShortLinkDialog } from '@/features/marketing/components/short-link-dialog'
import { ShortLinksTable } from '@/features/marketing/components/short-links-table'
import { DayChart, LandingPagesCard, SourcesCard, StatTiles } from '@/features/marketing/components/stats-views'
import { CAMPAIGN_STATUS, campaignDates, formatCount, formatPercent } from '@/features/marketing/marketing'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useBackTo, useListState } from '@/lib/use-url-filters'

function useArchive() {
  const t = useT()
  const save = useSaveCampaignMutation()
  const toggle = (c: Campaign) => {
    const status: CampaignStatus = c.status === 'active' ? 'archived' : 'active'
    save.mutate(
      { id: c.id, input: { status } },
      {
        onSuccess: (saved) => toast.success(saved.status === 'archived' ? t('marketing.campaigns.archived', { name: saved.name }) : t('marketing.campaigns.activeAgain', { name: saved.name })),
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }
  return { toggle, pending: save.isPending }
}

/** Every campaign's results side by side; orders without a campaign show as "Direct / other". */
function ByCampaignCard({ stats }: { stats: MarketingStats }) {
  const { t, money: formatMoney } = useI18n()
  const rows = stats.by_campaign
  const money = (v: string | null) => (v === null ? '—' : formatMoney(v))
  const listState = useListState()
  const name = (r: CampaignRow) =>
    r.campaign ? (
      <Link to={`/marketing/campaigns/${r.campaign.id}`} state={listState} className="font-medium underline-offset-4 hover:underline">{r.campaign.name}</Link>
    ) : (
      <span className="text-muted-foreground">{t('marketing.source.direct')}</span>
    )

  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>{t('marketing.campaigns.byCampaign')}</h2></CardTitle>
        <CardDescription>{t('marketing.campaigns.byCampaignDescription', { currency: stats.currency ?? t('marketing.campaigns.yourCurrency') })}</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('marketing.stats.noVisitsOrders')}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('marketing.campaigns.byCampaign')}>
              <TableHeader>
                <TableRow>
                  <TableHead column="campaign">{t('marketing.campaign')}</TableHead>
                  <TableHead column="visits" className="text-right">{t('marketing.metric.visits')}</TableHead>
                  <TableHead column="orders" className="text-right">{t('marketing.metric.orders')}</TableHead>
                  <TableHead column="revenue" className="text-right">{t('marketing.metric.revenue')}</TableHead>
                  <TableHead column="conversion" className="hidden text-right sm:table-cell">{t('marketing.campaigns.conversion')}</TableHead>
                  <TableHead column="average_order" className="hidden text-right md:table-cell">{t('marketing.stats.aov')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.campaign?.id ?? 'direct'}>
                    <TableCell column="campaign">
                      {name(r)}
                      {r.campaign?.status === 'archived' && <Badge variant="outline" className="ml-2">{t('marketing.campaign.status.archived')}</Badge>}
                    </TableCell>
                    <TableCell column="visits" className="text-right font-mono">{formatCount(r.visits)}</TableCell>
                    <TableCell column="orders" className="text-right font-mono">{formatCount(r.orders)}</TableCell>
                    <TableCell column="revenue" className="text-right font-mono whitespace-nowrap">{formatMoney(r.revenue)}</TableCell>
                    <TableCell column="conversion" className="hidden text-right font-mono sm:table-cell">{formatPercent(r.conversion_rate)}</TableCell>
                    <TableCell column="average_order" className="hidden text-right font-mono whitespace-nowrap md:table-cell">{money(r.average_order_value)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ResultsSection() {
  const t = useT()
  const { range, filter } = useStatsRange()
  const stats = useMarketingStatsQuery(range)

  return (
    <section aria-labelledby="results-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <PageItem id="heading">{(words) => <h2 id="results-title" className="font-heading text-lg font-semibold">{words(t('marketing.campaigns.results'))}</h2>}</PageItem>
        <PageItem id="note">{(words) => <p className="text-sm text-muted-foreground">{words(t('marketing.campaigns.resultsDescription'))}</p>}</PageItem>
      </div>
      <InDesignOrder>
        <PageItem id="dates">{filter}</PageItem>
        {stats.isPending ? (
          <LoadingState rows={3} label={t('marketing.loadingResults')} />
        ) : stats.error ? (
          <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />
        ) : (
          <>
            <PageItem id="tiles"><StatTiles stats={stats.data} /></PageItem>
            <PageItem id="by_campaign"><ByCampaignCard stats={stats.data} /></PageItem>
          </>
        )}
      </InDesignOrder>
    </section>
  )
}

/** /marketing/campaigns — results of the period and the list of campaigns. */
export function CampaignsPage() {
  const t = useT()
  const canManage = useCan()('marketing.manage')
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const status: CampaignStatus = searchParams.get('status') === 'archived' ? 'archived' : 'active'
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  // MK-02: the search is in the URL too, and links pass the list's address so Back returns to it.
  const search = searchParams.get('q') ?? ''
  const listState = useListState()
  const term = useDebouncedValue(search.trim())
  const campaigns = useCampaignsQuery({ page, status, ...(term ? { search: term } : {}) })
  const archive = useArchive()
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null)

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k)
      else next.set(k, v)
    }
    setSearchParams(next, { replace: true })
  }
  const rows = campaigns.data?.items ?? []

  return (
    <div className="flex flex-col gap-6">
      <MarketingHeader actions={canManage && <PageItem id="create">{(words) => <Button onClick={() => setEditing('new')}><PlusIcon data-icon="inline-start" /> {words(t('marketing.newCampaign'))}</Button>}</PageItem>} />

      <PagePart id="results"><ResultsSection /></PagePart>

      <PagePart id="table">
        <section aria-labelledby="campaigns-title" className="flex flex-col gap-4">
          <PageItem id="heading">{(words) => <h2 id="campaigns-title" className="font-heading text-lg font-semibold">{words(t('marketing.campaigns.title'))}</h2>}</PageItem>
          <div className="flex flex-wrap items-center gap-3">
            <PageItem id="status">
              <Tabs value={status} onValueChange={(v) => update({ status: v === 'active' ? null : v, page: null })}>
                <TabsList aria-label={t('marketing.campaigns.statusTabs')}>
                  <TabsTrigger value="active">{t('marketing.campaign.status.active')}</TabsTrigger>
                  <TabsTrigger value="archived">{t('marketing.campaign.status.archived')}</TabsTrigger>
                </TabsList>
              </Tabs>
            </PageItem>
            <PageItem id="search">
              {(words) => (
                <Input
                  aria-label={words(t('marketing.campaigns.search'))}
                  placeholder={words(t('marketing.campaigns.searchPlaceholder'))}
                  className="w-full sm:max-w-xs"
                  value={search}
                  onChange={(e) => {
                    update({ q: e.target.value === '' ? null : e.target.value, page: null })
                  }}
                />
              )}
            </PageItem>
          </div>

          {campaigns.isPending ? (
            <LoadingState rows={4} label={t('marketing.loadingCampaigns')} />
          ) : campaigns.error ? (
            <ErrorState error={campaigns.error} onRetry={() => void campaigns.refetch()} />
          ) : rows.length === 0 ? (
            <EmptyState
              title={term ? t('marketing.campaigns.noMatch') : status === 'archived' ? t('marketing.campaigns.noneArchived') : t('marketing.campaigns.none')}
              description={term || status === 'archived' ? undefined : t('marketing.campaigns.emptyHint')}
              action={!term && status === 'active' && canManage ? <Button onClick={() => setEditing('new')}><PlusIcon data-icon="inline-start" /> {t('marketing.newCampaign')}</Button> : undefined}
            />
          ) : (
            <>
              <div className="overflow-x-auto rounded-md border">
                <Table aria-label={t('marketing.campaigns.title')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead column="campaign">{t('marketing.campaign')}</TableHead>
                      <TableHead column="landing_page" className="hidden md:table-cell">{t('marketing.campaignPage')}</TableHead>
                      <TableHead column="dates" className="hidden sm:table-cell">{t('marketing.dates')}</TableHead>
                      <TableHead column="short_links" className="hidden text-right lg:table-cell">{t('marketing.shortLinks')}</TableHead>
                      <TableHead column="actions" className="w-0"><span className="sr-only">{t('marketing.actions')}</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell column="campaign">
                          <Link to={`/marketing/campaigns/${c.id}`} state={listState} className="font-medium underline-offset-4 hover:underline">{c.name}</Link>
                          <div className="font-mono text-xs text-muted-foreground">{c.utm_campaign}</div>
                        </TableCell>
                        <TableCell column="landing_page" className="hidden text-sm md:table-cell">
                          {c.landing_document ? (
                            <>
                              {c.landing_document.title}
                              <div className="font-mono text-xs text-muted-foreground">{c.landing_document.path}{!c.landing_document.published && t('marketing.campaigns.notPublishedSuffix')}</div>
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell column="dates" className="hidden text-sm whitespace-nowrap sm:table-cell">{campaignDates(c)}</TableCell>
                        <TableCell column="short_links" className="hidden text-right font-mono lg:table-cell">{formatCount(c.short_links_count ?? 0)}</TableCell>
                        <TableCell column="actions">
                          <div className="flex justify-end gap-1">
                            <Button variant="outline" size="sm" onClick={() => navigate(`/marketing/campaigns/${c.id}`, { state: listState })}>{t('marketing.campaigns.results')}</Button>
                            {canManage && (
                              <>
                                <Button variant="ghost" size="icon-sm" aria-label={t('marketing.editOf', { name: c.name })} onClick={() => setEditing(c)}><PencilIcon /></Button>
                                <Button variant="ghost" size="icon-sm" aria-label={c.status === 'active' ? t('marketing.archiveOf', { name: c.name }) : t('marketing.restoreOf', { name: c.name })} disabled={archive.pending} onClick={() => archive.toggle(c)}>
                                  {c.status === 'active' ? <ArchiveIcon /> : <ArchiveRestoreIcon />}
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <PagePart id="pagination"><PaginationBar pagination={campaigns.data.pagination} onPageChange={(p) => update({ page: p === 1 ? null : String(p) })} /></PagePart>
            </>
          )}
        </section>
      </PagePart>

      {editing && (
        <CampaignDialog
          key={editing === 'new' ? 'new' : editing.id}
          campaign={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => editing === 'new' && navigate(`/marketing/campaigns/${saved.id}`, { state: listState })}
        />
      )}
    </div>
  )
}

/** /marketing/campaigns/:campaignId — one campaign's results, by day, source and page, and its short links. */
export function CampaignPage() {
  const t = useT()
  const { campaignId } = useParams()
  const canManage = useCan()('marketing.manage')
  const campaign = useCampaignQuery(campaignId)
  const { range, filter } = useStatsRange()
  const stats = useMarketingStatsQuery({ ...range, campaign_id: campaignId ?? '' }, { enabled: !!campaignId })
  const links = useShortLinksQuery({ page: 1, per_page: 100, campaign_id: campaignId })
  const archive = useArchive()
  const [editing, setEditing] = useState(false)
  const [newLink, setNewLink] = useState(false)
  const back = useBackTo('/marketing/campaigns')

  if (campaign.isPending) return <PagePart id="tiles"><LoadingState rows={6} label={t('marketing.loadingCampaign')} /></PagePart>
  if (campaign.error) return <PagePart id="tiles"><ErrorState error={campaign.error} onRetry={() => void campaign.refetch()} /></PagePart>
  const c = campaign.data
  const status = CAMPAIGN_STATUS[c.status] as (typeof CAMPAIGN_STATUS)[keyof typeof CAMPAIGN_STATUS] | undefined
  const badge = status ? { label: t(status.label), variant: status.variant } : { label: c.status, variant: 'outline' as const }

  return (
    <PageLayout className="flex flex-col gap-6">
      <PagePart id="header">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('marketing.campaigns.back')}><Link to={back}><ArrowLeftIcon /></Link></Button></PageItem>
              <h1 className="font-heading text-2xl font-semibold tracking-tight">{c.name}</h1>
              <PageItem id="status"><Badge variant={badge.variant}>{badge.label}</Badge></PageItem>
            </div>
            <dl className="flex flex-wrap gap-x-6 gap-y-1 pl-10 text-sm">
              <InDesignOrder>
                <PageItem id="link_tag">{(words) => <div className="flex gap-1.5"><dt className="text-muted-foreground">{words(t('marketing.linkTag'))}</dt><dd className="font-mono">{c.utm_campaign}</dd></div>}</PageItem>
                <PageItem id="campaign_page">
                  {(words) => (
                    <div className="flex gap-1.5">
                      <dt className="text-muted-foreground">{words(t('marketing.campaignPage'))}</dt>
                      <dd>{c.landing_document ? <><span className="font-mono">{c.landing_document.path}</span>{!c.landing_document.published && <span className="text-muted-foreground"> {t('marketing.notPublished')}</span>}</> : '—'}</dd>
                    </div>
                  )}
                </PageItem>
                <PageItem id="dates">{(words) => <div className="flex gap-1.5"><dt className="text-muted-foreground">{words(t('marketing.dates'))}</dt><dd>{campaignDates(c)}</dd></div>}</PageItem>
              </InDesignOrder>
            </dl>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <PageItem id="edit">{(words) => <Button variant="outline" onClick={() => setEditing(true)}><PencilIcon data-icon="inline-start" /> {words(t('marketing.edit'))}</Button>}</PageItem>
              <PageItem id="archive">
                <Button variant="outline" disabled={archive.pending} onClick={() => archive.toggle(c)}>
                  {c.status === 'active' ? <><ArchiveIcon data-icon="inline-start" /> {t('marketing.archive')}</> : <><ArchiveRestoreIcon data-icon="inline-start" /> {t('marketing.restore')}</>}
                </Button>
              </PageItem>
            </div>
          )}
        </div>
      </PagePart>

      <PagePart id="period">{filter}</PagePart>

      {stats.isPending ? (
        <PagePart id="tiles"><LoadingState rows={4} label={t('marketing.loadingResults')} /></PagePart>
      ) : stats.error ? (
        <PagePart id="tiles"><ErrorState error={stats.error} onRetry={() => void stats.refetch()} /></PagePart>
      ) : (
        <>
          <PagePart id="tiles"><StatTiles stats={stats.data} /></PagePart>
          <PagePart id="by_day"><DayChart days={stats.data.by_day} currency={stats.data.currency} /></PagePart>
          <PageLayout className="grid gap-6 lg:grid-cols-2">
            <PagePart id="sources"><SourcesCard rows={stats.data.by_source} /></PagePart>
            <PagePart id="landing_pages"><LandingPagesCard rows={stats.data.top_landing_pages} /></PagePart>
          </PageLayout>
        </>
      )}

      <PagePart id="table">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('marketing.shortLinks'))}</h2></CardTitle>}</PageItem>
            <PageItem id="intro">{(words) => <CardDescription>{words(t('marketing.campaigns.linksDescription'))}</CardDescription>}</PageItem>
            {canManage && (
              <PageItem id="create">
                {(words) => <CardAction><Button size="sm" onClick={() => setNewLink(true)}><Link2Icon data-icon="inline-start" /> {words(t('marketing.newShortLink'))}</Button></CardAction>}
              </PageItem>
            )}
          </CardHeader>
          <CardContent>
            {links.isPending ? (
              <LoadingState rows={2} label={t('marketing.loadingShortLinks')} />
            ) : links.error ? (
              <ErrorState error={links.error} onRetry={() => void links.refetch()} />
            ) : links.data.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('marketing.campaigns.noLinks')}</p>
            ) : (
              <ShortLinksTable links={links.data.items} showCampaign={false} />
            )}
          </CardContent>
        </Card>
      </PagePart>

      {editing && <CampaignDialog key={c.id} campaign={c} onClose={() => setEditing(false)} />}
      {newLink && <ShortLinkDialog link={null} campaignId={c.id} defaultTarget={c.landing_document?.path ?? ''} onClose={() => setNewLink(false)} />}
    </PageLayout>
  )
}
