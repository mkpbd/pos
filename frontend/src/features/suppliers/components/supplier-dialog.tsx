import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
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
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSaveSupplierMutation, type Supplier } from '@/features/suppliers/api'
import { useI18n } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'

const schema = z.object({
  code: z.string().trim().max(30).regex(/^[A-Za-z0-9\-_.]*$/, 'suppliers.validation.code'),
  name: z.string().trim().min(1, 'suppliers.validation.required').max(255),
  contact_person: z.string().trim().max(255),
  email: z.union([z.email('suppliers.validation.email'), z.literal('')]),
  phone: z.string().trim().max(32),
  address: z.string().trim().max(1000),
  tax_number: z.string().trim().max(64),
  // SU-07: same limit as the server (0–365 days).
  payment_terms_days: z.string().regex(/^\d{1,3}$/, 'suppliers.validation.terms').refine((x) => Number(x) <= 365, 'suppliers.validation.terms'),
  opening_balance: z.string().trim().regex(/^-?\d{1,16}(\.\d{1,2})?$/, 'suppliers.validation.amount'),
  notes: z.string().max(5000),
  is_active: z.boolean(),
})
type Values = z.infer<typeof schema>
const FIELDS = ['code', 'name', 'contact_person', 'email', 'phone', 'address', 'tax_number', 'payment_terms_days', 'opening_balance', 'notes'] as const

const toValues = (s: Supplier | null): Values => ({
  code: s?.code ?? '', name: s?.name ?? '', contact_person: s?.contact_person ?? '', email: s?.email ?? '', phone: s?.phone ?? '',
  address: s?.address ?? '', tax_number: s?.tax_number ?? '', payment_terms_days: String(s?.payment_terms_days ?? 0),
  opening_balance: s?.opening_balance ?? '0', notes: s?.notes ?? '', is_active: s?.is_active ?? true,
})

/** Create or edit a supplier (the list page and the supplier page). */
export function SupplierDialog({ supplier, open, onOpenChange }: { supplier: Supplier | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useI18n()
  const save = useSaveSupplierMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(supplier) })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset(toValues(supplier))
  }, [open, supplier, form])

  const onSubmit = form.handleSubmit((v) => {
    const blank = (x: string) => x.trim() || null
    save.mutate(
      {
        id: supplier?.id,
        input: {
          code: supplier ? v.code.trim() || supplier.code : blank(v.code), name: v.name, contact_person: blank(v.contact_person), email: blank(v.email),
          phone: blank(v.phone), address: blank(v.address), tax_number: blank(v.tax_number), notes: blank(v.notes),
          payment_terms_days: Number(v.payment_terms_days), opening_balance: v.opening_balance, is_active: v.is_active,
        },
      },
      {
        onSuccess: (s) => {
          toast.success(t('suppliers.saved', { name: s.name, code: s.code }))
          onOpenChange(false)
        },
        onError: (e) => handleFormError(e, form.setError, FIELDS),
      },
    )
  })

  return (
    <Dialog window="window.suppliers.supplier" open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{supplier ? t('suppliers.form.edit', { name: supplier.name }) : t('suppliers.form.new')}</DialogTitle>
          <DialogDescription>{t('suppliers.form.description')}</DialogDescription>
        </DialogHeader>
        <PagePart id="form">
        <PageFields as="form" id="supplier-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          {/* UX-SU-07 */}
          <p className="text-sm text-muted-foreground sm:col-span-2">{t('common.requiredNote')}</p>
          <FormField name="name" required label={t('suppliers.form.name')} error={errors.name?.message}><Input {...form.register('name')} /></FormField>
          <FormField name="code" label={t('suppliers.form.code')} error={errors.code?.message}><Input className="uppercase" placeholder={t('suppliers.form.codePlaceholder')} {...form.register('code')} /></FormField>
          <FormField name="contact_person" label={t('suppliers.form.contact')} error={errors.contact_person?.message}><Input {...form.register('contact_person')} /></FormField>
          <FormField name="phone" label={t('suppliers.form.phone')} error={errors.phone?.message}><Input type="tel" {...form.register('phone')} /></FormField>
          <FormField name="email" label={t('suppliers.form.email')} error={errors.email?.message}><Input type="email" {...form.register('email')} /></FormField>
          <FormField name="tax_number" label={t('suppliers.form.bin')} error={errors.tax_number?.message}><Input {...form.register('tax_number')} /></FormField>
          <FormField name="payment_terms_days" label={t('suppliers.form.terms')} error={errors.payment_terms_days?.message}><Input inputMode="numeric" {...form.register('payment_terms_days')} /></FormField>
          <FormField name="opening_balance" label={t('suppliers.form.opening')} error={errors.opening_balance?.message} hint={t('suppliers.form.openingHint')}>
            <Input inputMode="decimal" {...form.register('opening_balance')} />
          </FormField>
          <FormField name="address" label={t('suppliers.form.address')} error={errors.address?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('address')} /></FormField>
          <FormField name="notes" label={t('suppliers.form.notes')} error={errors.notes?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('notes')} /></FormField>
          <PageItem id="is_active">
            {(words) => (
              <div className="flex items-center gap-2 sm:col-span-2">
                <Controller control={form.control} name="is_active" render={({ field }) => <Switch id="supplier-active" checked={field.value} onCheckedChange={field.onChange} />} />
                <Label htmlFor="supplier-active">{words(t('suppliers.form.active'))}</Label>
              </div>
            )}
          </PageItem>
        </PageFields>
        </PagePart>
        <DialogFooter>
          <PageItem id="cancel">{(words) => <Button variant="outline" onClick={() => onOpenChange(false)}>{words(t('common.cancel'))}</Button>}</PageItem>
          <PageItem id="submit">
            <Button type="submit" form="supplier-form" disabled={save.isPending}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {supplier ? t('suppliers.form.saveChanges') : t('suppliers.form.create')}
            </Button>
          </PageItem>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
