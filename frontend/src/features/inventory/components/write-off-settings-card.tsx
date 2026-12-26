import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useCan } from '@/features/auth/use-auth'
import { APPROVE_WRITE_OFF_PERMISSION } from '@/features/inventory/batch-api'
import { useReplenishmentSettingsQuery, useSaveReplenishmentSettingsMutation } from '@/features/supply-chain/api'
import { useT } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'

const schema = z.object({
  write_off_approval_limit: z.string().trim().regex(/^\d{1,16}(\.\d{1,2})?$/, 'inventory.writeOffSettings.invalid'),
})
type Values = z.infer<typeof schema>

const DEFAULT_LIMIT = '5000.00'

/** SC6: write-offs (damage, expiry, theft) worth more than the limit at cost wait for a manager's approval. */
export function WriteOffSettingsCard() {
  // The server refuses the limit from anyone who may not approve write-offs.
  const mayChange = useCan()(APPROVE_WRITE_OFF_PERMISSION)
  const t = useT()
  const settings = useReplenishmentSettingsQuery()
  const save = useSaveReplenishmentSettingsMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { write_off_approval_limit: DEFAULT_LIMIT } })
  const { errors, isDirty } = form.formState

  useEffect(() => {
    if (settings.data) form.reset({ write_off_approval_limit: settings.data.write_off_approval_limit ?? DEFAULT_LIMIT })
  }, [settings.data, form])

  const onSubmit = form.handleSubmit((v) =>
    save.mutate({ write_off_approval_limit: v.write_off_approval_limit.trim() }, {
      onSuccess: (saved) => {
        form.reset({ write_off_approval_limit: saved.write_off_approval_limit ?? v.write_off_approval_limit.trim() })
        toast.success(t('inventory.writeOffSettings.saved'))
      },
      onError: (e) => handleFormError(e, form.setError, ['write_off_approval_limit']),
    }),
  )

  return (
    <Card>
      <CardHead title={t('inventory.writeOffSettings.title')} description={t('inventory.writeOffSettings.description')} />
      {settings.isPending ? (
        <CardContent><LoadingState rows={1} label={t('inventory.writeOffSettings.loading')} /></CardContent>
      ) : settings.error ? (
        <CardContent><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></CardContent>
      ) : (
        <form onSubmit={onSubmit} noValidate aria-label={t('inventory.writeOffSettings.title')}>
          <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
            <FormField
              name="write_off_approval_limit"
              label={t('inventory.writeOffSettings.limit')}
              error={errors.write_off_approval_limit?.message}
              hint={mayChange ? t('inventory.writeOffSettings.zeroHint') : t('inventory.writeOffSettings.readOnly')}
            >
              <Input inputMode="decimal" disabled={!mayChange} {...form.register('write_off_approval_limit')} />
            </FormField>
          </PageFields>
          <CardFooter className="justify-end pt-4">
            <PageItem id="save">
              {(words) => (
                <Button type="submit" disabled={save.isPending || !isDirty || !mayChange}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('inventory.writeOffSettings.save'))}
                </Button>
              )}
            </PageItem>
          </CardFooter>
        </form>
      )}
    </Card>
  )
}
