import { useEffect } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSaveBranchMutation, type Branch } from '@/features/branches/api'
import { useT } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'

const schema = z.object({
  code: z.string().trim().min(1, 'branches.validation.required').max(20).regex(/^[A-Za-z0-9\-_]+$/, 'branches.validation.code'),
  name: z.string().trim().min(1, 'branches.validation.required').max(255),
  email: z.union([z.email('branches.validation.email'), z.literal('')]),
  phone: z.string().trim().max(32),
  address: z.string().trim().max(1000),
  timezone: z.string().trim().max(64),
  allow_negative_stock: z.boolean(),
  is_active: z.boolean(),
  receipt_header: z.string().trim().max(500),
  receipt_footer: z.string().trim().max(500),
})
type Values = z.infer<typeof schema>
const FIELDS = ['code', 'name', 'email', 'phone', 'address', 'timezone', 'allow_negative_stock', 'is_active', 'receipt_header', 'receipt_footer'] as const

function toValues(branch: Branch | null): Values {
  return {
    code: branch?.code ?? '',
    name: branch?.name ?? '',
    email: branch?.email ?? '',
    phone: branch?.phone ?? '',
    address: branch?.address ?? '',
    timezone: branch?.timezone ?? '',
    allow_negative_stock: branch?.allow_negative_stock ?? false,
    is_active: branch?.is_active ?? true,
    receipt_header: branch?.settings?.receipt_header ?? '',
    receipt_footer: branch?.settings?.receipt_footer ?? '',
  }
}

export function BranchFormDialog({ open, onOpenChange, branch }: { open: boolean; onOpenChange: (open: boolean) => void; branch: Branch | null }) {
  const t = useT()
  const save = useSaveBranchMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(branch) })
  const { errors } = form.formState
  const [watchedAllowNegativeStock, watchedIsActive] = useWatch({ control: form.control, name: ['allow_negative_stock', 'is_active'] })

  useEffect(() => {
    if (open) form.reset(toValues(branch))
  }, [open, branch, form])

  const onSubmit = form.handleSubmit(({ is_active, receipt_header, receipt_footer, ...values }) => {
    const input = {
      ...values,
      email: values.email || null,
      phone: values.phone || null,
      address: values.address || null,
      timezone: values.timezone || null,
      ...(branch ? { is_active } : {}),
      // BR1: empty = print the organization's text.
      settings: { receipt_header: receipt_header || null, receipt_footer: receipt_footer || null },
    }
    save.mutate(
      { id: branch?.id, input },
      {
        onSuccess: (saved) => {
          toast.success(branch ? t('branches.form.updated', { name: saved.name }) : t('branches.form.created', { name: saved.name }))
          onOpenChange(false)
        },
        onError: (error) => handleFormError(error, form.setError, FIELDS),
      },
    )
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{branch ? t('branches.edit', { name: branch.name }) : t('branches.new')}</DialogTitle>
          <DialogDescription>{branch ? t('branches.form.editDescription') : t('branches.form.newDescription')}</DialogDescription>
        </DialogHeader>
        <form id="branch-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <p className="-mb-2 text-sm text-muted-foreground sm:col-span-2">{t('common.requiredNote')}</p>
          <FormField label={t('branches.form.code')} error={errors.code?.message} required>
            <Input className="uppercase" {...form.register('code')} />
          </FormField>
          <FormField label={t('branches.form.name')} error={errors.name?.message} required>
            <Input {...form.register('name')} />
          </FormField>
          <FormField label={t('branches.form.email')} error={errors.email?.message}>
            <Input type="email" {...form.register('email')} />
          </FormField>
          <FormField label={t('branches.form.phone')} error={errors.phone?.message}>
            <Input type="tel" {...form.register('phone')} />
          </FormField>
          <FormField label={t('branches.form.address')} error={errors.address?.message} className="sm:col-span-2">
            <Textarea rows={2} {...form.register('address')} />
          </FormField>
          <FormField label={t('branches.form.timezone')} error={errors.timezone?.message} hint={t('branches.form.timezoneHint')} className="sm:col-span-2">
            <Input placeholder="Asia/Dhaka" {...form.register('timezone')} />
          </FormField>
          {/* BR1: the branch's own receipt text. */}
          <FormField label={t('branches.form.receiptHeader')} error={errors.receipt_header?.message} hint={t('branches.form.receiptTextHint')}>
            <Textarea rows={2} {...form.register('receipt_header')} />
          </FormField>
          <FormField label={t('branches.form.receiptFooter')} error={errors.receipt_footer?.message} hint={t('branches.form.receiptTextHint')}>
            <Textarea rows={2} {...form.register('receipt_footer')} />
          </FormField>
          <div className="flex items-center justify-between gap-3 rounded-md border p-3 sm:col-span-2">
            <div>
              <Label htmlFor="allow-negative">{t('branches.form.allowNegative')}</Label>
              <p className="text-xs text-muted-foreground">{t('branches.form.allowNegativeHint')}</p>
            </div>
            <Switch id="allow-negative" checked={watchedAllowNegativeStock} onCheckedChange={(v) => form.setValue('allow_negative_stock', v)} />
          </div>
          {branch && (
            <div className="flex items-center justify-between gap-3 rounded-md border p-3 sm:col-span-2">
              <div>
                <Label htmlFor="branch-active">{t('branches.form.active')}</Label>
                <p className="text-xs text-muted-foreground">{t('branches.form.activeHint')}</p>
              </div>
              <Switch id="branch-active" checked={watchedIsActive} onCheckedChange={(v) => form.setValue('is_active', v)} />
            </div>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="branch-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {branch ? t('branches.form.saveChanges') : t('branches.form.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
