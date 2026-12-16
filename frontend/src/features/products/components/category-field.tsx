import { useState } from 'react'
import { ChevronsUpDownIcon, StarIcon, XIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

/** The server's limit on categories besides the main one. */
export const MAX_EXTRA_CATEGORIES = 20

type Props = {
  /** Chosen category ids, the main one first. */
  value: string[]
  onChange: (ids: string[]) => void
  /** Categories in tree order; `path` names the parents too. */
  options: { id: string; path: string }[]
  /** Set by FormField. */
  id?: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}

/**
 * MC1: a product's categories. The first one picked is the main category (reports, breadcrumb,
 * size guide); the product is shown in all of them.
 */
export function CategoryField({ value, onChange, options, ...field }: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const pathOf = (id: string | undefined) => options.find((o) => o.id === id)?.path ?? '…'
  const full = value.length > MAX_EXTRA_CATEGORIES
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id])

  return (
    <div className="flex flex-col gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className={cn('w-full justify-between font-normal', value.length === 0 && 'text-muted-foreground')}
            {...field}
          >
            <span className="truncate">
              {value.length === 0 ? t('products.form.uncategorised') : value.length === 1 ? pathOf(value[0]) : t('products.form.categoriesChosen', { count: value.length })}
            </span>
            <ChevronsUpDownIcon className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder={t('products.form.categorySearch')} />
            <CommandList aria-multiselectable>
              <CommandEmpty>{t('products.form.categoryEmpty')}</CommandEmpty>
              <CommandGroup>
                {options.map((o) => {
                  const chosen = value.includes(o.id)
                  return (
                    // `value` is the id: two categories may share a path. The path is what is searched.
                    <CommandItem key={o.id} value={o.id} keywords={[o.path]} data-checked={chosen} disabled={full && !chosen} onSelect={() => toggle(o.id)}>
                      <span className="truncate">{o.path}</span>
                      {chosen && <span className="sr-only">{t('products.form.categoryPicked')}</span>}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('products.form.categoriesList')}>
          {value.map((id, i) => {
            const name = pathOf(id)
            return (
              <li key={id} className="flex max-w-full items-center gap-1 rounded-md border bg-muted/40 py-0.5 pr-0.5 pl-2 text-sm">
                <span className="truncate">{name}</span>
                {i === 0 ? (
                  <Badge variant="secondary">{t('products.form.categoryMain')}</Badge>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    title={t('products.form.categoryMakeMain', { name })}
                    aria-label={t('products.form.categoryMakeMain', { name })}
                    onClick={() => onChange([id, ...value.filter((v) => v !== id)])}
                  >
                    <StarIcon />
                  </Button>
                )}
                <Button type="button" variant="ghost" size="icon-xs" aria-label={t('products.form.categoryRemove', { name })} onClick={() => toggle(id)}>
                  <XIcon />
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
