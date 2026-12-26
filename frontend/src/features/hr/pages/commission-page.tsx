import { useState } from 'react'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/features/auth/use-auth'
import { useCommissionQuery } from '@/features/hr/api'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { todayIso } from '@/features/hr/helpers'
import { useMoney } from '@/features/hr/payroll-helpers'
import { useT } from '@/i18n/use-i18n'
import { useSessionStore } from '@/stores/session-store'

/** HR3c: what each staff member of the branch sold this month (net of tax, discounts and returns) and the commission it earns — what the salary run pays. */
export function CommissionPage() {
  const t = useT()
  const me = useAuth()
  const money = useMoney()
  const active = useSessionStore((s) => s.activeBranchId)
  const [branchId, setBranchId] = useState(active ?? me.branches[0]?.id ?? '')
  const [month, setMonth] = useState(() => todayIso().slice(0, 7))
  const report = useCommissionQuery(branchId || null, month)

  return (
    <HrPage title={t('hr.commission.title')} description={t('hr.commission.description')}>
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="branch">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label>{words(t('hr.field.branch'))}</Label>
                <BranchSelect value={branchId} onChange={setBranchId} label={t('hr.field.branch')} />
              </div>
            )}
          </PageItem>
          <PageItem id="month">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="commission-month">{words(t('hr.commission.month'))}</Label>
                <Input id="commission-month" type="month" className="w-44" max={todayIso().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value || month)} />
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>
      <PagePart id="table">
      {!branchId ? (
        <EmptyState title={t('hr.chooseBranch')} />
      ) : report.isPending ? (
        <LoadingState rows={5} />
      ) : report.error ? (
        <ErrorState error={report.error} onRetry={() => report.refetch()} />
      ) : report.data.rows.length === 0 ? (
        <EmptyState title={t('hr.commission.empty')} description={t('hr.commission.emptyHint')} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead column="employee">{t('hr.col.employee')}</TableHead>
                <TableHead column="percent" className="text-right">{t('hr.commission.percent')}</TableHead>
                <TableHead column="sale_count" className="text-right">{t('hr.commission.saleCount')}</TableHead>
                <TableHead column="sales" className="text-right">{t('hr.commission.sales')}</TableHead>
                <TableHead column="returns" className="text-right">{t('hr.commission.returns')}</TableHead>
                <TableHead column="net" className="text-right">{t('hr.commission.net')}</TableHead>
                <TableHead column="commission" className="text-right">{t('hr.commission.commission')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.data.rows.map((r) => (
                <TableRow key={r.employee_id} data-testid={`commission-row-${r.code}`}>
                  <TableCell column="employee">
                    <div className="font-medium">{r.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{r.code}</div>
                  </TableCell>
                  <TableCell column="percent" className="text-right font-mono">{r.percent}%</TableCell>
                  <TableCell column="sale_count" className="text-right font-mono">{r.sale_count}</TableCell>
                  <TableCell column="sales" className="text-right font-mono">{money(r.sales)}</TableCell>
                  <TableCell column="returns" className="text-right font-mono">{money(r.returns)}</TableCell>
                  <TableCell column="net" className="text-right font-mono">{money(r.net)}</TableCell>
                  <TableCell column="commission" className="text-right font-mono font-medium">{money(r.commission)}</TableCell>
                </TableRow>
              ))}
              {report.data.totals && (
                <TableRow className="font-medium" data-testid="commission-totals">
                  <TableCell column="employee">{t('hr.commission.total')}</TableCell>
                  <TableCell column="percent" />
                  <TableCell column="sale_count" />
                  <TableCell column="sales" className="text-right font-mono">{money(report.data.totals.sales)}</TableCell>
                  <TableCell column="returns" className="text-right font-mono">{money(report.data.totals.returns)}</TableCell>
                  <TableCell column="net" className="text-right font-mono">{money(report.data.totals.net)}</TableCell>
                  <TableCell column="commission" className="text-right font-mono">{money(report.data.totals.commission)}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
      </PagePart>
    </HrPage>
  )
}
