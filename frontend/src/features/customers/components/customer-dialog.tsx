import { useEffect } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSaveCustomerMutation, type Customer, type CustomerGroup } from '@/features/customers/api'
import { handleFormError } from '@/lib/forms'
import { useI18n } from '@/i18n/use-i18n'
import { MONEY_PATTERN } from '@/lib/money'

const NONE = '__none__'

const schema = z.object({
  name: z.string().trim().min(1, 'customers.validation.required').max(255),
  phone: z.union([z.string().trim().regex(/^\+?[0-9 ()-]{5,32}$/, 'customers.validation.phone'), z.literal('')]),
  email: z.union([z.email('customers.validation.email'), z.literal('')]),
  address: z.string().trim().max(1000),
  tax_number: z.string().trim().max(64),
  date_of_birth: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'customers.validation.date'), z.literal('')]),
  notes: z.string().max(5000),
  customer_group_id: z.string().nullable(),
  // CT1: blank = the limit of their group.
  credit_limit: z.union([z.string().trim().regex(MONEY_PATTERN, 'customers.validation.amount'), z.literal('')]),
  opening_balance: z.string().trim().regex(/^-?\d{1,16}(\.\d{1,2})?$/, 'customers.validation.amount'),
  is_active: z.boolean(),
})
type Values = z.infer<typeof schema>
const FIELDS = ['name', 'phone', 'email', 'address', 'tax_number', 'date_of_birth', 'notes', 'customer_group_id', 'credit_limit', 'opening_balance', 'is_active'] as const

const toValues = (c: Customer | null): Values => ({
  name: c?.name ?? '', phone: c?.phone ?? '', email: c?.email ?? '', address: c?.address ?? '', tax_number: c?.tax_number ?? '', date_of_birth: c?.date_of_birth ?? '',
  notes: c?.notes ?? '', customer_group_id: c?.group?.id ?? null, credit_limit: c?.credit_limit_from === 'group' ? '' : c?.credit_limit ?? '',
  opening_balance: c?.opening_balance ?? '0', is_active: c?.is_active ?? true,
})

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  customer: Customer | null
  groups: CustomerGroup[]
  /** customers.manage: may set group, credit limit, opening balance and status. */
  canSetTerms: boolean
  currency?: string
}

export function CustomerDialog({ open, onOpenChange, customer, groups, canSetTerms, currency }: Props) {
  const { t, money } = useI18n()
  const save = useSaveCustomerMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(customer) })
  const { errors } = form.formState
  const groupId = useWatch({ control: form.control, name: 'customer_group_id' })
  const groupLimit = groups.find((g) => g.id === groupId)?.credit_limit

  useEffect(() => {
    if (open) form.reset(toValues(customer))
  }, [open, customer, form])

  const onSubmit = form.handleSubmit((v) => {
    const blank = (x: string) => x.trim() || null
    const input = {
      name: v.name, phone: blank(v.phone), email: blank(v.email), address: blank(v.address), tax_number: blank(v.tax_number), date_of_birth: blank(v.date_of_birth), notes: blank(v.notes),
      ...(canSetTerms ? { customer_group_id: v.customer_group_id, credit_limit: blank(v.credit_limit), opening_balance: v.opening_balance, is_active: v.is_active } : {}),
    }
    save.mutate(
      { id: customer?.id, input },
      {
        onSuccess: (c) => {
          toast.success(t('customers.form.saved', { name: c.name, code: c.code }))
          onOpenChange(false)
        },
        onError: (e) => handleFormError(e, form.setError, FIELDS),
      },
    )
  })

  return (
    <Dialog window="window.customers.customer" open={open} onOpenChange={onOpenChange}>
      {/* UX-CL-02: a stray click outside must not throw away a half-typed customer; Cancel, × and Esc still close. */}
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{customer ? t('customers.form.edit', { name: customer.name }) : t('customers.form.new')}</DialogTitle>
          <DialogDescription>{t('customers.form.description')}</DialogDescription>
        </DialogHeader>
        <PagePart id="form">
        <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>
        <PageFields as="form" id="customer-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormField name="name" label={t('customers.form.name')} error={errors.name?.message} required><Input autoFocus {...form.register('name')} /></FormField>
          <FormField name="phone" label={t('customers.form.phone')} error={errors.phone?.message}><Input type="tel" {...form.register('phone')} /></FormField>
          <FormField name="email" label={t('customers.form.email')} error={errors.email?.message}><Input type="email" {...form.register('email')} /></FormField>
          <FormField name="tax_number" label={t('customers.form.bin')} error={errors.tax_number?.message}><Input {...form.register('tax_number')} /></FormField>
          <FormField name="date_of_birth" label={t('customers.form.dateOfBirth')} error={errors.date_of_birth?.message}><Input type="date" {...form.register('date_of_birth')} /></FormField>
          <FormField name="address" label={t('customers.form.address')} error={errors.address?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('address')} /></FormField>

          {canSetTerms && (
            <>
              <FormField name="customer_group_id" label={t('customers.form.group')} error={errors.customer_group_id?.message}>
                <Controller control={form.control} name="customer_group_id" render={({ field }) => (
                  <Select value={field.value ?? NONE} onValueChange={(val) => field.onChange(val === NONE ? null : val)}>
                    <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t('customers.form.noGroup')}</SelectItem>
                      {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name} ({money(g.discount_percent)} %)</SelectItem>)}
                    </SelectContent>
                  </Select>
                )} />
              </FormField>
              <FormField name="credit_limit" label={currency ? t('customers.form.creditLimitIn', { currency }) : t('customers.form.creditLimit')} error={errors.credit_limit?.message} hint={t('customers.form.creditHint')}>
                <Input inputMode="decimal" placeholder={groupLimit ? money(groupLimit) : undefined} {...form.register('credit_limit')} />
              </FormField>
              {/* UX-CL-03: on an existing customer this changes what they owe now. */}
              <FormField name="opening_balance" label={t('customers.form.openingBalance')} error={errors.opening_balance?.message} hint={customer ? t('customers.form.openingHint', { name: customer.name }) : undefined}>
                <Input inputMode="decimal" {...form.register('opening_balance')} />
              </FormField>
              <PageItem id="is_active">
                {(words) => (
                  <Controller control={form.control} name="is_active" render={({ field }) => (
                    <div className="flex items-center gap-2 self-end pb-2">
                      <Switch id="customer-active" checked={field.value} onCheckedChange={field.onChange} />
                      <Label htmlFor="customer-active">{words(t('customers.form.active'))}</Label>
                    </div>
                  )} />
                )}
              </PageItem>
            </>
          )}
          <FormField name="notes" label={t('customers.form.notes')} error={errors.notes?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('notes')} /></FormField>
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={() => onOpenChange(false)}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">
            <Button type="submit" form="customer-form" disabled={save.isPending}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {customer ? t('customers.form.saveChanges') : t('customers.form.create')}
            </Button>
          </PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
