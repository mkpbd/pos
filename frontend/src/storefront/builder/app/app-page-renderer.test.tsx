import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ELEMENT_REGISTRY, isAllowedIn } from '../registry'
import type { BuilderPage, ElementType } from '../types'
import { AppPageRenderer } from './app-page-renderer'
import { AppPartsCtx } from './app-parts'

const items = [{ id: 'item-1', title: 'Opening hours', html: '<p>Nine to nine</p>', icon: 'clock', text: 'Nine to nine', link: null }]
const PROPS: Partial<Record<ElementType, Record<string, unknown>>> = {
  icon: { name: 'phone' },
  icon_box: { icon: 'phone', title: 'Call us', text: '', link: null },
  icon_list: { items },
  notice: { tone: 'warning', title: 'Count the cash first', text: '' },
  accordion: { items },
  tabs: { items },
  image: { media_id: '0198aaaa-0000-7000-8000-000000000001' },
  app_part: { part: 'customers.list:table', fields: [] },
}

function page(...elements: { id: string; type: string; props: Record<string, unknown> }[]): BuilderPage {
  const media = { url: '/m.jpg', srcset: '', width: 40, height: 30, alt: '' }
  return {
    document: { key: 'app:customers.list', source: 'published', version: 1 },
    sections: [{ id: 'sec-1', type: 'section', props: { layout: 'full' }, columns: [{ id: 'col-1', width: { base: 100 }, elements: elements.map((element) => (element.type === 'inner_row' ? { ...element, columns: [{ id: 'col-2', width: { base: 100 }, elements: [] }] } : element)) }] }],
    media: { '0198aaaa-0000-7000-8000-000000000001': media },
    data: {},
  } as unknown as BuilderPage
}

function draw(design: BuilderPage, locale: 'en' | 'bn' = 'en') {
  return render(
    <MemoryRouter>
      <AppPartsCtx value={() => <p>The table</p>}>
        <AppPageRenderer page={design} locale={locale} />
      </AppPartsCtx>
    </MemoryRouter>,
  )
}

describe('the renderer of designed admin pages', () => {
  it('draws every element a design may hold', () => {
    const allowed = ELEMENT_REGISTRY.filter((meta) => isAllowedIn(meta.type, 'app'))
    expect(allowed.length).toBeGreaterThan(10)
    const elements = allowed.map((meta, i) => ({ id: `el-${i}`, type: meta.type, props: { ...meta.props, ...PROPS[meta.type] } }))
    const { container } = draw(page(...elements))
    const missing = elements.filter((element) => !container.querySelector(`[data-b="${element.id}"]`)).map((element) => element.type)
    expect(missing).toEqual([])
  })

  it('leaves out an element of the shop', () => {
    const { container } = draw(page({ id: 'el-1', type: 'order_form', props: {} }, { id: 'el-2', type: 'heading', props: { text: 'Customers', level: 1 } }))
    expect(container.querySelector('[data-b="el-1"]')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Customers' })).toBeInTheDocument()
  })

  it('says the kind of a notice in the page’s language', () => {
    const notice = { id: 'el-1', type: 'notice', props: PROPS.notice! }
    draw(page(notice)).unmount()
    draw(page(notice), 'bn')
    expect(screen.getByText('লক্ষ্য করুন')).toBeInTheDocument()
  })

  it('gives each design styles of its own: a window stands on its page, and both have a part of the same id', () => {
    const spaced = (id: string, gap: string) => {
      const design = page({ id: 'p-header', type: 'app_part', props: PROPS.app_part! })
      Object.assign(design.document, { id })
      Object.assign(design.sections[0]!.columns![0]!.elements[0]!, { style: { base: { spacing: { margin: { bottom: gap } } } } })
      return design
    }
    const rule = (design: BuilderPage) => {
      const { container, unmount } = draw(design)
      const scope = container.querySelector('[data-b-scope]')!.getAttribute('data-b-scope')
      expect(container.querySelector('style')!.textContent).toContain(`[data-b-scope="${scope}"] [data-b="p-header"]{`)
      expect(container.querySelector('style')!.textContent).not.toMatch(/(^|[},]\s*)\[data-b="p-header"\]/)
      unmount()
      return scope
    }
    const [one, other] = [rule(spaced('01A1C9D9-0000-7000-8000-0000000000d1', '8px')), rule(spaced('01a1c9d9-0000-7000-8000-0000000000d2', '0px'))]
    expect(one).toMatch(/^app-[a-z0-9]+$/)
    expect(one).not.toBe(other)
  })

  // A designed page of the admin must not load the shop (it did: 233 KB instead of 46 KB).
  it('imports nothing of the shop', () => {
    const src = resolve(__dirname, '../../..')
    const found = new Set<string>()
    const visit = (file: string) => {
      if (found.has(file)) return
      found.add(file)
      for (const [, type, from] of readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s+(type\s)?[^'"]*?from\s+'([^']+)'/gms)) {
        if (type || !/^(\.|@\/)/.test(from!)) continue
        const path = from!.startsWith('@/') ? join(src, from!.slice(2)) : resolve(dirname(file), from!)
        const module = [path, `${path}.ts`, `${path}.tsx`, join(path, 'index.ts'), join(path, 'index.tsx')].find((candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate))
        if (module) visit(module)
      }
    }
    visit(resolve(src, 'features/app-designs/designed-page.tsx'))
    const names = [...found].map((file) => file.slice(src.length + 1).replaceAll('\\', '/'))
    expect(names).toContain('storefront/builder/page-frame.tsx')
    const shop = names.filter((name) => /^storefront\/(account|cart|catalog|checkout|landing|orders|payments|reviews|sections|insights)\/|^storefront\/(api|theme)\.ts$|i18n\/(dictionaries|locale|en|bn)\.ts$|builder\/(registry|prop-problems|page-renderer)\.tsx?$/.test(name))
    expect(shop).toEqual([])
  })
})
