import { useRef, useState, type FormEvent, type RefObject } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, Loader2Icon, PlusIcon, SendIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { InDesignOrder, PageFields, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { SafeMarkdown } from '@/features/ai/components/safe-markdown'
import {
  useDeleteNewsletterCampaignMutation,
  useNewsletterCampaignQuery,
  useNewsletterCampaignsQuery,
  useResumeNewsletterCampaignMutation,
  useSaveNewsletterCampaignMutation,
  useSendNewsletterCampaignMutation,
  useSubscriberSummaryQuery,
  useTestNewsletterCampaignMutation,
  type CampaignStatus,
  type NewsletterCampaign,
} from '@/features/content/api'
import { MarketingHeader } from '@/features/marketing/components/marketing-header'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { pageFrom, useBackTo, useListState, useUrlFilters } from '@/lib/use-url-filters'
import { fieldErrorMap } from '@/lib/forms'

/** BD2b: newsletter e-mails to confirmed subscribers (cms.manage, like the subscriber list). */

const STATUS: Record<CampaignStatus, { label: AdminMessageKey; variant: 'outline' | 'warning' | 'success' | 'destructive' }> = {
  draft: { label: 'marketing.newsletter.status.draft', variant: 'outline' },
  sending: { label: 'marketing.newsletter.status.sending', variant: 'warning' },
  sent: { label: 'marketing.newsletter.status.sent', variant: 'success' },
  // CM-01: the sending job failed.
  failed: { label: 'marketing.newsletter.status.failed', variant: 'destructive' },
}
const MAX_SUBJECT = 150

function SubscriberSummaryLine() {
  const t = useT()
  const summary = useSubscriberSummaryQuery()
  if (!summary.data) return null
  const { confirmed, pending, unsubscribed } = summary.data
  return (
    <p className="text-sm text-muted-foreground" data-testid="subscriber-summary">
      {t('marketing.newsletter.summary', { confirmed: String(confirmed), pending: String(pending), unsubscribed: String(unsubscribed) })}{' '}
      <Link to="/content/newsletter" className="underline underline-offset-4">{t('marketing.newsletter.seeSubscribers')}</Link>
    </p>
  )
}

export function NewsletterCampaignsPage() {
  const { t, date: formatDate } = useI18n()
  const date = (iso: string | null) => (iso ? formatDate(iso) : '—')
  // MK-02: the page is in the URL, and links pass the list's address so Back returns to it.
  const [url, setUrl] = useUrlFilters({ page: '1' })
  const page = pageFrom(url.page)
  const listState = useListState()
  const campaigns = useNewsletterCampaignsQuery(page)

  return (
    <div className="flex flex-col gap-6">
      <MarketingHeader
        actions={
          <PageItem id="create">
            {(words) => (
              <Button asChild>
                <Link to="/marketing/newsletter/new" state={listState}><PlusIcon data-icon="inline-start" /> {words(t('marketing.newCampaign'))}</Link>
              </Button>
            )}
          </PageItem>
        }
      />
      <PagePart id="table">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('marketing.newsletter.title'))}</h2></CardTitle>}</PageItem>
            <PageItem id="note">{(words) => <CardDescription>{words(t('marketing.newsletter.description'))}</CardDescription>}</PageItem>
            <PageItem id="subscribers"><SubscriberSummaryLine /></PageItem>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {campaigns.isPending ? (
              <LoadingState label={t('marketing.loadingCampaigns')} />
            ) : campaigns.error ? (
              <ErrorState error={campaigns.error} onRetry={() => void campaigns.refetch()} />
            ) : campaigns.data.items.length === 0 ? (
              <EmptyState title={t('marketing.newsletter.none')} description={t('marketing.newsletter.emptyHint')} />
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead column="subject">{t('marketing.newsletter.subject')}</TableHead>
                      <TableHead column="status">{t('marketing.newsletter.status')}</TableHead>
                      <TableHead column="sent" className="text-right">{t('marketing.newsletter.sentCol')}</TableHead>
                      <TableHead column="date" className="hidden md:table-cell">{t('marketing.newsletter.date')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {campaigns.data.items.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell column="subject"><Link to={`/marketing/newsletter/${c.id}`} state={listState} className="font-medium underline-offset-4 hover:underline">{c.subject}</Link></TableCell>
                        <TableCell column="status"><Badge variant={STATUS[c.status]?.variant ?? 'outline'}>{STATUS[c.status] ? t(STATUS[c.status].label) : c.status}</Badge></TableCell>
                        <TableCell column="sent" className="text-right tabular-nums">{c.status === 'draft' ? '—' : `${c.sent_count} / ${c.recipients_count}`}</TableCell>
                        <TableCell column="date" className="hidden text-sm whitespace-nowrap text-muted-foreground md:table-cell">{date(c.sent_at ?? c.updated_at)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <PaginationBar pagination={campaigns.data.pagination} onPageChange={(next) => setUrl({ page: String(next) })} />
              </>
            )}
          </CardContent>
        </Card>
      </PagePart>
    </div>
  )
}

/** `/marketing/newsletter/new` writes a draft; an existing draft can be edited, tested and sent. */
export function NewsletterCampaignPage() {
  const { campaignId } = useParams()
  const isNew = campaignId === 'new'
  const campaign = useNewsletterCampaignQuery(isNew ? undefined : campaignId)
  const t = useT()

  if (isNew) return <CampaignEditor />
  if (campaign.isPending) return <PagePart id="email"><LoadingState rows={6} label={t('marketing.loadingCampaign')} /></PagePart>
  if (campaign.error) return <PagePart id="email"><ErrorState error={campaign.error} onRetry={() => void campaign.refetch()} /></PagePart>
  return <CampaignEditor key={campaign.data.id} campaign={campaign.data} />
}

function CampaignEditor({ campaign }: { campaign?: NewsletterCampaign }) {
  const back = useBackTo('/marketing/newsletter')
  const { t, dateTime } = useI18n()
  const navigate = useNavigate()
  const save = useSaveNewsletterCampaignMutation(campaign?.id)
  const [subject, setSubject] = useState(campaign?.subject ?? '')
  const [body, setBody] = useState(campaign?.body ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const isDraft = !campaign || campaign.status === 'draft'
  const dirty = subject !== (campaign?.subject ?? '') || body !== (campaign?.body ?? '')
  // UX-MK-02: ask before leaving an unsaved draft; saving a new one moves to its own page without asking.
  const leavingRef = useRef(false)
  const status = campaign ? STATUS[campaign.status] : STATUS.draft

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const found: Record<string, string> = {}
    if (subject.trim() === '') found.subject = t('marketing.newsletter.subjectRequired')
    else if (subject.length > MAX_SUBJECT) found.subject = t('marketing.newsletter.upTo', { max: String(MAX_SUBJECT) })
    if (body.trim() === '') found.body = t('marketing.newsletter.bodyRequired')
    setErrors(found)
    if (Object.keys(found).length > 0) return
    save.mutate(
      { subject: subject.trim(), body },
      {
        onSuccess: (saved) => {
          toast.success(t('marketing.newsletter.draftSaved'))
          if (!campaign) {
            leavingRef.current = true
            navigate(`/marketing/newsletter/${saved.id}`, { replace: true, state: { back } })
          }
        },
        onError: (error) => setErrors(fieldErrorMap(error)),
      },
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <UnsavedGuard when={isDraft && dirty} leavingRef={leavingRef} />
      <PagePart id="header">
        <div className="flex flex-wrap items-center gap-2">
          <PageItem id="back"><Button asChild variant="ghost" size="icon" aria-label={t('marketing.newsletter.back')}><Link to={back}><ArrowLeftIcon /></Link></Button></PageItem>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{campaign ? campaign.subject : t('marketing.newsletter.newTitle')}</h1>
          <PageItem id="status"><Badge variant={status?.variant ?? 'outline'}>{status ? t(status.label) : campaign?.status}</Badge></PageItem>
        </div>
      </PagePart>

      <PagePart id="progress">
        {campaign?.status === 'failed' && <ResumeNote campaign={campaign} />}
        {campaign && !isDraft && campaign.status !== 'failed' && (
          <p role="status" className="text-sm" data-testid="campaign-progress">
            {campaign.status === 'sending'
              ? t('marketing.newsletter.sending', { sent: String(campaign.sent_count), count: campaign.recipients_count })
              : campaign.sent_at
                ? t('marketing.newsletter.sentToOn', { count: campaign.sent_count, date: dateTime(campaign.sent_at) })
                : t('marketing.newsletter.sentTo', { count: campaign.sent_count })}
          </p>
        )}
      </PagePart>

      <PageLayout className="grid gap-6 lg:grid-cols-2">
        <PagePart id="email">
          <Card>
            <CardHeader>
              <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('marketing.newsletter.email'))}</h2></CardTitle>}</PageItem>
              <PageItem id="intro">{(words) => <CardDescription>{words(t('marketing.newsletter.emailDescription'))}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent>
              <PageFields as="form" noValidate onSubmit={submit} aria-label={t('marketing.newsletter.draftForm')} className="flex flex-col gap-4">
                {isDraft && <PageItem id="required_note">{(words) => <p className="-mb-2 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>}
                <FormField name="subject" label={t('marketing.newsletter.subject')} error={errors.subject} required={isDraft}>
                  <Input value={subject} maxLength={MAX_SUBJECT} readOnly={!isDraft} onChange={(e) => setSubject(e.target.value)} />
                </FormField>
                <FormField name="body" label={t('marketing.newsletter.message')} error={errors.body} required={isDraft}>
                  <Textarea rows={14} className="font-mono text-sm" value={body} readOnly={!isDraft} onChange={(e) => setBody(e.target.value)} />
                </FormField>
                {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
                {isDraft && (
                  <PageItem id="buttons">
                    <div className="flex flex-wrap gap-2">
                      <PageItem id="save">
                        {(words) => (
                          <Button type="submit" disabled={save.isPending || (!!campaign && !dirty)}>
                            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                            {words(t('marketing.newsletter.saveDraft'))}
                          </Button>
                        )}
                      </PageItem>
                      {campaign && <DeleteDraft id={campaign.id} leavingRef={leavingRef} />}
                    </div>
                  </PageItem>
                )}
              </PageFields>
            </CardContent>
          </Card>
        </PagePart>

        <PageLayout className="flex flex-col gap-6">
          <PagePart id="preview">
            <Card>
              <CardHeader>
                <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('marketing.newsletter.preview'))}</h2></CardTitle>}</PageItem>
              </CardHeader>
              <CardContent data-testid="campaign-preview">
                {body.trim() === '' ? <p className="text-sm text-muted-foreground">{t('marketing.newsletter.previewEmpty')}</p> : <SafeMarkdown text={body} />}
              </CardContent>
            </Card>
          </PagePart>
          {campaign && isDraft && <PagePart id="send"><SendCard campaign={campaign} dirty={dirty} /></PagePart>}
        </PageLayout>
      </PageLayout>
    </div>
  )
}

function DeleteDraft({ id, leavingRef }: { id: string; leavingRef: RefObject<boolean> }) {
  const back = useBackTo('/marketing/newsletter')
  const t = useT()
  const navigate = useNavigate()
  const remove = useDeleteNewsletterCampaignMutation()
  const [open, setOpen] = useState(false)

  return (
    <>
      <PageItem id="delete">{(words) => <Button type="button" variant="outline" onClick={() => setOpen(true)}><Trash2Icon data-icon="inline-start" /> {words(t('marketing.newsletter.deleteDraft'))}</Button>}</PageItem>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('marketing.newsletter.delete.title')}
        description={t('marketing.newsletter.delete.description')}
        confirmLabel={t('marketing.delete')}
        pending={remove.isPending}
        onConfirm={() =>
          remove.mutate(id, {
            onSuccess: () => {
              toast.success(t('marketing.newsletter.draftDeleted'))
              leavingRef.current = true
              navigate(back)
            },
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      />
    </>
  )
}

/** CM-01: a send whose job failed — how far it got, and Resume (continues after the last subscriber reached). */
function ResumeNote({ campaign }: { campaign: NewsletterCampaign }) {
  const t = useT()
  const resume = useResumeNewsletterCampaignMutation(campaign.id)

  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm" data-testid="campaign-progress">
      <span>{t('marketing.newsletter.failed', { sent: String(campaign.sent_count), count: campaign.recipients_count })}</span>
      <PageItem id="resume">
        {(words) => (
          <Button
            size="sm"
            disabled={resume.isPending}
            onClick={() =>
              resume.mutate(undefined, {
                onSuccess: () => toast.success(t('marketing.newsletter.resumed')),
                onError: (error) => toast.error(errorMessage(error)),
              })
            }
          >
            {resume.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />}
            {words(t('marketing.newsletter.resume'))}
          </Button>
        )}
      </PageItem>
    </div>
  )
}

function SendCard({ campaign, dirty }: { campaign: NewsletterCampaign; dirty: boolean }) {
  const t = useT()
  const summary = useSubscriberSummaryQuery()
  const test = useTestNewsletterCampaignMutation(campaign.id)
  const send = useSendNewsletterCampaignMutation(campaign.id)
  const [email, setEmail] = useState('')
  const [testError, setTestError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const confirmed = summary.data?.confirmed ?? 0

  const sendTest = (e: FormEvent) => {
    e.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setTestError(t('marketing.newsletter.emailRequired'))
      return
    }
    setTestError(null)
    test.mutate(email.trim(), {
      onSuccess: () => toast.success(t('marketing.newsletter.testSent', { email: email.trim() })),
      onError: (error) => setTestError(fieldErrorMap(error).email ?? errorMessage(error)),
    })
  }

  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('marketing.newsletter.send'))}</h2></CardTitle>}</PageItem>
        <PageItem id="intro" stays={dirty}>{(words) => <CardDescription>{dirty ? t('marketing.newsletter.sendDirty') : words(t('marketing.newsletter.sendHint'))}</CardDescription>}</PageItem>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <InDesignOrder>
          <PageItem id="test">
            <form noValidate onSubmit={sendTest} className="flex flex-wrap items-end gap-2" aria-label={t('marketing.newsletter.testForm')}>
              <FormField name="email" label={t('marketing.newsletter.testTo')} error={testError ?? undefined} className="min-w-56 flex-1">
                <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </FormField>
              <PageItem id="send_test">
                {(words) => (
                  <Button type="submit" variant="outline" disabled={dirty || test.isPending}>
                    {test.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                    {words(t('marketing.newsletter.sendTest'))}
                  </Button>
                )}
              </PageItem>
            </form>
          </PageItem>
          <PageItem id="send">
            <Button className="self-start" disabled={dirty || send.isPending || confirmed === 0} onClick={() => setConfirming(true)}>
              <SendIcon data-icon="inline-start" /> {t('marketing.newsletter.sendTo', { count: confirmed })}
            </Button>
          </PageItem>
          {summary.data && confirmed === 0 && <PageItem id="no_subscribers">{(words) => <p className="text-sm text-muted-foreground">{words(t('marketing.newsletter.noConfirmed'))}</p>}</PageItem>}
        </InDesignOrder>
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t('marketing.newsletter.confirm.title', { count: confirmed })}
          description={t('marketing.newsletter.confirm.description', { subject: campaign.subject })}
          confirmLabel={t('marketing.newsletter.confirm.send')}
          destructive={false}
          pending={send.isPending}
          onConfirm={() =>
            send.mutate(undefined, {
              onSuccess: () => {
                setConfirming(false)
                toast.success(t('marketing.newsletter.started'))
              },
              onError: (e) => {
                setConfirming(false)
                toast.error(errorMessage(e))
              },
            })
          }
        />
      </CardContent>
    </Card>
  )
}
