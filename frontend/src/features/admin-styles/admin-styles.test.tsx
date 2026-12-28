import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { useThemeStore } from '@/stores/theme-store'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import type { AdminStylesState } from './api'
import { BUILT_STYLES, type AdminStyles } from './types'

const PAGE = '/page-designs/styles'
const ROUND: AdminStyles = { ...BUILT_STYLES, radius: 12, light: { ...BUILT_STYLES.light, primary: '#0f766e' } }

const sheet = () => document.querySelector('style[data-admin-styles]')?.textContent ?? null

type Options = { state?: Partial<AdminStylesState>; worn?: AdminStyles | null; permissions?: string[]; more?: Parameters<typeof mockApi>[0] }
function setup(path = PAGE, { state = {}, worn = null, permissions = ['app_design.manage', 'app_design.publish'], more = {} }: Options = {}) {
  const calls: { what: string; body: Record<string, unknown> }[] = []
  let now: AdminStylesState = { settings: BUILT_STYLES, draft_revision: 0, has_unpublished_changes: false, draft_updated_at: null, published: null, ...state }
  let live = worn
  const did = (what: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    calls.push({ what, body })
    return body
  }
  mockApi({
    'GET /auth/me': () => ok({ ...makeCurrentUser({ permissions }), app_designs: {}, app_styles: live }),
    'GET /app-designs': ok([]),
    'GET /app-styles': () => ok(now),
    'GET /app-styles/versions': ok([
      { id: 'v-2', number: 2, published_at: '2026-12-27T08:00:00Z', created_by: { id: 'u', name: 'Rahima' } },
      { id: 'v-1', number: 1, published_at: '2026-12-26T08:00:00Z', created_by: null },
    ]),
    'PUT /app-styles/draft': (init) => {
      const { settings } = did('save', init)
      now = { ...now, settings, draft_revision: now.draft_revision + 1, has_unpublished_changes: true }
      return ok(now)
    },
    'POST /app-styles/publish': (init) => {
      did('publish', init)
      live = now.settings
      now = { ...now, has_unpublished_changes: false, published: { number: 1, published_at: '2026-12-28T08:00:00Z' } }
      return ok(now)
    },
    'POST /app-styles/discard': (init) => {
      did('discard', init)
      now = { ...now, settings: BUILT_STYLES, draft_revision: now.draft_revision + 1, has_unpublished_changes: false }
      return ok(now)
    },
    'POST /app-styles/versions/v-1/restore': (init) => {
      did('restore', init)
      now = { ...now, settings: ROUND, draft_revision: now.draft_revision + 1, has_unpublished_changes: true }
      return ok(now)
    },
    ...more,
  })
  return { user: userEvent.setup(), calls, ...renderRoutes(routes, path) }
}
/** The page is there once its buttons are (its title stands over the loading state too). */
const heading = () => screen.findByRole('button', { name: 'Save draft' })
const button = (name: string) => screen.getByRole('button', { name })
const confirm = async (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name }))

afterEach(() => {
  useThemeStore.setState({ theme: 'system' })
  document.documentElement.classList.remove('dark')
})

describe('the admin wears the published styles (U7)', () => {
  it('has no stylesheet of them while none are published', async () => {
    setup('/page-designs')
    await screen.findByRole('heading', { name: 'Page designs' })
    expect(sheet()).toBeNull()
  })

  it('wears them on every page, and not with ?original=1', async () => {
    const { router } = setup('/page-designs', { worn: ROUND })
    await screen.findByRole('heading', { name: 'Page designs' })
    expect(sheet()).toContain('--radius:12px;')
    await router.navigate('/page-designs?original=1')
    await waitFor(() => expect(sheet()).toBeNull())
  })

  it('leaves print sheets as they are', async () => {
    setup('/web-orders/print', { worn: ROUND, permissions: ['web_orders.view'] })
    await waitFor(() => expect(document.body.textContent).not.toBe(''))
    expect(sheet()).toBeNull()
  })
})

describe('the styles screen (U7)', () => {
  it('is reached from the page designs and needs the right to design', async () => {
    const { user, router } = setup('/page-designs')
    await user.click(await screen.findByRole('link', { name: 'Admin styles' }))
    await heading()
    expect(router.state.location.pathname).toBe(PAGE)
  })

  it('is closed without the right to design', async () => {
    setup(PAGE, { permissions: ['customers.view'] })
    expect(await screen.findByText(/app_design\.manage/)).toBeInTheDocument()
  })

  it('tries a choice on at once, saves it as a draft and publishes it', async () => {
    const { user, calls } = setup()
    await heading()
    expect(button('Save draft')).toBeDisabled()
    expect(button('Publish')).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('Corners'), '12 px')
    await user.click(within(screen.getByRole('radiogroup', { name: 'Table rows' })).getByRole('radio', { name: 'Striped' }))
    expect(sheet()).toContain('--radius:12px;')
    expect(sheet()).toContain('nth-child(even)')
    await user.click(button('Save draft'))
    expect(await screen.findByText('Draft not published')).toBeInTheDocument()
    expect(calls).toEqual([{ what: 'save', body: { revision: 0, settings: { ...BUILT_STYLES, radius: 12, table: { ...BUILT_STYLES.table, rows: 'striped' } } } }])

    // Not saved yet: publishing saves first.
    await user.selectOptions(screen.getByLabelText('Font'), 'Poppins')
    await user.click(button('Publish'))
    await confirm(user, 'Publish')
    expect(await screen.findByText('Published · version 1')).toBeInTheDocument()
    expect(calls.slice(1).map(({ what, body }) => [what, body.revision])).toEqual([['save', 1], ['publish', 2]])
  })

  it('takes its try-on off when it is left', async () => {
    const { user, router } = setup(PAGE, { state: { settings: ROUND, draft_revision: 3, has_unpublished_changes: true } })
    await heading()
    expect(sheet()).toContain('--radius:12px;')
    await user.click(screen.getByRole('radio', { name: 'Dark look' }))
    expect(document.documentElement).toHaveClass('dark')
    await router.navigate('/page-designs')
    await screen.findByRole('heading', { name: 'Page designs' })
    expect(sheet()).toBeNull()
    expect(document.documentElement).not.toHaveClass('dark')
    expect(useThemeStore.getState().theme).toBe('system')
  })

  it('asks before unsaved choices are lost', async () => {
    const { user, router } = setup()
    await heading()
    await user.selectOptions(screen.getByLabelText('Corners'), 'Square')
    void router.navigate('/page-designs')
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(PAGE)
  })

  it('says which colour cannot be read, does not show it and does not publish it', async () => {
    const { user } = setup()
    await heading()
    await user.click(screen.getByRole('button', { name: /^Text: / }))
    const field = await screen.findByLabelText(/Text.*hex/i)
    await user.type(field, '#eeeeee')
    await user.keyboard('{Escape}')
    expect(await screen.findByText(/Too weak to read/)).toBeInTheDocument()
    expect(sheet() ?? '').not.toContain('#eeeeee')
    expect(button('Publish')).toBeDisabled()
    expect(button('Save draft')).toBeEnabled()
  })

  it('shows somebody else’s newer draft, or puts this one over it', async () => {
    let theirs = false
    const saved: unknown[] = []
    const { user } = setup(PAGE, {
      more: {
        'GET /app-styles': () => ok({ settings: theirs ? ROUND : BUILT_STYLES, draft_revision: theirs ? 5 : 0, has_unpublished_changes: theirs, draft_updated_at: null, published: null }),
        'PUT /app-styles/draft': (init) => {
          const body = JSON.parse(String(init.body))
          saved.push(body.revision)
          theirs = true
          return body.revision === 5 ? ok({ settings: body.settings, draft_revision: 6, has_unpublished_changes: true, draft_updated_at: null, published: null }) : fail(409, 'DRAFT_CONFLICT', 'changed', { revision: 5 })
        },
      },
    })
    await heading()
    await user.selectOptions(screen.getByLabelText('Corners'), 'Square')
    await user.click(button('Save draft'))
    await confirm(user, 'Keep mine')
    await waitFor(() => expect(saved).toEqual([0, 5]))
    await waitFor(() => expect(button('Save draft')).toBeDisabled())
    expect(screen.getByLabelText('Corners')).toHaveDisplayValue('Square')

    await user.selectOptions(screen.getByLabelText('Corners'), '2 px')
    await user.click(button('Save draft'))
    await confirm(user, 'Load their version')
    await waitFor(() => expect(screen.getByLabelText('Corners')).toHaveDisplayValue('12 px'))
  })

  it('takes a version back into the draft, drops changes, and goes back to the look as built', async () => {
    const { user, calls } = setup(PAGE, { state: { settings: BUILT_STYLES, draft_revision: 4, published: { number: 2, published_at: null } } })
    await user.click(await screen.findByRole('button', { name: 'Take back version 1' }))
    await confirm(user, 'Take back')
    await waitFor(() => expect(screen.getByLabelText('Corners')).toHaveDisplayValue('12 px'))
    await user.click(button('Use the look as built'))
    expect(screen.getByLabelText('Corners')).toHaveDisplayValue('4 px (as built)')
    await user.click(button('Drop changes'))
    await confirm(user, 'Drop changes')
    await waitFor(() => expect(calls.map(({ what, body }) => [what, body.revision])).toEqual([['restore', 4], ['discard', 5]]))
  })

  it('lets somebody who may not publish save only', async () => {
    setup(PAGE, { permissions: ['app_design.manage'] })
    await heading()
    expect(button('Save draft')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull()
  })
})
