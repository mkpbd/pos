import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { inputClass } from '../account/form-controls'
import { useLocale } from '../i18n/locale'

type Option = { id: string; label: string }

/**
 * CB3: a drop-down whose choices can be searched by typing (ARIA combobox with a list). Leaving
 * the box without choosing puts the chosen option's name back.
 */
export function SearchSelect({ id, options, value, onChange, onBlur, placeholder, invalid, required, describedBy }: { id: string; options: readonly Option[]; value: string; onChange: (id: string) => void; onBlur: () => void; placeholder: string; invalid: true | undefined; required: true | undefined; describedBy: string | undefined }) {
  const { t } = useLocale()
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const chosen = options.find((option) => option.id === value)?.label ?? ''
  const found = useMemo(() => {
    const words = (query ?? '').trim().toLowerCase()
    return words === '' ? options : options.filter((option) => option.label.toLowerCase().includes(words))
  }, [options, query])

  const show = () => {
    setActive(Math.max(0, options.findIndex((option) => option.id === value)))
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    setQuery(null)
  }
  const choose = (option: Option | undefined) => {
    if (option) onChange(option.id)
    close()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) return show()
      if (found.length > 0) setActive((at) => (Math.min(at, found.length - 1) + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length)
    } else if (event.key === 'Enter' && open) {
      // Chooses, instead of placing the order.
      event.preventDefault()
      choose(found[active])
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      close()
    }
  }

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && found[active] ? `${listId}-${found[active].id}` : undefined}
        aria-invalid={invalid}
        aria-required={required}
        aria-describedby={describedBy}
        className={cn(inputClass, 'pr-10')}
        placeholder={placeholder}
        value={query ?? chosen}
        onClick={show}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
          setOpen(true)
          if (event.target.value === '') onChange('')
        }}
        onBlur={() => {
          close()
          onBlur()
        }}
      />
      <ChevronDownIcon aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2" />
      <ul id={listId} role="listbox" hidden={!open} className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-lg border border-sf-border bg-sf-surface py-1 shadow-lg">
        {found.map((option, i) => (
          <li
            key={option.id}
            id={`${listId}-${option.id}`}
            role="option"
            aria-selected={option.id === value}
            className={cn('cursor-pointer px-4 py-2.5 text-sf-heading', i === active && 'bg-sf-accent/10', option.id === value && 'font-semibold')}
            // Before the box loses the focus (which closes the list).
            onMouseDown={(event) => {
              event.preventDefault()
              choose(option)
            }}
          >
            {option.label}
          </li>
        ))}
        {found.length === 0 && (
          <li role="presentation" className="px-4 py-2.5 text-sm">
            {t('checkout.own.noMatch')}
          </li>
        )}
      </ul>
    </div>
  )
}
