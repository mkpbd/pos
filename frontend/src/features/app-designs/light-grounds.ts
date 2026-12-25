import { useLayoutEffect, type RefObject } from 'react'
import { relativeLuminance } from '@/storefront/color'
import { NODE_ID } from '@/storefront/builder/node-types'

/*
 * U1: a block the designer painted in a light colour of its own (a hex, not a colour of the theme)
 * keeps the light text, borders and fields inside it while the admin is dark (`data-light-ground`,
 * src/index.css). The store does the same through its own dark colours (compileStyles, D1).
 */

/** The nodes with an explicit light background colour. */
export function lightGrounds(sections: readonly unknown[]): string[] {
  const ids: string[] = []
  const visit = (node: unknown) => {
    if (typeof node !== 'object' || node === null) return
    const { id, style, columns, elements } = node as { id?: unknown; style?: { base?: { background?: { type?: unknown; color?: unknown } } }; columns?: unknown; elements?: unknown }
    const background = style?.base?.background
    if (typeof id === 'string' && NODE_ID.test(id) && background?.type === 'color' && typeof background.color === 'string' && !background.color.startsWith('theme:')) {
      // Above ~0.18 dark text reads better on it than light text.
      if ((relativeLuminance(background.color) ?? 0) > 0.18) ids.push(id)
    }
    for (const list of [columns, elements]) if (Array.isArray(list)) list.forEach(visit)
  }
  sections.forEach(visit)
  return ids
}

/** Marks those nodes under `root` after every drawing (a part can appear later, with its tab). */
export function useLightGrounds(root: RefObject<HTMLElement | null>, sections: readonly unknown[]) {
  useLayoutEffect(() => {
    const light = new Set(lightGrounds(sections))
    for (const el of root.current?.querySelectorAll<HTMLElement>('[data-b]') ?? []) el.toggleAttribute('data-light-ground', light.has(el.dataset.b ?? ''))
  })
}
