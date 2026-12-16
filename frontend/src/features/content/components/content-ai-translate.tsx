import { useEffect, useRef, useState } from 'react'
import { Loader2Icon, SparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useCurrentUserQuery } from '@/features/auth/api'
import { useCan } from '@/features/auth/use-auth'
import { isBlank } from '@/features/online-catalog/ai-writer'
import type { BnValues, TranslationField } from '@/features/translations/translations'
import { useT } from '@/i18n/use-i18n'
import { contentAiOn, describeContentAiError, TRANSLATABLE_FIELDS, useContentAiMutation, type ContentAiInput, type TranslatableField } from '../ai'

/** The request key of a Bangla field the AI can translate (`html` for the rich text), or null. */
function requestKey(field: TranslationField): TranslatableField | 'html' | null {
  if (field.name === 'body_html') return field.kind === 'rich' ? 'html' : null
  return (TRANSLATABLE_FIELDS as readonly string[]).includes(field.name) ? (field.name as TranslatableField) : null
}

/**
 * CE3: "Translate with AI" in a page's or blog post's Bangla section: the English title, text and
 * search texts go to the AI and come back into the Bangla fields, to check before saving. Fields
 * with Bangla already are replaced only when staff say so.
 */
export function ContentAiTranslate({ fields, value, onChange }: { fields: readonly TranslationField[]; value: BnValues; onChange: (next: BnValues) => void }) {
  const t = useT()
  const { data: me } = useCurrentUserQuery()
  const can = useCan()
  const ask = useContentAiMutation()
  const [asking, setAsking] = useState(false)
  const [done, setDone] = useState<number | null>(null)
  // The answer goes into the Bangla values as they are when it arrives.
  const latest = useRef(value)
  useEffect(() => {
    latest.current = value
  })

  const sendable = fields.filter((f) => requestKey(f) !== null && !isBlank(f.base ?? '', f.kind === 'rich'))
  if (!contentAiOn(me) || !can('cms.manage') || sendable.length === 0) return null
  const filled = sendable.filter((f) => !isBlank(value[f.name] ?? '', f.kind === 'rich'))
  const empty = sendable.filter((f) => !filled.includes(f))

  const run = (chosen: readonly TranslationField[]) => {
    setAsking(false)
    setDone(null)
    const input: ContentAiInput = { task: 'translate' }
    for (const f of chosen) input[requestKey(f)!] = (f.base ?? '').trim()
    ask.mutate(
      { input },
      {
        onSuccess: (answer) => {
          const next = { ...latest.current }
          let count = 0
          for (const f of chosen) {
            const text = answer[requestKey(f)!]
            if (!text) continue
            next[f.name] = f.max ? text.slice(0, f.max) : text
            count++
          }
          onChange(next)
          setDone(count)
        },
      },
    )
  }
  const error = ask.isError ? describeContentAiError(ask.error) : null

  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={ask.isPending} onClick={() => (filled.length > 0 ? setAsking(true) : run(sendable))}>
        {ask.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SparklesIcon data-icon="inline-start" />}
        {ask.isPending ? t('content.ai.translating') : t('content.ai.translate')}
      </Button>
      {done !== null && !ask.isPending && (
        <span role="status" className="text-xs text-muted-foreground">{done > 0 ? t('content.ai.translated', { count: done }) : t('content.ai.translatedNone')}</span>
      )}
      {error && !ask.isPending && (
        <p role="alert" className="w-full text-sm text-destructive">{error.title}: {error.message}</p>
      )}
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('content.ai.translateReplaceTitle')}</DialogTitle>
            <DialogDescription>{t('content.ai.translateReplaceText', { fields: filled.map((f) => f.label).join(', ') })}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
            {empty.length > 0 && <Button type="button" variant="outline" onClick={() => run(empty)}>{t('content.ai.translateEmptyOnly')}</Button>}
            <Button type="button" onClick={() => run(sendable)}>{t('content.ai.translateAll')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
