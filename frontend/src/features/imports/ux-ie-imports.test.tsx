import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

/** UX-IE-01: the Imports & Exports UI/UX review fix (docs/audit/modules/imports-exports-ui-ux-improvement.md). */

const paged = (items: unknown[]) => ok(items, { pagination: { current_page: 1, per_page: 25, total: items.length, last_page: 1 } })
const importer = () => makeCurrentUser({ permissions: ['branches.view', 'products.manage'] })

describe('Import history tells "no match" from "none yet" (UX-IE-01)', () => {
  it('says no import matches a filter, without the setup hint', async () => {
    mockApi({ 'GET /auth/me': ok(importer()), 'GET /imports': paged([]) })
    renderRoutes(routes, '/imports?status=failed')

    expect(await screen.findByText('No imports match these filters')).toBeInTheDocument()
    expect(screen.queryByText('No imports yet')).not.toBeInTheDocument()
    expect(screen.queryByText('Upload a spreadsheet to add many records at once.')).not.toBeInTheDocument()
  })

  it('keeps "No imports yet" with its hint when nothing is filtered', async () => {
    mockApi({ 'GET /auth/me': ok(importer()), 'GET /imports': paged([]) })
    renderRoutes(routes, '/imports')

    expect(await screen.findByText('No imports yet')).toBeInTheDocument()
    expect(screen.getByText('Upload a spreadsheet to add many records at once.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Start an import' })).toHaveAttribute('href', '/imports/new')
  })
})
