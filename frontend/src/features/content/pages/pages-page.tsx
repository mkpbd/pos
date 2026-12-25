import { Link } from 'react-router'
import { PlusIcon, SearchIcon } from 'lucide-react'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { usePagesQuery, type PageStatus } from '@/features/content/api'
import { ContentHeader } from '@/features/content/components/content-header'
import { DesignedBadge, PageDesignAction } from '@/features/content/components/page-design'
import { usePageDesigns } from '@/features/content/page-designs'
import { PageStatusBadge } from '@/features/content/components/page-status-badge'
import { useStartDocument } from '@/features/store-builder/pages/use-start-document'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useListState, useUrlFilters } from '@/lib/use-url-filters'

const ALL = 'all'

export function PagesPage() {
  const { t, dateTime } = useI18n()
  // CM-02: the filters live in the URL, so Back from a page shows the same list.
  const [url, setUrl] = useUrlFilters({ q: '', status: ALL, page: '1' })
  const search = url.q
  const status: PageStatus | typeof ALL = url.status === 'published' || url.status === 'draft' ? url.status : ALL
  const page = pageFrom(url.page)
  const listState = useListState()
  const debounced = useDebouncedValue(search, 300)
  const pages = usePagesQuery({ page, search: debounced || undefined, status: status === ALL ? undefined : status })
  // RP CP3: page-builder designs (storefront.manage only).
  const designs = usePageDesigns()
  const starter = useStartDocument()

  return (
    <div className="flex flex-col gap-6">
      <ContentHeader
        actions={
          <PageItem id="create">
            {(words) => (
              <Button asChild>
                <Link to="/content/pages/new" state={listState}><PlusIcon data-icon="inline-start" /> {words(t('content.pages.new'))}</Link>
              </Button>
            )}
          </PageItem>
        }
      />

      <PagePart id="table">
        <Card>
          <CardContent className="flex flex-col gap-4">
            <PagePart id="filters">
              <PageItems className="flex flex-wrap gap-3">
                <PageItem id="search">
                  {(words) => (
                    <div className="relative min-w-56 flex-1">
                      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        className="pl-8"
                        placeholder={words(t('content.searchTitleAddress'))}
                        aria-label={words(t('content.pages.search'))}
                        value={search}
                        onChange={(e) => setUrl({ q: e.target.value, page: '1' })}
                      />
                    </div>
                  )}
                </PageItem>
                <PageItem id="status">
                  <Select
                    value={status}
                    onValueChange={(v) => setUrl({ status: v, page: '1' })}
                  >
                    <SelectTrigger aria-label={t('content.status')} className="w-40"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>{t('content.pages.all')}</SelectItem>
                      <SelectItem value="published">{t('content.status.published')}</SelectItem>
                      <SelectItem value="draft">{t('content.drafts')}</SelectItem>
                    </SelectContent>
                  </Select>
                </PageItem>
              </PageItems>
            </PagePart>

            {pages.isPending ? (
              <LoadingState label={t('content.pages.loading')} />
            ) : pages.error ? (
              <ErrorState error={pages.error} onRetry={() => pages.refetch()} />
            ) : pages.data.items.length === 0 ? (
              <EmptyState
                title={debounced || status !== ALL ? t('content.pages.noMatch') : t('content.pages.none')}
                description={t('content.pages.emptyHint')}
              />
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead column="title">{t('content.titleLabel')}</TableHead>
                      <TableHead column="address">{t('content.address')}</TableHead>
                      <TableHead column="layout" className="hidden md:table-cell">{t('content.pages.layout')}</TableHead>
                      <TableHead column="status">{t('content.status')}</TableHead>
                      <TableHead column="updated" className="hidden md:table-cell">{t('content.pages.updated')}</TableHead>
                      {designs.canDesign && <TableHead column="design">{t('content.pages.design.col')}</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pages.data.items.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell column="title" className="font-medium">
                          <span className="flex flex-wrap items-center gap-2">
                            <Link to={`/content/pages/${p.id}`} state={listState} className="hover:underline">{p.title}</Link>
                            {designs.designOf(p.id) && <DesignedBadge />}
                          </span>
                        </TableCell>
                        <TableCell column="address" className="font-mono text-sm">/pages/{p.slug}</TableCell>
                        <TableCell column="layout" className="hidden text-sm text-muted-foreground md:table-cell">{t(`content.template.short.${p.template}`)}</TableCell>
                        <TableCell column="status"><PageStatusBadge page={p} /></TableCell>
                        <TableCell column="updated" className="hidden text-sm whitespace-nowrap text-muted-foreground md:table-cell">{p.updated_at ? dateTime(p.updated_at) : '—'}</TableCell>
                        {designs.canDesign && <TableCell column="design">{designs.ready && <PageDesignAction page={p} design={designs.designOf(p.id)} starter={starter} />}</TableCell>}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <PagePart id="pagination"><PaginationBar pagination={pages.data.pagination} onPageChange={(next) => setUrl({ page: String(next) })} /></PagePart>
              </>
            )}
          </CardContent>
        </Card>
      </PagePart>
    </div>
  )
}
