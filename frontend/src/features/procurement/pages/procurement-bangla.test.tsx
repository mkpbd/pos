import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { manager, requisition } from '@/features/procurement/test-data'

/** BN2b: requisitions (list and an approver's view) and RFQs in Bangla, with no English UI words left. */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))
afterEach(() => resetAdminLocale())

describe('Procurement in Bangla (BN2b)', () => {
  it('lists requisitions with Bangla statuses, tabs and headers', async () => {
    await setAdminLocale('bn')
    mockApi({ 'GET /auth/me': ok(manager()), 'GET /purchasing/requisitions': paged([requisition()]) })
    renderRoutes(routes, '/purchasing/requisitions')

    const row = (await screen.findByRole('link', { name: 'PR-000004' })).closest('tr') as HTMLElement
    expect(within(row).getByText('অনুমোদনের অপেক্ষায়')).toBeInTheDocument()
    expect(within(row).getByText('ম্যানেজারের অনুমোদন')).toBeInTheDocument()
    expect(within(row).getByText('৳25,000.00')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'কেনাকাটা' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'সব' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'অনুরোধকারী' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'নতুন ক্রয় অনুরোধ' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it("shows an approver's requisition in Bangla and a refused rejection in Bangla", async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /purchasing/requisitions/pr-1': ok(requisition()),
      'POST /purchasing/requisitions/pr-1/reject': fail(422, 'REQUISITION_LOCKED', 'Requisition PR-000004 is approved and can no longer be edited.'),
    })
    renderRoutes(routes, '/purchasing/requisitions/pr-1')

    expect(await screen.findByRole('heading', { name: 'PR-000004' })).toBeInTheDocument()
    expect(screen.getByText('অপেক্ষায় আছে: ম্যানেজারের অনুমোদন')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'চাওয়া পণ্য' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'ক্রয় অনুরোধের ইতিহাস' })).toHaveTextContent('অনুমোদনের জন্য পাঠানো হয়েছে')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: 'নামঞ্জুর' }))
    const dialog = await screen.findByRole('dialog', { name: 'PR-000004 নামঞ্জুর করুন' })
    await user.click(within(dialog).getByRole('button', { name: 'ক্রয় অনুরোধ নামঞ্জুর করুন' }))
    expect(within(dialog).getByText('একটি কারণ লিখুন।')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('কারণ'), 'Budget is over')
    await user.click(within(dialog).getByRole('button', { name: 'ক্রয় অনুরোধ নামঞ্জুর করুন' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(bn['errors.REQUISITION_LOCKED'])
    expect(englishLeftovers(screenText(dialog).replace('Budget is over', ''))).toEqual([])
  })

  it('lists RFQs in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /purchasing/rfqs': paged([{ id: 'rfq-1', number: 'RFQ-000002', title: 'Rice for Eid', status: 'sent', reply_by: '2026-11-15', quote_count: 1, supplier_count: 2, requisition: null }]),
    })
    renderRoutes(routes, '/purchasing/rfqs')

    const row = (await screen.findByRole('link', { name: 'RFQ-000002' })).closest('tr') as HTMLElement
    expect(within(row).getByText('পাঠানো হয়েছে')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'নতুন RFQ' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'কোটেশন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})
