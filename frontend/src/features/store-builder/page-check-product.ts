import { documentContext } from '@/storefront/builder/registry'
import type { PageCheckInput, PageCheckIssue } from './page-check'
import { Collector, focus } from './page-check-core'
import { ct } from './builder-text'
import { elementsOfTypeWithState } from './store-page-core'

/*
 * B22b: the check panel's rules of a product page layout (context `product`): it should show the
 * product's name and its Buy block (a warning each when missing or hidden with the eye), and it
 * holds the Buy block at most once (the server refuses to save a second one: PRODUCT_BUY_DUPLICATE,
 * the same code, so the server check's issue merges with this one).
 */

export function runProductLayoutCheck(input: PageCheckInput): PageCheckIssue[] {
  if (documentContext(input.document.key ?? '') !== 'product') return []
  const out = new Collector()
  const shown = (type: string) => elementsOfTypeWithState(input.content, type).filter((e) => !e.hidden)

  if (shown('product_title').length === 0) {
    out.add(
      {
        code: 'product_title_missing',
        severity: 'warning',
        message: ct('issue.productNoTitle'),
        node_id: null,
        field: null,
        fix: { kind: 'insert', label: ct('fix.addName'), type: 'product_title' },
      },
      null,
    )
  }
  const buy = elementsOfTypeWithState(input.content, 'product_buy')
  if (buy.every((e) => e.hidden)) {
    out.add(
      {
        code: 'product_buy_missing',
        severity: 'warning',
        message: ct('issue.productNoBuy'),
        node_id: null,
        field: null,
        fix: { kind: 'insert', label: ct('fix.addBuy'), type: 'product_buy' },
      },
      null,
    )
  }
  for (const extra of buy.slice(1)) {
    out.add(
      {
        code: 'PRODUCT_BUY_DUPLICATE',
        severity: 'error',
        message: ct('issue.productExtraBuy'),
        node_id: extra.id,
        field: null,
        fix: focus(ct('fix.selectIt'), extra.id, null),
      },
      null,
    )
  }
  return out.issues
}
