import { useState } from 'react'
import { ArrowDownIcon, ArrowUpIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField, RequiredStar } from '@/components/common/form-field'
import { PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useDeleteFaqMutation, useFaqQuery, useReorderFaqMutation, useSaveFaqMutation, type FaqItem } from '@/features/content/api'
import { ContentHeader } from '@/features/content/components/content-header'
import { RichTextEditor } from '@/features/content/components/rich-text-editor'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { bnErrors, readBn, toTranslationsInput, validateBn, type BnValues } from '@/features/translations/translations'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

/** Translatable FAQ fields (E12b): the API keys them like the base fields. */
const FAQ_TRANSLATIONS = [{ name: 'question', max: 255 }, { name: 'answer_html' }] as const
const FAQ_TRANSLATION_NAMES = FAQ_TRANSLATIONS.map((f) => f.name)

/** Mounted inside DialogContent, so each opening starts from the entry (or empty). */
function FaqForm({ item, onDone }: { item: FaqItem | null; onDone: () => void }) {
  const t = useT()
  const save = useSaveFaqMutation()
  const [question, setQuestion] = useState(item?.question ?? '')
  const [answer, setAnswer] = useState(item?.answer_html ?? '')
  const [group, setGroup] = useState(item?.group ?? '')
  const [active, setActive] = useState(item?.is_active ?? true)
  const [bn, setBn] = useState<BnValues>(() => readBn(item?.translations, FAQ_TRANSLATION_NAMES))
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!question.trim()) local.question = t('content.faq.questionRequired')
    if (!answer) local.answer_html = t('content.faq.answerRequired')
    Object.assign(local, validateBn(bn, FAQ_TRANSLATIONS))
    if (Object.keys(local).length > 0) return setErrors(local)

    save.mutate(
      {
        id: item?.id,
        input: { question: question.trim(), answer_html: answer, group: group.trim() || null, is_active: active, translations: toTranslationsInput(bn, FAQ_TRANSLATION_NAMES, item?.translations) },
      },
      {
        onSuccess: () => {
          toast.success(item ? t('content.faq.saved') : t('content.faq.added'))
          onDone()
        },
        onError: (error) => setErrors(fieldErrorMap(error)),
      },
    )
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{item ? t('content.faq.editTitle') : t('content.faq.newTitle')}</DialogTitle>
        <DialogDescription>{t('content.faq.formDescription')}</DialogDescription>
      </DialogHeader>
      <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>
      <FormField label={t('content.faq.question')} error={errors.question} required>
        <Input maxLength={255} value={question} onChange={(e) => setQuestion(e.target.value)} />
      </FormField>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-0.5"><Label htmlFor="faq-answer">{t('content.faq.answer')}</Label><RequiredStar /></div>
        <RichTextEditor id="faq-answer" label={t('content.faq.answer')} value={answer} onChange={setAnswer} invalid={!!errors.answer_html} />
        {errors.answer_html && <p className="text-sm text-destructive">{errors.answer_html}</p>}
      </div>
      <FormField label={t('content.faq.topic')} hint={t('content.faq.topicHint')}>
        <Input maxLength={80} value={group} onChange={(e) => setGroup(e.target.value)} />
      </FormField>
      <div className="flex items-center gap-2">
        <Switch id="faq-active" checked={active} onCheckedChange={setActive} />
        <Label htmlFor="faq-active">{t('content.faq.shown')}</Label>
      </div>
      <BanglaTranslations
        fields={[
          { name: 'question', label: t('content.faq.question'), base: question, max: 255 },
          { name: 'answer_html', label: t('content.faq.answer'), base: answer, kind: 'rich' },
        ]}
        value={bn}
        onChange={setBn}
        errors={bnErrors(errors)}
      />
      {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />} {item ? t('content.faq.save') : t('content.faq.add')}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function FaqPage() {
  const t = useT()
  const faq = useFaqQuery()
  const reorder = useReorderFaqMutation()
  const remove = useDeleteFaqMutation()
  const [editing, setEditing] = useState<FaqItem | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<FaqItem | null>(null)

  const move = (items: FaqItem[], index: number, direction: -1 | 1) => {
    const ids = items.map((i) => i.id)
    const [moved] = ids.splice(index, 1)
    if (moved) ids.splice(index + direction, 0, moved)
    reorder.mutate(ids, { onError: (e) => toast.error(errorMessage(e)) })
  }

  return (
    <div className="flex flex-col gap-6">
      <ContentHeader actions={<PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('content.faq.new'))}</Button>}</PageItem>} />

      <PagePart id="table">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle>{words(t('content.faq.title'))}</CardTitle>}</PageItem>
            <PageItem id="note">{(words) => <CardDescription>{words(t('content.faq.description'))}</CardDescription>}</PageItem>
          </CardHeader>
          <CardContent>
            {faq.isPending ? (
              <LoadingState label={t('content.faq.loading')} />
            ) : faq.error ? (
              <ErrorState error={faq.error} onRetry={() => faq.refetch()} />
            ) : faq.data.length === 0 ? (
              <EmptyState title={t('content.faq.none')} description={t('content.faq.emptyHint')} />
            ) : (
              <ol className="flex flex-col divide-y" aria-label={t('content.faq.entries')}>
                {faq.data.map((item, i) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{item.question}</p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {item.group && <Badge variant="outline">{item.group}</Badge>}
                        {!item.is_active && <Badge variant="soft">{t('content.faq.hidden')}</Badge>}
                      </div>
                    </div>
                    <div className="flex items-center">
                      <Button variant="ghost" size="icon-sm" aria-label={t('content.faq.moveUp', { question: item.question })} disabled={i === 0 || reorder.isPending} onClick={() => move(faq.data, i, -1)}><ArrowUpIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('content.faq.moveDown', { question: item.question })} disabled={i === faq.data.length - 1 || reorder.isPending} onClick={() => move(faq.data, i, 1)}><ArrowDownIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('content.faq.edit', { question: item.question })} onClick={() => setEditing(item)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('content.faq.deleteOf', { question: item.question })} onClick={() => setDeleting(item)}><Trash2Icon /></Button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </PagePart>

      <Dialog open={editing !== undefined} onOpenChange={(open) => !open && setEditing(undefined)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
          {editing !== undefined && <FaqForm item={editing} onDone={() => setEditing(undefined)} />}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('content.faq.delete.title')}
        description={deleting?.question}
        confirmLabel={t('content.faq.delete.confirm')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(t('content.faq.deleted'))
              setDeleting(null)
            },
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      />
    </div>
  )
}
