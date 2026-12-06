import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { BuilderContent } from '@/storefront/builder/types'
import { ApiError } from '@/lib/api/client'
import { createEditorStore } from '../store'
import { detail } from '../test-helpers'
import { findNode } from '../tree'
import type { AiWriteInput, AiWriteResult } from './ai-writer-api'
import { applyPageTranslations, translateJobs, translatePage } from './ai-writer-page'
import { TranslatePageDialog } from './ai-writer-page-dialog'

const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null, translations: {} }
const heading = (id: string, text: string, bn?: string, extra: Record<string, unknown> = {}) => ({ id, type: 'heading', props: { text, level: 2, link: null }, ...common, ...(bn ? { translations: { bn: { text: bn } } } : {}), ...extra })
const button = (id: string, label: string) => ({ id, type: 'button', props: { label, link: { url: '/shop' }, variant: 'primary', size: 'md', full_width: false }, ...common })
const section = (id: string, elements: unknown[], extra: Record<string, unknown> = {}) => ({ id, type: 'section', props: { layout: 'boxed', anchor: null }, ...common, columns: [{ id: `c_${id}`, type: 'column', width: { base: 100 }, style: {}, elements }], ...extra })

function page(): BuilderContent {
  return {
    schema_version: 1,
    sections: [
      section('s_top', [heading('e_done', 'Fresh sweets', 'তাজা মিষ্টি'), heading('e_head', 'Order today'), button('e_btn', 'Shop now'), heading('e_off', 'Hidden', undefined, { hidden: true })]),
      section('s_off', [heading('e_skip', 'Hidden section')], { hidden: true }),
      { id: 'g_ref', type: 'global_section', ref: 'g1', hidden: false, schedule: null },
      section('s_more', [heading('e_more', 'Free delivery')]),
    ],
  } as unknown as BuilderContent
}

/** A writer that answers "বাংলা: <text>" for every text sent. */
function writer(fail?: { at: number; error: unknown }) {
  const calls: AiWriteInput[] = []
  const write = vi.fn(async (input: AiWriteInput): Promise<AiWriteResult> => {
    calls.push(input)
    if (fail && calls.length === fail.at) throw fail.error
    const elements = Object.fromEntries(Object.entries(input.current as Record<string, Record<string, string>>).map(([id, texts]) => [id, Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, `বাংলা: ${v}`]))]))
    return { source: 'ai', target: 'translations.bn', texts: {}, elements }
  })
  return { write, calls }
}

const bnOf = (content: BuilderContent, id: string) => ((findNode(content, id)!.node as { translations?: { bn?: Record<string, string> } }).translations?.bn ?? {})

describe('B24b translate the whole page: the pure part', () => {
  it('one request per section with texts lacking Bangla — not the translated, hidden or global ones; 40 texts at most each', () => {
    expect(translateJobs(page()).map((job) => [job.sectionId, job.entries.map((e) => `${e.nodeId}.${e.key}`)])).toEqual([
      ['s_top', ['e_head.text', 'e_btn.label']],
      ['s_more', ['e_more.text']],
    ])
    const many = { schema_version: 1, sections: [section('s_big', Array.from({ length: 45 }, (_, i) => heading(`e_h${i}`, `Text ${i}`)))] } as unknown as BuilderContent
    expect(translateJobs(many).map((job) => job.entries.length)).toEqual([40, 5])
  })

  it('sends only those texts (only_current), then writes them into Bangla as one change', async () => {
    const { write, calls } = writer()
    const progress: number[] = []
    const result = await translatePage(translateJobs(page()), { documentId: 'doc-1', write, onProgress: (done) => progress.push(done) })
    expect(result.error).toBeNull()
    expect(calls).toEqual([
      { mode: 'translate', document_id: 'doc-1', node_id: 's_top', instruction: '', language: 'bn', tone: 'friendly', current: { e_head: { text: 'Order today' }, e_btn: { label: 'Shop now' } }, only_current: true },
      { mode: 'translate', document_id: 'doc-1', node_id: 's_more', instruction: '', language: 'bn', tone: 'friendly', current: { e_more: { text: 'Free delivery' } }, only_current: true },
    ])
    expect(progress).toEqual([0, 1, 2])
    const next = applyPageTranslations(page(), result.proposals)
    expect(bnOf(next, 'e_head')).toEqual({ text: 'বাংলা: Order today' })
    expect(bnOf(next, 'e_btn')).toEqual({ label: 'বাংলা: Shop now' })
    expect(bnOf(next, 'e_done')).toEqual({ text: 'তাজা মিষ্টি' })

    // Nothing to write: the same content (no empty undo step).
    const same = page()
    expect(applyPageTranslations(same, [])).toBe(same)

    // In the editor: one undo step.
    const store = createEditorStore(detail(page()))
    expect(store.getState().apply((c) => applyPageTranslations(c, result.proposals))).toBe(true)
    expect(store.getState().history.past).toHaveLength(1)
    store.getState().undo()
    expect(bnOf(store.getState().content, 'e_head')).toEqual({})
  })

  it('stops at the first failure and keeps what was done', async () => {
    const { write } = writer({ at: 2, error: new ApiError(429, 'RATE_LIMITED', 'Too many') })
    const result = await translatePage(translateJobs(page()), { documentId: 'doc-1', write })
    expect(result.error).toBeInstanceOf(ApiError)
    expect(result.proposals.map((p) => p.entry.nodeId)).toEqual(['e_head', 'e_btn'])
  })
})

describe('B24b translate the whole page: the dialog', () => {
  const setup = (write: ReturnType<typeof writer>['write'], flush = vi.fn(async () => true)) => {
    const onApply = vi.fn()
    const onClose = vi.fn()
    render(<TranslatePageDialog documentId="doc-1" content={page} flush={flush} onApply={onApply} onClose={onClose} write={write} />)
    return { onApply, onClose, flush, user: userEvent.setup() }
  }

  it('saves, translates every section and applies everything once', async () => {
    const { write } = writer()
    const { onApply, onClose, flush } = setup(write)
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(flush).toHaveBeenCalledTimes(1)
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply.mock.calls[0]![0]).toHaveLength(3)
  })

  it('Cancel stops and applies nothing', async () => {
    let release: () => void = () => undefined
    const write = vi.fn((_input: AiWriteInput, signal?: AbortSignal) => new Promise<AiWriteResult>((_resolve, reject) => {
      release = () => reject(new DOMException('Aborted', 'AbortError'))
      signal?.addEventListener('abort', () => release())
    }))
    const { onApply, onClose, user } = setup(write)
    await screen.findByText(/Translating section 1 of 2/)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
    expect(onApply).not.toHaveBeenCalled()
  })

  it('a failure says why; the texts done so far can be kept', async () => {
    const { write } = writer({ at: 2, error: new ApiError(422, 'AI_UNAVAILABLE', 'AI is off', { reason: 'budget_exceeded' }) })
    const { onApply, user } = setup(write)
    expect(await screen.findByTestId('translate-page-error')).toHaveTextContent(/this month’s AI allowance/)
    await user.click(screen.getByRole('button', { name: 'Keep 2 translated texts' }))
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply.mock.calls[0]![0]).toHaveLength(2)
  })

  it('nothing to translate, or the page could not be saved', async () => {
    const { write } = writer()
    const { onApply } = setup(write, vi.fn(async () => false))
    expect(await screen.findByTestId('translate-page-error')).toBeInTheDocument()
    expect(write).not.toHaveBeenCalled()
    expect(onApply).not.toHaveBeenCalled()
  })
})
