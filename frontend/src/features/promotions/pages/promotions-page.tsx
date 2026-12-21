import { Link } from 'react-router'
import { PlusIcon, SearchIcon, TimerIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { PROMOTION_STATES, usePromotionsQuery, type PromotionRow, type PromotionState, type PromotionTrigger } from '@/features/promotions/api'
import { applicationRule, CHANNEL_LABELS, channelsOf, offerLabel, SCOPE_LABELS, STATE_BADGES, stateBadge, TRIGGER_LABELS } from '@/features/promotions/promotions'
import { formatDateTime } from '@/features/web-orders/orders'
import { translate, useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useListState, useUrlFilters } from '@/lib/use-url-filters'

const ALL = 'all'

function schedule(p: PromotionRow, timeZone: string | undefined): string {
  if (!p.starts_at && !p.ends_at) return translate('promotions.schedule.noEnd')
  if (!p.starts_at) return translate('promotions.schedule.until', { date: formatDateTime(p.ends_at, timeZone) })
  if (!p.ends_at) return translate('promotions.schedule.from', { date: formatDateTime(p.starts_at, timeZone) })
  return `${formatDateTime(p.starts_at, timeZone)} – ${formatDateTime(p.ends_at, timeZone)}`
}

export function PromotionsPage() {
  const me = useAuth()
  const { t, money } = useI18n()
  const can = useCan()
  const timeZone = me.organization?.timezone
  const currency = me.organization?.base_currency
  // MK-02: the filters live in the URL, so Back from a promotion shows the same list.
  const [url, setUrl] = useUrlFilters({ q: '', status: ALL, trigger: ALL, page: '1' })
  const search = url.q
  const status: PromotionState | typeof ALL = (PROMOTION_STATES as readonly string[]).includes(url.status) ? url.status as PromotionState : ALL
  const trigger: PromotionTrigger | typeof ALL = url.trigger === 'automatic' || url.trigger === 'coupon' ? url.trigger : ALL
  const page = pageFrom(url.page)
  const listState = useListState()
  const term = useDebouncedValue(search.trim(), 300)
  const filters = { search: term || undefined, status: status === ALL ? undefined : status, trigger: trigger === ALL ? undefined : trigger }
  const promotions = usePromotionsQuery({ page, ...filters })
  const filtered = !!term || status !== ALL || trigger !== ALL

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('promotions.title')}
        description={t('promotions.description')}
        actions={
          <>
            <ExportMenu list="promotions" query={filters} disabled={!promotions.data?.items.length} />
            {can('promotions.manage') && (
              <Button asChild>
                <Link to="/promotions/new" state={listState}><PlusIcon data-icon="inline-start" /> {t('promotions.new')}</Link>
              </Button>
            )}
          </>
        }
      />
      <p className="-mt-3 text-sm text-muted-foreground">{applicationRule()} {t('promotions.channelsNote')}</p>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-56 flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder={t('promotions.searchPlaceholder')}
                aria-label={t('promotions.search')}
                value={search}
                onChange={(e) => setUrl({ q: e.target.value, page: '1' })}
              />
            </div>
            <Select
              value={status}
              onValueChange={(v) => setUrl({ status: v, page: '1' })}
            >
              <SelectTrigger aria-label={t('promotions.filter.status')} className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('promotions.filter.allStatuses')}</SelectItem>
                {PROMOTION_STATES.map((s) => <SelectItem key={s} value={s}>{STATE_BADGES[s].label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select
              value={trigger}
              onValueChange={(v) => setUrl({ trigger: v, page: '1' })}
            >
              <SelectTrigger aria-label={t('promotions.filter.trigger')} className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('promotions.filter.allTriggers')}</SelectItem>
                <SelectItem value="automatic">{t('promotions.trigger.automatic')}</SelectItem>
                <SelectItem value="coupon">{t('promotions.filter.coupons')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {promotions.isPending ? (
            <LoadingState label={t('promotions.loading')} />
          ) : promotions.error ? (
            <ErrorState error={promotions.error} onRetry={() => promotions.refetch()} />
          ) : promotions.data.items.length === 0 ? (
            <EmptyState
              title={filtered ? t('promotions.empty.filtered') : t('promotions.empty.title')}
              description={filtered ? undefined : t('promotions.empty.description')}
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('promotions.col.promotion')}</TableHead>
                      <TableHead>{t('promotions.col.offer')}</TableHead>
                      <TableHead className="hidden md:table-cell">{t('promotions.col.trigger')}</TableHead>
                      <TableHead className="hidden lg:table-cell">{t('promotions.col.schedule')}</TableHead>
                      <TableHead className="hidden text-right sm:table-cell">{t('promotions.col.used')}</TableHead>
                      <TableHead>{t('promotions.col.status')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {promotions.data.items.map((p) => {
                      const badge = stateBadge(p.state)
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="font-medium">
                            <Link to={`/promotions/${p.id}`} state={listState} className="hover:underline">{p.name}</Link>
                            {p.show_countdown && (
                              <span className="ml-2 inline-flex items-center gap-1 text-xs font-normal text-muted-foreground"><TimerIcon className="size-3" aria-hidden /> {t('promotions.flashSale')}</span>
                            )}
                            <div className="mt-1 flex flex-wrap gap-1" data-testid="promotion-channels">
                              {channelsOf(p).map((c) => <Badge key={c} variant={c === 'till' ? 'info' : 'outline'} className="font-normal">{CHANNEL_LABELS[c]}</Badge>)}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">
                            {offerLabel(p.type, p.value, currency)}
                            <div className="text-xs text-muted-foreground">{SCOPE_LABELS[p.scope] ?? p.scope}</div>
                          </TableCell>
                          <TableCell className="hidden text-sm md:table-cell">
                            {TRIGGER_LABELS[p.trigger] ?? p.trigger}
                            {p.trigger === 'coupon' && <div className="text-xs text-muted-foreground">{t('promotions.codes', { count: p.coupon_count })}</div>}
                          </TableCell>
                          <TableCell className="hidden text-sm lg:table-cell">{schedule(p, timeZone)}</TableCell>
                          <TableCell className="hidden text-right text-sm sm:table-cell">
                            {t('promotions.orders', { count: p.redemption_count })}
                            <div className="font-mono text-xs text-muted-foreground">{money(p.discount_total, currency)}</div>
                          </TableCell>
                          <TableCell><Badge variant={badge.variant}>{badge.label}</Badge></TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              <PaginationBar pagination={promotions.data.pagination} onPageChange={(next) => setUrl({ page: String(next) })} />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
