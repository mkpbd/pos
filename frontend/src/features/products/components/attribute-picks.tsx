import type { Attribute } from '@/features/catalog/api'
import { Button } from '@/components/ui/button'
import { splitValues } from '@/features/products/variant-grid'
import { useT } from '@/i18n/use-i18n'

/**
 * AT1: Attribute Master (Catalog → Attributes) help for a product option row, shared by the
 * new-product card and the variant grid. Options stay the source of truth: an option is linked
 * to an attribute when the names match case-insensitively (the store's filters use that link).
 */
function attributeFor(attributes: Attribute[] | undefined, name: string | undefined): Attribute | undefined {
  const key = (name ?? '').trim().toLowerCase()
  return key ? (attributes ?? []).find((a) => a.name.toLowerCase() === key) : undefined
}

/** The values text with one more value appended ("S, M" + "L" → "S, M, L"). */
function withValue(current: string, value: string): string {
  const text = current.trim().replace(/,\s*$/, '')
  return text ? `${text}, ${value}` : value
}

/** The names of the Attribute Master, offered while typing an option name. */
export function AttributeNameList({ id, attributes }: { id: string; attributes: Attribute[] | undefined }) {
  return (
    <datalist id={id}>
      {(attributes ?? []).map((a) => <option key={a.id} value={a.name} />)}
    </datalist>
  )
}

/**
 * Under an option's values: the attribute's known values not listed yet, one click each; or,
 * for a name the Attribute Master does not know, a note that it is this product's own option.
 */
export function AttributeValuePicks({ attributes, name, values, onPick }: {
  attributes: Attribute[] | undefined
  name: string | undefined
  values: string | undefined
  onPick: (values: string) => void
}) {
  const t = useT()
  const attribute = attributeFor(attributes, name)
  if (!attribute) {
    return attributes?.length && name?.trim() ? <p className="text-xs text-muted-foreground">{t('products.grid.customOption')}</p> : null
  }
  const listed = new Set(splitValues(values ?? '').map((v) => v.toLowerCase()))
  const suggestions = attribute.values.filter((v) => !listed.has(v.value.toLowerCase())).slice(0, 24)
  if (suggestions.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1" aria-label={t('products.grid.knownValues', { name: attribute.name })} role="group">
      <span className="text-xs text-muted-foreground">{t('products.grid.addLabel')}</span>
      {suggestions.map((v) => (
        <Button
          key={v.id}
          type="button"
          variant="outline"
          size="xs"
          aria-label={t('products.grid.addValue', { value: v.value, name: attribute.name })}
          onClick={() => onPick(withValue(values ?? '', v.value))}
        >
          {v.swatch_hex && <span aria-hidden className="size-3 rounded-full border" style={{ background: v.swatch_hex }} />}
          {v.value}
        </Button>
      ))}
    </div>
  )
}
