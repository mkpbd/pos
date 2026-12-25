import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronsUpDownIcon, Loader2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useSupplierQuery, type Supplier } from '@/features/suppliers/api'
import { api } from '@/lib/api/client'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

const label = (s: Pick<Supplier, 'name' | 'code'>) => `${s.name} (${s.code})`

/**
 * Chooses an active supplier. UX-SU-01: the server is searched as the user types (code, name,
 * phone, e-mail), so every supplier can be chosen, not only the first page of the list.
 */
export function SupplierSelect({ value, onChange, invalid, disabled, ...props }: { value: string | null; onChange: (id: string) => void; invalid?: boolean; disabled?: boolean; 'aria-label'?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search, 250)

  const results = useQuery({
    queryKey: ['suppliers', 'picker', term],
    queryFn: ({ signal }) => api.get<Supplier[]>('/suppliers', { signal, query: { search: term || undefined, is_active: 1 } }).then((r) => r.data),
    staleTime: 30_000,
  })
  const options = (results.data ?? []).filter((s) => s.is_active && !s.archived_at)
  // The chosen supplier keeps its name even when the results don't list it.
  const listed = value ? results.data?.find((s) => s.id === value) : undefined
  const chosen = useSupplierQuery(value && results.data && !listed ? value : undefined)
  const current = listed ?? (value && chosen.data?.id === value ? chosen.data : undefined)

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setSearch('')
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={props['aria-label'] ?? t('purchasing.supplierSelect.label')}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          className={cn('w-full justify-between font-normal', !current && 'text-muted-foreground')}
        >
          <span className="truncate">
            {current ? label(current) : results.isPending ? t('purchasing.supplierSelect.loading') : t('purchasing.supplierSelect.placeholder')}
          </span>
          <ChevronsUpDownIcon className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder={t('purchasing.supplierSelect.search')} value={search} onValueChange={setSearch} />
          <CommandList>
            {results.isFetching && !results.data ? (
              <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground"><Loader2Icon className="size-4 animate-spin" /> {t('purchasing.supplierSelect.loading')}</div>
            ) : (
              <CommandEmpty>{t('purchasing.supplierSelect.empty')}</CommandEmpty>
            )}
            <CommandGroup>
              {options.map((s) => (
                <CommandItem
                  key={s.id}
                  value={s.id}
                  onSelect={() => {
                    onChange(s.id)
                    setOpen(false)
                    setSearch('')
                  }}
                >
                  {s.name} <span className="text-muted-foreground">({s.code})</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
