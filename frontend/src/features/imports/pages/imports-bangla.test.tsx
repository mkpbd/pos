import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN2b: import history, the new import wizard and one import in Bangla. Column help and row errors are server text (BN4). */

const importer = () => makeCurrentUser({ permissions: ['branches.view', 'customers.view', 'customers.manage'] })
const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const customerType = {
  type: 'customers', label: 'Customers', permission: 'customers.manage', max_rows: 20000,
  columns: [{ key: 'name', label: 'Name', required: true, example: 'Salma Begum', help: 'Full name' }],
}
const base = {
  id: 'imp-1', type: 'customers', file_name: 'customers.xlsx', rows_total: null, rows_valid: null, rows_error: null, to_create: null, to_update: null, to_skip: null,
  created: null, updated: null, skipped: null, failed_rows: null, errors: [], errors_truncated: false, options: { update_existing: true },
  created_by: { id: 'u-1', name: 'Rahim Uddin' }, created_at: '2026-11-24T04:00:00Z', validated_at: null, started_at: null, finished_at: null, message: null,
}
const validated = {
  ...base, status: 'validated', rows_total: 120, rows_valid: 117, rows_error: 3, to_create: 100, to_update: 15, to_skip: 2,
  errors: [{ row: 4, column: 'phone', message: 'The phone number is not valid.' }],
}

/** Screen text without the given parts (server-written text such as row errors and column help). */
function textWithout(root: HTMLElement, ...parts: HTMLElement[]): string {
  const copy = root.cloneNode(true) as HTMLElement
  const all = [...root.querySelectorAll('*')]
  const copies = [...copy.querySelectorAll('*')]
  for (const part of parts) copies[all.indexOf(part)]?.remove()
  return screenText(copy)
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('Imports in Bangla (BN2b)', () => {
  it('lists past imports in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(importer()),
      'GET /imports': paged([validated, { ...base, id: 'imp-2', status: 'completed', rows_total: 10, created: 8, updated: 2, failed_rows: 0 }]),
    })
    renderRoutes(routes, '/imports')

    expect(await screen.findByRole('heading', { name: 'ইমপোর্ট' })).toBeInTheDocument()
    const table = await screen.findByRole('table', { name: 'ইমপোর্ট' })
    expect(within(table).getByText('ইমপোর্টের জন্য প্রস্তুত')).toBeInTheDocument()
    expect(within(table).getByText('117 প্রস্তুত · 3 ভুলসহ')).toBeInTheDocument()
    expect(within(table).getByText('8 নতুন · 2 আপডেট')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('walks the new import in Bangla and shows a refused file in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(importer()),
      'GET /imports/types': ok([customerType]),
      'POST /imports': fail(422, 'IMPORT_EMPTY', 'The file has a header row but no data rows.'),
    })
    renderRoutes(routes, '/imports/new?type=customers')

    expect(await screen.findByRole('radio', { name: 'কাস্টমার' })).toBeChecked()
    const columns = await screen.findByRole('table', { name: 'কাস্টমার-এর কলাম' })
    expect(within(columns).getByRole('columnheader', { name: 'কী লিখবেন' })).toBeInTheDocument()
    expect(englishLeftovers(textWithout(screen.getByRole('main'), ...within(columns).getAllByRole('row').slice(1)))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'আপলোড করে যাচাই করুন' }))
    expect(await screen.findByText('ইমপোর্টের ফাইল বেছে নিন।')).toBeInTheDocument()
    await user.upload(screen.getByLabelText(/^ফাইল/), new File(['name\n'], 'list.csv', { type: 'text/csv' }))
    await user.click(screen.getByRole('button', { name: 'আপলোড করে যাচাই করুন' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(bn['errors.IMPORT_EMPTY'])
  })

  it('shows a checked import in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(importer()),
      'GET /imports/imp-1': ok(validated),
    })
    renderRoutes(routes, '/imports/imp-1')

    expect(await screen.findByRole('heading', { name: 'কাস্টমার ইমপোর্ট' })).toBeInTheDocument()
    const result = screen.getByLabelText('যাচাইয়ের ফলাফল')
    expect(within(result).getByText('ভুলসহ')).toBeInTheDocument()
    const errors = screen.getByRole('table', { name: 'ভুল' })
    expect(within(errors).getByRole('columnheader', { name: 'সমস্যা' })).toBeInTheDocument()
    expect(englishLeftovers(textWithout(screen.getByRole('main'), ...within(errors).getAllByRole('row').slice(1)))).toEqual([])

    await user.click(screen.getByRole('button', { name: '117টি সারি ইমপোর্ট করুন' }))
    const confirm = await screen.findByRole('alertdialog', { name: '117টি সারি ইমপোর্ট করবেন?' })
    expect(confirm).toHaveTextContent('100টি তৈরি হবে, 15টি আপডেট হবে। ভুলসহ 3টি সারি বাদ যাবে।')
    expect(englishLeftovers(screenText(confirm))).toEqual([])
  })
})
