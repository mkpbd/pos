import { LayoutDashboardIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/use-i18n'
import type { BuilderNode, Section } from '@/storefront/builder/types'
import { hasLayoutVariants } from './layout-variants'
import { useLayoutUi } from './layout-ui'

/** B21: "Try another layout" in the inspector header of a section that has other arrangements. */
export function TryLayoutButton({ node }: { node: BuilderNode }) {
  const ui = useLayoutUi()
  const t = useT()
  if (!ui || node.type !== 'section' || !hasLayoutVariants(node as Section)) return null
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('builderTools.layout.try')} title={t('builderTools.layout.try')} onClick={() => ui.openLayouts(node.id)} data-testid="inspector-try-layout">
      <LayoutDashboardIcon />
    </Button>
  )
}
