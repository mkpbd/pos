import { ApiError, request, type ApiSuccess, type RequestOptions } from '@/lib/api/client'
import { getLocaleRuntime } from './i18n/runtime'
import { previewLinkToken } from './preview-link'

/**
 * The storefront's API client. It builds on the shared envelope client, which already sends
 * cookies and echoes the XSRF-TOKEN cookie as X-XSRF-TOKEN on POST/PUT/PATCH/DELETE.
 *
 * Storefront hosts are not Sanctum-stateful, so the session and CSRF cookie come from the
 * `storefront.session` middleware: GET /store/account/me (and the bootstrap) issue the cookie.
 * When an unsafe request is rejected with 419 (no or a stale token — first visit, expired
 * session), the cookie is refreshed by fetching /store/account/me once and the request is
 * retried exactly once.
 *
 * Every /store/* request carries the shopper's language as `?lang=` (ADR-011): the public API
 * resolves the language only from the URL, so HTTP caches keep one entry per language. An
 * explicit `lang` in the query wins (the first bootstrap asks for the requested language).
 * B22c: a page URL with `preview_token` passes it on to every /store/* request too.
 */

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export const CSRF_REFRESH_PATH = '/store/account/me'

/**
 * B22c: a phone preview link (`?preview=draft&preview_token=…`, made in the page builder) shows a
 * draft without signing in. The token is read from the page URL on each call, passed on unchanged
 * and never stored; the API ignores a token that is wrong or expired. B23a: after clicking on to
 * another page, the token the store was opened with (./preview-link.ts, memory only).
 */
function previewToken(): string | null {
  if (typeof window === 'undefined') return null
  return previewLinkToken(window.location.search)
}

function withLang(path: string, options: RequestOptions): [string, RequestOptions] {
  if (!path.startsWith('/store/')) return [path, options]
  const extra: Record<string, string> = {}
  const { lang } = getLocaleRuntime()
  if (lang && !(options.query && 'lang' in options.query)) extra.lang = lang
  const token = previewToken()
  if (token && !(options.query && 'preview_token' in options.query)) extra.preview_token = token
  if (Object.keys(extra).length === 0) return [path, options]
  // A path that already has its query string (repeatable filters) gets the parameters appended.
  const [base = path, search = ''] = path.split('?', 2)
  if (path.includes('?')) {
    const params = new URLSearchParams(search)
    for (const [key, value] of Object.entries(extra)) if (!params.has(key)) params.set(key, value)
    return [`${base}?${params.toString()}`, options]
  }
  return [path, { ...options, query: { ...options.query, ...extra } }]
}

export async function storeRequest<T>(method: Method, requestPath: string, requestOptions: RequestOptions = {}): Promise<ApiSuccess<T>> {
  const [path, options] = withLang(requestPath, requestOptions)
  try {
    return await request<T>(method, path, options)
  } catch (error) {
    if (method === 'GET' || !(error instanceof ApiError) || error.status !== 419) throw error
    // A failed refresh leaves the original 419 as the answer.
    try {
      await request<unknown>('GET', CSRF_REFRESH_PATH)
    } catch {
      throw error
    }
    return request<T>(method, path, options)
  }
}

export const storeApi = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'body'>) => storeRequest<T>('GET', path, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) => storeRequest<T>('POST', path, { ...options, body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) => storeRequest<T>('PUT', path, { ...options, body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) => storeRequest<T>('PATCH', path, { ...options, body }),
  delete: <T = void>(path: string, options?: RequestOptions) => storeRequest<T>('DELETE', path, options),
}
