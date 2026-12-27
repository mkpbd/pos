import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { PageFields, PageForm, PageItem } from '@/components/common/page-part'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSaveStorefrontSettingsMutation, type StorefrontSettings } from '@/features/storefront/api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import {
  ASSISTANT_LIMITS,
  assistantProblems,
  assistantServerErrors,
  HANDOFF_CHOICES,
  readAssistantSettings,
  toAssistantInput,
  type AssistantField,
  type AssistantSettings,
} from './model'

type Form = Omit<AssistantSettings, 'daily_conversation_limit'> & { daily_conversation_limit: string }

const toForm = (s: AssistantSettings): Form => ({ ...s, daily_conversation_limit: String(s.daily_conversation_limit) })
const fromForm = (f: Form): AssistantSettings => ({ ...f, daily_conversation_limit: f.daily_conversation_limit.trim() === '' ? NaN : Number(f.daily_conversation_limit) })

/**
 * AI2b assistant settings: on/off, name, greeting (English + Bangla), daily conversation limit and
 * hand-off. Saved together through the storefront settings endpoint's `assistant` key.
 * Render with `key` = settings.updated_at so a save from elsewhere refreshes the form.
 */
export function AssistantSettingsCard({ settings }: { settings: StorefrontSettings }) {
  const t = useT()
  const id = useId()
  const hasWhatsapp = Boolean(settings.whatsapp_number)
  const saved = readAssistantSettings(settings.assistant, hasWhatsapp)
  const [form, setForm] = useState<Form>(() => toForm(saved))
  const [errors, setErrors] = useState<Partial<Record<AssistantField | 'form', string>>>({})
  const [checked, setChecked] = useState(false)
  const save = useSaveStorefrontSettingsMutation()

  const values = fromForm(form)
  const problems = assistantProblems(values, hasWhatsapp)
  const shown: Partial<Record<AssistantField | 'form', string>> = { ...(checked ? problems : {}), ...errors }
  const dirty = JSON.stringify(toForm(saved)) !== JSON.stringify(form)

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    if (errors[key as AssistantField] || errors.form) setErrors((e) => ({ ...e, [key]: undefined, form: undefined }))
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setChecked(true)
    setErrors({})
    if (Object.keys(problems).length > 0) {
      const first = Object.keys(problems)[0]
      document.getElementById(`${id}-${first}`)?.focus()
      return
    }
    save.mutate(
      { assistant: toAssistantInput(values) },
      {
        onSuccess: (s) => {
          const next = readAssistantSettings(s.assistant, Boolean(s.whatsapp_number))
          setForm(toForm(next))
          setChecked(false)
          toast.success(t(next.enabled ? 'storeAssistant.settings.savedOn' : 'storeAssistant.settings.savedOff'))
        },
        onError: (err) => {
          const mapped = assistantServerErrors(fieldErrorMap(err))
          setErrors(Object.keys(mapped).length > 0 ? mapped : { form: errorMessage(err) })
        },
      },
    )
  }

  const describedBy = (field: AssistantField, hint: boolean) => (shown[field] || hint ? `${id}-${field}-message` : undefined)
  const message = (field: AssistantField, hint?: ReactNode) =>
    shown[field] ? (
      <p id={`${id}-${field}-message`} className="text-sm text-destructive">{shown[field]}</p>
    ) : hint ? (
      <p id={`${id}-${field}-message`} className="text-sm text-muted-foreground">{hint}</p>
    ) : null

  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">
          {(words) => (
            <CardTitle className="flex flex-wrap items-center gap-2">
              {words(t('storeAssistant.settings.title'))}
              <Badge variant={saved.enabled ? 'success' : 'outline'} data-testid="assistant-state">{t(saved.enabled ? 'storeAssistant.settings.on' : 'storeAssistant.settings.off')}</Badge>
            </CardTitle>
          )}
        </PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('storeAssistant.settings.description'))}</CardDescription>}</PageItem>
      </CardHeader>
      <CardContent>
        <PageFields as={PageForm} errors={shown} onSubmit={submit} noValidate className="flex flex-col gap-5" aria-label={t('storeAssistant.settings.form')}>
          <PageItem id="enabled">
            {(words, help) => (
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Switch id={`${id}-enabled`} checked={form.enabled} aria-describedby={`${id}-enabled-help`} onCheckedChange={(on) => set('enabled', on)} />
                  <Label htmlFor={`${id}-enabled`}>{words(t('storeAssistant.settings.enabled'))}</Label>
                </div>
                <p id={`${id}-enabled-help`} className="text-sm text-muted-foreground">{help(t('storeAssistant.settings.enabledHelp'))}</p>
              </div>
            )}
          </PageItem>

          <PageFields className="grid gap-4 md:grid-cols-2">
            <PageItem id="name">
            {(words, help) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-name`}>{words(t('storeAssistant.settings.name'))}</Label>
              <Input
                id={`${id}-name`}
                value={form.name}
                aria-invalid={shown.name ? true : undefined}
                aria-describedby={describedBy('name', true)}
                onChange={(e) => set('name', e.target.value)}
              />
              {message('name', help(t('storeAssistant.settings.nameHint', { max: String(ASSISTANT_LIMITS.name) })))}
            </div>
            )}
            </PageItem>
            <PageItem id="daily_conversation_limit">
            {(words, help) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-daily_conversation_limit`}>{words(t('storeAssistant.settings.daily'))}</Label>
              <Input
                id={`${id}-daily_conversation_limit`}
                type="number"
                inputMode="numeric"
                min={ASSISTANT_LIMITS.dailyMin}
                max={ASSISTANT_LIMITS.dailyMax}
                step={1}
                className="w-full sm:w-40"
                value={form.daily_conversation_limit}
                aria-invalid={shown.daily_conversation_limit ? true : undefined}
                aria-describedby={describedBy('daily_conversation_limit', true)}
                onChange={(e) => set('daily_conversation_limit', e.target.value)}
              />
              {message('daily_conversation_limit', help(t('storeAssistant.settings.dailyHint', { min: String(ASSISTANT_LIMITS.dailyMin), max: String(ASSISTANT_LIMITS.dailyMax) })))}
            </div>
            )}
            </PageItem>
          </PageFields>

          {/* The two below count what is typed, so a design has no help text for them. */}
          <PageFields className="grid gap-4 md:grid-cols-2">
            <PageItem id="greeting">
            {(words) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-greeting`}>{words(t('storeAssistant.settings.greeting'))}</Label>
              <Textarea
                id={`${id}-greeting`}
                rows={3}
                value={form.greeting}
                aria-invalid={shown.greeting ? true : undefined}
                aria-describedby={describedBy('greeting', true)}
                onChange={(e) => set('greeting', e.target.value)}
              />
              {message('greeting', t('storeAssistant.settings.greetingHint', { used: String(form.greeting.trim().length), max: String(ASSISTANT_LIMITS.greeting) }))}
            </div>
            )}
            </PageItem>
            <PageItem id="greeting_bn">
            {(words) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-greeting_bn`}>{words(t('storeAssistant.settings.greetingBn'))}</Label>
              <Textarea
                id={`${id}-greeting_bn`}
                rows={3}
                lang="bn"
                value={form.greeting_bn}
                placeholder={form.greeting}
                aria-invalid={shown.greeting_bn ? true : undefined}
                aria-describedby={describedBy('greeting_bn', true)}
                onChange={(e) => set('greeting_bn', e.target.value)}
              />
              {message('greeting_bn', t('storeAssistant.settings.greetingBnHint', { used: String(form.greeting_bn.trim().length), max: String(ASSISTANT_LIMITS.greeting) }))}
            </div>
            )}
            </PageItem>
          </PageFields>

          <PageItem id="handoff">
          {(words) => (
          <fieldset className="flex flex-col gap-2" aria-describedby={shown.handoff ? `${id}-handoff-message` : undefined}>
            <legend className="mb-1 text-sm font-medium">{words(t('storeAssistant.settings.handoff'))}</legend>
            {HANDOFF_CHOICES.map((choice) => {
              const disabled = choice.value === 'whatsapp' && !hasWhatsapp && form.handoff !== 'whatsapp'
              return (
                <div key={choice.value} className="flex items-start gap-2">
                  <input
                    type="radio"
                    id={`${id}-handoff-${choice.value}`}
                    name={`${id}-handoff`}
                    value={choice.value}
                    className="mt-1 size-4 accent-primary"
                    checked={form.handoff === choice.value}
                    disabled={disabled}
                    aria-describedby={`${id}-handoff-${choice.value}-hint`}
                    onChange={() => set('handoff', choice.value)}
                  />
                  <div className="flex flex-col">
                    <Label htmlFor={`${id}-handoff-${choice.value}`} className={disabled ? 'text-muted-foreground' : undefined}>{t(choice.label)}</Label>
                    <span id={`${id}-handoff-${choice.value}-hint`} className="text-sm text-muted-foreground">
                      {t(choice.hint)}
                      {choice.value === 'whatsapp' && !hasWhatsapp && ` ${t('storeAssistant.settings.whatsappMissing')}`}
                    </span>
                  </div>
                </div>
              )
            })}
            {message('handoff')}
          </fieldset>
          )}
          </PageItem>

          {shown.form && <p role="alert" className="text-sm text-destructive">{shown.form}</p>}
          <PageItem id="save">
            {(words) => (
              <Button type="submit" className="self-start" disabled={save.isPending || !dirty}>
                {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(t('storeAssistant.settings.save'))}
              </Button>
            )}
          </PageItem>
        </PageFields>
      </CardContent>
    </Card>
  )
}
