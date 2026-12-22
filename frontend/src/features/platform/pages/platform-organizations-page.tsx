import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon, PlusIcon, SearchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { passwordRule } from '@/features/auth/schemas'
import type { Organization } from '@/features/organization/api'
import { usePlatformOrganizationsQuery, useProvisionOrganizationMutation, useSetOrganizationStatusMutation } from '@/features/platform/api'
import { handleFormError } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const schema = z
  .object({
    organization_name: z.string().trim().min(2, 'platform.validation.required').max(255),
    currency: z.string().trim().regex(/^[A-Za-z]{3}$/, 'platform.validation.currency'),
    name: z.string().trim().min(2, 'platform.validation.required').max(255),
    email: z.email('platform.validation.email'),
    password: passwordRule,
    password_confirmation: z.string(),
  })
  .refine((v) => v.password === v.password_confirmation, { path: ['password_confirmation'], message: 'platform.validation.mismatch' })
type Values = z.infer<typeof schema>

function ProvisionDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT()
  const provision = useProvisionOrganizationMutation()
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { organization_name: '', currency: 'BDT', name: '', email: '', password: '', password_confirmation: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit((values) =>
    provision.mutate(
      { ...values, currency: values.currency.toUpperCase() },
      {
        onSuccess: (org) => {
          toast.success(t('platform.provision.done', { name: org.name }))
          form.reset()
          onOpenChange(false)
        },
        onError: (error) => handleFormError(error, form.setError, ['organization_name', 'currency', 'name', 'email', 'password', 'password_confirmation']),
      },
    ),
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('platform.new')}</DialogTitle>
          <DialogDescription>{t('platform.provision.description')}</DialogDescription>
        </DialogHeader>
        <form id="provision-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('platform.provision.organization')} error={errors.organization_name?.message}><Input {...form.register('organization_name')} /></FormField>
          <FormField label={t('platform.provision.currency')} error={errors.currency?.message}><Input className="uppercase" maxLength={3} {...form.register('currency')} /></FormField>
          <FormField label={t('platform.provision.adminName')} error={errors.name?.message}><Input {...form.register('name')} /></FormField>
          <FormField label={t('platform.provision.adminEmail')} error={errors.email?.message}><Input type="email" {...form.register('email')} /></FormField>
          <FormField label={t('platform.provision.password')} error={errors.password?.message}><Input type="password" autoComplete="new-password" {...form.register('password')} /></FormField>
          <FormField label={t('platform.provision.confirm')} error={errors.password_confirmation?.message}><Input type="password" autoComplete="new-password" {...form.register('password_confirmation')} /></FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="provision-form" disabled={provision.isPending}>
            {provision.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('platform.provision.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function PlatformOrganizationsPage() {
  const t = useT()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [toggling, setToggling] = useState<Organization | null>(null)
  const debouncedSearch = useDebouncedValue(search)
  const setStatus = useSetOrganizationStatusMutation()
  const { data, error, isPending, refetch } = usePlatformOrganizationsQuery({ page, search: debouncedSearch || undefined })

  const confirmToggle = () => {
    if (!toggling) return
    const status = toggling.status === 'active' ? 'suspended' : 'active'
    setStatus.mutate(
      { id: toggling.id, status },
      {
        onSuccess: (org) => toast.success(t(org.status === 'active' ? 'platform.nowActive' : 'platform.nowSuspended', { name: org.name })),
        onError: (e) => toast.error(errorMessage(e)),
        onSettled: () => setToggling(null),
      },
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('platform.title')}
        description={t('platform.description')}
        actions={<Button onClick={() => setCreating(true)}><PlusIcon data-icon="inline-start" /> {t('platform.new')}</Button>}
      />
      <div className="relative max-w-sm">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input aria-label={t('platform.search')} placeholder={t('platform.searchPlaceholder')} className="pl-8" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
      </div>

      {isPending ? (
        <LoadingState rows={4} label={t('platform.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title={t('platform.empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('platform.col.name')}</TableHead>
                  <TableHead>{t('platform.col.currency')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('platform.col.timezone')}</TableHead>
                  <TableHead>{t('platform.col.status')}</TableHead>
                  <TableHead className="w-32"><span className="sr-only">{t('platform.col.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((org) => (
                  <TableRow key={org.id}>
                    <TableCell>
                      <div className="font-medium">{org.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{org.slug}</div>
                    </TableCell>
                    <TableCell>{org.base_currency}</TableCell>
                    <TableCell className="hidden md:table-cell">{org.timezone}</TableCell>
                    <TableCell>
                      <Badge variant={org.status === 'active' ? 'success' : 'destructive'}>{org.status === 'active' ? t('platform.status.active') : t('platform.status.suspended')}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="outline" size="sm" onClick={() => setToggling(org)}>
                        {org.status === 'active' ? t('platform.suspend') : t('platform.reactivate')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}

      <ProvisionDialog open={creating} onOpenChange={setCreating} />

      <AlertDialog open={toggling !== null} onOpenChange={(open) => !open && setToggling(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{toggling?.status === 'active' ? t('platform.confirm.suspend', { name: toggling.name }) : t('platform.confirm.reactivate', { name: toggling?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {toggling?.status === 'active'
                ? t('platform.confirm.suspendBody')
                : t('platform.confirm.reactivateBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction variant={toggling?.status === 'active' ? 'destructive' : 'default'} onClick={confirmToggle} disabled={setStatus.isPending}>
              {toggling?.status === 'active' ? t('platform.suspend') : t('platform.reactivate')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
