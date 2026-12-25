import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { CheckIcon, ExternalLinkIcon, EyeOffIcon, Loader2Icon, MessageSquareReplyIcon, PencilIcon, SearchIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ProductFilter } from '@/features/reviews/components/product-filter'
import { ReviewsHeader } from '@/features/reviews/components/reviews-header'
import { useAnswerQuestionMutation, useModerateQuestionMutation, useQuestionsQuery, type ProductQuestion, type QuestionModeration } from '@/features/reviews/questions-api'
import {
  ANSWER_MAX,
  askedInBangla,
  emptyQuestionTitle,
  QUESTION_TABS,
  questionFiltersFromSearchParams,
  questionFiltersToSearchParams,
  questionListParams,
  questionStatusBadge,
  questionTabLabel,
  type QuestionFilters,
  type QuestionTab,
} from '@/features/reviews/questions'
import { formatDateTime } from '@/features/web-orders/orders'
import { ApiError } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { errorMessage as apiErrorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 404) return translate('reviews.q.gone')
  return error instanceof Error ? apiErrorMessage(error) : translate('reviews.genericError')
}

type AnswerFormProps = {
  question: ProductQuestion
  pending: boolean
  /** A refused answer from the server. */
  error?: string
  onSubmit: (answer: string, publish: boolean) => void
  onCancel: () => void
  /** UX-MK-03: whether the typed answer differs from the saved one. */
  onDirtyChange: (dirty: boolean) => void
}

/** Write or edit the answer; publishing shows it under the question on the product page. */
function AnswerForm({ question, pending, error, onSubmit, onCancel, onDirtyChange }: AnswerFormProps) {
  const t = useT()
  const id = useId()
  const [text, setText] = useState(question.answer ?? '')
  const [empty, setEmpty] = useState(false)
  const published = question.status === 'published'
  const dirty = text !== (question.answer ?? '')
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange(false), [onDirtyChange])
  const message = empty ? t('reviews.q.writeFirst') : error

  const send = (publish: boolean) => {
    if (pending) return
    const answer = text.trim()
    if (answer) onSubmit(answer, publish)
    else setEmpty(true)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    send(true)
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3" aria-label={t('reviews.q.answerTo', { name: question.name })}>
      <Label htmlFor={`${id}-answer`}>{t('reviews.q.yourAnswer')}</Label>
      <Textarea
        id={`${id}-answer`}
        autoFocus
        rows={4}
        maxLength={ANSWER_MAX}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setEmpty(false)
        }}
        aria-invalid={message ? true : undefined}
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`} className={message ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}>
        {message ??
          `${text.length}/${ANSWER_MAX} · ${published ? t('reviews.q.changesLive') : t('reviews.q.shownOnce', { name: question.name })}`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <CheckIcon data-icon="inline-start" />}
          {published ? t('reviews.q.saveAnswer') : t('reviews.q.publishAnswer')}
        </Button>
        {!published && (
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => send(false)}>
            {t('reviews.q.saveDraft')}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={onCancel}>
          {t('reviews.q.cancel')}
        </Button>
      </div>
    </form>
  )
}

type CardProps = {
  question: ProductQuestion
  timeZone: string | undefined
  canModerate: boolean
  busy: boolean
  answering: boolean
  answerError?: string
  /** Offer "Only this product" (no product filter yet). */
  canFilterProduct: boolean
  onStartAnswer: () => void
  onCancelAnswer: () => void
  onAnswerDirty: (dirty: boolean) => void
  onAnswer: (answer: string, publish: boolean) => void
  onPublish: () => void
  onReject: () => void
  onDelete: () => void
  onOnlyProduct: () => void
}

function QuestionCard({ question: q, timeZone, canModerate, busy, answering, answerError, canFilterProduct, onStartAnswer, onCancelAnswer, onAnswerDirty, onAnswer, onPublish, onReject, onDelete, onOnlyProduct }: CardProps) {
  const t = useT()
  const badge = questionStatusBadge(q)
  const bangla = askedInBangla(q)

  return (
    <li className="flex flex-col gap-3 rounded-md border p-4" aria-label={t('reviews.q.cardLabel', { product: q.product.name, name: q.name })}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="font-medium wrap-break-word">{q.product.name}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {q.product.slug && (
              <a href={`/product/${q.product.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2 hover:text-foreground">
                {t('reviews.q.viewInStore')} <ExternalLinkIcon className="size-3" aria-hidden />
                <span className="sr-only">{t('reviews.q.newTab')}</span>
              </a>
            )}
            {canFilterProduct && (
              <button type="button" className="text-muted-foreground underline underline-offset-2 hover:text-foreground" aria-label={t('reviews.q.onlyProductLabel', { product: q.product.name })} onClick={onOnlyProduct}>
                {t('reviews.q.onlyProduct')}
              </button>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm whitespace-nowrap text-muted-foreground">{formatDateTime(q.created_at, timeZone)}</span>
          <Badge variant={badge.variant}>{badge.label}</Badge>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground wrap-break-word">
          <span>
            {q.name} · <a className="underline" href={`mailto:${q.email}`}>{q.email}</a>
          </span>
          {bangla && (
            <Badge variant="outline" title={t('reviews.q.askedOnBangla')}>
              {rich(t('reviews.q.askedIn'), { bangla: <span lang="bn">বাংলা</span> })}
            </Badge>
          )}
        </p>
        <p className="wrap-break-word whitespace-pre-line" lang={bangla ? 'bn' : undefined} data-testid="question-text">{q.question}</p>
      </div>

      {q.answer && !answering && (
        <div className="rounded-md border-l-4 border-primary/50 bg-muted/40 p-3" data-testid="question-answer">
          <p className="text-xs font-medium text-muted-foreground">{q.status === 'published' ? t('reviews.q.answerOnPage') : t('reviews.q.answerSaved')}</p>
          <p className="mt-1 text-sm wrap-break-word whitespace-pre-line">{q.answer}</p>
          {q.answered_at && (
            <p className="mt-1 text-xs text-muted-foreground">
              {t('reviews.q.answered')}{q.answered_by_name && ` ${t('reviews.moderatedBy', { name: q.answered_by_name })}`} · {formatDateTime(q.answered_at, timeZone)}
            </p>
          )}
        </div>
      )}

      {answering && <AnswerForm question={q} pending={busy} error={answerError} onSubmit={onAnswer} onCancel={onCancelAnswer} onDirtyChange={onAnswerDirty} />}

      {canModerate && !answering && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('reviews.q.actions')}>
          {q.status !== 'published' && q.answer && (
            <Button size="sm" disabled={busy} onClick={onPublish}>
              <CheckIcon data-icon="inline-start" /> {t('reviews.q.publishAnswer')}
            </Button>
          )}
          <Button size="sm" variant={q.answer ? 'outline' : 'default'} disabled={busy} onClick={onStartAnswer}>
            {q.answer ? <PencilIcon data-icon="inline-start" /> : <MessageSquareReplyIcon data-icon="inline-start" />}
            {q.answer ? t('reviews.q.editAnswer') : t('reviews.q.answer')}
          </Button>
          {q.status !== 'rejected' && (
            <Button size="sm" variant="outline" disabled={busy} onClick={onReject}>
              {q.status === 'published' ? <EyeOffIcon data-icon="inline-start" /> : <XIcon data-icon="inline-start" />}
              {q.status === 'published' ? t('reviews.q.unpublish') : t('reviews.reject')}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy} onClick={onDelete}>
            <Trash2Icon data-icon="inline-start" /> {t('reviews.delete')}
          </Button>
        </div>
      )}
    </li>
  )
}

/**
 * Shoppers' questions about products (P1b): waiting ones first. Moderators answer and publish
 * (the answer shows under the question on the product page), reject or delete; reviews.view alone
 * reads them.
 */
export function QuestionsPage() {
  const t = useT()
  const me = useAuth()
  const can = useCan()
  const canModerate = can('reviews.moderate')
  const timeZone = me.organization?.timezone
  const [searchParams, setSearchParams] = useSearchParams()
  const filters = questionFiltersFromSearchParams(searchParams)
  // The box is local so typing stays smooth; the address follows the debounced term.
  const [search, setSearch] = useState(filters.search)
  const term = useDebouncedValue(search.trim(), 300)
  const params = questionListParams(filters, term)
  const questions = useQuestionsQuery(params)
  const answer = useAnswerQuestionMutation()
  const moderate = useModerateQuestionMutation()
  const [answeringId, setAnsweringId] = useState<string | null>(null)
  const [answerError, setAnswerError] = useState<string | undefined>()
  const [deleting, setDeleting] = useState<ProductQuestion | null>(null)
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null)
  const busy = answer.isPending || moderate.isPending

  // UX-MK-03: an open answer with typed text is asked about before another answer, tab, page or product filter drops it.
  const [answerDirty, setAnswerDirty] = useState(false)
  const [discard, setDiscard] = useState<{ run: () => void } | null>(null)
  const leavingRef = useRef(false)
  const ask = (action: () => void) => {
    if (answeringId && answerDirty) setDiscard({ run: action })
    else action()
  }

  const update = (patch: Partial<QuestionFilters>) => ask(() => apply(patch))
  const apply = (patch: Partial<QuestionFilters>) =>
    setSearchParams(questionFiltersToSearchParams({ ...filters, search: search.trim(), page: 1, ...patch }), { replace: true })

  const urlSearch = filters.search
  useEffect(() => {
    if (term === urlSearch) return
    setSearchParams(
      (current) => questionFiltersToSearchParams({ ...questionFiltersFromSearchParams(current), search: term, page: 1 }),
      { replace: true },
    )
  }, [term, urlSearch, setSearchParams])

  const rows = questions.data?.items ?? []
  const answeringName = rows.find((q) => q.id === answeringId)?.name ?? ''
  const pendingCount = questions.data?.pendingCount ?? null
  const productName = filters.product ? (picked?.id === filters.product ? picked.name : (rows.find((q) => q.product.id === filters.product)?.product.name ?? null)) : null
  const filtered = !!(term || filters.product)

  const sendAnswer = (q: ProductQuestion, text: string, publish: boolean, fromForm: boolean) => {
    setAnswerError(undefined)
    answer.mutate(
      { id: q.id, answer: text, publish },
      {
        onSuccess: () => {
          toast.success(t(!publish ? 'reviews.q.done.saved' : q.status === 'published' ? 'reviews.q.done.updated' : 'reviews.q.done.published'))
          setAnsweringId(null)
        },
        onError: (error) => {
          if (fromForm && error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
            const errors = fieldErrorMap(error)
            setAnswerError(errors.answer ?? errors.form ?? error.message)
            return
          }
          toast.error(errorMessage(error))
          if (error instanceof ApiError && error.status === 404) setAnsweringId(null)
        },
      },
    )
  }

  const run = (input: QuestionModeration, question: ProductQuestion, onDone?: () => void) =>
    moderate.mutate(input, {
      onSuccess: () => {
        toast.success(t(input.action === 'delete' ? 'reviews.q.done.deleted' : question.status === 'published' ? 'reviews.q.done.unpublished' : 'reviews.q.done.rejected'))
        onDone?.()
      },
      onError: (error) => {
        toast.error(errorMessage(error))
        onDone?.()
      },
    })

  return (
    <div className="flex flex-col gap-6">
      <ReviewsHeader title={t('reviews.q.title')} description={t('reviews.q.description')} />
      <PagePart id="note">{!canModerate && <p className="-mt-3 text-sm text-muted-foreground" data-testid="questions-read-only">{t('reviews.q.readOnly')}</p>}</PagePart>

      <PagePart id="table">
        <Card>
          <CardContent className="flex flex-col gap-4">
            <PagePart id="filters">
              <PageItems className="flex flex-wrap items-center gap-3">
                <PageItem id="status">
                  <Tabs value={filters.tab} onValueChange={(v) => update({ tab: v as QuestionTab })}>
                    <TabsList aria-label={t('reviews.q.statusLabel')}>
                      {QUESTION_TABS.map((tab) => {
                        const count = tab === 'pending' && pendingCount !== null && pendingCount > 0 ? pendingCount : null
                        return (
                          <TabsTrigger key={tab} value={tab} aria-label={count ? t('reviews.q.waiting', { tab: questionTabLabel(tab), count: String(count) }) : undefined}>
                            {questionTabLabel(tab)}
                            {count && (
                              <Badge variant="warning" className="ml-1" data-testid="pending-count">
                                {count}
                              </Badge>
                            )}
                          </TabsTrigger>
                        )
                      })}
                    </TabsList>
                  </Tabs>
                </PageItem>
                <PageItem id="product">
                  <ProductFilter
                    value={filters.product}
                    name={productName}
                    canSearch={can('products.view')}
                    onChange={(product) =>
                      ask(() => {
                        setPicked(product)
                        apply({ product: product?.id ?? null })
                      })
                    }
                  />
                </PageItem>
                <PageItem id="search">
                  {(words) => (
                    <div className="relative min-w-56 flex-1">
                      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input className="pl-8" placeholder={words(t('reviews.q.searchPlaceholder'))} aria-label={words(t('reviews.q.search'))} value={search} onChange={(e) => setSearch(e.target.value)} />
                    </div>
                  )}
                </PageItem>
              </PageItems>
            </PagePart>

            {questions.isPending ? (
              <LoadingState label={t('reviews.q.loading')} />
            ) : questions.error ? (
              <ErrorState error={questions.error} onRetry={() => questions.refetch()} />
            ) : rows.length === 0 ? (
              <EmptyState
                title={filtered ? t('reviews.q.noMatch') : emptyQuestionTitle(filters.tab)}
                description={filtered ? undefined : t('reviews.q.emptyHint')}
              />
            ) : (
              <>
                <ul className="flex flex-col gap-3" aria-label={t('reviews.q.listLabel')}>
                  {rows.map((q) => (
                    <QuestionCard
                      key={q.id}
                      question={q}
                      timeZone={timeZone}
                      canModerate={canModerate}
                      busy={busy}
                      answering={answeringId === q.id}
                      answerError={answeringId === q.id ? answerError : undefined}
                      canFilterProduct={!filters.product}
                      onStartAnswer={() =>
                        ask(() => {
                          setAnswerError(undefined)
                          setAnsweringId(q.id)
                        })
                      }
                      onCancelAnswer={() => setAnsweringId(null)}
                      onAnswerDirty={setAnswerDirty}
                      onAnswer={(text, publish) => sendAnswer(q, text, publish, true)}
                      onPublish={() => q.answer && sendAnswer(q, q.answer, true, false)}
                      onReject={() => run({ id: q.id, action: 'reject' }, q)}
                      onDelete={() => setDeleting(q)}
                      onOnlyProduct={() =>
                        ask(() => {
                          setPicked({ id: q.product.id, name: q.product.name })
                          apply({ product: q.product.id })
                        })
                      }
                    />
                  ))}
                </ul>
                {questions.data && <PagePart id="pagination"><PaginationBar pagination={questions.data.pagination} onPageChange={(page) => update({ page })} /></PagePart>}
              </>
            )}
          </CardContent>
        </Card>
      </PagePart>

      <UnsavedGuard when={answerDirty} leavingRef={leavingRef} />
      <ConfirmDialog
        open={!!discard}
        onOpenChange={(open) => !open && setDiscard(null)}
        title={t('reviews.q.discardTitle', { name: answeringName })}
        description={t('reviews.q.discardText')}
        confirmLabel={t('reviews.q.discardConfirm')}
        onConfirm={() => {
          const action = discard?.run
          setDiscard(null)
          setAnsweringId(null)
          setAnswerDirty(false)
          action?.()
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open && !moderate.isPending) setDeleting(null)
        }}
        title={t('reviews.q.deleteTitle')}
        description={deleting ? t('reviews.q.deleteText', { name: deleting.name, product: deleting.product.name }) : ''}
        confirmLabel={t('reviews.q.deleteConfirm')}
        pending={moderate.isPending}
        onConfirm={() => {
          if (deleting) run({ id: deleting.id, action: 'delete' }, deleting, () => setDeleting(null))
        }}
      />
    </div>
  )
}
