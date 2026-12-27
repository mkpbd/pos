import { useState } from 'react'
import { SearchIcon } from 'lucide-react'
import { CardHead } from '@/components/common/card-head'
import { PageItem, PageItems } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PURPOSE_LABELS, STATUS_LABELS, useSmsMessagesQuery, type SmsPurpose, type SmsStatus } from '@/features/sms/api'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const ALL = 'all'
const STATUS_VARIANT: Record<SmsStatus, 'success' | 'destructive' | 'warning' | 'secondary'> = { sent: 'success', failed: 'destructive', skipped: 'warning', queued: 'secondary' }


/** SMS → Message log (sms.view): what was sent, to whom and why, newest first. */
export function MessageLogCard() {
  const { t, dateTime } = useI18n()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<SmsStatus | typeof ALL>(ALL)
  const [purpose, setPurpose] = useState<SmsPurpose | typeof ALL>(ALL)
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const phone = useDebouncedValue(search.replace(/\D/g, ''), 300)
  const { data, error, isPending, refetch } = useSmsMessagesQuery({
    page,
    status: status === ALL ? undefined : status,
    purpose: purpose === ALL ? undefined : purpose,
    search: phone || undefined,
    from: from || undefined,
    to: to || undefined,
  })
  const filtered = status !== ALL || purpose !== ALL || phone !== '' || from !== '' || to !== ''

  return (
    <Card>
      <CardHead h2 title={t('sms.log.title')} description={t('sms.log.description')} />
      <CardContent className="flex flex-col gap-4">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="status_filter">
          {(words) => (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-log-status">{words(t('sms.log.status'))}</Label>
            <Select value={status} onValueChange={(v) => { setStatus(v as SmsStatus | typeof ALL); setPage(1) }}>
              <SelectTrigger id="sms-log-status" className="w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('sms.log.allStatuses')}</SelectItem>
                {(Object.keys(STATUS_LABELS) as SmsStatus[]).map((s) => <SelectItem key={s} value={s}>{t(`sms.status.${s}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          )}
          </PageItem>
          <PageItem id="type_filter">
          {(words) => (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-log-purpose">{words(t('sms.log.type'))}</Label>
            <Select value={purpose} onValueChange={(v) => { setPurpose(v as SmsPurpose | typeof ALL); setPage(1) }}>
              <SelectTrigger id="sms-log-purpose" className="w-52"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('sms.log.allTypes')}</SelectItem>
                {(Object.keys(PURPOSE_LABELS) as SmsPurpose[]).map((p) => <SelectItem key={p} value={p}>{t(`sms.purpose.${p}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          )}
          </PageItem>
          <PageItem id="search">
          {(words) => (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-log-search">{words(t('sms.log.phone'))}</Label>
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input id="sms-log-search" type="search" inputMode="tel" className="w-44 pl-8" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
            </div>
          </div>
          )}
          </PageItem>
          <PageItem id="from">
          {(words) => (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-log-from">{words(t('sms.log.from'))}</Label>
            <Input id="sms-log-from" type="date" className="w-40" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1) }} />
          </div>
          )}
          </PageItem>
          <PageItem id="to">
          {(words) => (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sms-log-to">{words(t('sms.log.to'))}</Label>
            <Input id="sms-log-to" type="date" className="w-40" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1) }} />
          </div>
          )}
          </PageItem>
        </PageItems>

        {isPending ? (
          <LoadingState rows={4} label={t('sms.log.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('sms.log.empty')} description={filtered ? t('sms.log.emptyFiltered') : t('sms.log.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('sms.log.table')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="when">{t('sms.log.when')}</TableHead>
                    <TableHead column="recipient">{t('sms.log.recipient')}</TableHead>
                    <TableHead column="type">{t('sms.log.type')}</TableHead>
                    <TableHead column="message" className="hidden md:table-cell">{t('sms.log.message')}</TableHead>
                    <TableHead column="parts" className="text-right">{t('sms.log.parts')}</TableHead>
                    <TableHead column="status">{t('sms.log.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell column="when" className="text-sm whitespace-nowrap">{dateTime(m.created_at)}</TableCell>
                      <TableCell column="recipient" className="font-mono text-sm whitespace-nowrap">{m.to_phone}</TableCell>
                      <TableCell column="type" className="text-sm">
                        {enumLabel(t, 'sms.purpose', m.purpose, PURPOSE_LABELS[m.purpose] ?? m.purpose)}
                        {m.driver === 'log' && <span className="block text-xs text-muted-foreground">{t('sms.log.testMode')}</span>}
                      </TableCell>
                      <TableCell column="message" className="hidden max-w-sm md:table-cell">
                        <p className="line-clamp-2 text-sm break-words" title={m.body}>{m.body}</p>
                      </TableCell>
                      <TableCell column="parts" className="text-right font-mono text-sm" title={t(m.encoding === 'unicode' ? 'sms.encoding.unicode' : 'sms.encoding.gsm')}>{m.segments}</TableCell>
                      <TableCell column="status">
                        <Badge variant={STATUS_VARIANT[m.status] ?? 'secondary'}>{enumLabel(t, 'sms.status', m.status, STATUS_LABELS[m.status] ?? m.status)}</Badge>
                        {m.error && <span className="mt-1 block max-w-48 text-xs break-words text-destructive">{enumLabel(t, 'sms.error', m.error)}</span>}
                        {m.attempts > 1 && <span className="block text-xs text-muted-foreground">{t('sms.log.tries', { count: String(m.attempts) })}</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PaginationBar pagination={data.pagination} onPageChange={setPage} />
          </>
        )}
      </CardContent>
    </Card>
  )
}
