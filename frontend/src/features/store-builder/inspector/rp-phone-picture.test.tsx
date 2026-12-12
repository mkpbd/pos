import { useState } from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { Column, Element, Section } from '@/storefront/builder/types'
import { ADMIN_PERMISSIONS, makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderWithQuery } from '@/test/utils'
import { buildElement } from './create-element'
import { Inspector, type BuilderContent, type BuilderNode, type ElementsMetadata } from './index'
import { preloadInspectorForms } from './lazy-forms'
import { validateNode } from './validate'

/*
 * RP: the image form's optional phone picture — chosen from the library, removed again (the key
 * is dropped), checked like the main picture, in Bangla too.
 */

beforeAll(() => preloadInspectorForms())

vi.mock('@/features/content/components/rich-text-editor', () => ({
  RichTextEditor: () => null,
}))

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const MAIN = '0b6f2e3c-1a2b-4c3d-8e9f-0123456789ab'
const PHONE = '1b6f2e3c-1a2b-4c3d-8e9f-0123456789ab'
const media = (id: string, alt: string) => ({ id, url: `/m/${id}.jpg`, srcset: '', width: 800, height: 600, alt, original_name: `${alt}.jpg`, mime_type: 'image/jpeg', size: 1, created_at: null })
const pagination = { pagination: { current_page: 1, per_page: 100, total: 2, last_page: 1 } }

const image = (props: Record<string, unknown> = {}) => {
  const base = buildElement('image', registry, new Set())!
  return { ...base, id: 'e_test01', props: { ...base.props, media_id: MAIN, ...props } } as unknown as Element
}

function setup(initial: Element) {
  const onChange = vi.fn()
  function Harness() {
    const [current, setCurrent] = useState<BuilderNode>(initial)
    const content: BuilderContent = {
      schema_version: 1,
      sections: [{
        id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {},
        columns: [{ id: 'c_sec001', type: 'column', width: { base: 100 }, style: {}, elements: [current as Element] } as Column],
      } as Section],
    }
    return (
      <Inspector
        content={content}
        node={current}
        document={{ id: 'd-1', kind: 'page', key: 'home', title: 'Home', path: '/', published: null }}
        registry={registry}
        locales={['en']}
        errors={[]}
        device="desktop"
        theme={{ colors: { primary: '#0f766e', canvas: '#ffffff' } }}
        onChange={(next, opts) => {
          onChange(next, opts)
          setCurrent(next)
        }}
        onCommand={() => {}}
      />
    )
  }
  mockApi({
    // AC0: the media library is browsed by the builder's editors (storefront.manage; uploads need media.manage).
    'GET /auth/me': ok(makeCurrentUser({ permissions: [...ADMIN_PERMISSIONS, 'storefront.view', 'storefront.manage', 'media.manage'] })),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
    'GET /storefront/theme': ok({ settings: { colors: { primary: '#0f766e' } }, custom_css: null, has_custom_css: false, updated_at: null }),
    'GET /media': ok([media(MAIN, 'Wide jars'), media(PHONE, 'Tall jars')], pagination),
  })
  const user = userEvent.setup()
  renderWithQuery(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  )
  return { user, last: () => onChange.mock.calls.at(-1)?.[0] as Element & { props: Record<string, unknown> }, opts: () => onChange.mock.calls.at(-1)?.[1] }
}

describe('image form: phone picture', () => {
  it('chooses a phone picture from the library and removes it again (the key is dropped)', async () => {
    const { user, last, opts } = setup(image())
    expect(screen.getByText('Phone picture (optional)')).toBeInTheDocument()
    expect(screen.getByText('Shown on phones instead of the picture above. Leave empty to use the same picture.')).toBeInTheDocument()

    // The main picture is set ("Change image"); the phone picture is not yet.
    await user.click(screen.getByRole('button', { name: 'Choose image' }))
    const picker = await screen.findByRole('dialog', { name: 'Choose a picture for phones' })
    await user.click(await within(picker).findByRole('button', { name: 'Tall jars' }))
    await user.click(within(picker).getByRole('button', { name: 'Use image' }))
    await waitFor(() => expect(last().props.mobile_media_id).toBe(PHONE))
    expect(last().props.media_id).toBe(MAIN)
    // The editor learns the picture right away (the canvas shows it without a round trip).
    expect(opts()?.media?.[PHONE]).toMatchObject({ id: PHONE, width: 800 })

    const removes = screen.getAllByRole('button', { name: 'Remove' })
    await user.click(removes[removes.length - 1]!)
    expect(last().props).not.toHaveProperty('mobile_media_id')
    expect(last().props.media_id).toBe(MAIN)
  })

  it('validation: a phone picture that is not from the library is a problem; none or a library id is fine', () => {
    const paths = (props: Record<string, unknown>) => validateNode(image(props) as BuilderNode).map((p) => p.path)
    expect(paths({ mobile_media_id: 'nope' })).toEqual(['props.mobile_media_id'])
    expect(paths({})).toEqual([])
    expect(paths({ mobile_media_id: null })).toEqual([])
    expect(paths({ mobile_media_id: PHONE })).toEqual([])
  })

  it('Bangla labels', async () => {
    await setAdminLocale('bn')
    try {
      setup(image())
      expect(await screen.findByText('ফোনের ছবি (ঐচ্ছিক)')).toBeInTheDocument()
      expect(screen.getByText('ফোনে উপরের ছবির বদলে এটি দেখানো হবে। একই ছবি রাখতে খালি রাখুন।')).toBeInTheDocument()
    } finally {
      resetAdminLocale()
    }
  })
})
