import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { matchRoutes } from 'react-router'
import { appPagesManifest } from './manifest'
import { APP_PAGES } from './registry'

const FILE = resolve(process.cwd(), '../backend/app/Modules/Storefront/Domain/Builder/app-pages.json')

describe('application page registry (U1)', () => {
  it('app-pages.json, which the server checks designs against, is up to date', () => {
    const wanted = `${JSON.stringify(appPagesManifest(APP_PAGES), null, 2)}\n`
    if (process.env.UPDATE_APP_PAGES) writeFileSync(FILE, wanted)
    // Out of date? UPDATE_APP_PAGES=1 npx vitest run src/features/app-designs/manifest.test.ts
    expect(readFileSync(FILE, 'utf8').replaceAll('\r\n', '\n')).toBe(wanted)
  })

  it('every page has its own id, a route of the app, and ids the server accepts', () => {
    expect(new Set(APP_PAGES.map((page) => page.id)).size).toBe(APP_PAGES.length)
    for (const page of APP_PAGES) {
      expect(page.id).toMatch(/^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)*$/)
      expect(matchRoutes(routes, page.route)?.at(-1)?.route.path, page.route).not.toBe('*')
      for (const [id, part] of Object.entries(page.parts)) {
        expect(id).toMatch(/^[a-z][a-z0-9_]{0,31}$/)
        for (const field of Object.keys(part.fields ?? {})) expect(field).toMatch(/^[a-z][a-z0-9_]{0,31}$/)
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
