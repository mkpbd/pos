import { useState } from 'react'
import { ChevronDownIcon, Loader2Icon, PackageIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useProductSearchQuery, type ProductListingResponse } from '@/features/online-catalog/api'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'
import { api } from '@/lib/api/client'
import { useDebouncedValue } from '@/lib/use-debounced-value'

/*
 * B22b: the "Preview with" product of a product page layout — the product the canvas draws the
 * layout with (sent as `previewProduct`, its store slug) and that "Preview draft" / "View" open.
 * The default is the server's pick (the document's `preview_product`: the latest matching live
 * product, as for P1b product zones); the owner can search for another one (admin product search,
 * then its online listing for the slug — only products on the online store can be shown).
 */

export type PreviewChoice = { id: string; slug: string; name: string }

export function ProductPreviewPicker({ value, onChange }: { value: PreviewChoice | null; onChange: (choice: PreviewChoice) => void }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState<string | null>(null)
  const term = useDebouncedValue(search.trim(), 250)
  const results = useProductSearchQuery(term, open)
  const hits = results.data?.items ?? []
  const close = (next: boolean) => {
    setOpen(next)
    if (!next) setSearch('')
  }
  const pick = async (product: { id: string; name: string }) => {
    close(false)
    setLoading(product.id)
    try {
      const { listing } = (await api.get<ProductListingResponse>(`/online-catalog/products/${encodeURIComponent(product.id)}`)).data
      if (!listing.exists || !listing.is_published) toast.error(translate('builderEditor.product.notListed', { name: product.name }))
      else onChange({ id: product.id, slug: listing.slug, name: product.name })
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.product.loadFailed'))
    } finally {
      setLoading(null)
    }
  }

  return (
    <Popover open={open} onOpenChange={close}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="max-w-64" aria-label={value ? t('builderEditor.product.pickerLabel', { name: value.name }) : t('builderEditor.product.pickerLabelNone')} data-testid="preview-product-picker">
          {loading ? <Loader2Icon className="animate-spin" aria-hidden /> : <PackageIcon aria-hidden />}
          <span className="truncate">{value ? t('builderEditor.product.with', { name: value.name }) : t('builderEditor.product.withA')}</span>
          <ChevronDownIcon aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(24rem,calc(100vw-2rem))] p-0" align="end">
        <Command shouldFilter={false} label={t('builderEditor.product.choose')}>
          <CommandInput value={search} onValueChange={setSearch} placeholder={t('builderEditor.product.search')} />
          <CommandList label={t('builderEditor.product.list')}>
            <CommandEmpty>{results.isFetching ? t('builderEditor.product.searching') : results.isError ? t('builderEditor.product.noAccess') : t('builderEditor.product.none')}</CommandEmpty>
            {hits.length > 0 && (
              <CommandGroup>
                {hits.map((product) => (
                  <CommandItem key={product.id} value={product.id} onSelect={() => void pick(product)}>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{product.name}</span>
                      {(product.variants[0]?.sku || !product.is_active) && (
                        <span className="truncate text-xs text-muted-foreground">{[product.variants[0]?.sku, product.is_active ? null : t('builderEditor.product.inactive')].filter(Boolean).join(' · ')}</span>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
