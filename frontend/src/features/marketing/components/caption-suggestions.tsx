import { useId, useState } from 'react'
import { Loader2Icon, SparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { captionSourceNote } from '@/features/marketing/social'
import { useCaptionSuggestionsMutation, type CaptionLanguage, type CaptionTone } from '@/features/marketing/social-api'
import { ApiError } from '@/lib/api/client'
import type { AdminMessageKey } from '@/i18n/types'
import { translate, useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

const LANGUAGES: { value: CaptionLanguage; label: AdminMessageKey }[] = [
  { value: 'en', label: 'marketing.caption.lang.en' },
  { value: 'bn', label: 'marketing.caption.lang.bn' },
]

const TONES: { value: CaptionTone; label: AdminMessageKey }[] = [
  { value: 'friendly', label: 'marketing.caption.tone.friendly' },
  { value: 'festive', label: 'marketing.caption.tone.festive' },
  { value: 'short', label: 'marketing.caption.tone.short' },
]

function suggestError(error: unknown): string {
  if (error instanceof ApiError && error.status === 429) return translate('marketing.caption.tooMany')
  const map = fieldErrorMap(error)
  return map.product_id ?? map.form ?? Object.values(map)[0] ?? translate('marketing.caption.unavailable')
}

/**
 * "Suggest captions": three captions for the chosen product in English or Bangla and a tone —
 * from AI when it is on, else ready-made ones (the note says which). Render with `key={productId}`.
 */
export function CaptionSuggestions({ productId, onUse }: { productId: string | null; onUse: (caption: string) => void }) {
  const t = useT()
  const id = useId()
  const [open, setOpen] = useState(false)
  const [language, setLanguage] = useState<CaptionLanguage>('en')
  const [tone, setTone] = useState<CaptionTone>('friendly')
  const suggest = useCaptionSuggestionsMutation()
  const result = suggest.data

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!productId} aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen((v) => !v)}>
          <SparklesIcon data-icon="inline-start" /> {t('marketing.caption.suggestCaptions')}
        </Button>
        {!productId && <span className="text-xs text-muted-foreground">{t('marketing.caption.chooseProduct')}</span>}
      </div>

      {open && productId && (
        <div id={`${id}-panel`} className="flex flex-col gap-3 rounded-md border bg-muted/40 p-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-language`}>{t('marketing.caption.language')}</Label>
              <Select value={language} onValueChange={(v) => setLanguage(v as CaptionLanguage)}>
                <SelectTrigger id={`${id}-language`} className="w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map((l) => <SelectItem key={l.value} value={l.value}>{t(l.label)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-tone`}>{t('marketing.caption.tone')}</Label>
              <Select value={tone} onValueChange={(v) => setTone(v as CaptionTone)}>
                <SelectTrigger id={`${id}-tone`} className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TONES.map((tone) => <SelectItem key={tone.value} value={tone.value}>{t(tone.label)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button type="button" size="sm" disabled={suggest.isPending} onClick={() => suggest.mutate({ product_id: productId, language, tone })}>
              {suggest.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {result ? t('marketing.caption.again') : t('marketing.caption.suggest')}
            </Button>
          </div>

          <div aria-live="polite" className="flex flex-col gap-2">
            {suggest.isPending && <p className="text-sm text-muted-foreground">{t('marketing.caption.writing')}</p>}
            {suggest.error && !suggest.isPending && <p role="alert" className="text-sm text-destructive">{suggestError(suggest.error)}</p>}
            {result && !suggest.isPending && (
              <>
                <p className="text-xs text-muted-foreground" data-testid="caption-source">{captionSourceNote(result.source, result.reason)}</p>
                <ol aria-label={t('marketing.caption.suggested')} className="flex flex-col gap-2">
                  {result.captions.map((caption, i) => (
                    <li key={`${i}-${caption}`} className="flex flex-col gap-2 rounded-md border bg-background p-3 sm:flex-row sm:items-start sm:justify-between">
                      <p className="text-sm whitespace-pre-line" lang={suggest.variables?.language === 'bn' ? 'bn' : undefined}>{caption}</p>
                      <Button type="button" variant="outline" size="sm" className="shrink-0" aria-label={t('marketing.caption.useN', { n: String(i + 1) })} onClick={() => onUse(caption)}>
                        {t('marketing.caption.use')}
                      </Button>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
