import { PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useMyClockQuery } from '@/features/hr/api'
import { DownloadButton } from '@/features/hr/components/download-button'
import { HrPage } from '@/features/hr/components/hr-shell'
import { myPayslipPath, useMyPayslipsQuery } from '@/features/hr/payroll-api'
import { RUN_STATUS_VARIANT, useMoney, useMonthLabel } from '@/features/hr/payroll-helpers'
import { useT } from '@/i18n/use-i18n'

/** HR → My payslips: the signed-in user's own approved salary and bonus lines, each as a PDF. */
export function MyPayslipsPage() {
  const t = useT()
  const money = useMoney()
  const monthLabel = useMonthLabel()
  const me = useMyClockQuery()
  const linked = !!me.data?.employee
  const slips = useMyPayslipsQuery(linked)

  return (
    <HrPage title={t('hr.payslips.title')} description={t('hr.payslips.description')}>
      <PagePart id="table">
        {me.isPending || (linked && slips.isPending) ? (
          <LoadingState rows={3} />
        ) : me.error ? (
          <ErrorState error={me.error} onRetry={() => me.refetch()} />
        ) : !linked ? (
          <EmptyState title={t('hr.payslips.notLinked')} />
        ) : slips.error ? (
          <ErrorState error={slips.error} onRetry={() => slips.refetch()} />
        ) : (slips.data ?? []).length === 0 ? (
          <EmptyState title={t('hr.payslips.empty')} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="period">{t('hr.payroll.period')}</TableHead>
                  <TableHead column="net" className="text-right">{t('hr.payroll.net')}</TableHead>
                  <TableHead column="paid" className="text-right">{t('hr.payroll.paid')}</TableHead>
                  <TableHead column="status">{t('hr.col.status')}</TableHead>
                  <TableHead column="actions"><span className="sr-only">{t('hr.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {slips.data?.map((s) => (
                  <TableRow key={s.line_id}>
                    <TableCell column="period">
                      <span className="font-medium">{monthLabel(s.run.period)}</span>
                      <div className="text-xs text-muted-foreground">{s.run.kind === 'bonus' ? `${t('hr.payroll.kind.bonus')} · ${s.run.festival_name ?? ''}` : t('hr.payroll.kind.salary')}</div>
                    </TableCell>
                    <TableCell column="net" className="text-right font-mono">{money(s.net_pay)}</TableCell>
                    <TableCell column="paid" className="text-right font-mono">{money(s.paid_amount)}</TableCell>
                    <TableCell column="status"><Badge variant={RUN_STATUS_VARIANT[s.run.status]}>{t(`hr.payroll.status.${s.run.status}`)}</Badge></TableCell>
                    <TableCell column="actions" className="text-right">
                      <DownloadButton size="sm" path={myPayslipPath(s.line_id)} filename={`payslip-${s.run.period}.pdf`} label={t('hr.payslips.download')} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>
    </HrPage>
  )
}
