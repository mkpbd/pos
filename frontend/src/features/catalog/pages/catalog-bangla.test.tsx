import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { CATALOG_MANAGER_PERMISSIONS, makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2b: the catalog tabs, a record dialog and the attribute dictionary in Bangla. */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: toastError, message: vi.fn() }) }
})

const manager = () => makeCurrentUser({ permissions: [...CATALOG_MANAGER_PERMISSIONS, 'attributes.manage'] })
const category = (id: string, name: string, parent_id: string | null = null) => ({ id, name, parent_id, sort_order: 0, description: null, is_active: true })

beforeEach(() => {
  toastError.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Catalog in Bangla (BN2b)', () => {
  it('shows the tabs, a record dialog and attributes in Bangla, and a refused category in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /categories': ok([category('c-1', 'Food'), category('c-2', 'Snacks', 'c-1')]),
      'GET /brands': ok([]),
      'GET /units': ok([
        { id: 'u-pcs', name: 'Piece', code: 'pcs', allow_decimal: false, base_unit_id: null, conversion_factor: null, is_active: true },
        { id: 'u-box', name: 'Carton', code: 'ctn', allow_decimal: false, base_unit_id: 'u-pcs', conversion_factor: '12.000000', is_active: false },
      ]),
      'GET /tax-rates': ok([]),
      'GET /attributes': ok([{ id: 'a-1', name: 'Colour', slug: 'colour', display: 'swatch', is_filterable: true, sort_order: 0, values: [{ id: 'av-1', value: 'Red', swatch_hex: '#dd0000', sort_order: 0 }] }]),
      'PATCH /categories/c-2': fail(422, 'CATEGORY_CYCLE', 'A category cannot be placed under itself or one of its subcategories.'),
    })
    renderRoutes(routes, '/catalog')

    expect(await screen.findByRole('heading', { name: 'ক্যাটালগ' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'ভ্যাটের হার' })).toBeInTheDocument()
    expect(await screen.findByRole('columnheader', { name: 'অবস্থা' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Snacks সম্পাদনা' }))
    const dialog = await screen.findByRole('dialog', { name: 'Snacks সম্পাদনা' })
    expect(within(dialog).getByLabelText('মূল ক্যাটাগরি')).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'পরিবর্তন সেভ করুন' }))
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(bn['errors.CATEGORY_CYCLE']))
    await user.click(within(dialog).getByRole('button', { name: 'বাতিল' }))

    await user.click(screen.getByRole('tab', { name: 'একক' }))
    expect(await screen.findByText('1 ctn = 12 pcs')).toBeInTheDocument()
    expect(screen.getByText('মূল একক')).toBeInTheDocument()
    // In the Status column, and next to the name for phones (CSS shows one of them).
    expect(screen.getAllByText('বন্ধ').length).toBeGreaterThan(0)
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('tab', { name: 'অ্যাট্রিবিউট' }))
    expect(await screen.findByText('রঙের সোয়াচ')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
    await user.click(screen.getByRole('button', { name: 'নতুন অ্যাট্রিবিউট' }))
    const form = await screen.findByRole('dialog', { name: 'নতুন অ্যাট্রিবিউট' })
    await user.click(within(form).getByRole('button', { name: 'অ্যাট্রিবিউট তৈরি করুন' }))
    expect(await within(form).findByText('আবশ্যক।')).toBeInTheDocument()
    expect(englishLeftovers(screenText(form))).toEqual([])
  })
})
