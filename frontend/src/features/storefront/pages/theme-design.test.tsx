import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { appPage } from '@/features/app-designs/registry'
import type { BuilderPage } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* U6, sixth group: designs of store settings and theme that name, move and leave out what the pages mark. */

type Field = { id: string; label?: string; hidden?: boolean }
const design = (page: string, of: Record<string, Field[]>, without: string[] = []) =>
  ({
    document: { id: 'd', key: `app:${page}`, title: '', version: 1, source: 'published' },
    sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements: Object.keys(appPage(page)!.parts).filter((id) => id !== 'page' && !without.includes(id)).map((id) => ({
      id: `e_${id}`, type: 'app_part', props: { part: `${page}:${id}`, fields: (of[id] ?? []).map((field) => ({ label: '', hidden: false, width: null, ...field })) }, style: {}, translations: {},
    })) }] }],
    media: {},
    data: {},
  }) as unknown as BuilderPage

const user = (page: string) => ok({ ...makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] }), app_designs: { [page]: 1 } })
const LIST = ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } })
const body = (init: RequestInit) => JSON.parse(String(init.body)) as unknown

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})

describe('a design of the store settings', () => {
  const page = 'storefront'
  const saved = { is_enabled: true, site_name: 'Green Basket', meta_description: 'Fresh food', fulfilment_store_id: null, whatsapp_number: '8801712345678', updated_at: null }

  function open(refuse?: Record<string, string[]>) {
    const sent: unknown[] = []
    mockApi({
      'GET /auth/me': user(page),
      [`GET /app-designs/${page}`]: ok(design(page, {
        details: [{ id: 'site_name', label: 'Name on the door', hidden: true }, { id: 'meta_description', hidden: true }],
        status: [{ id: 'state', hidden: true }],
        checkout: [{ id: 'checkout_postcode', hidden: true }, { id: 'checkout_notes', label: 'Note for the rider' }, { id: 'custom_fields', hidden: true }],
      })),
      'GET /storefront/settings': ok(saved),
      'GET /storefront/domains': ok([]),
      'GET /branches': LIST,
      'GET /storefront/builder/documents': LIST,
      'PATCH /storefront/settings': (init) => {
        sent.push(body(init))
        return refuse ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', refuse) : ok({ ...saved, ...(body(init) as object) })
      },
    })
    renderRoutes(routes, '/storefront')
    return sent
  }

  it('leaves out settings; what a form needs stays, and what is left out is sent as it was saved', async () => {
    const press = userEvent.setup()
    const sent = open()
    const name = await screen.findByLabelText('Name on the door')
    expect(screen.queryByLabelText('Description')).toBeNull()
    expect(screen.queryByLabelText('Postcode at checkout')).toBeNull()
    expect(screen.queryByText('Your own checkout fields')).toBeNull()
    expect(screen.getByLabelText('Note for the rider')).toBeInTheDocument()
    expect(screen.getByText('Open', { exact: true })).toBeInTheDocument()

    await press.type(name, 's')
    await press.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(() => expect(sent).toEqual([{ site_name: 'Green Baskets', meta_description: 'Fresh food' }]))
  })

  it('a setting that is left out shows once the server refuses it', async () => {
    const press = userEvent.setup()
    open({ meta_description: ['Shorter, please.'] })
    await press.type(await screen.findByLabelText('Name on the door'), 's')
    await press.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findByLabelText('Description')).toHaveAccessibleDescription(/Shorter, please\./)
  })
})

describe('a design of the theme page', () => {
  const page = 'storefront.theme'
  const settings = {
    colors: { primary: '#b45309', primary_foreground: '#ffffff', accent: '#6d28d9', accent_foreground: '#ffffff', highlight: '#2fb79a', sale: '#c2410c', heading: '#1f2937', text: '#4b5563', canvas: '#f3f7fa', surface: '#ffffff', border: '#e1e1e1', button: '#b45309', button_foreground: '#ffffff', button_hover: null, link: '#6d28d9' },
    typography: { heading_font: 'baloo', body_font: 'poppins', bangla_heading_font: null, bangla_body_font: null, bangla_line_height: 1.7, bangla_scale: 1, body_size: 16, heading_scale: 1.25, line_height: 1.5, heading_weight: 700, mobile_scale: 1, letter_spacing: 0 },
    palette: [{ name: 'Leaf', hex: '#15803d' }],
    shape: { button_style: 'pill', card_radius: 12 },
    layout: { container_width: 1170, sticky_header: true, full_width: false, size_guide_width: 'standard', header_style: 'standard', footer_style: 'columns', card_style: 'standard', hero_style: 'full', heading_case: 'normal', top_bar: 'none', product: { gallery: 'left', thumbnails: 'bottom', sticky_summary: true, details: 'tabs' } },
    preset: 'default', logo_media_id: null, logo_height: { desktop: null, mobile: null }, dark_mode: 'off', favicon_media_id: null,
    announcement: { enabled: true, text: 'Free delivery', link: '/offers', background: '#6d28d9', foreground: '#ffffff', starts_at: null, ends_at: null, translations: { bn: { text: 'ফ্রি ডেলিভারি' } } },
    footer: { about: 'Since 1998.', copyright: '© Green Basket', contact: { email: 'hello@greenbasket.test', phone: null, address: null }, social: { facebook: 'https://facebook.com/greenbasket', instagram: null, youtube: null, tiktok: null, x: null, linkedin: null }, payment_logo_media_ids: [] },
    effects: { add_to_cart: 'bump', button_feedback: true },
  }
  const draft = { settings, draft_revision: 5, has_unpublished_changes: true, draft_updated_at: null, published: null, preview_url: null, custom_css: null, has_custom_css: false }

  function open(refuse?: Record<string, string[]>) {
    const sent: { settings: typeof settings }[] = []
    mockApi({
      'GET /auth/me': user(page),
      [`GET /app-designs/${page}`]: ok(design(page, {
        colours: [{ id: 'button', label: 'Buttons' }, { id: 'title', hidden: true }, { id: 'sale', hidden: true }, { id: 'on_coloured', hidden: true }, { id: 'readability', hidden: true }],
        fonts: [{ id: 'bangla', hidden: true }, { id: 'own_fonts', hidden: true }],
        layout: [{ id: 'top_bar', hidden: true }],
        footer: [{ id: 'facebook', label: 'Our Facebook' }, { id: 'footer_email', hidden: true }, { id: 'twitter', hidden: true }],
        actions: [{ id: 'history', hidden: true }, { id: 'save', label: 'Keep it', hidden: true }, { id: 'publish', hidden: true }],
      }, ['palettes', 'store_palette', 'product'])),
      'GET /storefront/theme/draft': ok(draft),
      'GET /storefront/theme/presets': ok([]),
      'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
      'GET /media': LIST,
      'PUT /storefront/theme/draft': (init) => {
        sent.push(body(init) as (typeof sent)[number])
        return refuse ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', refuse) : ok({ ...draft, settings: sent.at(-1)!.settings, draft_revision: 6 })
      },
    })
    renderRoutes(routes, '/storefront/theme')
    return sent
  }

  it('leaves out cards, colours and inputs; all of the theme is sent, and the menu names the cards there are', async () => {
    const press = userEvent.setup()
    const sent = open()
    const copyright = await screen.findByLabelText('Copyright line')
    const colours = screen.getByTestId('role-button')
    expect(colours).toHaveTextContent('Buttons')
    for (const role of ['sale', 'primary_foreground', 'accent_foreground']) expect(screen.queryByTestId(`role-${role}`)).toBeNull()
    expect(colours.compareDocumentPosition(screen.getByTestId('role-primary')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const gone of ['Bangla text', 'Top bar', 'Contact e-mail', 'X (Twitter)']) expect(screen.queryByText(gone)).toBeNull()
    expect(screen.getByLabelText('Our Facebook')).toHaveValue('https://facebook.com/greenbasket')
    expect(screen.queryByRole('button', { name: 'History' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument()

    const menu = within(screen.getByRole('navigation', { name: 'Parts of the theme' }))
    expect(menu.getByText('Colours')).toBeInTheDocument()
    for (const gone of ['Colour palettes', 'Product page']) expect(menu.queryByText(gone)).toBeNull()

    await press.type(copyright, ' 2027')
    await press.click(screen.getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]!.settings).toEqual({ ...settings, footer: { ...settings.footer, copyright: '© Green Basket 2027' } })
  })

  it('what is left out shows once the server refuses it, with the group it stands in', async () => {
    const press = userEvent.setup()
    open({ 'settings.colors.primary_foreground': ['Not this colour.'], 'settings.typography.bangla_scale': ['Not this size.'], 'settings.layout.top_bar': ['Not this bar.'], 'settings.footer.contact.email': ['Not this address.'], 'settings.footer.social.x': ['Not this link.'] })
    await press.type(await screen.findByLabelText('Copyright line'), ' 2027')
    await press.click(screen.getByRole('button', { name: 'Keep it' }))
    for (const said of ['Not this colour.', 'Not this size.', 'Not this bar.', 'Not this address.', 'Not this link.']) expect(await screen.findByText(said)).toBeInTheDocument()
    expect(screen.getByTestId('role-primary_foreground')).toBeInTheDocument()
    expect(screen.queryByTestId('role-sale')).toBeNull()

    const email = screen.getByLabelText('Contact e-mail')
    await press.type(email, 'x')
    expect(screen.getByLabelText('Contact e-mail')).toHaveValue('hello@greenbasket.testx')
  })
})
