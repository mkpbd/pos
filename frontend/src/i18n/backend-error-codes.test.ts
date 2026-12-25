/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api/client'
import { errorMessage, hasErrorMessage } from './api-errors'
import { resetAdminLocale, setAdminLocale } from './runtime'

/**
 * BN4: every error code the backend can send (`error.code`, and the codes of bulk results) has an
 * `errors.<CODE>` message, so a Bangla screen never falls back to the server's English. The list is
 * read from the PHP source and kept in `backend-error-codes.txt` (reviewed in diffs): when a backend
 * change adds or removes a code, the file snapshot below fails. Update it with
 *
 *   npx vitest run src/i18n/backend-error-codes.test.ts -u
 *
 * then add the new `errors.<CODE>` keys to `en/errors.ts` and `bn/errors.ts`.
 */
const APP = join(process.cwd(), '../backend/app')
const CODE = String.raw`'([A-Z][A-Z0-9_]*)'`

/** Codes built at run time, which the patterns below cannot see. */
const BUILT_CODES = [
  // ManageHomepageSections / ReplaceMenuItems: strtoupper($type).'_NOT_FOUND'.
  'PRODUCT_NOT_FOUND', 'CATEGORY_NOT_FOUND', 'BRAND_NOT_FOUND', 'BLOG_CATEGORY_NOT_FOUND', 'BLOG_POST_NOT_FOUND',
  // U1: BuilderDocumentSchema::appPartErrors, thrown by ManageBuilderDocuments on publish.
  'APP_PART_MISSING', 'APP_PART_HIDDEN', 'APP_PART_CONDITIONAL',
]

function phpFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return entry.name === 'Tests' ? [] : phpFiles(join(dir, entry.name))
    return entry.name.endsWith('.php') ? [join(dir, entry.name)] : []
  })
}

function backendErrorCodes(): string[] {
  const sources = new Map(phpFiles(APP).map((file) => [file, readFileSync(file, 'utf8')]))
  const byClass = new Map([...sources.keys()].map((file) => [basename(file, '.php'), file]))
  const codes = new Set(BUILT_CODES)
  const patterns = [
    new RegExp(String.raw`BusinessRuleViolation\(\s*${CODE}`, 'g'),
    new RegExp(String.raw`ApiResponse::error\(\s*${CODE}`, 'g'),
    new RegExp(String.raw`errorCode:\s*${CODE}`, 'g'),
    // Bulk results (CopyBuilderSection::failed).
    new RegExp(String.raw`->failed\([^;]*?${CODE},`, 'g'),
  ]
  for (const [file, source] of sources) {
    for (const pattern of patterns) for (const match of source.matchAll(pattern)) codes.add(match[1]!)
    // Subclasses of BusinessRuleViolation (AiUnavailable, BackupRunning, …).
    if (/extends BusinessRuleViolation\b/.test(source)) {
      for (const match of source.matchAll(new RegExp(String.raw`(?:new (?:self|static)|parent::__construct)\(\s*${CODE}`, 'g'))) codes.add(match[1]!)
    }
    // new BusinessRuleViolation(SomeClass::CONSTANT, …).
    for (const match of source.matchAll(/BusinessRuleViolation\(\s*(\w+)::(\w+)/g)) {
      const owner = byClass.get(match[1]!)
      const value = owner && sources.get(owner)!.match(new RegExp(String.raw`const ${match[2]} = ${CODE}`))
      if (!value) throw new Error(`Cannot resolve ${match[0]} in ${file}`)
      codes.add(value[1]!)
    }
    // ApiExceptionRenderer: VALIDATION_FAILED, … and the codes of HTTP statuses (405 => 'METHOD_NOT_ALLOWED').
    if (basename(file) === 'ApiExceptionRenderer.php') {
      for (const match of source.matchAll(new RegExp(String.raw`\d{3} => ${CODE}`, 'g'))) codes.add(match[1]!)
    }
  }
  return [...codes].sort()
}

describe('backend error codes (BN4)', () => {
  const codes = backendErrorCodes()

  it('the checked-in list matches the backend source', async () => {
    expect(codes.length).toBeGreaterThan(300)
    const header = '# Error codes the backend sends (BN4). Rebuild: npx vitest run src/i18n/backend-error-codes.test.ts -u'
    await expect([header, ...codes, ''].join('\n')).toMatchFileSnapshot('./backend-error-codes.txt')
  })

  it('every backend code has an errors.<CODE> message', () => {
    expect(codes.filter((code) => !hasErrorMessage(code))).toEqual([])
  })

  it('shows a BN4 code in Bangla with its details, and the server message in English', async () => {
    const server = 'This list has 12000 rows; Excel exports are limited to 10000. Narrow the filters and try again.'
    const error = new ApiError(422, 'EXPORT_TOO_LARGE', server, { limit: 10000, rows: 12000, format: 'xlsx' })
    try {
      await setAdminLocale('bn')
      expect(errorMessage(error)).toBe('এই তালিকায় 12000টি সারি আছে; এক্সপোর্ট করা যায় সর্বোচ্চ 10000টি। ফিল্টার দিয়ে তালিকা ছোট করে আবার চেষ্টা করুন।')
      // The page builder's export sends no row count: the server's own message is shown.
      expect(errorMessage(new ApiError(422, 'EXPORT_TOO_LARGE', 'Too many pictures.', { limit_bytes: 1 }))).toBe('Too many pictures.')
      await setAdminLocale('en')
      expect(errorMessage(error)).toBe(server)
    } finally {
      resetAdminLocale()
    }
  })
})
