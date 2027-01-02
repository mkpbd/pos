import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon, UserCheckIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useSaveCustomerMutation, type Customer } from '@/features/customers/api'
import type { CustomerRef } from '@/features/pos/cart-store'
import { normalizePhone, prefillFromSearch } from '@/features/pos/customer-phone'
import { api, ApiError } from '@/lib/api/client'
import { handleFormError } from '@/lib/forms'
import { MONEY_PATTERN } from '@/lib/money'
import { useT } from '@/i18n/use-i18n'

const schema = z.object({
  name: z.string().trim().min(1, 'pos.newCustomer.nameRequired').max(255),
  phone: z.union([z.string().trim().regex(/^\+?[0-9 ()-]{5,32}$/, 'pos.newCustomer.phoneInvalid'), z.literal('')]),
  email: z.union([z.email('auth.validation.email'), z.literal('')]),
  address: z.string().trim().max(1000),
  credit_limit: z.union([z.string().trim().regex(MONEY_PATTERN, 'pos.newCustomer.amountInvalid'), z.literal('')]),
})
type Values = z.infer<typeof schema>
const FIELDS = ['name', 'phone', 'email', 'address', 'credit_limit'] as const

async function findByPhone(phone: string): Promise<Customer | null> {
  const wanted = normalizePhone(phone)
  const result = await api.get<Customer[]>('/customers', { query: { search: wanted, page: 1 } })
  return result.data.find((c) => c.phone !== null && normalizePhone(c.phone) === wanted) ?? null
}

const toRef = (c: Customer): CustomerRef => ({ id: c.id, code: c.code, name: c.name, phone: c.phone })

type Props = {
  /** Initial text from the customer search. */
  search: string
  /** customers.manage: may also set a credit limit. */
  canSetTerms: boolean
  currency?: string
  onSelect: (customer: CustomerRef) => void
  onClose: () => void
}

/**
 * "New customer" at the till (Q1 §2): creates the customer through POST /customers and selects it
 * in the cart. A phone that already belongs to a customer offers that customer instead.
 */
export function NewCustomerDialog({ search, canSetTerms, currency, onSelect, onClose }: Props) {
  const t = useT()
  const save = useSaveCustomerMutation()
  const [existing, setExisting] = useState<Customer | null>(null)
  const [lookingUp, setLookingUp] = useState(false)
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { ...prefillFromSearch(search), email: '', address: '', credit_limit: '' },
  })
  const { errors } = form.formState

  const onSubmit = form.handleSubmit((v) => {
    setExisting(null)
    const blank = (x: string) => x.trim() || null
    const input = {
      name: v.name.trim(),
      phone: blank(v.phone),
      email: blank(v.email),
      address: blank(v.address),
      tax_number: null,
      notes: null,
      ...(canSetTerms ? { credit_limit: blank(v.credit_limit) } : {}),
    }
    save.mutate(
      { input },
      {
        onSuccess: (created) => {
          toast.success(t('pos.newCustomer.added', { name: created.name, code: created.code }))
          onSelect(toRef(created))
        },
        onError: (error) => {
          handleFormError(error, form.setError, FIELDS)
          if (error instanceof ApiError && error.fieldErrors.phone && input.phone) {
            setLookingUp(true)
            findByPhone(input.phone)
              .then(setExisting)
              .catch(() => setExisting(null))
              .finally(() => setLookingUp(false))
          }
        },
      },
    )
  })

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('pos.customer.new')}</DialogTitle>
          <DialogDescription>{t('pos.newCustomer.description')}</DialogDescription>
        </DialogHeader>
        <form id="pos-new-customer" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('pos.newCustomer.name')} error={errors.name?.message} className="sm:col-span-2"><Input autoFocus autoComplete="off" {...form.register('name')} /></FormField>
          <FormField label={t('pos.newCustomer.phone')} error={errors.phone?.message} hint={t('pos.newCustomer.phoneHint')}>
            <Input type="tel" inputMode="tel" autoComplete="off" {...form.register('phone')} />
          </FormField>
          <FormField label={t('pos.newCustomer.email')} error={errors.email?.message}><Input type="email" autoComplete="off" {...form.register('email')} /></FormField>
          <FormField label={t('pos.newCustomer.address')} error={errors.address?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('address')} /></FormField>
          {canSetTerms && (
            <FormField label={currency ? t('pos.newCustomer.creditLimitIn', { currency }) : t('pos.newCustomer.creditLimit')} error={errors.credit_limit?.message} hint={t('pos.newCustomer.creditHint')}>
              <Input inputMode="decimal" {...form.register('credit_limit')} />
            </FormField>
          )}
        </form>
        {(lookingUp || existing) && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
            {lookingUp ? (
              <span>{t('pos.newCustomer.lookingUp')}</span>
            ) : existing ? (
              <>
                <span className="min-w-0">
                  {t('pos.newCustomer.phoneBelongs')} <b>{existing.name}</b> ({existing.code}{existing.phone ? ` · ${existing.phone}` : ''}).
                  {!existing.is_active && ` ${t('pos.newCustomer.inactive')}`}
                </span>
                {existing.is_active && (
                  <Button type="button" size="sm" onClick={() => onSelect(toRef(existing))}>
                    <UserCheckIcon data-icon="inline-start" /> {t('pos.newCustomer.use')}
                  </Button>
                )}
              </>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={save.isPending} onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="pos-new-customer" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('pos.newCustomer.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
