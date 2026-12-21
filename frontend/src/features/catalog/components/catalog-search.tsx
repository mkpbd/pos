import { SearchIcon } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n/use-i18n'

/** Audit PC-05: filters a catalog tab's (fully loaded) list as the user types. */
export function CatalogSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT()

  return (
    <div className="relative w-full sm:w-64">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input type="search" aria-label={t('catalog.search')} placeholder={t('catalog.searchPlaceholder')} className="pl-8" value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}
