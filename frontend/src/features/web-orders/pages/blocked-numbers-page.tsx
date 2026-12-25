import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { formatDateTime } from '@/features/web-orders/orders'
import { normalizedMobile, useBlockedPhonesQuery, useBlockPhoneMutation, useUnblockPhoneMutation, type BlockedPhone } from '@/features/web-orders/risk'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import { useDebouncedValue } from '@/lib/use-debounced-value'

function AddBlockedNumberDialog({ onClose }: { onClose: () => void }) {
  const t = useT()
  const block = useBlockPhoneMutation()
  const [phone, setPhone] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (block.isPending) return
    const normalized = normalizedMobile(phone)
    if (!normalized) {
      setErrors({ phone: t('webOrders.blocked.phoneInvalid') })
      return
    }
    setErrors({})
    block.mutate(
      { phone: normalized, reason: reason.trim() || null },
      {
        onSuccess: (row) => {
          toast.success(t('webOrders.block.blocked', { phone: row?.phone ?? normalized }))
          onClose()
        },
        onError: (err) => setErrors(fieldErrorMap(err)),
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !block.isPending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('webOrders.blocked.add')}</DialogTitle>
          <DialogDescription>{t('webOrders.blocked.addDescription')}</DialogDescription>
        </DialogHeader>
        <form id="add-blocked-number" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <FormField label={t('webOrders.entry.mobile')} error={errors.phone}>
            <Input autoFocus inputMode="tel" autoComplete="off" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01712345678" />
          </FormField>
          <FormField label={t('webOrders.block.reason')} error={errors.reason} hint={t('webOrders.block.reasonHint')}>
            <Textarea rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('webOrders.block.reasonPlaceholder')} />
          </FormField>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={block.isPending}>{t('common.back')}</Button>
          <Button type="submit" form="add-blocked-number" disabled={block.isPending}>
            {block.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('webOrders.block.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** /web-orders/blocked-numbers (BD1b) — mobile numbers that may not order with cash on delivery. */
export function BlockedNumbersPage() {
  const t = useT()
  const me = useAuth()
  const can = useCan()
  const canManage = can('web_orders.manage')
  const timeZone = me.organization?.timezone
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const term = useDebouncedValue(search.trim())
  const list = useBlockedPhonesQuery({ page, ...(term ? { search: term } : {}) })
  const unblock = useUnblockPhoneMutation()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<BlockedPhone | null>(null)

  const remove = () => {
    if (!removing) return
    const row = removing
    unblock.mutate(row.id, {
      onSuccess: () => {
        toast.success(t('webOrders.block.unblocked', { phone: row.phone }))
        setRemoving(null)
      },
      onError: (e) => toast.error(errorMessage(e)),
    })
  }

  const rows = list.data?.items ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('webOrders.blocked.title')}
        description={t('webOrders.blocked.description')}
        actions={canManage ? <PageItem id="create">{(words) => <Button onClick={() => setAdding(true)}><PlusIcon data-icon="inline-start" /> {words(t('webOrders.blocked.add'))}</Button>}</PageItem> : undefined}
      />

      <PagePart id="filters">
        <PageItem id="search">
          {(words) => (
            <Input
              aria-label={words(t('webOrders.blocked.search'))}
              placeholder={words(t('webOrders.blocked.searchPlaceholder'))}
              className="w-full sm:max-w-xs"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
            />
          )}
        </PageItem>
      </PagePart>

      <PagePart id="table">
        {list.isPending ? (
          <LoadingState rows={4} label={t('webOrders.blocked.loading')} />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => list.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={term ? t('webOrders.blocked.noMatch') : t('webOrders.blocked.empty')}
            description={term ? undefined : t('webOrders.blocked.emptyHint')}
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('webOrders.blocked.title')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('webOrders.blocked.number')}</TableHead>
                    <TableHead column="reason">{t('webOrders.form.reason')}</TableHead>
                    <TableHead column="by" className="hidden md:table-cell">{t('webOrders.blocked.by')}</TableHead>
                    <TableHead column="on" className="hidden sm:table-cell">{t('webOrders.blocked.on')}</TableHead>
                    {canManage && <TableHead column="actions" className="w-24"><span className="sr-only">{t('webOrders.blocked.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell column="number">
                        <Link to={`/web-orders?search=${encodeURIComponent(b.phone)}`} className="font-mono underline-offset-4 hover:underline" title={t('webOrders.risk.ordersWithNumber')}>{b.phone}</Link>
                      </TableCell>
                      <TableCell column="reason" className="text-sm">{b.reason || <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell column="by" className="hidden text-sm md:table-cell">{b.created_by?.name ?? '—'}</TableCell>
                      <TableCell column="on" className="hidden text-sm whitespace-nowrap sm:table-cell">{formatDateTime(b.created_at, timeZone)}</TableCell>
                      {canManage && (
                        <TableCell column="actions" className="text-right">
                          <Button variant="ghost" size="sm" onClick={() => setRemoving(b)} aria-label={t('webOrders.blocked.unblockNumber', { phone: b.phone })}>
                            <Trash2Icon data-icon="inline-start" /> {t('webOrders.block.unblock')}
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={list.data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>

      {adding && <AddBlockedNumberDialog onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null) }}
        title={removing ? t('webOrders.block.unblockTitle', { phone: removing.phone }) : t('webOrders.blocked.unblockGeneric')}
        description={t('webOrders.block.unblockDescription')}
        confirmLabel={t('webOrders.block.unblock')}
        pending={unblock.isPending}
        onConfirm={remove}
      />
    </div>
  )
}
