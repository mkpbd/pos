import type { ReactElement } from 'react'
import { matchRoutes, type RouteObject } from 'react-router'
import { en } from '@/i18n/en'
import type { AdminMessageKey } from '@/i18n/types'
import { RequirePermission } from '@/features/auth/components/route-guards'
import { arrangementOf, type AppPageDefinition } from './define-page'

const words = (key: AdminMessageKey) => {
  const text = en[key]
  return typeof text === 'string' ? text : text.other
}

/**
 * Who may open a page, as its route says (app/routes.tsx): every group must hold, any permission
 * of a group will do. None: everyone who is signed in.
 */
export function permissionsOf(routes: RouteObject[], page: AppPageDefinition): string[][] {
  return (matchRoutes(routes, page.route) ?? [])
    .map(({ route }) => route.element as ReactElement<{ permission: string | string[] }> | null | undefined)
    .flatMap((element) => (element?.type === RequirePermission ? [[element.props.permission].flat()] : []))
}

/**
 * The definitions as the server reads them (backend Domain/Builder/app-pages.json), names in
 * English. Written by `UPDATE_APP_PAGES=1 npx vitest run src/features/app-designs/manifest.test.ts`.
 */
export function appPagesManifest(pages: readonly AppPageDefinition[], routes: RouteObject[]) {
  return Object.fromEntries(
    pages.map((page) => [
      page.id,
      {
        title: typeof page.title === 'string' ? words(page.title) : page.title.en,
        route: page.route,
        permissions: permissionsOf(routes, page),
        // How a new design starts: the page's width, and its parts one by one or in columns side by side.
        ...(page.layout && { layout: { width: page.layout.width ?? null, parts: arrangementOf(page) } }),
        parts: Object.fromEntries(
          Object.entries(page.parts).map(([id, part]) => [
            id,
            {
              label: words(part.label),
              class: part.class,
              // The server knows no other rule for a protected part.
              required: part.required === true || (part.class === 'protected' && !part.whole),
              ...(part.whole && { whole: true }),
              gap: part.gap ?? 0,
              ...(part.width && { width: part.width }),
              was: [...(part.was ?? [])],
              fields: Object.entries(part.fields ?? {}).map(([field, definition]) => ({
                id: field,
                label: words(definition.label),
                required: definition.required === true,
                words: definition.words !== false,
                width: definition.width === true,
                ...(definition.help && { help: true }),
                ...(definition.span && { span: true }),
                was: [...(definition.was ?? [])],
              })),
            },
          ]),
        ),
      },
    ]),
  )
}

/** The file's text: a field on one line, so the list of about 170 pages stays readable. */
export function writeManifest(manifest: ReturnType<typeof appPagesManifest>): string {
  const text = JSON.stringify(manifest, null, 2).replaceAll(/\{\n\s+"id"[^{}]*\}/g, (field) => field.replaceAll(/\n\s*/g, ' '))
  return `${text}\n`
}
