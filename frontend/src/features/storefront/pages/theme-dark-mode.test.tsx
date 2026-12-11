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
 * D1 Theme → Dark mode: off / follow the shopper's phone / let shoppers switch, saved with the draft
 * as `dark_mode`, with a preview of the derived dark colours and their readability checks.
 */

const settings: ThemeDocument = {
  colors: { primary: '#f59e0b', primary_foreground: '#3b2500', accent: '#6f55c2', accent_foreground: '#ffffff', highlight: '#2fb79a', sale: '#c2410c', heading: '#3d3d3d', text: '#5f6368', canvas: '#f3f7fa', surface: '#ffffff', border: '#e1e1e1', button: '#f59e0b', button_foreground: '#3b2500', button_hover: null, link: '#6f55c2' },
  typography: { heading_font: 'baloo', body_font: 'poppins', body_size: 16, heading_scale: 1.25, line_height: 1.5, heading_weight: 700, mobile_scale: 1, letter_spacing: 0 },
  palette: [],
  shape: { button_style: 'pill', card_radius: 12 },
  layout: { container_width: 1170, sticky_header: true, header_style: 'standard', footer_style: 'columns', card_style: 'standard', hero_style: 'full', heading_case: 'normal', top_bar: 'none' },
  preset: 'default',
  logo_media_id: null,
  logo_height: { desktop: null, mobile: null },
  dark_mode: 'off',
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

const body = (init: RequestInit) => JSON.parse(String(init.body ?? '{}')) as { revision: number; settings: ThemeDocument }

function serve(theme: ThemeDocument, puts: ThemeDocument[] = []) {
  return mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish', 'media.manage'] })),
    'GET /storefront/theme/presets': ok([]),
    'GET /storefront/fonts': ok({ fonts: [], limit: 4, max_bytes: 512000 }),
    'GET /media': ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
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

describe('theme form model: dark mode', () => {
  it('reads an absent or unknown mode as the shoppers\' switch (the server default) and always sends it', () => {
    const { dark_mode: _omit, ...before } = settings
    expect(toFormValues(before).dark_mode).toBe('toggle')
    expect(toFormValues({ ...settings, dark_mode: 'night' as never }).dark_mode).toBe('toggle')
    expect(toDocument(toFormValues(before), undefined, before).dark_mode).toBe('toggle')
    for (const mode of ['auto', 'toggle', 'off'] as const) expect(toDocument(toFormValues({ ...settings, dark_mode: mode }), undefined, settings).dark_mode).toBe(mode)
  })
})

describe('theme page: dark mode', () => {
  it('saves the choice into the draft and previews the dark colours with their checks', async () => {
    const user = userEvent.setup()
    const puts: ThemeDocument[] = []
    serve(settings, puts)
    renderRoutes(routes, '/storefront/theme')

    const card = await screen.findByTestId('dark-mode-card')
    expect(within(card).getByText('Your store is always light, as it is now.')).toBeInTheDocument()
    expect(within(card).queryByTestId('dark-mode-preview')).not.toBeInTheDocument()

    await user.click(within(card).getByRole('combobox', { name: 'Dark mode' }))
    await user.click(await screen.findByRole('option', { name: 'Let shoppers switch' }))
    expect(within(card).getByText(/sun \/ moon button/)).toBeInTheDocument()
    const preview = within(card).getByTestId('dark-mode-preview')
    const checks = within(preview).getByRole('list', { name: 'Dark colour checks' })
    expect(within(checks).getAllByRole('listitem')).toHaveLength(5)
    expect(within(checks).getAllByText('AA pass')).toHaveLength(5)
    expect(within(checks).queryByText('Below AA')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]!.dark_mode).toBe('toggle')

    await user.click(within(card).getByRole('combobox', { name: 'Dark mode' }))
    await user.click(await screen.findByRole('option', { name: 'Follow the shopper’s phone' }))
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(puts).toHaveLength(2))
    expect(puts[1]!.dark_mode).toBe('auto')
  })

  it('in Bangla', async () => {
    await setAdminLocale('bn')
    serve({ ...settings, dark_mode: 'auto' })
    renderRoutes(routes, '/storefront/theme')

    const card = await screen.findByTestId('dark-mode-card')
    expect(within(card).getAllByText('ডার্ক মোড').length).toBeGreaterThan(0)
    expect(within(card).getByRole('combobox', { name: 'ডার্ক মোড' })).toHaveTextContent('ক্রেতার ফোন অনুযায়ী')
    expect(within(card).getByText('আপনার গাঢ় রং')).toBeInTheDocument()
    expect(within(card).getByRole('list', { name: 'গাঢ় রঙের পাঠযোগ্যতা যাচাই' })).toBeInTheDocument()
  })
})
