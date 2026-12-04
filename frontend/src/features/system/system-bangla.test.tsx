import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { makeBackup, makeErrorEvent, makeFailedJob, makeStatus, platformAdmin } from '@/features/system/testing'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: System status (backend health; the platform admin's operations view and error log) in Bangla. Server messages, classes and paths stay as sent. */

const toastInfo = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, success: vi.fn(), error: vi.fn(), info: toastInfo, message: vi.fn() }) }
})

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 15, total: items.length, last_page: 1 } })

beforeEach(() => {
  toastInfo.mockReset()
  document.cookie = 'XSRF-TOKEN=t'
})
afterEach(() => resetAdminLocale())

describe('System status in Bangla (BN3a)', () => {
  it('shows backend health in Bangla', async () => {
    await setAdminLocale('bn')
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /health': ok({ status: 'ok', checks: { database: 'ok', cache: 'ok' }, app: 'Enterprise POS', environment: 'local', time: '2026-10-31T00:00:00+00:00' }),
    })
    renderRoutes(routes, '/system-status')

    expect(await screen.findByText('চালু আছে')).toBeInTheDocument()
    expect(screen.getByText('ডেটাবেস (PostgreSQL)')).toBeInTheDocument()
    expect(screen.getAllByText('ঠিক আছে')).toHaveLength(2)
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows the operations view in Bangla, and a refused backup in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(platformAdmin()),
      'GET /platform/system/status': ok(makeStatus({}, { warnings: [{ code: 'SCHEDULER_STALE', message: 'Scheduler heartbeat is 12 minutes old.' }] })),
      'GET /platform/system/backups': paged([makeBackup(), makeBackup({ id: 'bk-2', status: 'failed', file_name: null, size_bytes: null, error: 'pg_dump exited with code 1', triggered_by: 'user' })]),
      'GET /platform/system/failed-jobs': paged([makeFailedJob()]),
      'POST /platform/system/backups': fail(409, 'BACKUP_RUNNING', 'A backup is already running. Wait for it to finish.'),
    })
    renderRoutes(routes, '/system-status')

    const warnings = await screen.findByRole('region', { name: 'মনোযোগ দিন (1)' })
    expect(within(warnings).getByText('শিডিউলার চলছে না')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'সিস্টেমের স্বাস্থ্য' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'স্বাস্থ্য যাচাই' })).toHaveTextContent('ড্রাইভার database · 3টি অপেক্ষায় · 2টি ব্যর্থ')
    const backups = await screen.findByRole('table', { name: 'সাম্প্রতিক ব্যাকআপ' })
    expect(within(backups).getByText('হাতে শুরু করা')).toBeInTheDocument()
    expect(await screen.findByRole('table', { name: 'ব্যর্থ কাজ' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getAllByRole('button', { name: 'এখনই ব্যাকআপ নিন' })[0] as HTMLElement)
    const confirm = await screen.findByRole('alertdialog')
    expect(englishLeftovers(screenText(confirm))).toEqual([])
    await user.click(within(confirm).getByRole('button', { name: 'এখনই ব্যাকআপ নিন' }))
    await waitFor(() => expect(toastInfo).toHaveBeenCalledWith(bn['errors.BACKUP_RUNNING']))
  })

  it('shows the error log and one error in Bangla', async () => {
    await setAdminLocale('bn')
    // Paths and traces are data; this fixture's hold no English UI words.
    const event = makeErrorEvent({ message: 'Deadlock detected on checkout', file: 'app/Modules/Pos/Checkout.php', trace: '#0 app/Modules/Pos/Checkout.php(120): handle()' })
    mockApi({
      'GET /auth/me': ok(platformAdmin()),
      'GET /platform/system/errors': paged([event]),
      'GET /platform/system/errors/er-1': ok(event),
    })
    const { unmount } = renderRoutes(routes, '/system-status/errors')

    expect(await screen.findByRole('heading', { name: 'অ্যাপ্লিকেশন এরর' })).toBeInTheDocument()
    expect(await screen.findByRole('table', { name: 'খোলা এরর' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
    unmount()

    renderRoutes(routes, '/system-status/errors/er-1')
    expect(await screen.findByRole('heading', { name: 'স্ট্যাক ট্রেস' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'সমাধান হয়েছে' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})
