import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, ok } from '@/test/utils'
import { BootstrapContext } from '../api'
import { NoticeProvider } from '../components/notice-provider'
import { bootstrapFixture } from '../test-fixtures'
import { PageRenderer } from './page-renderer'
import type { BuilderPage } from './types'

/*
 * R4: the store's live builder pages, rendered by the storefront's own renderer. Off by default:
 * it reads the payloads `php artisan storefront:builder-check-live --dump=<dir>` wrote (one per
 * live document and language) from the folder in BUILDER_LIVE_DUMP. Each must render with no
 * error and no console error, and show its sections.
 *
 *   cd backend && php artisan storefront:builder-check-live --dump=<dir>
 *   cd frontend && BUILDER_LIVE_DUMP=<dir> npx vitest run src/storefront/builder/live-pages.check.test.tsx
 */
const dir = process.env.BUILDER_LIVE_DUMP
type Dumped = { document: { id: string; kind: string; key: string; title: string | null }; locale: string; payload: BuilderPage }
const files = dir ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : []

afterEach(() => {
  vi.restoreAllMocks()
})

describe('live builder pages render in the storefront (R4)', () => {
  if (!dir) it.skip('needs BUILDER_LIVE_DUMP (a folder written by storefront:builder-check-live --dump)', () => {})
  else if (files.length === 0)
    it('finds payloads in BUILDER_LIVE_DUMP', () => {
      expect(files, `no .json files in ${dir}`).not.toHaveLength(0)
    })

  it.each(files)('%s', async (file) => {
    const { document, payload } = JSON.parse(readFileSync(join(dir!, file), 'utf8')) as Dumped
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void errors.push(args.map(String).join(' ').slice(0, 300)))
    const bootstrap = bootstrapFixture()
    mockApi({ 'GET /store/bootstrap': ok(bootstrap) })

    const { container, unmount } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          {/* What the storefront layout (and the builder canvas) puts around a page. */}
          <BootstrapContext value={bootstrap}>
            <NoticeProvider>
              <PageRenderer page={payload} />
            </NoticeProvider>
          </BootstrapContext>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })

    expect(errors, `${document.kind} "${document.key}" logged errors`).toEqual([])
    const sections = payload.sections ?? []
    for (const section of sections) {
      expect(container.querySelector(`[data-b="${section.id}"]`), `${document.kind} "${document.key}": section ${section.id} not drawn`).not.toBeNull()
    }
    unmount()
  })
})
