/*
 * B24b "Translate with AI" for a whole page (the page check's Bangla fix), pure part: the page's
 * texts without Bangla, section by section (at most 40 per request, the server's limit; global
 * sections are translated in the global), sent one request after another to the B9 writer
 * (`translate`, `only_current`: just those texts, so texts that have Bangla cost nothing), and the
 * answers written into `translations.bn` in one change of the content — one undo step.
 */

import type { BuilderContent, Section } from '@/storefront/builder/types'
import { writeWithAi, type AiWriteInput, type AiWriteResult } from './ai-writer-api'
import { applyProposals, banglaOf, currentTexts, nodeIn, proposals, SECTION_FIELD_LIMIT, untranslatedEntries, type Proposal, type TextEntry } from './ai-writer-model'
import type { BuilderNode } from './types'

/** One request: a section and (some of) its texts without Bangla. */
export type PageJob = { sectionId: string; entries: TextEntry[] }

/** The requests that translate the page's shown texts without Bangla, in page order. */
export function translateJobs(content: BuilderContent): PageJob[] {
  const jobs: PageJob[] = []
  for (const section of content.sections) {
    if (section.type !== 'section' || section.hidden === true) continue
    const entries = untranslatedEntries(section as unknown as BuilderNode)
    for (let i = 0; i < entries.length; i += SECTION_FIELD_LIMIT) jobs.push({ sectionId: section.id, entries: entries.slice(i, i + SECTION_FIELD_LIMIT) })
  }
  return jobs
}

type Writer = (input: AiWriteInput, signal?: AbortSignal) => Promise<AiWriteResult>

/**
 * Sends the jobs one after another. Resolves with the translations so far and the error that
 * stopped it (null: all done); an abort (Cancel) stops it too, with `error` the abort.
 */
export async function translatePage(
  jobs: readonly PageJob[],
  options: { documentId: string; signal?: AbortSignal; onProgress?: (done: number, total: number) => void; write?: Writer },
): Promise<{ proposals: Proposal[]; error: unknown }> {
  const write = options.write ?? writeWithAi
  const out: Proposal[] = []
  for (const [index, job] of jobs.entries()) {
    options.onProgress?.(index, jobs.length)
    try {
      const answer = await write(
        { mode: 'translate', document_id: options.documentId, node_id: job.sectionId, instruction: '', language: 'bn', tone: 'friendly', current: currentTexts(job.entries, 'section'), only_current: true },
        options.signal,
      )
      if (options.signal?.aborted) return { proposals: out, error: new DOMException('Aborted', 'AbortError') }
      out.push(...proposals(job.entries, answer, 'section', 'bn', () => undefined))
    } catch (error) {
      return { proposals: out, error }
    }
  }
  options.onProgress?.(jobs.length, jobs.length)
  return { proposals: out, error: null }
}

/** The content with the translations written into `translations.bn` (texts that got Bangla meanwhile are kept); the same object when nothing changes. */
export function applyPageTranslations(content: BuilderContent, chosen: readonly Proposal[]): BuilderContent {
  let changed = false
  const sections = content.sections.map((section) => {
    if (section.type !== 'section') return section
    const node = section as unknown as BuilderNode
    const own = chosen.filter((p) => {
      const element = nodeIn(node, p.entry.nodeId)
      return element !== undefined && element.id !== section.id && banglaOf(element, p.entry.key).trim() === ''
    })
    if (own.length === 0) return section
    changed = true
    return applyProposals(node, own, 'bn') as unknown as Section
  })
  return changed ? { ...content, sections } : content
}
