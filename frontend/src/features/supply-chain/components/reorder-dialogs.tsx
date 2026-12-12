import { Link } from 'react-router'
import { AlertTriangleIcon, CheckCircle2Icon, Loader2Icon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { SUPPLY_PERMISSIONS, variantDisplayName, variantUnit, type CreatedPurchaseOrder, type CreatedTransfer } from '@/features/supply-chain/api'
import type { EffectiveRow, PurchaseGroup } from '@/features/supply-chain/reorder-lines'
import { normalizeQuantity } from '@/features/supply-chain/quantities'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'

type PurchaseProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  storeName: string
  groups: PurchaseGroup[]
  withoutSupplier: EffectiveRow[]
  currency?: string
  pending: boolean
  error: string | null
  created: CreatedPurchaseOrder[] | null
  onConfirm: () => void
}

/**
 * Grouped preview (one draft purchase order per supplier) → confirm → links to the drafts.
 * AC0: costs and totals only for products.view_cost.
 */
export function PurchasePreviewDialog({ open, onOpenChange, storeName, groups, withoutSupplier, currency, pending, error, created, onConfirm }: PurchaseProps) {
  const { t, money } = useI18n()
  const can = useCan()
  const showCost = can(SUPPLY_PERMISSIONS.viewCost)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{created ? t('supplyChain.purchase.titleDone') : t('supplyChain.purchase.title')}</DialogTitle>
          <DialogDescription>
            {created
              ? t('supplyChain.purchase.doneDescription')
              : t('supplyChain.purchase.description', { store: storeName })}
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <ul className="flex flex-col gap-2" aria-label={t('supplyChain.purchase.createdAria')}>
            {created.map((po) => (
              <li key={po.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2Icon className="size-4 text-success" aria-hidden />
                  <Link to={`/purchasing/orders/${po.id}`} className="font-mono text-sm font-medium underline-offset-4 hover:underline">{po.number}</Link>
                  <span className="text-sm">{po.supplier?.name}</span>
                </div>
                <div className="text-sm text-muted-foreground">
                  {t('supplyChain.lineCount', { count: po.line_count })}
                  {showCost && <> · <span className="font-mono text-foreground">{money(po.total, po.currency ?? currency)}</span></>}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col gap-4">
            {groups.map((g) => (
              <section key={g.supplier.id} aria-label={t('supplyChain.purchase.orderFrom', { supplier: g.supplier.name })} className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">{g.supplier.name} <span className="font-normal text-muted-foreground">· {t('supplyChain.lineCount', { count: g.lines.length })}</span></h3>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('supplyChain.col.product')}</TableHead>
                        <TableHead className="text-right">{t('supplyChain.col.qty')}</TableHead>
                        {showCost && <TableHead className="text-right">{t('supplyChain.col.unitCost')}</TableHead>}
                        {showCost && <TableHead className="text-right">{t('procurement.col.estimate')}</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {g.lines.map((l) => (
                        <TableRow key={l.row.row.variant.id}>
                          <TableCell>
                            <div className="font-medium">{variantDisplayName(l.row.row.variant)}</div>
                            {l.hint && !l.hint.ok && <div className="flex items-center gap-1 text-xs text-warning-soft-foreground"><AlertTriangleIcon className="size-3" aria-hidden /> {l.hint.text}</div>}
                          </TableCell>
                          <TableCell className="text-right font-mono">{l.quantity} {variantUnit(l.row.row.variant)}</TableCell>
                          {showCost && <TableCell className="text-right font-mono">{l.row.unitCost ? money(l.row.unitCost, undefined, 2) : '—'}</TableCell>}
                          {showCost && <TableCell className="text-right font-mono">{money(l.estimate)}</TableCell>}
                        </TableRow>
                      ))}
                    </TableBody>
                    {showCost && (
                      <TableFooter>
                        <TableRow>
                          <TableCell colSpan={3} className="text-right">{t('supplyChain.estimatedTotal')}</TableCell>
                          <TableCell className="text-right font-mono font-semibold">{money(g.estimate, currency)}</TableCell>
                        </TableRow>
                      </TableFooter>
                    )}
                  </Table>
                </div>
              </section>
            ))}
            {withoutSupplier.length > 0 && (
              <div role="note" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                <div className="font-medium">{t('supplyChain.purchase.skipped')}</div>
                <p className="text-muted-foreground">{withoutSupplier.map((r) => variantDisplayName(r.row.variant)).join(', ')}</p>
              </div>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
        )}

        <DialogFooter>
          {created ? (
            <Button onClick={() => onOpenChange(false)}>{t('common.done')}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
              <Button onClick={onConfirm} disabled={pending || groups.length === 0}>
                {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('supplyChain.purchase.submit', { count: groups.length })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type TransferProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  storeName: string
  rows: EffectiveRow[]
  pending: boolean
  error: string | null
  created: CreatedTransfer[] | null
  onConfirm: () => void
}

/** Confirms a replenishment transfer from the central store, then links to it. */
export function TransferDialog({ open, onOpenChange, storeName, rows, pending, error, created, onConfirm }: TransferProps) {
  const { t } = useI18n()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{created ? t('supplyChain.transfer.titleDone') : t('supplyChain.transfer.title')}</DialogTitle>
          <DialogDescription>
            {created ? t('supplyChain.transfer.doneDescription') : t('supplyChain.transfer.description', { store: storeName })}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <ul className="flex flex-col gap-2" aria-label={t('supplyChain.transfer.createdAria')}>
            {created.map((tr) => (
              <li key={tr.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2Icon className="size-4 text-success" aria-hidden />
                  <Link to="/inventory/transfers" className="font-mono text-sm font-medium underline-offset-4 hover:underline">{tr.number}</Link>
                  {tr.status && <Badge variant="outline">{enumLabel(t, 'supplyChain.transfer.status', tr.status)}</Badge>}
                </div>
                {tr.from_store && <div className="text-sm text-muted-foreground">{tr.from_store.name} → {tr.to_store?.name ?? storeName}</div>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('supplyChain.col.product')}</TableHead>
                    <TableHead className="text-right">{t('supplyChain.col.qty')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.row.variant.id}>
                      <TableCell className="font-medium">{variantDisplayName(r.row.variant)}</TableCell>
                      <TableCell className="text-right font-mono">{normalizeQuantity(r.transfer)} {variantUnit(r.row.variant)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
        )}
        <DialogFooter>
          {created ? (
            <Button onClick={() => onOpenChange(false)}>{t('common.done')}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
              <Button onClick={onConfirm} disabled={pending || rows.length === 0}>
                {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('supplyChain.transfer.submit')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
