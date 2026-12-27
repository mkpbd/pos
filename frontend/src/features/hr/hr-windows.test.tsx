import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { setWindowDesigns } from '@/components/common/page-window-designs'
import { adminWindows } from '@/features/app-designs/admin-windows'
import { appPage } from '@/features/app-designs/registry'
import { RequireAuth } from '@/features/auth/components/route-guards'
import { EmployeeFormDialog } from '@/features/hr/components/employee-form'
import { LeaveRequestDialog } from '@/features/hr/components/leave-request-dialog'
import type { BuilderPage } from '@/storefront/builder/types'
import { useSessionStore } from '@/stores/session-store'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { payrollAdmin } from './payroll-test-data'
import { employeeDetail, hrManager, paged } from './test-data'

/*
 * U5b, group 2: the windows of the HR pages with a design of their own (./components/hr-windows.design.ts).
 * How a window's marks work at all is tested with the pilot (features/app-designs/window-design.test.tsx);
 * here: each HR window is a window of its page, the employee's three blocks are parts of one form, and
 * a window sends with a design what it sends without one.
 */

const EMPLOYEE = 'window.hr.employee'
const HOLIDAY = 'window.hr.holiday'
const FOR_STAFF = 'window.hr.leave-for-staff'

const HOSTS: Record<string, string> = {
  [EMPLOYEE]: 'hr.employees',
  'window.hr.leave-company': 'hr.employees.employee',
  'window.hr.salary': 'hr.employees.employee',
  'window.hr.shift': 'hr.shifts',
  'window.hr.leave-request': 'hr.leave',
  [FOR_STAFF]: 'hr.leave.requests',
  [HOLIDAY]: 'hr.holidays',
  'window.hr.holidays-bulk': 'hr.holidays',
  'window.hr.payroll-run': 'hr.payroll',
  'window.hr.leave-type': 'hr.settings',
}

type Sent = Record<string, unknown>
type Field = Record<string, unknown>

const stored = (list: Field[]) => list.map((field) => ({ label: '', hidden: false, width: null, ...field }))
const el = (window: string, id: string, fields: Field[] = []) => ({ id: `e_${id}`, type: 'app_part', props: { part: `${window}:${id}`, fields: stored(fields) }, style: {}, translations: {} })
/** A design of the window: its parts in this order, each with what it says of its inputs and buttons. */
const design = (window: string, parts: Record<string, Field[]>) =>
  ({
    document: { id: 'd', key: `app:${window}`, title: '', version: 1, source: 'published' },
    sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements: Object.entries(parts).map(([id, fields]) => el(window, id, fields)) }] }],
    media: {},
    data: {},
  }) as unknown as BuilderPage

const me = (window?: string) => ({ ...hrManager(), app_designs: window ? { [window]: 1 } : {} })
const labels = (box: HTMLElement) => [...box.querySelectorAll('label')].map((label) => label.textContent)

/** The employee window by itself, as the list opens it for a new employee. */
function employeeWindow(payload: BuilderPage | null, refuse?: Record<string, string[]>) {
  const sent: Sent[] = []
  const fetchMock = mockApi({
    'GET /auth/me': ok(me(payload ? EMPLOYEE : undefined)),
    [`GET /app-designs/${EMPLOYEE}`]: () => (payload ? ok(payload) : fail(500, 'SERVER_ERROR')),
    'GET /hr/departments': ok([]),
    'GET /hr/designations': ok([]),
    'POST /hr/employees': (init) => {
      sent.push(JSON.parse(String(init.body)) as Sent)
      return refuse ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', refuse) : ok(employeeDetail({ id: 'e-5', name: 'Nasima Khatun' }))
    },
  })
  renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: <EmployeeFormDialog open onClose={() => {}} /> }] }], '/hr/employees')
  const asked = () => fetchMock.mock.calls.filter(([input]) => String(input).includes('/app-designs/')).length
  return { sent, asked }
}

async function saveNasima(sent: Sent[]): Promise<Sent> {
  const user = userEvent.setup()
  const box = await screen.findByRole('dialog')
  await user.type(await within(box).findByRole('textbox', { name: 'Name' }), 'Nasima Khatun')
  await user.type(within(box).getByRole('textbox', { name: /^(Phone|Mobile number)$/ }), '01711000005')
  await user.click(within(box).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  return sent[0]!
}

beforeEach(() => {
  localStorage.clear()
  useSessionStore.setState({ activeBranchId: 'b-1' })
  setWindowDesigns(adminWindows)
})
afterEach(() => {
  // The tests of the pages run with the designs of windows switched on (test/designed.ts), or not at all.
  setWindowDesigns(process.env.DESIGNED ? adminWindows : null)
})

describe('the windows of the HR pages (U5b, group 2)', () => {
  it('each is a window of the page it is opened from, with a title, buttons, and a block that is needed', () => {
    for (const [id, host] of Object.entries(HOSTS)) {
      const window = appPage(id)
      expect(window?.window, id).toEqual({ page: host })
      expect(window?.route, id).toBe(appPage(host)?.route)
      const { header, footer, page, ...blocks } = window!.parts
      expect(header?.required && footer?.required && page?.whole, id).toBe(true)
      expect(Object.keys(footer!.fields ?? {}), id).toEqual(['cancel', 'submit'])
      expect(Object.values(blocks).some((block) => block.required), id).toBe(true)
    }
  })

  it('the employee window without a design is the window as it was built: no request, nothing of a design', async () => {
    const { asked } = employeeWindow(null)
    const box = await screen.findByRole('dialog', { name: 'New employee' })
    expect(box.querySelector('[data-b], .app-design, .app-design-rest, [data-builder-item]')).toBeNull()
    expect([...box.children].map((child) => child.getAttribute('data-slot') ?? child.tagName.toLowerCase())).toEqual(['dialog-header', 'form', 'dialog-footer', 'dialog-close'])
    // Its three blocks, each a heading and its inputs, in the one form.
    const form = box.querySelector('form#employee-form')!
    expect([...form.children].map((child) => child.tagName.toLowerCase())).toEqual(['p', 'h3', 'div', 'h3', 'div', 'h3', 'div'])
    expect([...form.querySelectorAll('h3')].map((heading) => heading.textContent)).toEqual(['Personal', 'Job', 'Salary payment'])
    expect(labels(box).slice(0, 4)).toEqual(['Name', 'Name in Bangla', 'Phone', 'E-mail'])
    expect(asked()).toBe(0)
  })

  it('the employee window with a design has its words and order, block by block, and sends what it sends without one', async () => {
    const plain = employeeWindow(null)
    const without = await saveNasima(plain.sent)
    cleanup()

    const designed = employeeWindow(
      design(EMPLOYEE, {
        header: [],
        // The job first, then the person: a whole block is moved.
        job: [{ id: 'heading', label: 'Where and since when' }, { id: 'confirmed_on', hidden: true }],
        personal: [{ id: 'phone', label: 'Mobile number', help: 'Eleven digits' }, { id: 'name' }, { id: 'name_bn', hidden: true }, { id: 'nid', hidden: true }],
        pay: [{ id: 'notes', hidden: true }],
        footer: [{ id: 'submit' }, { id: 'cancel', label: 'Close' }],
      }),
    )
    const box = await screen.findByRole('dialog', { name: 'New employee' })
    await within(box).findByRole('textbox', { name: 'Mobile number' })
    expect(box.querySelectorAll('.b-app-part')).toHaveLength(5)
    expect([...box.querySelectorAll('h3')].map((heading) => heading.textContent)).toEqual(['Where and since when', 'Personal', 'Salary payment'])
    expect(within(box).getByText('Eleven digits')).toBeInTheDocument()
    // The phone comes before the name, as the design has them; the e-mail, which it does not name, stays after the phone.
    const personal = labels(within(box).getByRole('heading', { name: 'Personal' }).closest<HTMLElement>('.b-app-part')!)
    expect(personal.slice(0, 3)).toEqual(['Mobile number', 'E-mail', 'Name'])
    for (const left of ['Name in Bangla', 'NID number', 'Confirmation date', 'Notes']) expect(labels(box), left).not.toContain(left)
    expect(within(box).getAllByRole('button', { name: 'Close' })).toHaveLength(2)

    expect(await saveNasima(designed.sent)).toEqual(without)
    expect(without).toMatchObject({ branch_id: 'b-1', name: 'Nasima Khatun', name_bn: null, phone: '01711000005', nid: null, confirmed_on: null, notes: null, employment_type: 'permanent', payment_method: 'cash', status: 'active', user_id: null })
  })

  it('the employee window shows an input its design leaves out once the server refuses it, in the block it belongs to', async () => {
    const { sent } = employeeWindow(design(EMPLOYEE, { header: [], personal: [{ id: 'nid', hidden: true }], job: [], pay: [], footer: [] }), { nid: ['This NID is on another employee.'] })
    const box = await screen.findByRole('dialog', { name: 'New employee' })
    await within(box).findByRole('textbox', { name: 'Name' })
    expect(within(box).queryByRole('textbox', { name: 'NID number' })).toBeNull()
    await saveNasima(sent)
    const nid = await within(box).findByRole('textbox', { name: 'NID number' })
    expect(nid).toHaveAttribute('aria-invalid', 'true')
    expect(within(box).getByText('This NID is on another employee.')).toBeInTheDocument()
  })

  it('the employee window is the window as it was built when its design lacks a block it needs', async () => {
    employeeWindow(design(EMPLOYEE, { header: [], personal: [{ id: 'nid', hidden: true }], pay: [], footer: [] }))
    const box = await screen.findByRole('dialog', { name: 'New employee' })
    expect(await within(box).findByRole('textbox', { name: 'NID number' })).toBeInTheDocument()
    expect(box.querySelector('[data-b]')).toBeNull()
  })

  it('the holiday window, opened on its page, has its design and sends the same', async () => {
    const user = userEvent.setup()
    const sent: Sent[] = []
    mockApi({
      'GET /auth/me': ok(me(HOLIDAY)),
      [`GET /app-designs/${HOLIDAY}`]: ok(design(HOLIDAY, { header: [], form: [{ id: 'name', label: 'Occasion' }, { id: 'date' }, { id: 'branch_id', hidden: true }], footer: [{ id: 'cancel', label: 'Not now' }] })),
      'GET /branches': paged([]),
      'GET /hr/holidays': ok([]),
      'POST /hr/holidays': (init) => {
        sent.push(JSON.parse(String(init.body)) as Sent)
        return ok({ id: 'h-1', date: '2026-01-01', name: 'New Year', branch_id: null, branch: null })
      },
    })
    renderRoutes(routes, '/hr/holidays')
    await user.click(await screen.findByRole('button', { name: 'Add holiday' }))
    const box = await screen.findByRole('dialog', { name: 'Add holiday' })
    await user.type(await within(box).findByRole('textbox', { name: 'Occasion' }), 'New Year')
    expect(labels(box)).toEqual(['Occasion', 'Date'])
    expect(within(box).getByRole('button', { name: 'Not now' })).toBeInTheDocument()
    await user.click(within(box).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({ date: expect.stringMatching(/^\d{4}-01-01$/), name: 'New Year', branch_id: null })
  })

  it('on the page builder’s canvas of a window it stands open on its page, with its inputs', async () => {
    // The canvas of the payroll run: the page mounts that window only when it is asked for.
    setWindowDesigns({ ...adminWindows, open: (id) => id === 'window.hr.payroll-run' })
    mockApi({ 'GET /auth/me': ok(payrollAdmin()), 'GET /branches': paged([]), 'GET /hr/payroll-runs': paged([]) })
    renderRoutes(routes, '/hr/payroll')
    expect(await within(await screen.findByRole('dialog', { name: 'New run' })).findByLabelText('Month')).toBeInTheDocument()
    cleanup()

    // The employee and the leave request are drawn when they open: on their canvas they are drawn at once.
    setWindowDesigns({ ...adminWindows, open: (id) => id === EMPLOYEE || id === FOR_STAFF })
    mockApi({ 'GET /auth/me': ok(me()), 'GET /hr/departments': ok([]), 'GET /hr/designations': ok([]), 'GET /hr/leave-types': ok([]), 'GET /hr/employees': paged([]) })
    const closed = (
      <>
        <EmployeeFormDialog open={false} onClose={() => {}} />
        <LeaveRequestDialog window={FOR_STAFF} open={false} forStaff onClose={() => {}} />
        <LeaveRequestDialog window="window.hr.leave-request" open={false} onClose={() => {}} />
      </>
    )
    renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: closed }] }], '/hr/employees')
    expect(await within(await screen.findByRole('dialog', { name: 'New employee' })).findByRole('textbox', { name: 'Name' })).toBeInTheDocument()
    expect(await within(await screen.findByRole('dialog', { name: 'Request for staff' })).findByRole('combobox', { name: 'Employee' })).toBeInTheDocument()
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    cleanup()

    // A leave type is edited when it is chosen: on the canvas none is, and the inputs are there all the same.
    setWindowDesigns({ ...adminWindows, open: (id) => id === 'window.hr.leave-type' })
    mockApi({
      'GET /auth/me': ok(payrollAdmin()),
      'GET /branches': paged([]),
      'GET /hr/leave-types': ok([]),
      'GET /hr/settings': ok({ weekly_off_days: [5], work_starts_at: '09:00', work_hours_per_day: '8.00', late_after_minutes: 15, half_day_after_minutes: 240, earned_leave_days_per: 18, branches: [] }),
    })
    renderRoutes(routes, '/hr/settings')
    expect(await within(await screen.findByRole('dialog', { name: 'New leave type' })).findByRole('textbox', { name: 'Code' })).toBeInTheDocument()
  })

  it('the leave request is one window on two pages: only the page that names it for an employee has the input for the employee', async () => {
    mockApi({
      'GET /auth/me': ok(me(FOR_STAFF)),
      [`GET /app-designs/${FOR_STAFF}`]: ok(design(FOR_STAFF, { header: [], form: [{ id: 'employee_id', label: 'For whom' }], footer: [] })),
      'GET /hr/leave-types': ok([]),
      'GET /hr/employees': paged([]),
    })
    renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: <LeaveRequestDialog window={FOR_STAFF} open forStaff onClose={() => {}} /> }] }], '/hr/leave/requests')
    const box = await screen.findByRole('dialog', { name: 'Request for staff' })
    expect(await within(box).findByRole('combobox', { name: 'For whom' })).toBeInTheDocument()
    expect(labels(box).slice(0, 2)).toEqual(['For whom', 'Leave type'])
    cleanup()

    // Without an id it has no design to ask for, whatever is published.
    renderRoutes([{ element: <RequireAuth />, children: [{ path: '*', element: <LeaveRequestDialog open onClose={() => {}} /> }] }], '/hr/leave')
    const own = await screen.findByRole('dialog')
    await within(own).findByRole('combobox', { name: 'Leave type' })
    expect(own.querySelector('[data-b]')).toBeNull()
    expect(within(own).queryByRole('combobox', { name: /Employee|For whom/ })).toBeNull()
  })
})
