import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useCan } from '@/features/auth/use-auth'
import { APPROVE_WRITE_OFF_PERMISSION } from '@/features/inventory/batch-api'
import { useReplenishmentSettingsQuery, useSaveReplenishmentSettingsMutation } from '@/features/supply-chain/api'
import { handleFormError } from '@/lib/forms'

const schema = z.object({
  write_off_approval_limit: z.string().trim().regex(/^\d{1,16}(\.\d{1,2})?$/, 'An amount, e.g. 5000 or 2500.50.'),
})
type Values = z.infer<typeof schema>

const DEFAULT_LIMIT = '5000.00'

/** SC6: write-offs (damage, expiry, theft) worth more than the limit at cost wait for a manager's approval. */
export function WriteOffSettingsCard() {
  // The server refuses the limit from anyone who may not approve write-offs.
  const mayChange = useCan()(APPROVE_WRITE_OFF_PERMISSION)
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
        toast.success('Write-off settings saved.')
      },
      onError: (e) => handleFormError(e, form.setError, ['write_off_approval_limit']),
    }),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Write-offs</CardTitle>
        <CardDescription>Stock removed as damaged, expired or stolen above this value at cost waits for a manager’s approval before it posts.</CardDescription>
      </CardHeader>
      {settings.isPending ? (
        <CardContent><LoadingState rows={1} label="Loading write-off settings" /></CardContent>
      ) : settings.error ? (
        <CardContent><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></CardContent>
      ) : (
        <form onSubmit={onSubmit} noValidate aria-label="Write-offs">
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Write-off approval limit"
              error={errors.write_off_approval_limit?.message}
              hint={mayChange ? '0 = every write-off needs approval.' : 'Only people who approve write-offs can change it.'}
            >
              <Input inputMode="decimal" disabled={!mayChange} {...form.register('write_off_approval_limit')} />
            </FormField>
          </CardContent>
          <CardFooter className="justify-end pt-4">
            <Button type="submit" disabled={save.isPending || !isDirty || !mayChange}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              Save limit
            </Button>
          </CardFooter>
        </form>
      )}
    </Card>
  )
}
