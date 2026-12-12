import { useState } from 'react'
import { BadgePercentIcon, CheckIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useSalespeopleQuery } from '@/features/pos/api'
import type { SalespersonRef } from '@/features/pos/cart-store'
import { useT } from '@/i18n/use-i18n'

type Props = {
  storeId: string | null
  value: SalespersonRef | null
  onChange: (person: SalespersonRef | null) => void
}

/** HR3c: names the salesperson of the sale (for commission) — one of the users who may sell in the store's branch; nobody = the cashier. */
export function SalespersonPicker({ storeId, value, onChange }: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  // Loaded when opened, or to name a held cart's salesperson (the held cart keeps only the id).
  const people = useSalespeopleQuery(storeId, open || (value !== null && value.name === null))
  const name = value === null ? null : (value.name ?? people.data?.find((p) => p.id === value.id)?.name ?? t('pos.soldBy.someone'))

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant={value ? 'secondary' : 'outline'} className="min-w-0 justify-start" aria-label={t('pos.soldBy.label')} title={t('pos.soldBy.hint')}>
          <BadgePercentIcon data-icon="inline-start" />
          <span className="truncate">{name ?? t('pos.soldBy.label')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={t('pos.soldBy.search')} />
          <CommandList>
            <CommandEmpty>{people.isPending ? t('common.loading') : t('pos.soldBy.empty')}</CommandEmpty>
            <CommandGroup>
              <CommandItem value="__none" onSelect={() => { onChange(null); setOpen(false) }}>
                {value === null && <CheckIcon data-icon="inline-start" />}
                {t('pos.soldBy.none')}
              </CommandItem>
              {(people.data ?? []).map((p) => (
                <CommandItem key={p.id} value={`${p.name} ${p.id}`} onSelect={() => { onChange({ id: p.id, name: p.name }); setOpen(false) }}>
                  {value?.id === p.id && <CheckIcon data-icon="inline-start" />}
                  {p.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
