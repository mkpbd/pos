import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BuilderContent } from '@/storefront/builder/types'
import { checkCounts, mergeCheckIssues, runPageCheck, type CheckCounts, type PageCheckInput, type PageCheckIssue, type ServerCheckIssue } from './page-check'
import { fetchServerCheck } from './page-check-api'
import { collectIds } from './tree'
import { touchTargetIssues } from './page-check-touch'
import type { SmallTarget } from '@/storefront/builder/canvas/protocol'

/*
 * B10 page check, the editor's hook (contract §2): the client checks run live (debounced) over the draft as the
 * canvas draws it, for the toolbar badge; the server checks (links, unpublished globals, products
 * not on sale, …) run when the panel opens, on "Check again" and in the publish dialog, always on
 * the content as it is now. The panel lists the issues by severity with a Fix it action; errors
 * never block publishing — the owner decides.
 */

export const CHECK_DEBOUNCE = 400

export type ServerCheckState = { status: 'idle' | 'running' | 'done' | 'failed'; issues: ServerCheckIssue[] }

export type PageCheck = {
  issues: PageCheckIssue[]
  counts: CheckCounts
  server: ServerCheckState
  /** Runs the server checks on `content` (default: the latest draft); resolves when they are back. */
  runServer: (content?: BuilderContent) => Promise<void>
}

type Input = PageCheckInput & {
  documentId: string
  /** The document as it is saved (global sections as references): what the server checks. Default: `content`. */
  draft?: BuilderContent
  /** B22c: the canvas's last Mobile-view report of tap targets smaller than 44 × 44 px (null: none yet). */
  touch?: readonly SmallTarget[] | null
}

/**
 * The server's last answer as far as it still holds for the draft as it is now (the next run
 * replaces it): not its issues about nodes that are gone since, and not "the main part is missing
 * / hidden" — the live check works that one out itself, by the same rule and under the same code,
 * so the server's line would only stay behind after "Add it" or "Show it".
 */
export function keptServerIssues(issues: readonly ServerCheckIssue[], ids: ReadonlySet<string>): ServerCheckIssue[] {
  return issues.filter((issue) => issue.code !== 'TEMPLATE_CORE_MISSING' && (issue.node_id === null || ids.has(issue.node_id)))
}

/** Client checks (debounced, over `content` as the canvas draws it) plus the last server answer, merged in page order. */
export function usePageCheck({ content, draft, documentId, document, theme, media, touch = null, data, bangla, ai }: Input, options: { debounce?: number } = {}): PageCheck {
  const debounce = options.debounce ?? CHECK_DEBOUNCE
  const [client, setClient] = useState<PageCheckIssue[]>(() => runPageCheck({ content, document, theme, media, data, bangla, ai }))
  const kind = document.kind
  const key = document.key
  useEffect(() => {
    const timer = setTimeout(() => setClient(runPageCheck({ content, document: { kind, key }, theme, media, data, bangla, ai })), debounce)
    return () => clearTimeout(timer)
  }, [content, kind, key, theme, media, data, bangla, ai, debounce])

  const [server, setServer] = useState<ServerCheckState>({ status: 'idle', issues: [] })
  const latest = useRef(draft ?? content)
  useEffect(() => {
    latest.current = draft ?? content
  }, [draft, content])
  const run = useRef(0)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const runServer = useCallback(
    async (target?: BuilderContent) => {
      abort.current?.abort()
      const controller = new AbortController()
      abort.current = controller
      const id = ++run.current
      setServer((s) => ({ status: 'running', issues: s.issues }))
      try {
        const issues = await fetchServerCheck(documentId, { content: target ?? latest.current, signal: controller.signal })
        if (id === run.current) setServer({ status: 'done', issues })
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
        if (id === run.current) setServer((s) => ({ status: 'failed', issues: s.issues }))
      }
    },
    [documentId],
  )

  const issues = useMemo(() => {
    const ids = collectIds(content)
    return mergeCheckIssues([...client, ...touchTargetIssues(touch, ids)], keptServerIssues(server.issues, ids), content)
  }, [client, server.issues, content, touch])
  const counts = useMemo(() => checkCounts(issues), [issues])
  return { issues, counts, server, runServer }
}
