import { waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { renderSeo, withPageSeo } from './builder/seo-meta'
import { samplePage } from './builder/test-payload'
import { seoProblems } from './builder/prop-problems'
import { canonicalAddress, normalizeSeo } from './builder/validate'
import { storefrontRoutes } from './routes'
import { bilingualBootstrap, bootstrapFixture, resetLocale } from './test-fixtures'
import { robotsContent } from './use-document-meta'

/* PB5: a page's own preferred (canonical) address and nofollow — validation, the SPA head. */

const head = (selector: string, attribute = 'content') => document.head.querySelector(selector)?.getAttribute(attribute) ?? null

afterEach(() => resetLocale())

describe('PB5 preferred address and nofollow', () => {
  it('accepts an http(s) address or a path on the store, nothing else', () => {
    for (const ok of ['https://brand.example/eid', 'http://brand.example', '/p/eid-sale', '/', '/p/eid?ref=1']) expect(canonicalAddress(ok)).toBe(true)
    for (const bad of ['javascript:alert(1)', 'ftp://x.example', '//evil.example/x', '/\\evil', 'p/eid', 'https://a b.example', '', 'https://x.example/' + 'a'.repeat(2048), 42]) expect(canonicalAddress(bad)).toBe(false)
  })

  it('normalizes and checks seo like the server: keys only when set', () => {
    expect(normalizeSeo({ title: 'Eid', noindex: false, nofollow: true, canonical: '  /p/eid  ' })).toEqual({ title: 'Eid', description: null, image: null, noindex: false, nofollow: true, canonical: '/p/eid', translations: {} })
    expect(normalizeSeo({ title: 'Eid', nofollow: false, canonical: 'javascript:x' })).toEqual({ title: 'Eid', description: null, image: null, noindex: false, translations: {} })
    expect(seoProblems({ nofollow: 'yes', canonical: 'javascript:x' })).toEqual([
      { path: 'nofollow', code: 'invalid' },
      { path: 'canonical', code: 'invalid' },
    ])
    expect(seoProblems({ nofollow: true, canonical: '' })).toEqual([])
  })

  it('robots: index and follow writes nothing; each switch adds its word', () => {
    expect(robotsContent(false, false)).toBeNull()
    expect(robotsContent(true, false)).toBe('noindex, follow')
    expect(robotsContent(false, true)).toBe('nofollow')
    expect(robotsContent(true, true)).toBe('noindex, nofollow')
  })

  it('lays nofollow and the preferred address over the page meta; a malformed address is ignored', () => {
    const page = (seo: Record<string, unknown>) => ({ document: { id: 'x', key: 'home', title: 'Home', version: 1, source: 'published' as const, seo: { title: null, description: null, image: null, noindex: false, ...seo } as never } })
    expect(withPageSeo({ title: 'Home', canonical: '/' }, page({ nofollow: true, canonical: 'https://brand.example/' }))).toEqual({ title: 'Home', canonical: '/', nofollow: true, preferredUrl: 'https://brand.example/' })
    expect(renderSeo(page({ canonical: '//evil.example' }))?.canonical).toBeNull()
    // Older payloads without the keys.
    expect(renderSeo(page({}))).toMatchObject({ nofollow: false, canonical: null })
  })

  it('writes the preferred address (no language, no hreflang) and nofollow in the head of a landing page', async () => {
    mockApi({
      'GET /store/bootstrap': ok(bilingualBootstrap()),
      'GET /store/builder/pages/eid': ok({
        ...samplePage({ key: 'landing:eid', title: 'Eid' }),
        document: { ...samplePage().document, key: 'landing:eid', title: 'Eid', seo: { title: null, description: null, image: null, noindex: false, nofollow: true, canonical: '/p/eid-original' } },
      }),
    })
    renderRoutes(storefrontRoutes, '/p/eid?lang=bn')
    await waitFor(() => expect(head('link[rel="canonical"]', 'href')).toBe('http://localhost:3000/p/eid-original'))
    expect(head('meta[property="og:url"]')).toBe('http://localhost:3000/p/eid-original')
    expect(head('meta[name="robots"]')).toBe('nofollow')
    expect(document.head.querySelectorAll('link[rel="alternate"][hreflang]')).toHaveLength(0)
  })

  it('keeps the page’s own address and language links without a preferred address', async () => {
    mockApi({
      'GET /store/bootstrap': ok(bilingualBootstrap()),
      'GET /store/builder/pages/plain': ok({ ...samplePage({ key: 'landing:plain', title: 'Plain' }), document: { ...samplePage().document, key: 'landing:plain', title: 'Plain', seo: { title: null, description: null, image: null, noindex: true, nofollow: true } } }),
    })
    renderRoutes(storefrontRoutes, '/p/plain')
    await waitFor(() => expect(head('meta[name="robots"]')).toBe('noindex, nofollow'))
    expect(head('link[rel="canonical"]', 'href')).toBe('http://localhost:3000/p/plain')
    expect(document.head.querySelectorAll('link[rel="alternate"][hreflang]').length).toBeGreaterThan(0)
  })

  it('a single-language store: nothing changes without the switches', async () => {
    mockApi({
      'GET /store/bootstrap': ok(bootstrapFixture()),
      'GET /store/builder/pages/eid': ok({ ...samplePage({ key: 'landing:eid', title: 'Eid' }), document: { ...samplePage().document, key: 'landing:eid', title: 'Eid', seo: { title: null, description: null, image: null, noindex: false } } }),
    })
    renderRoutes(storefrontRoutes, '/p/eid')
    await waitFor(() => expect(head('link[rel="canonical"]', 'href')).toBe('http://localhost:3000/p/eid'))
    expect(head('meta[name="robots"]')).toBeNull()
  })
})
