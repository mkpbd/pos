import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok } from '@/test/utils'
import { compileStyles, phoneFontSize, phoneSpacing } from './builder/compile-styles'
import { PageRenderer } from './builder/page-renderer'
import { PhoneHeaderCtx } from './builder/render-context'
import { documentOf, elementNode, IMAGE_MEDIA_ID, payloadOf } from './builder/test-payload'
import type { Element } from './builder/types'
import { bootstrapFixture } from './test-fixtures'

/*
 * RP: page-builder content on phones. Without the owner's own phone values: columns stack, big text
 * and big spacing shrink, tall plain sections fit the screen, picture grids show fewer per row. An
 * owner's phone value always wins; desktop and tablet output stays as it was.
 */

afterEach(() => vi.restoreAllMocks())

const VISIBLE = { desktop: true, tablet: true, mobile: true }
const MOBILE = '@media (max-width: 639px)'

/** The phone block of compiled CSS ('' when there is none). */
const phoneBlock = (css: string) => {
  const start = css.indexOf(MOBILE)
  return start === -1 ? '' : css.slice(start, css.indexOf('\n}', start))
}
/** Everything before the phone block (desktop and tablet rules). */
const widerCss = (css: string) => (css.includes(MOBILE) ? css.slice(0, css.indexOf(MOBILE)) : css)

const section = (style: unknown, columns: unknown[] = []) => [{ id: 's_one', type: 'section', style, visibility: VISIBLE, columns }]
const column = (id: string, width: unknown, style: unknown = {}, elements: unknown[] = []) => ({ id, type: 'column', width, style, elements })
const withElement = (style: unknown) => section({}, [column('c_one', { base: 100 }, {}, [{ id: 'e_one', type: 'heading', style }])])

describe('columns stack on phones', () => {
  it('a column without a phone width takes the full row on phones; desktop and tablet as before', () => {
    const css = compileStyles(section({}, [column('c_a', { base: 25 }), column('c_b', { base: 75, tablet: 50 })]))
    expect(phoneBlock(css)).toContain('[data-b="c_a"]{flex:0 1 100%}')
    expect(phoneBlock(css)).toContain('[data-b="c_b"]{flex:0 1 100%}')
    expect(widerCss(css)).toContain('[data-b="c_a"]{flex:0 1 calc(25% - var(--b-gap) * 0.75)}')
    expect(widerCss(css)).toContain('[data-b="c_b"]{flex:0 1 calc(50% - var(--b-gap) * 0.5)}')
  })

  it('the owner’s phone width wins; a full-row column needs no extra rule', () => {
    const css = compileStyles(section({}, [column('c_a', { base: 25, mobile: 50 }), column('c_b', { base: 100 })]))
    expect(phoneBlock(css)).toContain('[data-b="c_a"]{flex:0 1 calc(50% - var(--b-gap) * 0.5)}')
    expect(phoneBlock(css)).not.toContain('c_b')
  })

  it('the header’s phone layout keeps its row (no automatic stacking)', () => {
    const css = compileStyles(section({}, [column('c_logo', { base: 30 }), column('c_cart', { base: 70, mobile: 60 })]), { keepPhoneColumns: true })
    expect(phoneBlock(css)).not.toContain('c_logo')
    expect(phoneBlock(css)).toContain('[data-b="c_cart"]{flex:0 1 calc(60% - var(--b-gap) * 0.4)}')
  })
})

describe('big text shrinks on phones', () => {
  it('above 28 px: max(28 px, 70 %), whole px; rem / em count as 16 px', () => {
    expect(phoneFontSize('64px')).toBe('45px')
    expect(phoneFontSize('4rem')).toBe('45px')
    expect(phoneFontSize('3em')).toBe('34px')
    expect(phoneFontSize('30px')).toBe('28px')
    expect(phoneFontSize('100px')).toBe('70px')
  })

  it('leaves 28 px and less, vw and % alone', () => {
    for (const size of ['28px', '1.75rem', '16px', '8vw', '150%', undefined]) expect(phoneFontSize(size)).toBeUndefined()
  })

  it('applies to the wider device’s size on phones only; a phone size wins', () => {
    const css = compileStyles(withElement({ base: { typography: { size: '64px' } } }))
    expect(widerCss(css)).toContain('[data-b="e_one"]{font-size:64px}')
    expect(phoneBlock(css)).toContain('[data-b="e_one"]{font-size:45px}')
    // The tablet size is the one phones would inherit.
    expect(phoneBlock(compileStyles(withElement({ base: { typography: { size: '64px' } }, tablet: { typography: { size: '32px' } } })))).toContain('font-size:28px')
    expect(phoneBlock(compileStyles(withElement({ base: { typography: { size: '64px' } }, tablet: { typography: { size: '24px' } } })))).not.toContain('font-size')
    const own = compileStyles(withElement({ base: { typography: { size: '64px' } }, mobile: { typography: { size: '40px' } } }))
    expect(phoneBlock(own)).toContain('[data-b="e_one"]{font-size:40px}')
    expect(phoneBlock(own)).not.toContain('45px')
  })
})

describe('big spacing shrinks on phones', () => {
  it('above 32 px either way: max(32 px, 50 %), whole px, sign kept', () => {
    expect(phoneSpacing('80px')).toBe('40px')
    expect(phoneSpacing('-80px')).toBe('-40px')
    expect(phoneSpacing('5rem')).toBe('40px')
    expect(phoneSpacing('40px')).toBe('32px')
    expect(phoneSpacing('-33px')).toBe('-32px')
    for (const value of ['32px', '-32px', '2rem', '10%', '20vh', '5vw', undefined]) expect(phoneSpacing(value)).toBeUndefined()
  })

  it('per side: the owner’s phone value for a side wins, other sides still shrink', () => {
    const style = { base: { spacing: { padding: { top: '96px', bottom: '96px', left: '16px' }, margin: { top: '-64px' } } }, mobile: { spacing: { padding: { bottom: '24px' } } } }
    const css = compileStyles(section(style))
    expect(widerCss(css)).toContain('[data-b="s_one"]{margin-top:-64px;padding-top:96px;padding-bottom:96px;padding-left:16px}')
    const phone = phoneBlock(css)
    expect(phone).toContain('margin-top:-32px')
    expect(phone).toContain('padding-top:48px')
    expect(phone).toContain('padding-bottom:24px')
    expect(phone).not.toContain('padding-bottom:48px')
    expect(phone).not.toContain('padding-left')
  })

  it('columns and elements shrink too', () => {
    const css = compileStyles(section({}, [column('c_one', { base: 100 }, { base: { spacing: { padding: { top: '64px' } } } }, [{ id: 'e_one', type: 'heading', style: { tablet: { spacing: { margin: { bottom: '48px' } } } } }])]))
    expect(phoneBlock(css)).toContain('[data-b="c_one"]{padding-top:32px}')
    expect(phoneBlock(css)).toContain('[data-b="e_one"]{margin-bottom:32px}')
  })
})

describe('tall plain sections fit a phone screen', () => {
  it('a minimum height above 600 px without a background picture: at most the screen on phones', () => {
    const css = compileStyles(section({ base: { size: { min_height: '800px' } } }))
    expect(widerCss(css)).toContain('min-height:800px')
    expect(phoneBlock(css)).toContain('[data-b="s_one"]{min-height:min(800px, 100svh)}')
  })

  it('kept with a background picture, 600 px or less, a phone height of its own, or on an element', () => {
    const picture = { type: 'image', image: { media_id: IMAGE_MEDIA_ID, position: 'center', size: 'cover', repeat: false } }
    expect(phoneBlock(compileStyles(section({ base: { size: { min_height: '800px' }, background: picture } })))).not.toContain('min-height')
    expect(phoneBlock(compileStyles(section({ base: { size: { min_height: '600px' } } })))).not.toContain('min-height')
    expect(phoneBlock(compileStyles(section({ base: { size: { min_height: '800px' } }, mobile: { size: { min_height: '300px' } } })))).toContain('{min-height:300px}')
    expect(phoneBlock(compileStyles(section({ base: { size: { min_height: '90vh' } } })))).not.toContain('min-height')
    expect(phoneBlock(compileStyles(withElement({ base: { size: { min_height: '800px' } } })))).not.toContain('min-height')
  })
})

describe('rendered on phones', () => {
  function renderPage(elements: Element[], width: unknown = { base: 100 }, phoneHeader = false) {
    mockApi({ 'GET /store/bootstrap': ok(bootstrapFixture()) })
    const doc = documentOf(elements)
    doc.sections[0]!.columns[0]!.width = width as never
    const page = payloadOf(doc)
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PhoneHeaderCtx value={phoneHeader}>
            <PageRenderer page={page} />
          </PhoneHeaderCtx>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('a picture in a narrow column asks for a full-width phone picture (the column stacks)', () => {
    const image = elementNode('image', 'e_pic', { media_id: IMAGE_MEDIA_ID })
    const { container, unmount } = renderPage([image], { base: 25 })
    expect(container.querySelector('[data-b="e_pic"] img')).toHaveAttribute('sizes', '(max-width: 639px) 100vw, (max-width: 1023px) 25vw, 25vw')
    unmount()
    // The header's phone layout keeps the row, so its pictures stay column-wide.
    const header = renderPage([image], { base: 25 }, true)
    expect(header.container.querySelector('[data-b="e_pic"] img')).toHaveAttribute('sizes', '(max-width: 639px) 25vw, (max-width: 1023px) 25vw, 25vw')
  })

  it('picture grids show fewer per row on phones unless the owner set a phone count', () => {
    const images = [1, 2, 3].map((n) => ({ id: `g${n}`, media_id: IMAGE_MEDIA_ID, alt: `Photo ${n}`, caption: '', link: null }))
    renderPage([
      elementNode('gallery', 'e_gal', { images, columns: { base: 4 } }),
      elementNode('photo_grid', 'e_photos', { images, columns: { base: 6 } }),
      elementNode('team', 'e_team', { members: [{ id: 'm1', media_id: null, name: 'Rina', role: '', bio: '', links: [] }], columns: { base: 4 } }),
      elementNode('gallery', 'e_own', { images, columns: { base: 4, mobile: 4 } }),
    ])
    expect(document.querySelector('[data-b="e_gal"]')).toHaveStyle({ '--b-cols': '4', '--b-cols-m': '2' })
    expect(document.querySelector('[data-b="e_gal"] img')).toHaveAttribute('sizes', '(max-width: 639px) 50vw, 25vw')
    expect(document.querySelector('[data-b="e_photos"] .b-gallery-grid')).toHaveStyle({ '--b-cols-m': '3' })
    expect(screen.getByTestId('builder-team')).toHaveStyle({ '--b-cols': '4', '--b-cols-m': '2' })
    expect(document.querySelector('[data-b="e_own"]')).toHaveStyle({ '--b-cols-m': '4' })
  })
})

describe('storefront.css', () => {
  it('long words and links in builder columns wrap instead of widening the page', async () => {
    const fsModule = 'node:fs'
    const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync(path: string, encoding: 'utf8'): string }
    const css = readFileSync(`${(globalThis as unknown as { process: { cwd(): string } }).process.cwd()}/src/storefront/storefront.css`, 'utf8')
    expect(css).toContain(':where(.b-col) { overflow-wrap: break-word; }')
  })
})
