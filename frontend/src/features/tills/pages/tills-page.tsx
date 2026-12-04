import { useState, type FormEvent } from 'react'
import { Loader2Icon, MonitorSmartphoneIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { StoreSelect } from '@/components/common/store-select'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { TILL_NAME_MAX, useRevokeTillMutation, useSetUpTillMutation, useTillsQuery, type Till } from '@/features/tills/api'
import { errorMessage } from '@/i18n/api-errors'
import { currentI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { rich } from '@/lib/i18n/rich'

type Errors = { store_id?: string; name?: string; form?: string }

const when = (iso: string | null) => {
  const { t, dateTime } = currentI18n()
  return iso ? dateTime(iso, { dateStyle: 'medium', timeStyle: 'short' }) : t('tills.never')
}

function toErrors(error: unknown): Errors {
  if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
    const mapped = { store_id: error.fieldErrors.store_id?.[0], name: error.fieldErrors.name?.[0] }
    if (mapped.store_id || mapped.name) return mapped
  }
  return { form: errorMessage(error) }
}

function SetUpForm({ replacing, onDone }: { replacing: boolean; onDone?: () => void }) {
  const t = useT()
  const setUp = useSetUpTillMutation()
  const [storeId, setStoreId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [errors, setErrors] = useState<Errors>({})

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    const next: Errors = {
      store_id: storeId ? undefined : t('tills.validation.store'),
      name: !trimmed ? t('tills.validation.name') : trimmed.length > TILL_NAME_MAX ? t('tills.validation.nameMax', { max: TILL_NAME_MAX }) : undefined,
    }
    setErrors(next)
    if (next.store_id || next.name || !storeId) return
    setUp.mutate(
      { store_id: storeId, name: trimmed },
      {
        onSuccess: (till) => {
          toast.success(t('tills.setUpDone', { name: till.name }))
          setName('')
          setStoreId(null)
          onDone?.()
        },
        onError: (e) => setErrors(toErrors(e)),
      },
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={t('tills.form')} className="flex flex-col gap-4">
      {errors.form && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{errors.form}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('tills.store')} error={errors.store_id} hint={t('tills.storeHint')}>
          <StoreSelect value={storeId} onChange={setStoreId} aria-label={t('tills.store')} invalid={!!errors.store_id} />
        </FormField>
        <FormField label={t('tills.name')} error={errors.name} hint={t('tills.nameHint')}>
          <Input maxLength={TILL_NAME_MAX} placeholder={t('tills.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
      </div>
      {replacing && <p className="text-sm text-muted-foreground">{t('tills.replacing')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={setUp.isPending}>
          {setUp.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('tills.setUp')}
        </Button>
        {onDone && <Button type="button" variant="outline" onClick={onDone}>{t('common.cancel')}</Button>}
      </div>
    </form>
  )
}

function ThisDeviceCard({ current }: { current: Till | undefined }) {
  const t = useT()
  const [replacing, setReplacing] = useState(false)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MonitorSmartphoneIcon className="size-4 text-muted-foreground" aria-hidden /> {t('tills.thisDevice')}
        </CardTitle>
        <CardDescription>
          {t('tills.thisDeviceHelp')}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {current && !replacing ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm" data-testid="this-device-till">
              {rich(t(current.store ? 'tills.isTillAt' : 'tills.isTill'), {
                name: <span className="font-medium">{current.name}</span>,
                store: <span className="font-medium">{current.store?.name}</span>,
              })}
            </p>
            <Button variant="outline" onClick={() => setReplacing(true)}>{t('tills.setUpAgain')}</Button>
          </div>
        ) : (
          <SetUpForm replacing={!!current} onDone={current ? () => setReplacing(false) : undefined} />
        )}
      </CardContent>
    </Card>
  )
}

/** /settings/tills (POS1a, pos.terminals.manage): set up this device as a till, list and revoke tills. */
export function TillsPage() {
  const t = useT()
  const { data, error, isPending, refetch } = useTillsQuery()
  const revoke = useRevokeTillMutation()
  const [revoking, setRevoking] = useState<Till | null>(null)
  const tills = [...(data ?? [])].sort((a, b) => Number(!!a.revoked_at) - Number(!!b.revoked_at))
  const current = tills.find((t) => t.is_this_device && !t.revoked_at)

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader title={t('tills.title')} description={t('tills.description')} />

      {isPending ? (
        <LoadingState rows={4} label={t('tills.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <>
          <ThisDeviceCard key={current?.id ?? 'none'} current={current} />
          <Card>
            <CardHeader>
              <CardTitle>{t('tills.all')}</CardTitle>
              <CardDescription>{t('tills.allHelp')}</CardDescription>
            </CardHeader>
            <CardContent>
              {tills.length === 0 ? (
                <EmptyState title={t('tills.empty')} description={t('tills.emptyHint')} />
              ) : (
                <div className="overflow-x-auto">
                  <Table aria-label={t('tills.table')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('tills.col.till')}</TableHead>
                        <TableHead className="hidden sm:table-cell">{t('tills.col.store')}</TableHead>
                        <TableHead className="hidden md:table-cell">{t('tills.col.lastUsed')}</TableHead>
                        <TableHead className="hidden lg:table-cell">{t('tills.col.setUpBy')}</TableHead>
                        <TableHead>{t('tills.col.status')}</TableHead>
                        <TableHead className="w-24 text-right"><span className="sr-only">{t('tills.col.actions')}</span></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {tills.map((till) => (
                        <TableRow key={till.id} className={till.revoked_at ? 'text-muted-foreground' : undefined}>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5 font-medium">
                              {till.name}
                              {till.is_this_device && !till.revoked_at && <Badge variant="info">{t('tills.thisDevice')}</Badge>}
                            </div>
                            <div className="text-xs text-muted-foreground sm:hidden">{till.store?.name ?? '—'}</div>
                          </TableCell>
                          <TableCell className="hidden text-sm sm:table-cell">{till.store?.name ?? '—'}</TableCell>
                          <TableCell className="hidden text-sm md:table-cell">{when(till.last_used_at)}</TableCell>
                          <TableCell className="hidden text-sm lg:table-cell">
                            {till.created_by?.name ?? '—'}
                            <div className="text-xs text-muted-foreground">{when(till.created_at)}</div>
                          </TableCell>
                          <TableCell>
                            {till.revoked_at ? (
                              <Badge variant="outline" title={t('tills.revokedAt', { when: when(till.revoked_at) })}>{t('tills.revoked')}</Badge>
                            ) : (
                              <Badge variant="success">{t('tills.active')}</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {!till.revoked_at && (
                              <Button variant="outline" size="sm" aria-label={t('tills.revokeLabel', { name: till.name })} onClick={() => setRevoking(till)}>
                                {t('tills.revoke')}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={t('tills.confirm.title', { name: revoking?.name ?? '' })}
        description={
          revoking?.is_this_device
            ? t('tills.confirm.thisDevice')
            : t('tills.confirm.otherDevice')
        }
        confirmLabel={t('tills.confirm.action')}
        pending={revoke.isPending}
        onConfirm={() => {
          if (!revoking) return
          const till = revoking
          revoke.mutate(till.id, {
            onSuccess: () => toast.success(t('tills.revokedDone', { name: till.name })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setRevoking(null),
          })
        }}
      />
    </div>
  )
}
