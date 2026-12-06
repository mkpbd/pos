import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeftIcon, MonitorSmartphoneIcon } from 'lucide-react'
import { ErrorState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { useCanvasContextQuery, useDocumentQuery, useElementsQuery, type DocumentDetail } from '../api'
import { localizeElements } from '../catalogue'
import { Editor } from '../editor'
import { createEditorStore, EditorStoreContext, startEditLocale } from '../store'

const FRESH_MS = 5_000

/** Below the `md` breakpoint (768 px) the editor's panels do not fit. */
const PHONE_QUERY = '(max-width: 767.98px)'

const isPhoneWidth = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches

/**
 * Whether the builder opened on a phone-sized screen. Decided when the page opens; it only switches
 * from the notice to the editor (rotating a phone, widening a window) — never the other way, so a
 * narrowed desktop window does not throw away the editor and its unsaved work.
 */
function usePhoneNotice(): boolean {
  const [phone, setPhone] = useState(isPhoneWidth)
  useEffect(() => {
    if (!phone) return
    const media = window.matchMedia(PHONE_QUERY)
    const onChange = () => {
      if (!media.matches) setPhone(false)
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [phone])
  return phone
}

/** Q1 §8: shown instead of the cramped editor on a phone. */
function PhoneNotice() {
  const t = useT()
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <MonitorSmartphoneIcon className="size-10 text-muted-foreground" aria-hidden />
      <h1 className="font-heading text-xl font-semibold">{t('builderChecks.editor.phoneTitle')}</h1>
      <p className="text-sm text-muted-foreground">{t('builderChecks.editor.phoneText')}</p>
      <Button variant="outline" asChild>
        <Link to="/storefront/pages">
          <ArrowLeftIcon /> {t('builderChecks.editor.back')}
        </Link>
      </Button>
    </main>
  )
}

/** /admin/storefront/builder/:documentId — the full-screen editor, outside the admin shell. */
export function StoreBuilderEditorPage() {
  const { documentId = '' } = useParams()
  const phone = usePhoneNotice()
  if (phone) return <PhoneNotice />
  return <DocumentEditorRoute key={documentId} documentId={documentId} />
}

function DocumentEditorRoute({ documentId }: { documentId: string }) {
  const document = useDocumentQuery(documentId)
  const elements = useElementsQuery()
  const context = useCanvasContextQuery()
  const t = useT()
  // B9: a document opened again in this session (back from a global section, say) is fetched again,
  // so the editor never starts from an old draft and revision. Data set just before opening (a new
  // document) counts as fresh.
  const [openedAt] = useState(() => Date.now())
  const stale = document.data !== undefined && document.dataUpdatedAt < openedAt - FRESH_MS
  const { refetch, isFetching } = document
  useEffect(() => {
    if (stale && !isFetching) void refetch()
  }, [stale, isFetching, refetch])

  const error = document.error ?? elements.error ?? context.error
  if (error) {
    const missing = error instanceof ApiError && error.status === 404
    return (
      <div className="mx-auto max-w-md p-6 pt-24">
        <ErrorState title={missing ? t('builderChecks.editor.missing') : t('builderChecks.editor.failed')} error={error} onRetry={missing ? undefined : () => {
          void document.refetch()
          void elements.refetch()
          void context.refetch()
        }} />
        <Button variant="outline" className="mt-4" asChild>
          <Link to="/storefront/pages">
            <ArrowLeftIcon /> {t('builderChecks.editor.back')}
          </Link>
        </Button>
      </div>
    )
  }

  if (!document.data || stale || !elements.data || !context.data) return <EditorSkeleton label={t('builderChecks.editor.opening')} />

  return <LoadedEditor detail={document.data} registry={localizeElements(elements.data)} canvasContext={context.data} />
}

/** B23b: the editor's shape while it opens — the toolbar, the rail and the three panels. */
function EditorSkeleton({ label }: { label: string }) {
  const rows = (count: number) => Array.from({ length: count }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)
  return (
    <div role="status" aria-label={label} aria-busy className="fixed inset-0 flex flex-col bg-background" data-testid="editor-skeleton">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b px-2" aria-hidden>
        <Skeleton className="size-8" />
        <div className="flex flex-1 flex-col gap-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="h-8 w-56" />
        <div className="flex flex-1 justify-end gap-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-24" />
        </div>
      </div>
      <div className="flex min-h-0 flex-1" aria-hidden>
        <div className="flex w-11 shrink-0 flex-col items-center gap-2 border-r py-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="size-8" />
          ))}
        </div>
        <div className="flex w-72 shrink-0 flex-col gap-2 border-r p-3">
          <Skeleton className="mb-2 h-5 w-24" />
          {rows(8)}
        </div>
        <div className="flex min-w-0 flex-1 justify-center bg-canvas p-4">
          <Skeleton className="h-full w-full max-w-3xl rounded-lg bg-background" />
        </div>
        <div className="flex w-80 shrink-0 flex-col gap-2 border-l p-3">
          <Skeleton className="mb-2 h-5 w-32" />
          {rows(6)}
        </div>
      </div>
    </div>
  )
}

function LoadedEditor({ detail, registry, canvasContext }: { detail: DocumentDetail; registry: Parameters<typeof Editor>[0]['registry']; canvasContext: Parameters<typeof Editor>[0]['canvasContext'] }) {
  // B24a: a Bangla-first store opens editing Bangla.
  const [store] = useState(() => createEditorStore(detail, undefined, startEditLocale(canvasContext)))
  const title = store.getState().document.title
  const t = useT()
  useEffect(() => {
    const previous = window.document.title
    window.document.title = t('builderChecks.editor.documentTitle', { title })
    return () => {
      window.document.title = previous
    }
  }, [title, t])
  return (
    <EditorStoreContext value={store}>
      <Editor registry={registry} canvasContext={canvasContext} />
    </EditorStoreContext>
  )
}
