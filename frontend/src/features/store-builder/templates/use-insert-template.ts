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
import { insertionIndex, insertSections, prepareSections } from './model'

/*
 * Inserting a template (B5): POST instantiate (the server imports its images into the media
 * library, creates its banners and gives fresh nodes for this context), then every section goes
 * into the draft in ONE edit (one undo step) — after the selection's section, at a dropped
 * position, or at the end — and the first one is selected. The usual autosave follows.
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

export type TemplateInserter = {
  /** `index`: the section position (a drop); omitted = after the selection's section, else the end. */
  insert: (template: Pick<BuilderTemplate, 'id' | 'name'>, index?: number) => Promise<boolean>
  /** The template being instantiated. */
  pendingId: string | null
}

export function useTemplateInserter(instantiate: Instantiate = instantiateTemplate): TemplateInserter {
  const store = useEditorStoreApi()
  const queryClient = useQueryClient()
  const { canvas, context = 'page', canCustomHtml = true } = useEditorUi()
  const [pendingId, setPendingId] = useState<string | null>(null)
  const busy = useRef(false)

  const insert = useCallback(
    async (template: Pick<BuilderTemplate, 'id' | 'name'>, index?: number) => {
      if (busy.current) return false
      busy.current = true
      setPendingId(template.id)
      try {
        const result = await instantiate(template.id, context)
        // New banners must be in the banner chooser at once (its Edit button needs them).
        if (result.imported?.banners) void queryClient.invalidateQueries({ queryKey: storefrontKeys.banners })
        const nodes = (result.nodes ?? []).filter((node): node is Section => node?.type === 'section')
        if (nodes.length === 0) {
          toast.error(ct('templates.nothingToAdd'))
          return false
        }
        if (!canCustomHtml && nodes.some(containsCustomHtml)) {
          toast.error(CUSTOM_HTML_DENIED)
          return false
        }
        const state = store.getState()
        const sections = prepareSections(nodes, state.content)
        const at = index ?? insertionIndex(state.content, state.selection)
        const ok = state.apply((content) => insertSections(content, sections, at), { select: sections[0]!.id })
        if (!ok) {
          toast.error(ct('templates.pageFull'))
          return false
        }
        const first = sections[0]!.id
        setTimeout(() => canvas.current?.scrollTo(first), 50)
        toast.success(insertedMessage(template.name, result))
        return true
      } catch (error) {
        toast.error(error instanceof Error ? ct('templates.addFailedWhy', { message: errorMessage(error) }) : ct('templates.addFailed'))
        return false
      } finally {
        busy.current = false
        setPendingId(null)
      }
    },
    [canCustomHtml, canvas, context, instantiate, queryClient, store],
  )

  return { insert, pendingId }
}
