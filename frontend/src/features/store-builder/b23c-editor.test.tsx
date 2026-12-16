import { useState } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { BuilderContent, Column, Element, Section } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { allowedIn } from './document-kind'
import { Inspector, type BuilderNode, type ElementsMetadata } from './inspector'
import { buildElement } from './inspector/create-element'
import { preloadInspectorForms } from './inspector/lazy-forms'
import { runPageCheck } from './page-check'
import { templateLivePath } from './store-pages-api'

beforeAll(() => preloadInspectorForms())

/* B23c editor: the cart and checkout designs — what they may hold, the page check, the layout forms. */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
type AnyProps = Element & { props: Record<string, unknown> }

const node = (type: string, props: Record<string, unknown> = {}, id = 'e_test01') => {
  const base = buildElement(type, registry, new Set(), 'template')!
  return { ...base, id, props: { ...base.props, ...props } } as unknown as Element
}
const section = (elements: Element[], over: Record<string, unknown> = {}): Section =>
  ({ id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, ...over, columns: [{ id: 'c_sec001', type: 'column', width: { base: 100 }, style: {}, elements } as Column] }) as Section
const check = (key: string, ...sections: Section[]) => runPageCheck({ content: { schema_version: 1, sections }, document: { kind: 'page', key }, theme: null, media: {} })

describe('cart and checkout designs: rules and page check', () => {
  it('offers each main part in its own page and keeps code, embeds and forms away', () => {
    const meta = (type: string) => registry.types.find((t) => t.type === type)!
    expect(allowedIn(meta('cart_body'), 'template', 'cart')).toBe(true)
    expect(allowedIn(meta('cart_body'), 'template', 'checkout')).toBe(false)
    expect(allowedIn(meta('checkout_body'), 'template', 'checkout')).toBe(true)
    expect(allowedIn(meta('checkout_body'), 'page')).toBe(false)
    for (const type of ['custom_html', 'video', 'map', 'form', 'newsletter']) {
      expect(allowedIn(meta(type), 'template', 'checkout'), type).toBe(false)
      expect(allowedIn(meta(type), 'template', 'cart'), type).toBe(false)
    }
    expect(allowedIn(meta('custom_html'), 'template', 'shop')).toBe(true)
    expect(allowedIn(meta('trust_badges'), 'template', 'checkout')).toBe(true)
    expect(templateLivePath('cart')).toBe('/cart')
    expect(templateLivePath('checkout')).toBe('/checkout')
  })

  it('needs the main part for every shopper on the cart and checkout (a warning elsewhere)', () => {
    expect(check('template:checkout', section([node('heading')])).find((i) => i.code === 'TEMPLATE_CORE_MISSING')?.fix).toMatchObject({ type: 'checkout_body' })
    expect(check('template:cart', section([node('cart_body')])).some((i) => i.code.startsWith('TEMPLATE_CORE'))).toBe(false)

    const mobileOff = { ...node('cart_body'), visibility: { desktop: true, tablet: true, mobile: false } } as Element
    const issue = check('template:cart', section([mobileOff])).find((i) => i.code === 'TEMPLATE_CORE_CONDITIONAL')!
    expect(issue).toMatchObject({ severity: 'error', node_id: 'e_test01' })
    expect(issue.message).toMatch(/every shopper/)

    const scheduled = section([node('checkout_body')], { schedule: { starts_at: '2026-01-01T00:00:00Z', ends_at: null } })
    expect(check('template:checkout', scheduled).some((i) => i.code === 'TEMPLATE_CORE_CONDITIONAL')).toBe(true)
  })
})

function setup(initial: Element, key: string) {
  const onChange = vi.fn()
  function Harness() {
    const [current, setCurrent] = useState<BuilderNode>(initial)
    const page: BuilderContent = { schema_version: 1, sections: [section([current as Element])] }
    return (
      <Inspector
        content={page}
        node={current}
        document={{ id: 'd-1', kind: 'page', key, title: 'Store page', path: null, published: null }}
        registry={registry}
        locales={['en']}
        errors={[]}
        onChange={(next) => {
          onChange(next)
          setCurrent(next)
        }}
        onCommand={() => undefined}
      />
    )
  }
  mockApi({ 'GET /auth/me': ok(makeCurrentUser()) })
  renderWithQuery(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  )
  return { user: userEvent.setup(), last: () => onChange.mock.calls.at(-1)?.[0] as AnyProps }
}

describe('cart and checkout designs: layout forms', () => {
  it('offers only the cart layout switches', async () => {
    const { user, last } = setup(node('cart_body'), 'template:cart')
    expect(screen.getByRole('combobox', { name: 'Order summary on wide screens' })).toHaveTextContent('On the right')
    await user.click(screen.getByRole('switch', { name: 'Show the coupon box' }))
    expect(last().props.show_coupon).toBe(false)
    await user.click(screen.getByRole('switch', { name: 'Show “Continue shopping”' }))
    expect(last().props.show_continue).toBe(false)
    await user.click(screen.getByRole('switch', { name: 'Keep the summary in view while scrolling' }))
    expect(last().props.sticky_summary).toBe(false)
    expect(screen.getByText(/kept off this page, where shoppers pay/)).toBeInTheDocument()
  })

  it('changes how the checkout’s delivery and payment choices look (also in a design made before that)', async () => {
    const { user, last } = setup({ ...node('checkout_body'), props: { summary_position: 'right', sticky_summary: true } } as Element, 'template:checkout')
    const choose = async (field: string, option: string) => {
      await user.click(screen.getByRole('combobox', { name: field }))
      await user.click(await screen.findByRole('option', { name: option }))
    }
    expect(screen.getByRole('combobox', { name: 'Delivery choices' })).toHaveTextContent('Cards, one under another')
    await choose('Delivery choices', 'Cards side by side')
    expect(last().props.delivery_style).toBe('grid')
    await choose('Payment choices', 'One box with lines between')
    expect(last().props.payment_style).toBe('list')
    await choose('Boxes around each part', 'No box, only a line')
    expect(last().props.section_style).toBe('plain')
    await user.click(screen.getByRole('switch', { name: 'Show icons' }))
    expect(last().props.show_icons).toBe(true)
    expect(screen.queryByRole('group', { name: 'Chosen option colour' })).toBeNull()
    await user.click(screen.getByRole('switch', { name: 'Own colour for the chosen option' }))
    expect(last().props.accent_color).toBe('theme:primary')
    expect(screen.getByRole('group', { name: 'Chosen option colour' })).toBeInTheDocument()
  })

  it('offers the checkout its summary position and stickiness, not the cart’s switches', () => {
    setup(node('checkout_body'), 'template:checkout')
    expect(screen.getByRole('combobox', { name: 'Order summary on wide screens' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Keep the summary in view while scrolling' })).toBeChecked()
    expect(screen.queryByRole('switch', { name: 'Show the coupon box' })).toBeNull()
  })
})
