import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

it('phones: the groups of the page builder start closed and a chip opens one', async () => {
  const original = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ ...original(query), matches: query.includes('max-width: 639') }))
  const user = userEvent.setup()
  mockApi({
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view'] })),
    'GET /storefront/builder/documents': ok([]),
  })
  renderRoutes(routes, '/storefront/pages')

  const chips = await screen.findByTestId('group-chips')
  const toggle = (name: string) => within(screen.getByRole('heading', { name, level: 2 })).getByRole('button')
  for (const name of ['Your pages', 'Store pages', 'Header & footer']) expect(toggle(name)).toHaveAttribute('aria-expanded', 'false')

  await user.click(within(chips).getByRole('button', { name: /^Store pages/ }))
  expect(toggle('Store pages')).toHaveAttribute('aria-expanded', 'true')
  expect(toggle('Your pages')).toHaveAttribute('aria-expanded', 'false')
})
