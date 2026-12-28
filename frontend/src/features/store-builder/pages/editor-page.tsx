import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowLeftIcon } from 'lucide-react'
import { ErrorState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { useCanvasContextQuery, useDocumentQuery, useElementsQuery, type DocumentDetail } from '../api'
import { isAppDocument, PAGE_DESIGNS_PATH, useAppCanvasContext } from '../app-document'
import { localizeElements } from '../catalogue'
import { Editor } from '../editor'
import { onDemand } from '../on-demand'
import { createEditorStore, EditorStoreContext, startEditLocale } from '../store'

const FRESH_MS = 5_000

/** Below the `md` breakpoint (768 px) the editor's panels do not fit. */
const PHONE_QUERY = '(max-width: 767.98px)'

const isPhoneWidth = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches

/** B24d: the quick editor for phones — its own chunk, loaded only on a phone-sized screen. */
const QuickEditor = onDemand(() => import('../quick-edit/quick-editor').then((m) => m.QuickEditor), <PhoneSkeleton />)

/** /admin/storefront/builder/:documentId — the full-screen editor, outside the admin shell. */
export function StoreBuilderEditorPage() {
  const { documentId = '' } = useParams()
  // B24d: decided when the page opens — a phone gets the quick editor; turning it (or widening a
  // window) keeps what is open, so edits in progress are never thrown away. "Open the full editor"
  // switches on purpose (after saving).
  const [quick, setQuick] = useState(isPhoneWidth)
  useEffect(() => {
    if (quick) void QuickEditor.preload()
  }, [quick])
  return <DocumentEditorRoute key={`${documentId}:${quick}`} documentId={documentId} quick={quick} onOpenFull={() => setQuick(false)} />
}

function DocumentEditorRoute({ documentId, quick, onOpenFull }: { documentId: string; quick: boolean; onOpenFull: () => void }) {
  const document = useDocumentQuery(documentId)
  const elements = useElementsQuery()
  // U1: the design of an application page has the admin around it: nothing of the store is loaded for it.
  const app = document.data !== undefined && isAppDocument(document.data)
  const context = useCanvasContextQuery(document.data !== undefined && !app)
  const appContext = useAppCanvasContext()
  const canvasContext = app ? appContext : context.data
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
          if (!app) void context.refetch()
        }} />
        <Button variant="outline" className="mt-4" asChild>
          <Link to={app ? PAGE_DESIGNS_PATH : '/storefront/pages'}>
            <ArrowLeftIcon /> {t(app ? 'appDesigns.back' : 'builderChecks.editor.back')}
          </Link>
        </Button>
      </div>
    )
  }

  if (!document.data || stale || !elements.data || !canvasContext) return quick ? <PhoneSkeleton /> : <EditorSkeleton label={t('builderChecks.editor.opening')} />

  return <LoadedEditor detail={document.data} registry={localizeElements(elements.data)} canvasContext={canvasContext} quick={quick && !app} onOpenFull={onOpenFull} />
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

/** B24d: the quick editor's shape while it opens — the header, the section rows and the bottom bar. */
function PhoneSkeleton() {
  const t = useT()
  return (
    <div role="status" aria-label={t('builderChecks.editor.opening')} aria-busy className="flex min-h-svh flex-col bg-background" data-testid="quick-skeleton">
      <div className="flex h-14 items-center gap-2 border-b px-3" aria-hidden>
        <Skeleton className="size-9" />
        <Skeleton className="h-5 flex-1" />
      </div>
      <div className="flex flex-col gap-2 p-3" aria-hidden>
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    </div>
  )
}

type LoadedProps = {
  detail: DocumentDetail
  registry: Parameters<typeof Editor>[0]['registry']
  canvasContext: Parameters<typeof Editor>[0]['canvasContext']
  quick: boolean
  onOpenFull: () => void
}

function LoadedEditor({ detail, registry, canvasContext, quick, onOpenFull }: LoadedProps) {
  const { locale } = useI18n()
  // B24a: a Bangla-first store opens editing Bangla; U1: an admin page in the language its reader has.
  const [store] = useState(() => createEditorStore(detail, undefined, isAppDocument(detail) ? (locale === 'bn' ? 'bn' : 'en') : startEditLocale(canvasContext)))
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
      {quick ? <QuickEditor registry={registry} canvasContext={canvasContext} onOpenFull={onOpenFull} /> : <Editor registry={registry} canvasContext={canvasContext} />}
    </EditorStoreContext>
  )
}
