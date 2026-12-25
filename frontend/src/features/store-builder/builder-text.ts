import { en } from '@/i18n/en'
import type { AdminMessageKey } from '@/i18n/types'
import { currentI18n } from '@/i18n/use-i18n'
import type { MessageVars } from '@/lib/i18n/types'
import { elementMeta } from '@/storefront/builder/registry'
import { designKey } from './app-design-context'

/*
 * BN3c (FB2): the page builder's words from the admin dictionary (namespace `builderChecks`), read
 * where they are shown — never per frame. Numbers go in as text so the English output stays as
 * it was (no digit grouping).
 */

type BuilderChecksKey = AdminMessageKey extends infer K ? (K extends `builderChecks.${infer Rest}` ? Rest : never) : never

/** `builderChecks.<key>` in the admin's language right now. */
export function ct(key: BuilderChecksKey, vars?: MessageVars): string {
  return currentI18n().t(`builderChecks.${key}` as AdminMessageKey, vars)
}

/** U1: the same, as an admin page says it (`app`: no shop, no shoppers; see ./app-design-context.ts). */
export function ctFor(app: boolean, key: BuilderChecksKey, vars?: MessageVars): string {
  return currentI18n().t(designKey(`builderChecks.${key}` as AdminMessageKey, app), vars)
}

/** Whether `builderChecks.<key>` exists (keys built from ids: element types, template ids, …). */
export const hasCt = (key: string) => Object.hasOwn(en, `builderChecks.${key}`)

/**
 * An element type's name: English as the server's registry sends it (`fallback`, else the
 * storefront's copy of the registry); Bangla from the dictionary; unknown types as sent.
 */
export function elementName(type: string, fallback?: string): string {
  const sent = fallback ?? elementMeta(type)?.label ?? type
  if (currentI18n().locale === 'en' || !hasCt(`element.${type}`)) return sent
  return ct(`element.${type}` as BuilderChecksKey)
}

/** A text from a key built at run time (`kind.zone.${zone}`, …) — the key must exist. */
export const ctDynamic = (key: string, vars?: MessageVars) => ct(key as BuilderChecksKey, vars)
