import { compileStyles } from '@/storefront/builder/compile-styles'
import { cloneSample } from '@/storefront/builder/test-payload'
import type { BuilderContent, Column, Section, Style } from '@/storefront/builder/types'
import { normalizeStyle, normalizeWidth } from '@/storefront/builder/validate'
import { checkDocument } from './check'
import { resetColumnWidth, setColumnWidth } from './column-resize'
import { deviceOf, resolveStyleValue, styleIsValid, viewOf, widthAt } from './inspector/style-model'
import { deleteColumn, findNode, insertColumn } from './tree'

/* U3: optional values for laptops (up to 1279 px), between the computer's and the tablet's. */

const doc = (style: Record<string, Style>, width: Record<string, number> = { base: 100 }, type = 'heading') =>
  [{ id: 's_one', type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, columns: [{ id: 'c_one', type: 'column', width, style: {}, elements: [{ id: 'e_one', type, props: {}, style }] }] }] as unknown as Section[]

const order = (css: string, ...parts: string[]) => parts.map((part) => css.indexOf(part))

describe('laptop width: what the store draws', () => {
  it('a design without laptop values has no laptop rules', () => {
    expect(compileStyles(cloneSample().sections)).not.toContain('1279px')
    expect(compileStyles(doc({ base: { color: '#111111' }, tablet: { color: '#222222' } }, { base: 50, tablet: 100 }))).not.toContain('1279px')
  })

  it('goes between the computer’s rules and the tablet’s, for styles and column widths', () => {
    const css = compileStyles(doc({ base: { color: '#111111' }, laptop: { color: '#222222' }, tablet: { color: '#333333' }, mobile: { color: '#444444' } }, { base: 25, laptop: 50, tablet: 75 }))
    expect(css).toContain('@media (max-width: 1279px){')
    const at = order(css, 'color:#111111', '@media (max-width: 1279px)', 'color:#222222', '@media (max-width: 1023px)', 'color:#333333', '@media (max-width: 639px)', 'color:#444444')
    expect(at.every((n) => n >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(css).toMatch(/1279px\)\{\n {2}\[data-b="c_one"\]\{flex:0 1 calc\(50%/)
  })

  it('phones shrink the laptop’s big text and height when nothing narrower says otherwise', () => {
    const css = compileStyles(doc({ base: { typography: { size: '20px' } }, laptop: { typography: { size: '60px' } } }))
    expect(css).toContain('@media (max-width: 639px){\n  [data-b="e_one"]{font-size:42px}')
    expect(compileStyles(doc({ laptop: { size: { height: '300px' } } }, { base: 100 }, 'image'))).toContain('height:auto')
  })

  it('keeps only what a computer-only value may not be', () => {
    expect(normalizeStyle({ laptop: { color: '#222222', motion: { entrance: 'fade' }, hover: { effect: 'lift' } } })).toEqual({ laptop: { color: '#222222' } })
    expect(normalizeWidth({ base: 50, laptop: 60, tablet: 'x' })).toEqual({ base: 50, laptop: 60 })
    expect(normalizeWidth({ base: 50, laptop: 3 })).toEqual({ base: 50 })
  })
})

describe('laptop width: editing', () => {
  it('is the computer drawn narrower', () => {
    expect(viewOf({ device: 'desktop', laptop: true })).toBe('laptop')
    expect(viewOf({ device: 'mobile', laptop: true })).toBe('mobile')
    expect(deviceOf('laptop')).toBe('desktop')
  })

  it('tablets and phones show the laptop’s value unless they have their own', () => {
    const style = { base: { color: '#111111' }, laptop: { color: '#222222' } }
    expect(resolveStyleValue(style, 'laptop', ['color'])).toEqual({ value: '#222222', origin: { kind: 'here' } })
    expect(resolveStyleValue(style, 'mobile', ['color'])).toEqual({ value: '#222222', origin: { kind: 'inherited', from: 'laptop' } })
    expect(styleIsValid(style)).toBe(true)
    expect(widthAt({ base: 25, laptop: 50 }, 'tablet')).toEqual({ value: 50, origin: { kind: 'inherited', from: 'laptop' } })
  })

  const story = (content: BuilderContent) => (findNode(content, 's_story')!.node as Section).columns as Column[]

  it('sets, shares and resets column widths', () => {
    const wide = setColumnWidth(cloneSample(), 'c_story_text', 'laptop', 70)
    expect(story(wide).map((c) => c.width.laptop)).toEqual([70, 30])
    expect(checkDocument(wide)).toEqual([])
    // A new column takes half of the one before it on laptops too.
    const { content: three } = insertColumn(wide, 's_story', 'c_story_text')
    expect(story(three).map((c) => c.width.laptop)).toEqual([35, 35, 30])
    expect(story(deleteColumn(three, story(three)[1]!.id)).map((c) => c.width.laptop)).toEqual([70, 30])
    expect(story(resetColumnWidth(wide, 'c_story_text', 'laptop'))[0]!.width).not.toHaveProperty('laptop')
  })
})
