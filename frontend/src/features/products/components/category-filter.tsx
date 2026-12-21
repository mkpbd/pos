import { useState } from 'react'
import { CheckIcon, ChevronsUpDownIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

/**
 * Audit PC-08: the products list's category filter, searchable like the editor's category field.
 * `value` is a category id, or `all`.
 */
export function CategoryFilter({ value, onChange, options, all, className }: {
  value: string
  onChange: (value: string) => void
  /** Categories in tree order; `path` names the parents too. */
  options: { id: string; path: string }[]
  /** The value meaning "every category". */
  all: string
  className?: string
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const pick = (next: string) => {
    onChange(next)
    setOpen(false)
  }
  const current = options.find((o) => o.id === value)?.path ?? t('products.filter.allCategories')

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} aria-label={t('products.filter.category')} className={cn('justify-between font-normal', className)}>
          <span className="truncate">{current}</span>
          <ChevronsUpDownIcon className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command>
          <CommandInput placeholder={t('products.form.categorySearch')} />
          <CommandList>
            <CommandEmpty>{t('products.form.categoryEmpty')}</CommandEmpty>
            <CommandGroup>
              <CommandItem value={all} keywords={[t('products.filter.allCategories')]} onSelect={() => pick(all)}>
                <CheckIcon className={cn(value !== all && 'invisible')} aria-hidden />
                {t('products.filter.allCategories')}
              </CommandItem>
              {options.map((o) => (
                // `value` is the id: two categories may share a path. The path is what is searched.
                <CommandItem key={o.id} value={o.id} keywords={[o.path]} onSelect={() => pick(o.id)}>
                  <CheckIcon className={cn(value !== o.id && 'invisible')} aria-hidden />
                  <span className="truncate">{o.path}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
