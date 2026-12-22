import { useState, type FormEvent } from 'react'
import { BanIcon, EyeIcon, Loader2Icon, PlusIcon, SearchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import {
  GIFT_CARD_ENTRY_LABELS,
  GIFT_CARD_KINDS,
  maskedCode,
  personName,
  useGiftCardQuery,
  useGiftCardsQuery,
  useVoidGiftCardMutation,
  type GiftCard,
  type GiftCardKind,
  type GiftCardStatus,
  type IssuedGiftCard,
} from '@/features/gift-cards/api'
import { GiftCodeDialog, type IssuedCode } from '@/features/gift-cards/components/gift-code-dialog'
import { IssueVoucherDialog } from '@/features/gift-cards/components/issue-voucher-dialog'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import type { AdminTranslate } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { fieldErrorMap } from '@/lib/forms'
import { isZeroDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useUrlFilters } from '@/lib/use-url-filters'

const ALL = 'all'

/** "Gift card", "Voucher", "Credit note" in the current language; an unknown kind as sent. */
const kindLabel = (t: AdminTranslate, kind: string) => enumLabel(t, 'pay.giftCard.kind', kind, GIFT_CARD_KINDS[kind as GiftCardKind] ?? kind)

function useFormatters() {
  const timeZone = useAuth().organization?.timezone
  const { date, dateTime } = useI18n()
  return {
    day: (iso: string) => date(iso, { timeZone, dateStyle: 'medium' }),
    when: (iso: string) => dateTime(iso, { timeZone, dateStyle: 'medium', timeStyle: 'short' }),
  }
}

function StatusBadge({ card }: { card: Pick<GiftCard, 'status' | 'expired' | 'balance'> }) {
  const { t } = useI18n()
  if (card.status === 'void') return <Badge variant="destructive">{t('giftCards.status.void')}</Badge>
  if (card.expired) return <Badge variant="warning">{t('giftCards.status.expired')}</Badge>
  if (isZeroDecimal(card.balance)) return <Badge variant="outline">{t('giftCards.status.usedUp')}</Badge>
  return <Badge variant="success">{t('giftCards.status.active')}</Badge>
}

function VoidDialog({ card, onOpenChange }: { card: GiftCard | null; onOpenChange: (open: boolean) => void }) {
  const { t, money } = useI18n()
  const voiding = useVoidGiftCardMutation()
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = (open: boolean) => {
    if (voiding.isPending) return
    if (!open) { setReason(''); setConfirmed(false); setError(null) }
    onOpenChange(open)
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!card) return
    if (!reason.trim()) return setError(t('giftCards.voidDialog.sayWhy'))
    if (!confirmed) return setConfirmed(true)
    voiding.mutate({ id: card.id, reason: reason.trim() }, {
      onSuccess: () => { toast.success(t('giftCards.voidDialog.done', { kind: kindLabel(t, card.kind), code: maskedCode(card.code_last4) })); setReason(''); setConfirmed(false); setError(null); onOpenChange(false) },
      onError: (err) => { setConfirmed(false); const map = fieldErrorMap(err); setError(map.reason ?? map.form ?? errorMessage(err)) },
    })
  }

  return (
    <Dialog open={card !== null} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{card ? t('giftCards.voidDialog.title', { kind: kindLabel(t, card.kind).toLowerCase(), code: maskedCode(card.code_last4) }) : ''}</DialogTitle>
          <DialogDescription>
            {card && rich(t('giftCards.voidDialog.description'), { amount: <span className="font-mono">{money(card.balance, card.currency)}</span> })}
          </DialogDescription>
        </DialogHeader>
        <form id="void-gift-card-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-1.5">
          <Label htmlFor="void-reason">{t('giftCards.voidDialog.reason')}</Label>
          <Input id="void-reason" autoFocus maxLength={200} value={reason} aria-invalid={error ? true : undefined} onChange={(e) => { setReason(e.target.value); setConfirmed(false); setError(null) }} placeholder={t('giftCards.voidDialog.placeholder')} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {confirmed && !error && <p role="status" className="text-sm font-medium text-destructive">{t('giftCards.voidDialog.confirm')}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} disabled={voiding.isPending}>{t('giftCards.voidDialog.keep')}</Button>
          <Button type="submit" form="void-gift-card-form" variant="destructive" disabled={voiding.isPending || !reason.trim()}>
            {voiding.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {confirmed ? t('giftCards.voidDialog.voidNow') : t('giftCards.voidDialog.void')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function GiftCardSheet({ id, onOpenChange, onVoid }: { id: string | null; onOpenChange: (open: boolean) => void; onVoid: (card: GiftCard) => void }) {
  const can = useCan()
  const { t, money } = useI18n()
  const { day, when } = useFormatters()
  const { data, error, isPending, refetch } = useGiftCardQuery(id)

  return (
    <Sheet open={id !== null} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{data ? `${kindLabel(t, data.kind)} ${maskedCode(data.code_last4)}` : t('giftCards.sheet.title')}</SheetTitle>
          <SheetDescription>{t('giftCards.sheet.description')}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4 pb-4">
          {isPending ? (
            <LoadingState rows={4} label={t('giftCards.sheet.loading')} />
          ) : error ? (
            <ErrorState error={error} onRetry={() => refetch()} />
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md border p-3 text-sm">
                <div><dt className="text-xs text-muted-foreground">{t('giftCards.sheet.balance')}</dt><dd className="font-mono text-lg font-semibold" data-testid="gift-card-balance">{money(data.balance, data.currency)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('giftCards.sheet.status')}</dt><dd><StatusBadge card={data} /></dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('giftCards.sheet.initial')}</dt><dd className="font-mono">{money(data.initial_value, data.currency)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('giftCards.sheet.validUntil')}</dt><dd>{data.expires_at ? day(data.expires_at) : t('giftCards.noExpiry')}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('giftCards.sheet.customer')}</dt><dd>{data.customer?.name ?? '—'}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('giftCards.sheet.issued')}</dt><dd>{when(data.issued_at)}{personName(data.issued_by) && t('giftCards.sheet.by', { name: personName(data.issued_by) ?? '' })}</dd></div>
                {data.sale_receipt_number && <div><dt className="text-xs text-muted-foreground">{t('giftCards.sheet.soldOn')}</dt><dd className="font-mono">{data.sale_receipt_number}</dd></div>}
                {data.note && <div className="col-span-2"><dt className="text-xs text-muted-foreground">{t('giftCards.sheet.note')}</dt><dd>{data.note}</dd></div>}
                {data.status === 'void' && (
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">{t('giftCards.sheet.voided')}</dt>
                    <dd>{[data.voided_at && when(data.voided_at), personName(data.voided_by) && t('giftCards.sheet.byName', { name: personName(data.voided_by) ?? '' }), data.void_reason].filter(Boolean).join(' · ') || t('giftCards.sheet.yes')}</dd>
                  </div>
                )}
              </dl>
              {can('gift_cards.manage') && data.status === 'active' && (
                <Button variant="outline" className="self-start" onClick={() => onVoid(data)}><BanIcon data-icon="inline-start" /> {t('giftCards.sheet.void')}</Button>
              )}
              {data.entries.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('giftCards.sheet.none')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <Table aria-label={t('giftCards.sheet.entries')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('giftCards.sheet.col.date')}</TableHead>
                        <TableHead>{t('giftCards.sheet.col.entry')}</TableHead>
                        <TableHead className="text-right">{t('giftCards.sheet.col.amount')}</TableHead>
                        <TableHead className="text-right">{t('giftCards.sheet.col.balance')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.entries.map((e, i) => (
                        <TableRow key={e.id ?? i}>
                          <TableCell className="text-sm whitespace-nowrap">{when(e.created_at)}</TableCell>
                          <TableCell className="text-sm">
                            {enumLabel(t, 'giftCards.entry', e.type, GIFT_CARD_ENTRY_LABELS[e.type] ?? e.type)}
                            {e.reference_number && <span className="font-mono text-xs text-muted-foreground"> {e.reference_number}</span>}
                            {personName(e.created_by) && <div className="text-xs text-muted-foreground">{t('giftCards.sheet.byName', { name: personName(e.created_by) ?? '' })}</div>}
                          </TableCell>
                          <TableCell className={`text-right font-mono ${e.amount.startsWith('-') ? 'text-destructive' : ''}`}>{e.amount.startsWith('-') ? money(e.amount) : `+${money(e.amount)}`}</TableCell>
                          <TableCell className="text-right font-mono">{money(e.balance_after)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** POS1b: gift cards sold at the till, vouchers issued here and credit notes from returns. */
export function GiftCardsPage() {
  const can = useCan()
  const { t, money } = useI18n()
  const { day } = useFormatters()
  const canManage = can('gift_cards.manage')
  // CL-04: search, status, kind and page live in the URL, so a reload or a shared link keeps them.
  const [params, setFilters] = useUrlFilters({ search: '', status: ALL, kind: ALL, page: '1' })
  const { search } = params
  const status = params.status as GiftCardStatus | typeof ALL
  const kind = params.kind as GiftCardKind | typeof ALL
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const [viewing, setViewing] = useState<string | null>(null)
  const [voiding, setVoiding] = useState<GiftCard | null>(null)
  const [issuing, setIssuing] = useState(false)
  const [issued, setIssued] = useState<IssuedCode | null>(null)
  const term = useDebouncedValue(search.trim())
  // UX-CL-04: an empty list because of the filters offers a way back.
  const filtered = search.trim() !== '' || status !== ALL || kind !== ALL
  const clearFilters = () => setFilters({ search: '', status: ALL, kind: ALL, page: '1' })
  const { data, error, isPending, refetch } = useGiftCardsQuery({
    page,
    search: term || undefined,
    status: status === ALL ? undefined : status,
    kind: kind === ALL ? undefined : kind,
  })

  const showIssued = ({ gift_card: g, receipt_number }: IssuedGiftCard) =>
    setIssued({ code: g.code, kindLabel: kindLabel(t, g.kind), amount: g.balance, currency: g.currency, expiresAt: g.expires_at, customerName: g.customer?.name, number: receipt_number })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('giftCards.title')}
        description={t('giftCards.description')}
        actions={canManage && <Button onClick={() => setIssuing(true)}><PlusIcon data-icon="inline-start" /> {t('giftCards.issueVoucher')}</Button>}
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label={t('giftCards.search')} placeholder={t('giftCards.searchPlaceholder')} className="pl-8" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />
        </div>
        <Select value={status} onValueChange={(v) => setFilters({ status: v, page: '1' })}>
          <SelectTrigger aria-label={t('giftCards.filterStatus')} className="w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('giftCards.allStatuses')}</SelectItem>
            <SelectItem value="active">{t('giftCards.status.active')}</SelectItem>
            <SelectItem value="void">{t('giftCards.status.void')}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={kind} onValueChange={(v) => setFilters({ kind: v, page: '1' })}>
          <SelectTrigger aria-label={t('giftCards.filterKind')} className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('giftCards.allKinds')}</SelectItem>
            {(Object.keys(GIFT_CARD_KINDS) as GiftCardKind[]).map((k) => <SelectItem key={k} value={k}>{kindLabel(t, k)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {isPending ? (
        <LoadingState rows={5} label={t('giftCards.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        filtered
          ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={clearFilters}>{t('purchasing.filter.clear')}</Button>} />
          : <EmptyState title={t('giftCards.empty')} description={t('giftCards.emptyHint')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('giftCards.table')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('giftCards.col.code')}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t('giftCards.col.customer')}</TableHead>
                  <TableHead className="hidden text-right md:table-cell">{t('giftCards.col.initial')}</TableHead>
                  <TableHead className="text-right">{t('giftCards.col.balance')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('giftCards.col.validUntil')}</TableHead>
                  <TableHead>{t('giftCards.col.status')}</TableHead>
                  <TableHead className="w-20"><span className="sr-only">{t('giftCards.col.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((g) => (
                  <TableRow key={g.id}>
                    <TableCell>
                      <div className="font-mono font-medium">{maskedCode(g.code_last4)}</div>
                      <div className="text-xs text-muted-foreground">{kindLabel(t, g.kind)}</div>
                    </TableCell>
                    <TableCell className="hidden text-sm sm:table-cell">{g.customer?.name ?? '—'}</TableCell>
                    <TableCell className="hidden text-right font-mono text-sm md:table-cell">{money(g.initial_value)}</TableCell>
                    <TableCell className="text-right font-mono text-sm">{money(g.balance, g.currency)}</TableCell>
                    <TableCell className="hidden text-sm lg:table-cell">{g.expires_at ? day(g.expires_at) : t('giftCards.noExpiry')}</TableCell>
                    <TableCell><StatusBadge card={g} /></TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon-sm" aria-label={t('giftCards.view', { code: maskedCode(g.code_last4) })} onClick={() => setViewing(g.id)}><EyeIcon /></Button>
                      {canManage && g.status === 'active' && (
                        <Button variant="ghost" size="icon-sm" aria-label={t('giftCards.void', { code: maskedCode(g.code_last4) })} onClick={() => setVoiding(g)}><BanIcon /></Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}

      <GiftCardSheet id={viewing} onOpenChange={(o) => !o && setViewing(null)} onVoid={setVoiding} />
      <VoidDialog card={voiding} onOpenChange={(o) => !o && setVoiding(null)} />
      {canManage && <IssueVoucherDialog open={issuing} onOpenChange={setIssuing} onIssued={showIssued} />}
      <GiftCodeDialog issued={issued} title={t('giftCards.voucherIssued')} onDone={() => setIssued(null)} />
    </div>
  )
}
