import { configure } from '@testing-library/react'
import { vi } from 'vitest'
import { setWindowDesigns } from '@/components/common/page-window-designs'
import { wholePart, type AppPageDefinition } from '@/features/app-designs/define-page'
import { APP_PAGES, appPage } from '@/features/app-designs/registry'
import { adminWindows } from '@/features/app-designs/admin-windows'
import { newPartProps, openPage } from '@/features/store-builder/app-parts-edit'
import type { BuilderContent } from '@/storefront/builder/types'

/*
 * U5: the tests of the admin pages once more, each page drawn by a design of the page builder:
 *
 *   DESIGNED=1 npx vitest run src/features/sales           the starting design
 *   DESIGNED=reversed npx vitest run src/features/sales    every part, button, input and column in the opposite order
 *
 * What a page's tests say holds with a design too: the same is sent, errors show, permissions count.
 * A setup file (vite.config.ts), so no test changes: every signed-in user of a mocked API has designs.
 */

// U5b: the windows of the pages too, as the admin has them (main.tsx).
setWindowDesigns(adminWindows)

// A page waits for its design and the code that draws it.
configure({ asyncUtilTimeout: 15_000 })
vi.setConfig({ testTimeout: 60_000 })

type Nested = { columns?: Nested[]; elements?: Nested[]; props?: { fields?: unknown[] } }

const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }

function startingDesign(page: AppPageDefinition): BuilderContent {
  const element = { id: 'e_page', type: 'app_part', props: newPartProps(page, wholePart(page)!), ...common }
  const column = { id: 'c_page', type: 'column', width: { base: 100 }, style: {}, elements: [element] }
  const design = { schema_version: 1, sections: [{ id: 's_page', type: 'section', props: { layout: 'full-bleed', anchor: null }, ...common, columns: [column] }] } as unknown as BuilderContent
  return openPage(design, page)?.content ?? design
}

function reverse(node: Nested) {
  for (const list of [node.columns, node.elements]) {
    list?.reverse()
    list?.forEach(reverse)
  }
  node.props?.fields?.reverse()
}

/** Made once: in another language a design has the same elements, or the page would be built anew. */
const designs = new Map<string, unknown>()
function designOf(id: string) {
  if (!designs.has(id)) {
    const content = structuredClone(startingDesign(appPage(id)!))
    if (process.env.DESIGNED === 'reversed') (content.sections as unknown as Nested[]).forEach(reverse)
    designs.set(id, { document: { id: `d_${id}`, key: `app:${id}`, title: '', version: 1, source: 'published' }, sections: content.sections, media: {}, data: {} })
  }
  return designs.get(id)
}

const versions = Object.fromEntries(APP_PAGES.map((page) => [page.id, 1]))
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

const stub = vi.stubGlobal.bind(vi)
vi.stubGlobal = (name, value) => {
  if (name !== 'fetch') return stub(name, value)
  const original = value as typeof fetch
  // A test that is about designs has its own.
  let own = false
  return stub(name, async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, '')
    const id = /^\/app-designs\/(.+)$/.exec(path)?.[1]
    if (!own && id !== undefined && appPage(id)) return json({ success: true, data: designOf(id), meta: {} })
    const response = await original(input, init)
    if (path !== '/auth/me' || !response.ok) return response
    const body = (await response.json()) as { data?: { app_designs?: object } }
    own = body.data?.app_designs !== undefined
    return json({ ...body, data: body.data && { app_designs: versions, ...body.data } })
  })
}
