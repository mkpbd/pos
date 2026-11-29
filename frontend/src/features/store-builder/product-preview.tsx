import { useState } from 'react'
import { ChevronDownIcon, Loader2Icon, PackageIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useProductSearchQuery, type ProductListingResponse } from '@/features/online-catalog/api'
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
      if (!listing.exists || !listing.is_published) toast.error(`“${product.name}” isn’t on your online store, so it can’t be shown. Choose another product.`)
      else onChange({ id: product.id, slug: listing.slug, name: product.name })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The product couldn’t be loaded.')
    } finally {
      setLoading(null)
    }
  }

  return (
    <Popover open={open} onOpenChange={close}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="max-w-64" aria-label={`Preview with: ${value?.name ?? 'no product'}. Choose another product`} data-testid="preview-product-picker">
          {loading ? <Loader2Icon className="animate-spin" aria-hidden /> : <PackageIcon aria-hidden />}
          <span className="truncate">{value ? `Preview with: ${value.name}` : 'Preview with a product'}</span>
          <ChevronDownIcon aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(24rem,calc(100vw-2rem))] p-0" align="end">
        <Command shouldFilter={false} label="Choose the preview product">
          <CommandInput value={search} onValueChange={setSearch} placeholder="Search by name, SKU or barcode" />
          <CommandList label="Products">
            <CommandEmpty>{results.isFetching ? 'Searching…' : results.isError ? 'Products couldn’t be loaded. You may not have access to products.' : 'No product found.'}</CommandEmpty>
            {hits.length > 0 && (
              <CommandGroup>
                {hits.map((product) => (
                  <CommandItem key={product.id} value={product.id} onSelect={() => void pick(product)}>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{product.name}</span>
                      {(product.variants[0]?.sku || !product.is_active) && (
                        <span className="truncate text-xs text-muted-foreground">{[product.variants[0]?.sku, product.is_active ? null : 'inactive'].filter(Boolean).join(' · ')}</span>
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
