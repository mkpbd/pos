import type { ReactNode } from 'react'
import { SearchIcon, XIcon } from 'lucide-react'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SupplierSelect } from '@/features/purchasing/components/supplier-select'
import { useT } from '@/i18n/use-i18n'

/** The search box and the filters (`PageItem`s) of a purchasing list, on one wrapping row. It is the page's `filters` part. */
export function ListFilterBar({ search, onSearch, searchLabel, placeholder, children }: { search: string; onSearch: (value: string) => void; searchLabel: string; placeholder: string; children?: ReactNode }) {
  return (
    <PagePart id="filters">
      <PageItems className="flex flex-wrap items-center gap-3">
        <PageItem id="search">
          {(words) => (
            <div className="relative w-full max-w-sm">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input aria-label={words(searchLabel)} placeholder={words(placeholder)} className="pl-8" value={search} onChange={(e) => onSearch(e.target.value)} />
            </div>
          )}
        </PageItem>
        {children}
      </PageItems>
    </PagePart>
  )
}

/** Filter by one supplier (the searchable picker), with a button back to all suppliers. */
export function SupplierFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const t = useT()
  return (
    <div className="flex w-full items-center gap-1 sm:w-64">
      <SupplierSelect value={value || null} onChange={onChange} />
      {value && (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('purchasing.filter.allSuppliers')} title={t('purchasing.filter.allSuppliers')} onClick={() => onChange('')}>
          <XIcon />
        </Button>
      )}
    </div>
  )
}
