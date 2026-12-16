import { useExistingProducts, type Product } from '@/features/products/api'
import { useDebouncedValue } from '@/lib/use-debounced-value'

export type ExistingMatch = { term: string; product: Product }

/** Typed values another product already has (`matches` decides). Only a hint: the server has the last word. */
export function useExistingMatches(terms: string[], matches: (product: Product, term: string) => boolean): ExistingMatch[] {
  const settled = useDebouncedValue(terms.join('\n'), 400)
  const wanted = settled ? settled.split('\n') : []
  const found = useExistingProducts(wanted)
  return wanted.filter((term) => terms.includes(term)).flatMap((term) => {
    const product = found.get(term)?.find((p) => matches(p, term))
    return product ? [{ term, product }] : []
  })
}

export const hasName = (product: Product, name: string) => product.name.trim().toLowerCase() === name.toLowerCase()
export const hasSku = (product: Product, sku: string) => product.variants.some((v) => v.sku.toLowerCase() === sku.toLowerCase())
export const hasBarcode = (product: Product, barcode: string) => product.variants.some((v) => v.barcodes.includes(barcode))
