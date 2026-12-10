import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { ThemeDocument, ThemeDraft } from '@/features/storefront/api'
import { toDocument, toFormValues } from '@/features/storefront/theme-form'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/*
 * L1 Theme → Branding → Logo size: the header logo height on computers and on phones (empty = the
 * header style's own size), shown once a logo is chosen, saved with the draft as `logo_height`.
 */

const LOGO = '01900000-0000-7000-8000-0000000000aa'

const settings: ThemeDocument = {
  colors: { primary: '#f59e0b', primary_foreground: '#3b2500', accent: '#6f55c2', accent_foreground: '#ffffff', highlight: '#2fb79a', sale: '#c2410c', heading: '#3d3d3d', text: '#5f6368', canvas: '#f3f7fa', surface: '#ffffff', border: '#e1e1e1', button: '#f59e0b', button_foreground: '#3b2500', button_hover: null, link: '#6f55c2' },
  typography: { heading_font: 'baloo', body_font: 'poppins', body_size: 16, heading_scale: 1.25, line_height: 1.5, heading_weight: 700, mobile_scale: 1, letter_spacing: 0 },
  palette: [],
  shape: { button_style: 'pill', card_radius: 12 },
  layout: { container_width: 1170, sticky_header: true, header_style: 'standard', footer_style: 'columns', card_style: 'standard', hero_style: 'full', heading_case: 'normal', top_bar: 'none' },
  preset: 'default',
  logo_media_id: LOGO,
  logo_height: { desktop: null, mobile: null },
  favicon_media_id: null,
  announcement: { enabled: false, text: null, link: null, background: '#6f55c2', foreground: '#ffffff', starts_at: null, ends_at: null },
  footer: { about: null, copyright: null, contact: { email: null, phone: null, address: null }, social: { facebook: null, instagram: null, youtube: null, tiktok: null, x: null, linkedin: null }, payment_logo_media_ids: [] },
}

const draft = (theme: ThemeDocument, overrides: Partial<ThemeDraft> = {}): ThemeDraft => ({
  settings: theme,
  draft_revision: 5,
  has_unpublished_changes: false,
  draft_updated_at: null,
  published: { version_id: 'v-2', number: 2, published_at: '2026-11-10T10:00:00Z' },
  preview_url: null,
  custom_css: null,
  has_custom_css: false,
  ...overrides,
})

const logoItem = { id: LOGO, url: '/storage/media/logo.png', srcset: '', width: 200, height: 100, alt: null, original_name: 'logo.png', mime_type: 'image/png', size: 1000, created_at: null }
const media = (_init: RequestInit, url: URL) => ok((url.searchParams.get('ids') ?? '').includes(LOGO) ? [logoItem] : [], { pagination: { current_page: 1, per_page: 100, total: 1, last_page: 1 } })
const body = (init: RequestInit) => JSON.parse(String(init.body ?? '{}')) as { revision: number; settings: ThemeDocument }

function serve(theme: ThemeDocument, puts: ThemeDocument[] = []) {
  return mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish', 'media.manage'] })),
    'GET /storefront/theme/presets': ok([]),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'GET /media': media,
    'GET /storefront/theme/draft': ok(draft(theme)),
    'PUT /storefront/theme/draft': (init) => {
      puts.push(body(init).settings)
      return ok(draft(body(init).settings, { draft_revision: 6, has_unpublished_changes: true }))
    },
  })
}

afterEach(async () => {
  vi.restoreAllMocks()
  await resetAdminLocale()
})

describe('theme form model: logo height', () => {
  it('reads absent or invalid heights as today’s size and always sends the group', () => {
    const { logo_height: _omit, ...before } = settings
    expect(toFormValues(before).logo_height).toEqual({ desktop: null, mobile: null })
    expect(toFormValues({ ...settings, logo_height: { desktop: 161, mobile: 40.5 } }).logo_height).toEqual({ desktop: null, mobile: null })
    const values = toFormValues({ ...settings, logo_height: { desktop: 120, mobile: 64 } })
    expect(values.logo_height).toEqual({ desktop: 120, mobile: 64 })
    expect(toDocument(values, undefined, settings).logo_height).toEqual({ desktop: 120, mobile: 64 })
    expect(toDocument(toFormValues(before), undefined, before).logo_height).toEqual({ desktop: null, mobile: null })
  })
})

describe('theme page: logo size', () => {
  it('is offered only once a logo is chosen', async () => {
    serve({ ...settings, logo_media_id: null })
    renderRoutes(routes, '/storefront/theme')

    await screen.findByText('Branding')
    expect(screen.queryByTestId('logo-size')).not.toBeInTheDocument()
  })

  it('saves the heights into the draft; Reset to default clears them', async () => {
    const user = userEvent.setup()
    const puts: ThemeDocument[] = []
    serve(settings, puts)
    renderRoutes(routes, '/storefront/theme')

    const group = await screen.findByTestId('logo-size')
    expect(within(group).getByText('Logo size')).toBeInTheDocument()
    const reset = within(group).getByRole('button', { name: 'Reset to default' })
    expect(reset).toBeDisabled()
    const desktop = within(group).getByLabelText('Height on computers')
    const mobile = within(group).getByLabelText('Height on phones')
    expect(desktop).toHaveValue(null)
    expect(within(group).getByText('24–160 px')).toBeInTheDocument()
    expect(within(group).getByText('24–96 px')).toBeInTheDocument()

    await user.type(desktop, '120')
    await user.type(mobile, '64')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]!.logo_height).toEqual({ desktop: 120, mobile: 64 })

    await user.click(reset)
    expect(desktop).toHaveValue(null)
    expect(mobile).toHaveValue(null)
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(puts).toHaveLength(2))
    expect(puts[1]!.logo_height).toEqual({ desktop: null, mobile: null })
  })

  it('refuses a height outside its range', async () => {
    const user = userEvent.setup()
    const puts: ThemeDocument[] = []
    serve(settings, puts)
    renderRoutes(routes, '/storefront/theme')

    const group = await screen.findByTestId('logo-size')
    const mobile = within(group).getByLabelText('Height on phones')
    await user.type(mobile, '97')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(mobile).toHaveAttribute('aria-invalid', 'true'))
    expect(puts).toHaveLength(0)
  })

  it('in Bangla', async () => {
    await setAdminLocale('bn')
    serve(settings)
    renderRoutes(routes, '/storefront/theme')

    const group = await screen.findByTestId('logo-size')
    expect(within(group).getByText('লোগোর আকার')).toBeInTheDocument()
    expect(within(group).getByLabelText('কম্পিউটারে উচ্চতা')).toBeInTheDocument()
    expect(within(group).getByLabelText('ফোনে উচ্চতা')).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: 'ডিফল্টে ফেরান' })).toBeInTheDocument()
  })
})
