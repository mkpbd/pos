import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Loader2Icon, RotateCcwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { InDesignOrder, PageItem } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import { BATCH_RECALL_EVENT, BATCH_RECALL_EXAMPLES, BATCH_RECALL_PLACEHOLDERS, BIRTHDAY_POINTS_EVENT, CART_REMINDER_EVENT, DUE_REMINDER_EVENT, LAYAWAY_DUE_EVENT, ORDER_READY_EVENT, SALE_RECEIPT_EVENT, templateEvents, useSaveSmsSettingsMutation, type SmsSettings, type SmsTemplate, type SmsTemplates, type TemplateEvent } from '@/features/sms/api'
import { analyzeSms, describeSms, EXAMPLE_VALUES, insertAt, renderSmsTemplate } from '@/features/sms/sms-text'
import { useT } from '@/i18n/use-i18n'
import { useReportDirty } from '@/lib/dirty-parts'
import { fieldErrorMap } from '@/lib/forms'

export const MAX_TEMPLATE = 480


/** POS1d: the sale receipt knows the invoice, not an order or a courier. */
const SALE_RECEIPT_PLACEHOLDERS = ['shop', 'name', 'invoice', 'total', 'link']
const SALE_RECEIPT_EXAMPLES = { invoice: 'INV-MAIN-000123', link: 'https://shop.example.com/receipt/k3Jx9QaZ' }

/** R1: the due reminder knows the amount owed, CT1 the pay-by date, and the shop's account page. */
const DUE_REMINDER_PLACEHOLDERS = ['shop', 'name', 'due', 'date', 'link']
const DUE_REMINDER_EXAMPLES = { due: '2,450.00', date: '2026-12-31', link: 'https://shop.example.com/account' }

/** BD2b: the cart reminder links to the store's cart. */
const CART_REMINDER_PLACEHOLDERS = ['shop', 'name', 'link']
const CART_REMINDER_EXAMPLES = { link: 'https://shop.example.com/cart' }

/** LOY2: the birthday text knows the points credited. */
const BIRTHDAY_POINTS_PLACEHOLDERS = ['shop', 'name', 'points']
const BIRTHDAY_POINTS_EXAMPLES = { points: '50' }

/** LAY1: the layaway reminder knows the layaway number, what is left and the due date. */
const LAYAWAY_DUE_PLACEHOLDERS = ['shop', 'name', 'order', 'due', 'date']
/** BD3: {branch} is the pickup point. */
const ORDER_READY_PLACEHOLDERS = ['shop', 'name', 'order', 'branch', 'link']
const ORDER_READY_EXAMPLES = { order: 'WEB-000123', branch: 'Dhanmondi shop' }
const LAYAWAY_DUE_EXAMPLES = { order: 'LAY-MAIN-000012', due: '1,500.00', date: '2026-12-31' }

/** Placeholders and example values of an event's template (the order events share the server's list). */
function eventPlaceholders(event: TemplateEvent, all: string[], vars: Record<string, string>): { placeholders: string[]; vars: Record<string, string> } {
  if (event === SALE_RECEIPT_EVENT) return { placeholders: SALE_RECEIPT_PLACEHOLDERS, vars: { ...vars, ...SALE_RECEIPT_EXAMPLES } }
  if (event === DUE_REMINDER_EVENT) return { placeholders: DUE_REMINDER_PLACEHOLDERS, vars: { ...vars, ...DUE_REMINDER_EXAMPLES } }
  if (event === CART_REMINDER_EVENT) return { placeholders: CART_REMINDER_PLACEHOLDERS, vars: { ...vars, ...CART_REMINDER_EXAMPLES } }
  if (event === BATCH_RECALL_EVENT) return { placeholders: BATCH_RECALL_PLACEHOLDERS, vars: { ...vars, ...BATCH_RECALL_EXAMPLES } }
  if (event === BIRTHDAY_POINTS_EVENT) return { placeholders: BIRTHDAY_POINTS_PLACEHOLDERS, vars: { ...vars, ...BIRTHDAY_POINTS_EXAMPLES } }
  if (event === LAYAWAY_DUE_EVENT) return { placeholders: LAYAWAY_DUE_PLACEHOLDERS, vars: { ...vars, ...LAYAWAY_DUE_EXAMPLES } }
  if (event === ORDER_READY_EVENT) return { placeholders: ORDER_READY_PLACEHOLDERS, vars: { ...vars, ...ORDER_READY_EXAMPLES } }
  return { placeholders: all.filter((p) => !['invoice', 'due', 'product', 'batch', 'shop_phone', 'points', 'date', 'branch'].includes(p)), vars }
}

const EMPTY: SmsTemplate = { enabled: false, en: '', bn: '' }
const templateOf = (templates: SmsTemplates, event: TemplateEvent): SmsTemplate => templates[event] ?? EMPTY

type Lang = 'en' | 'bn'
const LANGS: Lang[] = ['en', 'bn']

const sameTemplates = (a: SmsTemplates, b: SmsTemplates) =>
  templateEvents(a).every((e) => {
    const [x, y] = [templateOf(a, e), templateOf(b, e)]
    return x.enabled === y.enabled && x.en === y.en && x.bn === y.bn
  })

/** SMS → Message templates: one per order event, in English and Bangla, with a live SMS counter. */
export function TemplatesCard({ settings, canManage }: { settings: SmsSettings; canManage: boolean }) {
  const save = useSaveSmsSettingsMutation()
  const me = useAuth()
  const t = useT()
  const [draft, setDraft] = useState<SmsTemplates>(settings.templates)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const dirty = !sameTemplates(draft, settings.templates)
  useReportDirty('templates', canManage && dirty)
  const vars = { ...EXAMPLE_VALUES, shop: me.organization?.name ?? t('sms.templates.yourShop') }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const found: Record<string, string> = {}
    for (const event of templateEvents(draft)) {
      const template = templateOf(draft, event)
      for (const lang of LANGS) {
        if (template[lang].length > MAX_TEMPLATE) found[`templates.${event}.${lang}`] = t('sms.templates.tooLong', { max: MAX_TEMPLATE })
      }
      if (template.enabled && template.en.trim() === '') found[`templates.${event}.en`] = t('sms.templates.englishRequired')
    }
    setErrors(found)
    if (Object.keys(found).length > 0) return
    save.mutate(
      { templates: draft },
      {
        onSuccess: (saved) => {
          setDraft(saved.templates)
          toast.success(t('sms.templates.saved'))
        },
        onError: (error) => setErrors(fieldErrorMap(error)),
      },
    )
  }

  return (
    <Card>
      <CardHead h2 title={t('sms.templates.title')} description={t('sms.templates.description')} />
      <CardContent>
        <form noValidate onSubmit={onSubmit} aria-label={t('sms.templates.form')} className="flex flex-col gap-6">
          <InDesignOrder>
            {templateEvents(draft).map((event) => (
              <PageItem key={event} id={event} stays={Object.keys(errors).some((key) => key.startsWith(`templates.${event}`))}>
                {(words, help) => (
                  <TemplateEditor
                    event={event}
                    title={words(t(`sms.purpose.${event}`))}
                    hint={help(t(`sms.eventHint.${event}`))}
                    value={templateOf(draft, event)}
                    fallback={settings.default_templates[event] ?? templateOf(settings.templates, event)}
                    {...eventPlaceholders(event, settings.placeholders, vars)}
                    canManage={canManage}
                    errors={errors}
                    onChange={(next) => setDraft((d) => ({ ...d, [event]: next }))}
                  />
                )}
              </PageItem>
            ))}
          </InDesignOrder>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          {canManage && (
            <div className="flex flex-wrap justify-end gap-2">
              <PageItem id="discard">
                {(words) => (
                  <Button type="button" variant="outline" disabled={!dirty || save.isPending} onClick={() => { setDraft(settings.templates); setErrors({}) }}>
                    {words(t('sms.discard'))}
                  </Button>
                )}
              </PageItem>
              <PageItem id="save">
                {(words) => (
                  <Button type="submit" disabled={!dirty || save.isPending}>
                    {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                    {words(t('sms.templates.save'))}
                  </Button>
                )}
              </PageItem>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

type EditorProps = {
  event: TemplateEvent
  title: string
  hint: ReactNode
  value: SmsTemplate
  fallback: SmsTemplate
  placeholders: string[]
  vars: Record<string, string>
  canManage: boolean
  errors: Record<string, string>
  onChange: (value: SmsTemplate) => void
}

function TemplateEditor({ event, title, hint, value, fallback, placeholders, vars, canManage, errors, onChange }: EditorProps) {
  const id = useId()
  const t = useT()
  const refs = { en: useRef<HTMLTextAreaElement>(null), bn: useRef<HTMLTextAreaElement>(null) }
  const [target, setTarget] = useState<Lang>('en')
  const isDefault = value.en === fallback.en && value.bn === fallback.bn

  const insert = (name: string) => {
    const el = refs[target].current
    const { value: text, caret } = insertAt(value[target], `{${name}}`, el?.selectionStart ?? null, el?.selectionEnd ?? null)
    if (text.length > MAX_TEMPLATE) return
    onChange({ ...value, [target]: text })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(caret, caret)
    })
  }

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-md border p-4" data-testid={`template-${event}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 id={`${id}-title`} className="text-sm font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
        <div className="flex items-center gap-2">
          <Switch id={`${id}-enabled`} checked={value.enabled} disabled={!canManage} onCheckedChange={(on) => onChange({ ...value, enabled: on })} />
          <Label htmlFor={`${id}-enabled`}>
            {t('sms.template.send')} <span className="sr-only">{t('sms.template.sendFor', { title })}</span>
          </Label>
        </div>
      </div>

      {LANGS.map((lang) => {
        const text = value[lang]
        const error = errors[`templates.${event}.${lang}`]
        const preview = renderSmsTemplate(text, vars, placeholders)
        const count = analyzeSms(preview)
        return (
          <div key={lang} className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-${lang}`}>
              {t(`sms.lang.${lang}`)} <span className="sr-only">{t('sms.template.textFor', { title })}</span>
            </Label>
            <Textarea
              id={`${id}-${lang}`}
              ref={refs[lang]}
              rows={3}
              lang={lang}
              maxLength={MAX_TEMPLATE}
              readOnly={!canManage}
              placeholder={lang === 'bn' ? t('sms.template.bnPlaceholder') : undefined}
              value={text}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-${lang}-count`}
              onFocus={() => setTarget(lang)}
              onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
            />
            <p id={`${id}-${lang}-count`} className={error ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'} data-testid={`template-${event}-${lang}-count`}>
              {error ?? (text.trim() === '' ? (lang === 'bn' ? t('sms.template.usesEnglish') : t('sms.template.empty')) : t('sms.template.withExamples', { counter: describeSms(count) }))}
            </p>
          </div>
        )
      })}

      {canManage && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">{t(`sms.template.insertInto.${target}`)}</span>
          {placeholders.map((name) => (
            <Button
              key={name}
              type="button"
              variant="outline"
              size="xs"
              className="font-mono"
              aria-label={t(`sms.template.insertAria.${target}`, { token: `{${name}}`, title })}
              // Keep the caret in the text area while clicking.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(name)}
            >
              {`{${name}}`}
            </Button>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="ml-auto"
            disabled={isDefault}
            aria-label={t('sms.template.resetAria', { title })}
            onClick={() => onChange({ ...value, en: fallback.en, bn: fallback.bn })}
          >
            <RotateCcwIcon data-icon="inline-start" /> {t('sms.template.reset')}
          </Button>
        </div>
      )}
    </section>
  )
}
