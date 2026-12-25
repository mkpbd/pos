import { useState } from 'react'
import { CopyIcon, Loader2Icon, PencilIcon, PlusIcon, SearchIcon, SparklesIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { useItemWords } from '@/components/common/page-part-context'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import {
  useCouponsQuery,
  useCreateCouponsMutation,
  useDeleteCouponMutation,
  useUpdateCouponMutation,
  type Coupon,
  type Promotion,
} from '@/features/promotions/api'
import { couponCodeError, generateError, isInUse, MAX_GENERATE, normalizeCode, promotionErrorMap } from '@/features/promotions/promotions'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

/** Shows freshly generated codes so they can be copied in one go. */
function GeneratedCodesDialog({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const t = useT()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'))
      toast.success(t('promotions.coupons.copied', { count: codes.length }))
    } catch {
      toast.error(t('promotions.coupons.copyFailed'))
    }
  }

  return (
    <Dialog open={codes.length > 0} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('promotions.coupons.generated', { count: codes.length })}</DialogTitle>
          <DialogDescription>{t('promotions.coupons.generatedHint')}</DialogDescription>
        </DialogHeader>
        <Textarea readOnly aria-label={t('promotions.coupons.generatedCodes')} rows={Math.min(12, Math.max(3, codes.length))} className="font-mono" value={codes.join('\n')} onFocus={(e) => e.currentTarget.select()} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{t('common.done')}</Button>
          <Button type="button" onClick={() => void copy()}><CopyIcon data-icon="inline-start" /> {t('promotions.coupons.copyAll')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function UsageLimitDialog({ promotionId, coupon, onClose }: { promotionId: string; coupon: Coupon | null; onClose: () => void }) {
  const t = useT()
  const update = useUpdateCouponMutation(promotionId)
  const [value, setValue] = useState(coupon?.usage_limit == null ? '' : String(coupon.usage_limit))
  const [error, setError] = useState<string>()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!coupon) return
    const trimmed = value.trim()
    if (trimmed && (!/^\d{1,9}$/.test(trimmed) || Number(trimmed) < 1)) return setError(t('promotions.error.limit'))
    update.mutate(
      { id: coupon.id, input: { usage_limit: trimmed ? Number(trimmed) : null } },
      {
        onSuccess: () => {
          toast.success(t('promotions.coupons.limitSaved', { code: coupon.code }))
          onClose()
        },
        onError: (err) => setError(promotionErrorMap(err).usage_limit ?? promotionErrorMap(err).form),
      },
    )
  }

  return (
    <Dialog window="window.promotions.coupon-limit" open={coupon !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('promotions.coupons.limitTitle', { code: coupon?.code ?? '' })}</DialogTitle>
          <DialogDescription>{t('promotions.coupons.limitHint', { count: coupon?.used_count ?? 0 })}</DialogDescription>
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="coupon-limit-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <FormField name="usage_limit" label={t('promotions.coupons.usesAllowed')} error={error} hint={t('promotions.coupons.usesAllowedHint')}>
            <Input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
          </FormField>
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button type="button" variant="outline" onClick={onClose}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">
            <Button type="submit" form="coupon-limit-form" disabled={update.isPending}>{update.isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />} {t('promotions.coupons.saveLimit')}</Button>
          </PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AddCodes({ promotionId, onGenerated }: { promotionId: string; onGenerated: (codes: string[]) => void }) {
  const t = useT()
  const create = useCreateCouponsMutation(promotionId)
  const [code, setCode] = useState('')
  const [count, setCount] = useState('10')
  const [prefix, setPrefix] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<'code' | 'generate' | null>(null)

  const addCode = (e: React.FormEvent) => {
    e.preventDefault()
    const normalized = normalizeCode(code)
    const error = couponCodeError(normalized)
    if (error) return setErrors({ code: error })
    setErrors({})
    setPending('code')
    create.mutate(
      { code: normalized },
      {
        onSuccess: () => {
          toast.success(t('promotions.coupons.added', { code: normalized }))
          setCode('')
        },
        onError: (err) => {
          const map = promotionErrorMap(err)
          setErrors({ code: map.code ?? map.form ?? t('common.error.generic') })
        },
        onSettled: () => setPending(null),
      },
    )
  }

  const generate = (e: React.FormEvent) => {
    e.preventDefault()
    const normalizedPrefix = normalizeCode(prefix)
    const local = generateError(count, normalizedPrefix)
    if (Object.keys(local).length > 0) return setErrors(local)
    setErrors({})
    setPending('generate')
    create.mutate(
      { generate: Number(count.trim()), ...(normalizedPrefix ? { prefix: normalizedPrefix } : {}) },
      {
        onSuccess: (coupons) => onGenerated(coupons.map((c) => c.code)),
        onError: (err) => {
          const map = promotionErrorMap(err)
          setErrors({ generate: map.generate ?? map.form ?? '', ...(map.prefix ? { prefix: map.prefix } : {}) })
        },
        onSettled: () => setPending(null),
      },
    )
  }

  return (
    <PageFields className="grid gap-6 lg:grid-cols-2">
      <PageItem id="add_box">
        <form noValidate onSubmit={addCode} className="flex flex-col gap-3 rounded-md border p-3" aria-label={t('promotions.coupons.addForm')}>
          <FormField name="code" label={t('promotions.coupons.newCode')} error={errors.code} hint={t('promotions.coupons.newCodeHint')}>
            <Input value={code} maxLength={40} spellCheck={false} autoCapitalize="characters" className="font-mono uppercase" onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </FormField>
          <PageItem id="add">
            {(words) => (
              <Button type="submit" variant="outline" className="self-start" disabled={pending !== null}>
                {pending === 'code' ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PlusIcon data-icon="inline-start" />} {words(t('promotions.coupons.add'))}
              </Button>
            )}
          </PageItem>
        </form>
      </PageItem>
      <PageItem id="generate_box">
        <form noValidate onSubmit={generate} className="flex flex-col gap-3 rounded-md border p-3" aria-label={t('promotions.coupons.generate')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField name="generate" label={t('promotions.coupons.howMany')} error={errors.generate} hint={t('promotions.coupons.howManyHint', { max: MAX_GENERATE })}>
              <Input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
            </FormField>
            <FormField name="prefix" label={t('promotions.coupons.prefix')} error={errors.prefix} hint={t('promotions.coupons.prefixHint')}>
              <Input value={prefix} maxLength={20} spellCheck={false} className="font-mono uppercase" onChange={(e) => setPrefix(e.target.value.toUpperCase())} />
            </FormField>
          </div>
          <PageItem id="generate_codes">
            {(words) => (
              <Button type="submit" variant="outline" className="self-start" disabled={pending !== null}>
                {pending === 'generate' ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />} {words(t('promotions.coupons.generate'))}
              </Button>
            )}
          </PageItem>
        </form>
      </PageItem>
    </PageFields>
  )
}

/** Codes of a coupon promotion: add, generate, switch off, limit and delete unused ones. */
export function CouponsPanel({ promotion, canManage }: { promotion: Promotion; canManage: boolean }) {
  const t = useT()
  const words = useItemWords()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim().toUpperCase(), 300)
  const coupons = useCouponsQuery(promotion.id, { page, search: term || undefined })
  const update = useUpdateCouponMutation(promotion.id)
  const remove = useDeleteCouponMutation(promotion.id)
  const [generated, setGenerated] = useState<string[]>([])
  const [limitOf, setLimitOf] = useState<Coupon | null>(null)
  const [deleting, setDeleting] = useState<Coupon | null>(null)
  // On the canvas of its design the window stands open, with the first code of the list.
  const limit = limitOf ?? (canManage && isOpenForDesign('window.promotions.coupon-limit') ? coupons.data?.items[0] : undefined) ?? null

  return (
    <Card>
      <CardHead title={t('promotions.coupons.title')} description={t('promotions.coupons.description')} />
      <CardContent className="flex flex-col gap-4">
        {canManage && <AddCodes promotionId={promotion.id} onGenerated={setGenerated} />}

        <PageItem id="search">
          {(words) => (
            <div className="relative max-w-sm">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder={words(t('promotions.coupons.search'))}
                aria-label={words(t('promotions.coupons.search'))}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />
            </div>
          )}
        </PageItem>

        {coupons.isPending ? (
          <LoadingState label={t('promotions.coupons.loading')} />
        ) : coupons.error ? (
          <ErrorState error={coupons.error} onRetry={() => coupons.refetch()} />
        ) : coupons.data.items.length === 0 ? (
          <EmptyState title={term ? t('promotions.coupons.emptyFiltered') : t('promotions.coupons.empty')} description={term ? undefined : t('promotions.coupons.emptyHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={words('heading', t('promotions.coupons.title'))}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="coupon">{t('promotions.coupons.col.code')}</TableHead>
                    <TableHead column="used" className="text-right">{t('promotions.col.used')}</TableHead>
                    <TableHead column="limit">{t('promotions.coupons.col.limit')}</TableHead>
                    <TableHead column="status">{t('promotions.col.status')}</TableHead>
                    {canManage && <TableHead column="actions"><span className="sr-only">{t('promotions.coupons.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {coupons.data.items.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell column="coupon" className="font-mono">{c.code}</TableCell>
                      <TableCell column="used" className="text-right">{c.used_count}</TableCell>
                      <TableCell column="limit" className="text-sm">{c.usage_limit ?? t('promotions.coupons.noLimit')}</TableCell>
                      <TableCell column="status">
                        {canManage ? (
                          <Switch
                            aria-label={t('promotions.coupons.activeAria', { code: c.code })}
                            checked={c.is_active}
                            disabled={update.isPending}
                            onCheckedChange={(is_active) =>
                              update.mutate({ id: c.id, input: { is_active } }, { onSuccess: () => toast.success(is_active ? t('promotions.coupons.activated', { code: c.code }) : t('promotions.coupons.deactivated', { code: c.code })), onError: (e) => toast.error(errorMessage(e)) })
                            }
                          />
                        ) : (
                          <Badge variant={c.is_active ? 'success' : 'outline'}>{c.is_active ? t('promotions.state.active') : t('promotions.coupons.off')}</Badge>
                        )}
                      </TableCell>
                      {canManage && (
                        <TableCell column="actions" className="text-right whitespace-nowrap">
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('promotions.coupons.editLimit', { code: c.code })} onClick={() => setLimitOf(c)}><PencilIcon /></Button>
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('promotions.coupons.deleteAria', { code: c.code })} disabled={c.used_count > 0} title={c.used_count > 0 ? t('promotions.coupons.usedNoDelete') : undefined} onClick={() => setDeleting(c)}><Trash2Icon /></Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PaginationBar pagination={coupons.data.pagination} onPageChange={setPage} />
          </>
        )}
      </CardContent>

      <GeneratedCodesDialog codes={generated} onClose={() => setGenerated([])} />
      {limit && <UsageLimitDialog key={limit.id} promotionId={promotion.id} coupon={limit} onClose={() => setLimitOf(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={deleting ? t('promotions.coupons.deleteTitle', { code: deleting.code }) : t('promotions.coupons.deleteThis')}
        description={t('promotions.coupons.deleteHint')}
        confirmLabel={t('promotions.coupons.deleteConfirm')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(t('promotions.coupons.deleted', { code: deleting.code }))
              setDeleting(null)
            },
            onError: (error) => {
              setDeleting(null)
              toast.error(isInUse(error) ? t('promotions.coupons.inUse', { code: deleting.code }) : errorMessage(error))
            },
          })
        }
      />
    </Card>
  )
}
