import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { ThemeDocument, ThemeDraft } from '@/features/storefront/api'
import { contentWidth } from '@/features/store-builder/page-check-core'
import { toDocument, toFormValues } from '@/features/storefront/theme-form'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/*
 * FW Theme → Page width → "Full width (use the whole screen)": saved with the draft as
 * `layout.full_width`; while on, the content width is read-only (kept for when it is turned off).
 */

const settings: ThemeDocument = {
  colors: { primary: '#f59e0b', primary_foreground: '#3b2500', accent: '#6f55c2', accent_foreground: '#ffffff', highlight: '#2fb79a', sale: '#c2410c', heading: '#3d3d3d', text: '#5f6368', canvas: '#f3f7fa', surface: '#ffffff', border: '#e1e1e1', button: '#f59e0b', button_foreground: '#3b2500', button_hover: null, link: '#6f55c2' },
  typography: { heading_font: 'baloo', body_font: 'poppins', body_size: 16, heading_scale: 1.25, line_height: 1.5, heading_weight: 700, mobile_scale: 1, letter_spacing: 0 },
  palette: [],
  shape: { button_style: 'pill', card_radius: 12 },
  layout: { container_width: 1240, sticky_header: true, header_style: 'standard', footer_style: 'columns', card_style: 'standard', hero_style: 'full', heading_case: 'normal', top_bar: 'none' },
  preset: 'default',
  logo_media_id: null,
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

function serve(theme: ThemeDocument, puts: ThemeDocument[] = [], permissions = ['storefront.view', 'storefront.manage', 'storefront.publish', 'media.manage']) {
  return mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions })),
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

describe('theme form model: full width', () => {
  it('reads an older theme as off and always sends the switch', () => {
    expect(toFormValues(settings).layout.full_width).toBe(false)
    expect(toDocument(toFormValues(settings), undefined, settings).layout.full_width).toBe(false)
    const on = { ...settings, layout: { ...settings.layout, full_width: true } }
    expect(toFormValues(on).layout.full_width).toBe(true)
    expect(toDocument(toFormValues(on), undefined, on).layout).toMatchObject({ full_width: true, container_width: 1240 })
  })
})

describe('theme page: full width', () => {
  it('saves the switch with the draft; the content width is read-only while it is on and kept', async () => {
    const user = userEvent.setup()
    const puts: ThemeDocument[] = []
    serve(settings, puts)
    renderRoutes(routes, '/storefront/theme')

    const toggle = await screen.findByRole('switch', { name: 'Full width (use the whole screen)' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(toggle).toHaveAccessibleDescription(/stretch edge to edge/)
    const width = screen.getByLabelText('Content width (px)')
    expect(width).not.toHaveAttribute('readonly')
    expect(screen.getByText('960–1440')).toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(width).toHaveAttribute('readonly')
    expect(width).toHaveAttribute('aria-disabled', 'true')
    expect(width).toHaveAccessibleDescription('Used when Full width is off')

    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]!.layout).toMatchObject({ full_width: true, container_width: 1240 })

    // Off again: the number is editable and its value was kept.
    await user.click(toggle)
    expect(width).not.toHaveAttribute('readonly')
    expect(width).toHaveValue(1240)
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(puts).toHaveLength(2))
    expect(puts[1]!.layout).toMatchObject({ full_width: false, container_width: 1240 })
  })

  it('saves the size guide pop-up width with the draft (SG1)', async () => {
    const user = userEvent.setup()
    const puts: ThemeDocument[] = []
    serve(settings, puts)
    renderRoutes(routes, '/storefront/theme')

    const select = await screen.findByRole('combobox', { name: 'Size guide pop-up width' })
    expect(select).toHaveTextContent('Standard')
    expect(select).toHaveAccessibleDescription(/size guide opens on product pages/)
    await user.click(select)
    await user.click(await screen.findByRole('option', { name: 'Full screen' }))
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]!.layout).toMatchObject({ size_guide_width: 'full', full_width: false })
  })

  it('cannot be changed without storefront.manage', async () => {
    serve({ ...settings, layout: { ...settings.layout, full_width: true } }, [], ['storefront.view'])
    renderRoutes(routes, '/storefront/theme')

    const toggle = await screen.findByRole('switch', { name: 'Full width (use the whole screen)' })
    expect(toggle).toBeDisabled()
    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })

  it('in Bangla', async () => {
    await setAdminLocale('bn')
    serve({ ...settings, layout: { ...settings.layout, full_width: true } })
    renderRoutes(routes, '/storefront/theme')

    const toggle = await screen.findByRole('switch', { name: 'পুরো প্রস্থ (পুরো স্ক্রিন জুড়ে)' })
    expect(toggle).toHaveAccessibleDescription(/এক কিনারা থেকে আরেক কিনারা/)
    expect(screen.getByLabelText('কনটেন্টের প্রস্থ (px)')).toHaveAccessibleDescription('পুরো প্রস্থ বন্ধ থাকলে এটি ব্যবহার হয়')
  })
})

describe('builder checks: full width', () => {
  it('size pictures for the screen the content spans', () => {
    expect(contentWidth({ container_width: 1200 })).toBe(1200)
    expect(contentWidth({ container_width: 1200, full_width: false })).toBe(1200)
    expect(contentWidth({ container_width: 1200, full_width: true })).toBe(1920)
    expect(contentWidth(null)).toBe(1280)
  })
})
