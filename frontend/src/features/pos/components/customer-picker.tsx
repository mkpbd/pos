import { forwardRef, useState } from 'react'
import { UserIcon, UserPlusIcon, UserXIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useCustomersQuery } from '@/features/customers/api'
import type { CustomerRef } from '@/features/pos/cart-store'
import { NewCustomerDialog } from '@/features/pos/components/new-customer-dialog'
import { isZeroDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useI18n } from '@/i18n/use-i18n'

/** POS1b: search rows carry the customer's store credit (`store_credit_balance`); null when none. */
function storeCreditOf(customer: object): string | null {
  const balance = (customer as { store_credit_balance?: string | null }).store_credit_balance
  return balance && !isZeroDecimal(balance) ? balance : null
}

type Props = { value: CustomerRef | null; onChange: (customer: CustomerRef | null) => void; open: boolean; onOpenChange: (open: boolean) => void }

/**
 * Walk-in by default; search active customers by name, phone or code (F4), or add a new one (customers.create).
 * AC0: searching needs customers.view — without it the sale keeps its customer (walk-in) and nothing is looked up.
 */
export const CustomerPicker = forwardRef<HTMLButtonElement, Props>(function CustomerPicker(props, ref) {
  const can = useCan()
  if (!can('customers.view')) return <FixedCustomer ref={ref} value={props.value} />
  return <CustomerSearch ref={ref} {...props} />
})

const FixedCustomer = forwardRef<HTMLButtonElement, { value: CustomerRef | null }>(function FixedCustomer({ value }, ref) {
  const { t } = useI18n()
  return (
    <Button ref={ref} type="button" variant="outline" className="min-w-0 justify-start" aria-label={t('pos.customer.label')} title={t('customers.picker.noAccess')} disabled>
      <UserIcon data-icon="inline-start" />
      <span className="truncate">{value ? value.name : t('pos.customer.walkIn')}</span>
    </Button>
  )
})

const CustomerSearch = forwardRef<HTMLButtonElement, Props>(function CustomerSearch({ value, onChange, open, onOpenChange }, ref) {
  const { t, money } = useI18n()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search, 250)
  const customers = useCustomersQuery({ page: 1, search: term || undefined })
  const active = (customers.data?.items ?? []).filter((c) => c.is_active)
  const can = useCan()
  const me = useAuth()
  const [creating, setCreating] = useState<string | null>(null)

  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <Button ref={ref} type="button" variant="outline" className="min-w-0 justify-start" aria-label={t('pos.customer.label')}>
            <UserIcon data-icon="inline-start" />
            <span className="truncate">{value ? value.name : t('pos.customer.walkIn')}</span>
            <kbd className="ml-auto hidden text-xs text-muted-foreground sm:inline">F4</kbd>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder={t('pos.customer.searchPlaceholder')} value={search} onValueChange={setSearch} />
            <CommandList>
              <CommandEmpty>{customers.isFetching ? t('pos.customer.searching') : t('pos.customer.none')}</CommandEmpty>
              <CommandGroup>
                {value && (
                  <CommandItem value="__walk_in" onSelect={() => { onChange(null); onOpenChange(false) }}>
                    <UserXIcon /> {t('pos.customer.walkIn')}
                  </CommandItem>
                )}
                {active.map((c) => (
                  <CommandItem
                    key={c.id}
                    value={c.id}
                    onSelect={() => {
                      onChange({ id: c.id, code: c.code, name: c.name, phone: c.phone })
                      onOpenChange(false)
                      setSearch('')
                    }}
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate">{c.name}</span>
                      <span className="text-xs text-muted-foreground">{[c.code, c.phone, c.group && `${c.group.name} −${c.group.discount_percent}%`].filter(Boolean).join(' · ')}</span>
                      {storeCreditOf(c) && <span className="text-xs text-emerald-700 dark:text-emerald-400">{t('pos.customer.storeCreditRow', { amount: money(storeCreditOf(c)) })}</span>}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
          {can('customers.create') && (
            <div className="border-t p-1">
              <Button
                type="button"
                variant="ghost"
                className="w-full justify-start"
                onClick={() => {
                  setCreating(search)
                  onOpenChange(false)
                }}
              >
                <UserPlusIcon data-icon="inline-start" /> {t('pos.customer.new')}
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
      {creating !== null && (
        <NewCustomerDialog
          search={creating}
          canSetTerms={can('customers.manage')}
          currency={me.organization?.base_currency}
          onClose={() => setCreating(null)}
          onSelect={(customer) => {
            onChange(customer)
            setCreating(null)
            setSearch('')
          }}
        />
      )}
    </>
  )
})
