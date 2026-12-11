import { Fragment } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { varianceTone, type SessionReport } from '@/features/registers/api'
import { isZeroDecimal } from '@/lib/money'
import { NoSaleOpeningsCard } from '@/features/registers/components/no-sale-openings'
import { useI18n } from '@/i18n/use-i18n'
import { methodLabel, walletLabel } from '@/i18n/labels'

/** X report (open session, live figures) or Z report (closed, frozen figures). */
export function SessionReportView({ report }: { report: SessionReport }) {
  const { t, money, dateTime, time, locale } = useI18n()
  const wallets = (report.by_wallet ?? []).some((w) => w.wallet !== null) ? report.by_wallet ?? [] : []
  const c = report.currency
  const tone = varianceTone(report.cash.variance)

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-4">
          <div><span className="text-muted-foreground">{t('registers.report.register')}</span><div className="font-medium">{report.register?.name ?? '—'} · {report.branch?.name}</div></div>
          <div><span className="text-muted-foreground">{t('registers.report.opened')}</span><div className="font-medium">{t('registers.report.by', { when: dateTime(report.opened_at), name: report.opened_by.name ?? '—' })}</div></div>
          <div>
            <span className="text-muted-foreground">{t('registers.report.closed')}</span>
            <div className="font-medium">{report.closed_at ? t('registers.report.by', { when: dateTime(report.closed_at), name: report.closed_by?.name ?? '—' }) : t('registers.report.stillOpen')}</div>
          </div>
          <div><span className="text-muted-foreground">{t('registers.report.report')}</span><div className="font-medium">{report.status === 'open' ? t('registers.report.x') : t('registers.report.z')}</div></div>
          {report.closing_notes && <div className="sm:col-span-4"><span className="text-muted-foreground">{t('registers.report.notes')}</span><div>{report.closing_notes}</div></div>}
        </CardContent>
      </Card>

      {/* REG1: a blind-close register shows the cashier nothing but the float until the drawer is counted. */}
      {report.blind && (
        <Card>
          <CardHeader><CardTitle>{t('registers.report.cashTitle')}</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <dl className="grid grid-cols-[1fr_auto] gap-y-1" aria-label={t('registers.report.reconciliation')}>
              <dt className="text-muted-foreground">{t('registers.report.openingFloat')}</dt><dd className="text-right font-mono">{money(report.cash.opening_float)}</dd>
            </dl>
            <p className="text-muted-foreground" data-testid="blind-notice">{t('registers.report.blind')}</p>
          </CardContent>
        </Card>
      )}
      {!report.blind && <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t('registers.report.cashTitle')}</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm" aria-label={t('registers.report.reconciliation')}>
              <dt className="text-muted-foreground">{t('registers.report.openingFloat')}</dt><dd className="text-right font-mono">{money(report.cash.opening_float)}</dd>
              <dt className="text-muted-foreground">{t('registers.report.cashIn')}</dt><dd className="text-right font-mono">+{money(report.cash.cash_in)}</dd>
              <dt className="text-muted-foreground">{t('registers.report.cashOut')}</dt><dd className="text-right font-mono">−{money(report.cash.cash_out)}</dd>
              {/* REG1: safe drops are part of cash out. */}
              {report.cash.safe_drops && !isZeroDecimal(report.cash.safe_drops) && (
                <><dt className="pl-4 text-xs text-muted-foreground">{t('registers.report.safeDrops')}</dt><dd className="text-right font-mono text-xs text-muted-foreground">−{money(report.cash.safe_drops)}</dd></>
              )}
              <dt className="font-semibold">{t('registers.report.expected')}</dt><dd className="text-right font-mono font-semibold" data-testid="expected-cash">{money(report.cash.expected, c)}</dd>
              {report.cash.counted !== null && (
                <>
                  <dt className="text-muted-foreground">{t('registers.report.counted')}</dt><dd className="text-right font-mono">{money(report.cash.counted, c)}</dd>
                  <dt className="text-muted-foreground">{t('registers.report.variance')}</dt>
                  <dd className="flex items-center justify-end gap-2 font-mono">
                    {money(report.cash.variance, c)}
                    {tone && <Badge variant={tone.variant}>{tone.label}</Badge>}
                  </dd>
                  {report.variance_approved_by && <dd className="col-span-full text-right text-xs text-muted-foreground">{t('registers.report.varianceApprovedBy', { name: report.variance_approved_by.name ?? '—' })}</dd>}
                </>
              )}
            </dl>
            {/* REG1: the notes and coins the drawer was counted in. */}
            {report.counted_denominations && report.counted_denominations.length > 0 && (
              <Table className="mt-4" aria-label={t('registers.report.denominations')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('registers.report.denomination')}</TableHead>
                    <TableHead className="text-right">{t('registers.report.count')}</TableHead>
                    <TableHead className="text-right">{t('registers.amount')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.counted_denominations.map((d) => (
                    <TableRow key={d.value}>
                      <TableCell className="font-mono">{money(d.value)}</TableCell>
                      <TableCell className="text-right">{d.count}</TableCell>
                      <TableCell className="text-right font-mono">{money((Math.round(Number(d.value) * 100) * d.count / 100).toFixed(2))}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('registers.report.byMethod')}</CardTitle></CardHeader>
          <CardContent>
            {report.by_method.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('registers.report.noPayments')}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('registers.report.method')}</TableHead>
                    <TableHead className="text-right">{t('registers.report.in')}</TableHead>
                    <TableHead className="text-right">{t('registers.report.out')}</TableHead>
                    <TableHead className="text-right">{t('registers.report.net')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.by_method.map((m) => (
                    <Fragment key={m.method}>
                      <TableRow>
                        <TableCell>{locale === 'en' ? m.label : methodLabel(t, m.method)}</TableCell>
                        <TableCell className="text-right font-mono">{money(m.in)}</TableCell>
                        <TableCell className="text-right font-mono">{money(m.out)}</TableCell>
                        <TableCell className="text-right font-mono font-medium">{money(m.net)}</TableCell>
                      </TableRow>
                      {/* WAL1: mobile banking per wallet, when any payment named one. */}
                      {m.method === 'mobile_banking' && wallets.map((w) => (
                        <TableRow key={`wallet-${w.wallet ?? 'none'}`} className="text-muted-foreground">
                          <TableCell className="pl-6 text-sm">{w.wallet ? walletLabel(t, w.wallet, w.label) : t('registers.report.noWallet')}</TableCell>
                          <TableCell className="text-right font-mono text-sm">{money(w.in)}</TableCell>
                          <TableCell className="text-right font-mono text-sm">{money(w.out)}</TableCell>
                          <TableCell className="text-right font-mono text-sm">{money(w.net)}</TableCell>
                        </TableRow>
                      ))}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>}

      {report.by_source.length > 0 && (
        <Card>
          <CardHeader><CardTitle>{t('registers.report.bySource')}</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('registers.report.type')}</TableHead>
                  <TableHead className="text-right">{t('registers.report.entries')}</TableHead>
                  <TableHead className="text-right">{t('registers.report.in')}</TableHead>
                  <TableHead className="text-right">{t('registers.report.out')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {report.by_source.map((s) => (
                  <TableRow key={s.source_type}>
                    <TableCell>{s.label}</TableCell>
                    <TableCell className="text-right">{s.entries}</TableCell>
                    <TableCell className="text-right font-mono">{money(s.in)}</TableCell>
                    <TableCell className="text-right font-mono">{money(s.out)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <NoSaleOpeningsCard report={report} />

      {!report.blind && <Card>
        <CardHeader><CardTitle>{t('registers.report.entries')}</CardTitle></CardHeader>
        <CardContent>
          {report.entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('registers.report.noEntries')}</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('registers.report.time')}</TableHead>
                    <TableHead>{t('registers.report.entry')}</TableHead>
                    <TableHead>{t('registers.report.method')}</TableHead>
                    <TableHead className="text-right">{t('registers.report.amount')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.entries.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="text-sm whitespace-nowrap">{time(e.created_at)}</TableCell>
                      <TableCell className="text-sm">
                        {e.source_label} {e.source_number && <span className="font-mono text-xs text-muted-foreground">{e.source_number}</span>}
                        {e.description && <div className="text-xs text-muted-foreground">{e.description}</div>}
                      </TableCell>
                      <TableCell className="text-sm">{locale === 'en' ? e.method_label : methodLabel(t, e.method)}</TableCell>
                      <TableCell className={`text-right font-mono ${e.direction === 'out' ? 'text-destructive' : ''}`}>
                        {e.direction === 'out' ? '−' : '+'}{money(e.amount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>}
    </div>
  )
}
