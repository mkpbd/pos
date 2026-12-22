import { useMemo } from 'react'
import { XIcon } from 'lucide-react'
import { RequiredStar } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { ProductSearchAdder } from '@/features/online-catalog/components/ordered-picker'
import type { PromotionScope, PromotionTarget } from '@/features/promotions/api'
import { useT } from '@/i18n/use-i18n'

type Props = {
  scope: Exclude<PromotionScope, 'order'>
  value: PromotionTarget[]
  onChange: (value: PromotionTarget[]) => void
  disabled?: boolean
  error?: string
}


/** The products, categories or brands an offer applies to (order does not matter). */
export function TargetPicker({ scope, value, onChange, disabled, error }: Props) {
  const t = useT()
  const noun = { label: t(`promotions.target.${scope}`), add: t(`promotions.target.${scope}.add`), hint: t(`promotions.target.${scope}.hint`) }
  const categories = useCatalogList('categories', scope === 'categories' && !disabled)
  const brands = useCatalogList('brands', scope === 'brands' && !disabled)
  const options = useMemo<PromotionTarget[]>(() => {
    if (scope === 'categories') return flattenCategoryTree(categories.data ?? []).filter((c) => c.is_active).map((c) => ({ id: c.id, name: c.path }))
    if (scope === 'brands') return (brands.data ?? []).filter((b) => b.is_active).map((b) => ({ id: b.id, name: b.name }))
    return []
  }, [scope, categories.data, brands.data])
  const rest = options.filter((o) => !value.some((v) => v.id === o.id))

  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1 text-sm font-medium">{noun.label}{!disabled && <RequiredStar />} <span className="font-normal text-muted-foreground">({value.length})</span></span>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t(`promotions.target.${scope}.chosen`)}>
          {value.map((x) => (
            <li key={x.id} className="flex items-center gap-1 rounded-md border bg-muted/40 py-0.5 pr-0.5 pl-2 text-sm">
              <span className="max-w-64 truncate">{x.name}</span>
              {!disabled && (
                <Button type="button" variant="ghost" size="icon-xs" aria-label={t('promotions.target.remove', { name: x.name })} onClick={() => onChange(value.filter((v) => v.id !== x.id))}>
                  <XIcon />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled &&
        (scope === 'products' ? (
          <ProductSearchAdder label={noun.add} exclude={value.map((v) => v.id)} onPick={(item) => onChange([...value, { id: item.id, name: item.name }])} />
        ) : (
          rest.length > 0 && (
            <Select
              value=""
              onValueChange={(id) => {
                const option = rest.find((o) => o.id === id)
                if (option) onChange([...value, option])
              }}
            >
              <SelectTrigger aria-label={noun.add} className="w-full sm:w-80"><SelectValue placeholder={`${noun.add}…`} /></SelectTrigger>
              <SelectContent>{rest.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}</SelectContent>
            </Select>
          )
        ))}
      {error ? <p className="text-sm text-destructive">{error}</p> : <p className="text-sm text-muted-foreground">{noun.hint}</p>}
    </div>
  )
}
