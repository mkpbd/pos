import { useState, type FormEvent } from 'react'
import { Loader2Icon, MonitorSmartphoneIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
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
      <PageFields className="grid gap-4 sm:grid-cols-2">
        <FormField name="store_id" label={t('tills.store')} error={errors.store_id} hint={t('tills.storeHint')}>
          {(label) => <StoreSelect value={storeId} onChange={setStoreId} aria-label={label} invalid={!!errors.store_id} />}
        </FormField>
        <FormField name="name" label={t('tills.name')} error={errors.name} hint={t('tills.nameHint')}>
          <Input maxLength={TILL_NAME_MAX} placeholder={t('tills.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
      </PageFields>
      {replacing && <p className="text-sm text-muted-foreground">{t('tills.replacing')}</p>}
      <div className="flex flex-wrap gap-2">
        <PageItem id="set_up">
          {(words) => (
            <Button type="submit" disabled={setUp.isPending}>
              {setUp.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {words(t('tills.setUp'))}
            </Button>
          )}
        </PageItem>
        {onDone && <PageItem id="cancel">{(words) => <Button type="button" variant="outline" onClick={onDone}>{words(t('common.cancel'))}</Button>}</PageItem>}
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
        <PageItem id="heading">
          {(words) => (
            <CardTitle className="flex items-center gap-2">
              <MonitorSmartphoneIcon className="size-4 text-muted-foreground" aria-hidden /> {words(t('tills.thisDevice'))}
            </CardTitle>
          )}
        </PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('tills.thisDeviceHelp'))}</CardDescription>}</PageItem>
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
            <PageItem id="set_up_again">{(words) => <Button variant="outline" onClick={() => setReplacing(true)}>{words(t('tills.setUpAgain'))}</Button>}</PageItem>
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
        <PagePart id="tills"><LoadingState rows={4} label={t('tills.loading')} /></PagePart>
      ) : error ? (
        <PagePart id="tills"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>
      ) : (
        <>
          <PagePart id="this_device"><ThisDeviceCard key={current?.id ?? 'none'} current={current} /></PagePart>
          <PagePart id="tills">
            <Card>
              <CardHead title={t('tills.all')} description={t('tills.allHelp')} />
              <CardContent>
                {tills.length === 0 ? (
                  <EmptyState title={t('tills.empty')} description={t('tills.emptyHint')} />
                ) : (
                  <div className="overflow-x-auto">
                    <Table aria-label={t('tills.table')}>
                      <TableHeader>
                        <TableRow>
                          <TableHead column="till">{t('tills.col.till')}</TableHead>
                          <TableHead column="store" className="hidden sm:table-cell">{t('tills.col.store')}</TableHead>
                          <TableHead column="last_used" className="hidden md:table-cell">{t('tills.col.lastUsed')}</TableHead>
                          <TableHead column="set_up_by" className="hidden lg:table-cell">{t('tills.col.setUpBy')}</TableHead>
                          <TableHead column="status">{t('tills.col.status')}</TableHead>
                          <TableHead column="actions" className="w-24 text-right"><span className="sr-only">{t('tills.col.actions')}</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tills.map((till) => (
                          <TableRow key={till.id} className={till.revoked_at ? 'text-muted-foreground' : undefined}>
                            <TableCell column="till">
                              <div className="flex flex-wrap items-center gap-1.5 font-medium">
                                {till.name}
                                {till.is_this_device && !till.revoked_at && <Badge variant="info">{t('tills.thisDevice')}</Badge>}
                              </div>
                              <div className="text-xs text-muted-foreground sm:hidden">{till.store?.name ?? '—'}</div>
                            </TableCell>
                            <TableCell column="store" className="hidden text-sm sm:table-cell">{till.store?.name ?? '—'}</TableCell>
                            <TableCell column="last_used" className="hidden text-sm md:table-cell">{when(till.last_used_at)}</TableCell>
                            <TableCell column="set_up_by" className="hidden text-sm lg:table-cell">
                              {till.created_by?.name ?? '—'}
                              <div className="text-xs text-muted-foreground">{when(till.created_at)}</div>
                            </TableCell>
                            <TableCell column="status">
                              {till.revoked_at ? (
                                <Badge variant="outline" title={t('tills.revokedAt', { when: when(till.revoked_at) })}>{t('tills.revoked')}</Badge>
                              ) : (
                                <Badge variant="success">{t('tills.active')}</Badge>
                              )}
                            </TableCell>
                            <TableCell column="actions" className="text-right">
                              {!till.revoked_at && (
                                <PageItem id="revoke">
                                  {(words) => (
                                    <Button variant="outline" size="sm" aria-label={t('tills.revokeLabel', { name: till.name })} onClick={() => setRevoking(till)}>
                                      {words(t('tills.revoke'))}
                                    </Button>
                                  )}
                                </PageItem>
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
          </PagePart>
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
