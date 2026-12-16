import type { CSSProperties } from 'react'
import { ornamentColorCss } from './ornament-names'

/**
 * An element's own accent colour (`#hex` or `theme:<role>`) for everything drawn inside it:
 * `bg-sf-accent`, `text-sf-accent` … follow. Undefined = the theme's accent (also for
 * `theme:accent` itself, which would otherwise refer to itself).
 */
export function accentStyle(value: unknown): CSSProperties | undefined {
  const color = value === 'theme:accent' ? undefined : ornamentColorCss(value)
  return color ? ({ '--sf-accent': color } as CSSProperties) : undefined
}
