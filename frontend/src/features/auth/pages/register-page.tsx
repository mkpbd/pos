import { Link, useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuthOptionsQuery, useRegisterMutation } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/components/auth-layout'
import { registerSchema, type RegisterValues } from '@/features/auth/schemas'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { handleFormError } from '@/lib/forms'
import { useT } from '@/i18n/use-i18n'

const FIELDS = ['organization_name', 'branch_name', 'name', 'email', 'password', 'password_confirmation'] as const

function SignInFooter() {
  const t = useT()
  return (
    <span>
      {t('auth.register.already')} <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">{t('auth.register.signIn')}</Link>
    </span>
  )
}

/** /register — public sign-up, only when the server switches it on (POS_REGISTRATION_ENABLED, off by default). */
export function RegisterPage() {
  const options = useAuthOptionsQuery()
  const t = useT()
  const signInFooter = <SignInFooter />

  if (options.isPending) {
    return (
      <AuthLayout title={t('auth.register.title')}>
        <LoadingState rows={3} label={t('auth.register.checking')} />
      </AuthLayout>
    )
  }
  if (options.error) {
    return (
      <AuthLayout title={t('auth.register.title')} footer={signInFooter}>
        <ErrorState error={options.error} onRetry={() => options.refetch()} />
      </AuthLayout>
    )
  }
  if (!options.data.registration_enabled) {
    return (
      <AuthLayout title={t('auth.register.closedTitle')} footer={signInFooter}>
        <p className="text-sm">{t('auth.register.closedText')}</p>
      </AuthLayout>
    )
  }

  return <RegisterForm />
}

function RegisterForm() {
  const navigate = useNavigate()
  const t = useT()
  const register = useRegisterMutation()
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { organization_name: '', branch_name: '', name: '', email: '', password: '', password_confirmation: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit(({ branch_name, ...values }) =>
    register.mutate(
      { ...values, ...(branch_name ? { branch_name } : {}) },
      {
        onSuccess: (me) => {
          toast.success(t('auth.register.welcome', { name: me.user.name, organization: me.organization?.name ?? '' }))
          navigate('/', { replace: true })
        },
        onError: (error) => handleFormError(error, form.setError, FIELDS),
      },
    ),
  )

  return (
    <AuthLayout
      title={t('auth.register.title')}
      description={t('auth.register.description')}
      footer={<SignInFooter />}
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <FormField label={t('auth.register.businessName')} error={errors.organization_name?.message}>
          <Input autoComplete="organization" autoFocus {...form.register('organization_name')} />
        </FormField>
        <FormField label={t('auth.register.branchName')} error={errors.branch_name?.message} hint={t('auth.register.branchHint')}>
          <Input {...form.register('branch_name')} />
        </FormField>
        <FormField label={t('auth.register.yourName')} error={errors.name?.message}>
          <Input autoComplete="name" {...form.register('name')} />
        </FormField>
        <FormField label={t('auth.field.email')} error={errors.email?.message}>
          <Input type="email" autoComplete="email" {...form.register('email')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('auth.field.password')} error={errors.password?.message}>
            <Input type="password" autoComplete="new-password" {...form.register('password')} />
          </FormField>
          <FormField label={t('auth.field.confirmPassword')} error={errors.password_confirmation?.message}>
            <Input type="password" autoComplete="new-password" {...form.register('password_confirmation')} />
          </FormField>
        </div>
        <Button type="submit" disabled={register.isPending}>
          {register.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('auth.register.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
