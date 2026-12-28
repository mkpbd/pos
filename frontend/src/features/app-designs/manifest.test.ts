import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isValidElement } from 'react'
import { matchRoutes, type RouteObject } from 'react-router'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { needsOf, wholePart } from './define-page'
import { DesignFrame } from './design-frame'
import { FRAMES } from './frames'
import { appPagesManifest, permissionsOf, writeManifest } from './manifest'
import { APP_PAGES, appPage, PARTS } from './registry'
import { WINDOW_PARTS } from './windows'

const FILE = resolve(process.cwd(), '../backend/app/Modules/Storefront/Domain/Builder/app-pages.json')

/** Every route of the app with its full path and the design frame it stands in. */
function pagesIn(list: RouteObject[], base = '', frame: string | null = null): { path: string; frame: string | null }[] {
  return list.flatMap((route) => {
    const path = route.path === undefined ? base : `${base}/${route.path}`
    const inside = isValidElement<{ page: string }>(route.element) && route.element.type === DesignFrame ? route.element.props.page : frame
    return route.children ? pagesIn(route.children, path, inside) : [{ path: path || '/', frame: inside }]
  })
}

describe('application page registry (U1)', () => {
  it('app-pages.json, which the server checks designs against, is up to date', () => {
    const wanted = writeManifest(appPagesManifest(APP_PAGES, routes))
    if (process.env.UPDATE_APP_PAGES) writeFileSync(FILE, wanted)
    // Out of date? UPDATE_APP_PAGES=1 npx vitest run src/features/app-designs/manifest.test.ts
    expect(readFileSync(FILE, 'utf8').replaceAll('\r\n', '\n')).toBe(wanted)
  })

  it('every page has its own id, a route of the app, and ids the server accepts', () => {
    expect(new Set(APP_PAGES.map((page) => page.id)).size).toBe(APP_PAGES.length)
    // U5b: a window has the route of the page it is opened from, and stands after it in the list.
    const own = APP_PAGES.filter((page) => !page.window)
    expect(new Set(own.map((page) => page.route)).size).toBe(own.length)
    for (const [i, page] of APP_PAGES.entries()) {
      if (!page.window) continue
      expect(page.id, page.id).toMatch(/^window\./)
      expect(appPage(page.window.page)?.route, page.id).toBe(page.route)
      expect(APP_PAGES.slice(0, i).findLast((before) => !before.window)?.id, page.id).toBe(page.window.page)
    }
    expect(own.filter((page) => page.id.startsWith('window.'))).toEqual([])
    expect(Object.keys(WINDOW_PARTS).filter((id) => !appPage(id)?.window)).toEqual([])
    for (const page of APP_PAGES) {
      expect(page.id).toMatch(/^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)*$/)
      expect(page.id.length).toBeLessThanOrEqual(80)
      const path = matchRoutes(routes, page.route)?.at(-1)?.route.path
      expect(`/${path}`, page.id).toBe(page.route)
      for (const [id, part] of Object.entries(page.parts)) {
        // As BuilderDocumentSchema::ID_PATTERN: two characters or more.
        expect(id).toMatch(/^[a-z][a-z0-9_]{1,31}$/)
        for (const field of Object.keys(part.fields ?? {})) expect(field).toMatch(/^[a-z][a-z0-9_]{1,31}$/)
      }
    }
  })

  it('an earlier id is never one in use', () => {
    for (const page of APP_PAGES) {
      const ids = Object.keys(page.parts)
      const was = Object.values(page.parts).flatMap((part) => part.was ?? [])
      expect(was.filter((id) => ids.includes(id))).toEqual([])
      for (const part of Object.values(page.parts)) {
        const fields = Object.keys(part.fields ?? {})
        expect(Object.values(part.fields ?? {}).flatMap((field) => field.was ?? []).filter((id) => fields.includes(id))).toEqual([])
      }
    }
  })
})

describe('pages designed as a whole (U2)', () => {
  const pages = pagesIn(routes)

  it('every page of the shell can be designed; a new one is added to frames.ts or named here', () => {
    const framed = pages.filter((page) => page.frame !== null)
    expect(framed.map(({ path, frame }) => [path, frame]).toSorted()).toEqual(FRAMES.map(({ route, id }) => [route, id]).toSorted())
    expect(pages.filter((page) => page.frame === null).map((page) => page.path).toSorted()).toEqual(
      [
        // Sign-in has to work whatever a design does.
        '/login', '/register', '/forgot-password', '/reset-password', '/pos/sign-in', '/two-factor/setup',
        // Paper, not a screen.
        '/web-orders/print', '/web-returns/:returnId/print', '/cod-remittances/:remittanceId/print',
        // The page builder itself.
        '/storefront/builder/:documentId', '/page-designs', '/page-designs/styles',
        // For the people who run the platform: no organization to own a design.
        '/platform/organizations', '/system-status/errors', '/system-status/errors/:errorId',
        // These lead to another page.
        '/', '/hr', '/marketing', '/content', '/online-store/ai',
        '/*',
      ].toSorted(),
    )
  })

  it('every page can be designed as a whole; one with parts of its own needs some of them instead (U4)', () => {
    for (const page of APP_PAGES) {
      expect(wholePart(page), page.id).toBe('page')
      expect(needsOf(page, (id) => id === 'page')).toEqual(['page'])
      expect(needsOf(page, () => false).includes('page'), page.id).toBe(!Object.hasOwn(PARTS, page.id) && !page.window)
    }
    expect(Object.keys(PARTS).filter((id) => !appPage(id))).toEqual([])
  })

  it('takes who may open a page from its route', () => {
    const permissions = (id: string) => permissionsOf(routes, appPage(id)!)
    expect(permissions('customers.list')).toEqual([['customers.view']])
    expect(permissions('hr.leave.requests')).toEqual([['leave.approve', 'hr.view']])
    // Both are needed.
    expect(permissions('sales.sale.return')).toEqual([['sales.view'], ['returns.create']])
    expect(permissions('profile')).toEqual([])
  })
})
