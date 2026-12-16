import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { ExistingMatch } from '@/features/products/existing-products'
import { useT } from '@/i18n/use-i18n'

/** "8901234567890 is already used by Mango Juice." with a link that keeps this page open. */
export function ExistingProductHint({ matches, text, children }: { matches: ExistingMatch[]; text: 'products.form.nameExists' | 'products.form.codeExists'; children?: ReactNode }) {
  const t = useT()
  if (!matches.length) return children
  return matches.map(({ term, product }) => (
    <span key={term} role="status" className="block text-warning-soft-foreground">
      {t(text, { code: term, name: product.name })}{' '}
      <Link to={`/products/${product.id}`} target="_blank" className="font-medium underline underline-offset-4">{t('products.form.openExisting')}</Link>
    </span>
  ))
}
