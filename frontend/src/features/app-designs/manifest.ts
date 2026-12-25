import { en } from '@/i18n/en'
import type { AdminMessageKey } from '@/i18n/types'
import type { AppPageDefinition } from './define-page'

const words = (key: AdminMessageKey) => {
  const text = en[key]
  return typeof text === 'string' ? text : text.other
}

/**
 * The definitions as the server reads them (backend Domain/Builder/app-pages.json), names in
 * English. Written by `UPDATE_APP_PAGES=1 npx vitest run src/features/app-designs/manifest.test.ts`.
 */
export function appPagesManifest(pages: readonly AppPageDefinition[]) {
  return Object.fromEntries(
    pages.map((page) => [
      page.id,
      {
        title: words(page.title),
        route: page.route,
        permission: page.permission,
        parts: Object.fromEntries(
          Object.entries(page.parts).map(([id, part]) => [
            id,
            {
              label: words(part.label),
              class: part.class,
              required: part.required === true,
              gap: part.gap ?? 0,
              was: [...(part.was ?? [])],
              fields: Object.entries(part.fields ?? {}).map(([field, definition]) => ({
                id: field,
                label: words(definition.label),
                required: definition.required === true,
                words: definition.words !== false,
                width: definition.width === true,
                was: [...(definition.was ?? [])],
              })),
            },
          ]),
        ),
      },
    ]),
  )
}
