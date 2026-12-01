import { Link, useNavigate, useSearchParams } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useResetPasswordMutation } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/components/auth-layout'
import { resetPasswordSchema, type ResetPasswordValues } from '@/features/auth/schemas'
import { ApiError } from '@/lib/api/client'
import { handleFormError } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

export function ResetPasswordPage() {
  const navigate = useNavigate()
  const t = useT()
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const email = params.get('email') ?? ''
  const reset = useResetPasswordMutation()
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', password_confirmation: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit((values) =>
    reset.mutate(
      { ...values, token, email },
      {
        onSuccess: (data) => {
          toast.success(data.message)
          navigate('/login', { replace: true })
        },
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'INVALID_RESET_TOKEN') {
            form.setError('root', { message: errorMessage(error) })
            return
          }
          handleFormError(error, form.setError, ['password', 'password_confirmation'])
        },
      },
    ),
  )

  const footer = <Link to="/forgot-password" className="text-primary underline-offset-4 hover:underline">{t('auth.reset.newLink')}</Link>

  if (!token || !email) {
    return (
      <AuthLayout title={t('auth.reset.invalidTitle')} description={t('auth.reset.invalidDescription')} footer={footer}>
        <p className="text-sm text-muted-foreground">{t('auth.reset.invalidHint')}</p>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title={t('auth.reset.title')} description={email} footer={footer}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {errors.root?.message && (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {errors.root.message}
          </p>
        )}
        <FormField label={t('auth.field.newPassword')} error={errors.password?.message}>
          <Input type="password" autoComplete="new-password" autoFocus {...form.register('password')} />
        </FormField>
        <FormField label={t('auth.field.confirmNewPassword')} error={errors.password_confirmation?.message}>
          <Input type="password" autoComplete="new-password" {...form.register('password_confirmation')} />
        </FormField>
        <Button type="submit" disabled={reset.isPending}>
          {reset.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('auth.reset.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
