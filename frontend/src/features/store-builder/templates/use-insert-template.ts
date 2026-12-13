import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { storefrontKeys } from '@/features/storefront/api'
import type { DocumentContext, Section } from '@/storefront/builder/types'
import { containsCustomHtml, CUSTOM_HTML_DENIED, useEditorUi } from '../commands'
import { useEditorStoreApi } from '../store'
import { errorMessage } from '@/i18n/api-errors'
import { ct } from '../builder-text'
import { instantiateTemplate, type BuilderTemplate, type InstantiateResult } from './api'
import { deleteNode } from '../tree'
import { insertionIndex, insertSections, prepareSections } from './model'

/*
 * Inserting a template (B5): POST instantiate (the server imports its images into the media
 * library, creates its banners and gives fresh nodes for this context), then every section goes
 * into the draft in ONE edit (one undo step) — after the selection's section, at a dropped
 * position, or at the end — and the first one is selected. The usual autosave follows.
 *
 * B24c Preview: the same instantiate, but the sections are only drawn on the canvas (the editor
 * adds `preview` to what it draws — not to the draft, so no undo step and no autosave). Insert
 * then adds exactly that result as one normal insert; Cancel just forgets it. The instantiate's
 * own effects stay on Cancel: photos it imported into the media library and banners it created
 * (not shown anywhere). A later preview or insert of the same template reuses them — no duplicates.
 */

type Instantiate = (id: string, context: DocumentContext) => Promise<InstantiateResult>

/** What the apply added outside the page, for the success toast. */
export function insertedMessage(name: string, result: Pick<InstantiateResult, 'imported' | 'repointed_links'>): string {
  const extras: string[] = []
  const media = result.imported?.media ?? 0
  const banners = result.imported?.banners ?? 0
  if (media) extras.push(ct('templates.mediaAdded', { count: String(media) }))
  if (banners) extras.push(ct('templates.bannersAdded', { count: String(banners) }))
  const added = extras.length === 0 ? ct('templates.added', { name }) : ct('templates.addedExtras', { name, extras: extras.length === 2 ? ct('templates.extrasJoin', { first: extras[0]!, second: extras[1]! }) : extras[0]! })
  // B24b: links to pages the store doesn't have went to the shop instead.
  const links = result.repointed_links ?? []
  if (links.length === 0) return added
  const count = links.reduce((sum, link) => sum + link.count, 0)
  return `${added} ${ct('templates.linksRepointed', { count: String(count), urls: links.map((link) => link.url).join(', ') })}`
}

/**
 * B24c: a template shown on the canvas before it is inserted ("ghost"): the sections drawn at
 * `at`, never in the draft (no undo step, no autosave). `result` is the server's instantiate,
 * kept so Insert adds exactly what was shown without asking the server again.
 */
export type TemplatePreview = { template: Pick<BuilderTemplate, 'id' | 'name'>; result: InstantiateResult; sections: Section[]; at: number }

export type TemplateInserter = {
  /** `index`: the section position (a drop); omitted = after the selection's section, else the end. B24c: the previewed template goes where it was shown. */
  insert: (template: Pick<BuilderTemplate, 'id' | 'name'>, index?: number) => Promise<boolean>
  /** The header or footer becomes the template: its sections replace all of the document's (one undo step). */
  replace?: (template: Pick<BuilderTemplate, 'id' | 'name'>) => Promise<boolean>
  /** The template being instantiated. */
  pendingId: string | null
  /** B24c: the template previewed on the canvas (null = none). */
  preview?: TemplatePreview | null
  /** B24c: show the template on the canvas without adding it. */
  showPreview?: (template: Pick<BuilderTemplate, 'id' | 'name'>) => Promise<boolean>
  /** B24c: stop previewing (nothing changes). */
  cancelPreview?: () => void
}

export function useTemplateInserter(instantiate: Instantiate = instantiateTemplate): TemplateInserter {
  const store = useEditorStoreApi()
  const queryClient = useQueryClient()
  const { canvas, context = 'page', canCustomHtml = true } = useEditorUi()
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [preview, setPreview] = useState<TemplatePreview | null>(null)
  const busy = useRef(false)

  /** The template's sections from the server (null: refused, with the message shown). */
  const sectionsOf = useCallback(
    async (template: Pick<BuilderTemplate, 'id' | 'name'>): Promise<{ result: InstantiateResult; nodes: Section[] } | null> => {
      const result = await instantiate(template.id, context)
      // New banners must be in the banner chooser at once (its Edit button needs them).
      if (result.imported?.banners) void queryClient.invalidateQueries({ queryKey: storefrontKeys.banners })
      const nodes = (result.nodes ?? []).filter((node): node is Section => node?.type === 'section')
      if (nodes.length === 0) {
        toast.error(ct('templates.nothingToAdd'))
        return null
      }
      if (!canCustomHtml && nodes.some(containsCustomHtml)) {
        toast.error(CUSTOM_HTML_DENIED)
        return null
      }
      return { result, nodes }
    },
    [canCustomHtml, context, instantiate, queryClient],
  )

  /** Runs one server step at a time, with the card's spinner. */
  const run = useCallback(async (template: Pick<BuilderTemplate, 'id' | 'name'>, step: () => Promise<boolean>) => {
    if (busy.current) return false
    busy.current = true
    setPendingId(template.id)
    try {
      return await step()
    } catch (error) {
      toast.error(error instanceof Error ? ct('templates.addFailedWhy', { message: errorMessage(error) }) : ct('templates.addFailed'))
      return false
    } finally {
      busy.current = false
      setPendingId(null)
    }
  }, [])

  const insert = useCallback(
    (template: Pick<BuilderTemplate, 'id' | 'name'>, index?: number) =>
      run(template, async () => {
        // B24c: the previewed template is added as shown (no second instantiate); another one ends the preview.
        const shown = preview?.template.id === template.id ? preview : null
        setPreview(null)
        const made = shown ? { result: shown.result, nodes: shown.result.nodes.filter((node): node is Section => node?.type === 'section') } : await sectionsOf(template)
        if (!made) return false
        const { result, nodes } = made
        const state = store.getState()
        const sections = prepareSections(nodes, state.content)
        const at = index ?? (shown ? Math.min(shown.at, state.content.sections.length) : insertionIndex(state.content, state.selection))
        const ok = state.apply((content) => insertSections(content, sections, at), { select: sections[0]!.id })
        if (!ok) {
          toast.error(ct('templates.pageFull'))
          return false
        }
        const first = sections[0]!.id
        setTimeout(() => canvas.current?.scrollTo(first), 50)
        toast.success(insertedMessage(template.name, result))
        return true
      }),
    [canvas, preview, run, sectionsOf, store],
  )

  const replace = useCallback(
    (template: Pick<BuilderTemplate, 'id' | 'name'>) =>
      run(template, async () => {
        const shown = preview?.template.id === template.id ? preview : null
        setPreview(null)
        const made = shown ? { result: shown.result, nodes: shown.result.nodes.filter((node): node is Section => node?.type === 'section') } : await sectionsOf(template)
        if (!made) return false
        const state = store.getState()
        const sections = prepareSections(made.nodes, state.content)
        const ok = state.apply((content) => insertSections(content.sections.reduce((rest, section) => deleteNode(rest, section.id), content), sections, 0), { select: sections[0]!.id })
        if (!ok) {
          toast.error(ct('templates.pageFull'))
          return false
        }
        const first = sections[0]!.id
        setTimeout(() => canvas.current?.scrollTo(first), 50)
        toast.success(ct('templates.partReplaced', { name: template.name }))
        return true
      }),
    [canvas, preview, run, sectionsOf, store],
  )

  const showPreview = useCallback(
    (template: Pick<BuilderTemplate, 'id' | 'name'>) =>
      run(template, async () => {
        const made = await sectionsOf(template)
        if (!made) return false
        const state = store.getState()
        const sections = prepareSections(made.nodes, state.content)
        setPreview({ template, result: made.result, sections, at: insertionIndex(state.content, state.selection) })
        const first = sections[0]!.id
        setTimeout(() => canvas.current?.scrollTo(first), 50)
        return true
      }),
    [canvas, run, sectionsOf, store],
  )

  const cancelPreview = useCallback(() => setPreview(null), [])

  return { insert, replace, pendingId, preview, showPreview, cancelPreview }
}
