import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowLeftIcon, CopyIcon, Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { LIVE_CHAT_PERMISSION, MAX_MESSAGE_LENGTH, useLiveChatSettingsQuery, useSaveLiveChatSettingsMutation, WEEK, type Day, type LiveChatSettings, type OpeningHours } from '@/features/live-chat/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

const MAX_WORDS = 200
const MAX_QUICK_REPLIES = 50

type Words = 'greeting' | 'greeting_bn' | 'away_message' | 'away_message_bn'
type Quick = { key: number; shortcut: string; text: string; text_bn: string }
type Form = Record<Words, string> & {
  enabled: boolean
  limited: boolean
  days: Record<Day, { open: boolean; from: string; to: string }>
  quick: Quick[]
}

const formOf = (saved: LiveChatSettings): Form => ({
  enabled: saved.enabled,
  greeting: saved.greeting ?? '',
  greeting_bn: saved.greeting_bn ?? '',
  away_message: saved.away_message ?? '',
  away_message_bn: saved.away_message_bn ?? '',
  limited: saved.hours !== null,
  days: Object.fromEntries(
    WEEK.map((day) => {
      const times = saved.hours?.[day]
      return [day, { open: saved.hours === null || times != null, from: times?.[0] ?? '09:00', to: times?.[1] ?? '21:00' }]
    }),
  ) as Form['days'],
  quick: saved.quick_replies.map((reply, key) => ({ key, shortcut: reply.shortcut, text: reply.text, text_bn: reply.text_bn ?? '' })),
})

const isBlank = (reply: Quick) => !reply.shortcut.trim() && !reply.text.trim() && !reply.text_bn.trim()

const settingsOf = (form: Form): LiveChatSettings => ({
  enabled: form.enabled,
  greeting: form.greeting.trim() || null,
  greeting_bn: form.greeting_bn.trim() || null,
  away_message: form.away_message.trim() || null,
  away_message_bn: form.away_message_bn.trim() || null,
  hours: form.limited ? (Object.fromEntries(WEEK.map((day) => [day, form.days[day].open ? [form.days[day].from, form.days[day].to] : null])) as OpeningHours) : null,
  quick_replies: form.quick.map((reply) => ({ shortcut: reply.shortcut.trim().replace(/^\//, ''), text: reply.text.trim(), text_bn: reply.text_bn.trim() || null })),
})

/** /live-chats/settings (storefront.manage): live chat on or off, its first words, opening hours and quick replies. */
export function LiveChatSettingsPage() {
  const t = useT()
  const can = useCan()
  const { data, error, refetch } = useLiveChatSettingsQuery()
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('liveChats.settings.title')}
        description={t('liveChats.settings.intro')}
        actions={can(LIVE_CHAT_PERMISSION) && <Button asChild variant="outline"><Link to="/live-chats"><ArrowLeftIcon data-icon="inline-start" /> {t('nav.liveChats')}</Link></Button>}
      />
      {data ? <SettingsForm saved={data} /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : <LoadingState rows={3} label={t('liveChats.settings.loading')} />}
    </div>
  )
}

function SettingsForm({ saved }: { saved: LiveChatSettings }) {
  const t = useT()
  const save = useSaveLiveChatSettingsMutation()
  const [form, setForm] = useState(() => formOf(saved))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const leaving = useRef(false)
  const element = useRef<HTMLFormElement>(null)
  const nextKey = useRef(saved.quick_replies.length)
  const dirty = JSON.stringify(settingsOf(form)) !== JSON.stringify(settingsOf(formOf(saved)))
  const set = (patch: Partial<Form>) => setForm((now) => ({ ...now, ...patch }))

  const show = (found: Record<string, string>) => {
    setErrors(found)
    // The first field that needs a look.
    window.setTimeout(() => element.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const kept = { ...form, quick: form.quick.filter((reply) => !isBlank(reply)) }
    setForm(kept)
    const input = settingsOf(kept)
    const problems: Record<string, string> = {}
    for (const [day, times] of Object.entries(input.hours ?? {})) if (times?.some((time) => !time)) problems[`hours.${day}`] = t('liveChats.settings.hours.time')
    const names = input.quick_replies.map((reply) => reply.shortcut.toLowerCase())
    input.quick_replies.forEach((reply, i) => {
      if (!/^[^\s/]+$/.test(reply.shortcut)) problems[`quick_replies.${i}.shortcut`] = t('liveChats.settings.quick.error.shortcut')
      else if (names.indexOf(names[i]!) !== i) problems[`quick_replies.${i}.shortcut`] = t('liveChats.settings.quick.error.twice')
      if (!reply.text) problems[`quick_replies.${i}.text`] = t('liveChats.settings.quick.error.text')
    })
    if (Object.keys(problems).length > 0) return show(problems)
    setErrors({})
    save.mutate(input, {
      onSuccess: (now) => {
        setForm(formOf(now))
        nextKey.current = now.quick_replies.length
        toast.success(t(now.enabled ? 'liveChats.settings.savedOn' : 'liveChats.settings.savedOff'))
      },
      onError: (err) => {
        const fields = fieldErrorMap(err)
        show(Object.keys(fields).length > 0 ? fields : { form: errorMessage(err) })
      },
    })
  }

  const words = (key: Words, label: string, placeholder: string) => (
    <Field id={`live-chat-${key}`} label={label} error={errors[key]}>
      {(props) => <Textarea {...props} rows={3} maxLength={MAX_WORDS} lang={key.endsWith('_bn') ? 'bn' : undefined} value={form[key]} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} />}
    </Field>
  )

  return (
    <Card className="max-w-3xl">
      <CardContent>
        <form ref={element} onSubmit={submit} noValidate aria-label={t('liveChats.settings.title')} className="flex flex-col gap-8">
          <div className="flex flex-col gap-5">
            <Toggle id="live-chat-enabled" checked={form.enabled} onChange={(enabled) => set({ enabled })} label={t('liveChats.settings.enabled')} help={t('liveChats.settings.enabled.help')} />
            <div className="grid gap-4 md:grid-cols-2">
              {words('greeting', t('liveChats.settings.greeting'), t('liveChats.settings.greeting.default'))}
              {words('greeting_bn', t('liveChats.settings.greetingBn'), 'নমস্কার! কীভাবে সাহায্য করতে পারি?')}
            </div>
          </div>

          <section aria-labelledby="live-chat-hours" className="flex flex-col gap-4 border-t pt-6">
            <h2 id="live-chat-hours" className="font-semibold">{t('liveChats.settings.hours')}</h2>
            <Toggle id="live-chat-limited" checked={form.limited} onChange={(limited) => set({ limited })} label={t('liveChats.settings.hours.on')} help={t('liveChats.settings.hours.help')} />
            {form.limited && (
              <>
                <Hours days={form.days} errors={errors} onChange={(days) => set({ days })} />
                <div className="grid gap-4 md:grid-cols-2">
                  {words('away_message', t('liveChats.settings.away'), t('liveChats.settings.away.default'))}
                  {words('away_message_bn', t('liveChats.settings.awayBn'), 'এখন আমাদের কর্মীরা নেই। মেসেজ লিখে রাখুন, আমরা উত্তর দেব।')}
                </div>
              </>
            )}
          </section>

          <section aria-labelledby="live-chat-quick" className="flex flex-col gap-4 border-t pt-6">
            <div>
              <h2 id="live-chat-quick" className="font-semibold">{t('liveChats.settings.quick')}</h2>
              <p className="text-sm text-muted-foreground">{t('liveChats.settings.quick.help')}</p>
            </div>
            {form.quick.length > 0 && (
              <ol className="flex flex-col gap-3">
                {form.quick.map((reply, i) => (
                  <QuickReplyFields
                    key={reply.key}
                    reply={reply}
                    index={i}
                    errors={errors}
                    onChange={(patch) => set({ quick: form.quick.map((other) => (other === reply ? { ...other, ...patch } : other)) })}
                    onRemove={() => {
                      set({ quick: form.quick.filter((other) => other !== reply) })
                      // They are kept by place, and the places have moved.
                      setErrors({})
                    }}
                  />
                ))}
              </ol>
            )}
            <Button type="button" variant="outline" className="self-start" disabled={form.quick.length >= MAX_QUICK_REPLIES} onClick={() => set({ quick: [...form.quick, { key: nextKey.current++, shortcut: '', text: '', text_bn: '' }] })}>
              <PlusIcon data-icon="inline-start" /> {t('liveChats.settings.quick.add')}
            </Button>
            {errors.quick_replies && <p className="text-sm text-destructive">{errors.quick_replies}</p>}
          </section>

          <div className="flex flex-col gap-3">
            {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
            <Button type="submit" className="self-start" disabled={save.isPending || !dirty}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('liveChats.settings.save')}
            </Button>
          </div>
        </form>
        <UnsavedGuard when={dirty && !save.isPending} leavingRef={leaving} />
      </CardContent>
    </Card>
  )
}

function Toggle({ id, checked, onChange, label, help }: { id: string; checked: boolean; onChange: (checked: boolean) => void; label: string; help: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Switch id={id} checked={checked} aria-describedby={`${id}-help`} onCheckedChange={onChange} />
        <Label htmlFor={id}>{label}</Label>
      </div>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">{help}</p>
    </div>
  )
}

type FieldProps = { id: string; 'aria-invalid': true | undefined; 'aria-describedby': string | undefined }

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: (props: FieldProps) => ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-error` : undefined })}
      {error && <p id={`${id}-error`} className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

/** 2024-01-06 was a Saturday, the first of WEEK. */
const dayDate = (day: Day) => new Date(2024, 0, 6 + WEEK.indexOf(day), 12)

function Hours({ days, errors, onChange }: { days: Form['days']; errors: Record<string, string>; onChange: (days: Form['days']) => void }) {
  const { t, date } = useI18n()
  const change = (day: Day, patch: Partial<Form['days'][Day]>) => onChange({ ...days, [day]: { ...days[day], ...patch } })
  const first = WEEK.find((day) => days[day].open)
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y rounded-lg border">
        {WEEK.map((day) => {
          const name = date(dayDate(day), { weekday: 'long' })
          const { open, from, to } = days[day]
          const error = errors[`hours.${day}`] ?? errors[`hours.${day}.0`] ?? errors[`hours.${day}.1`]
          const time = (key: 'from' | 'to', label: string) => (
            <Input
              type="time"
              className="w-32"
              aria-label={label}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `live-chat-${day}-error` : undefined}
              value={days[day][key]}
              onChange={(e) => change(day, { [key]: e.target.value })}
            />
          )
          return (
            <li key={day} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2">
              <div className="flex w-40 items-center gap-2">
                <Switch id={`live-chat-${day}`} checked={open} onCheckedChange={(value) => change(day, { open: value })} />
                <Label htmlFor={`live-chat-${day}`}>{name}</Label>
              </div>
              {open ? (
                <div className="flex flex-wrap items-center gap-2">
                  {time('from', t('liveChats.settings.hours.from', { day: name }))}
                  <span aria-hidden>–</span>
                  {time('to', t('liveChats.settings.hours.to', { day: name }))}
                  {from && to && to <= from && <span className="text-xs text-muted-foreground">{t('liveChats.settings.hours.nextDay')}</span>}
                </div>
              ) : (
                <span className="text-sm text-muted-foreground">{t('liveChats.settings.hours.closed')}</span>
              )}
              {error && <p id={`live-chat-${day}-error`} className="w-full text-sm text-destructive">{error}</p>}
            </li>
          )
        })}
      </ul>
      {first && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => onChange(Object.fromEntries(WEEK.map((day) => [day, days[day].open ? { ...days[first] } : days[day]])) as Form['days'])}
        >
          <CopyIcon data-icon="inline-start" /> {t('liveChats.settings.hours.copy')}
        </Button>
      )}
      {errors.hours && <p className="text-sm text-destructive">{errors.hours}</p>}
    </div>
  )
}

function QuickReplyFields({ reply, index, errors, onChange, onRemove }: { reply: Quick; index: number; errors: Record<string, string>; onChange: (patch: Partial<Quick>) => void; onRemove: () => void }) {
  const t = useT()
  const id = `live-chat-quick-${reply.key}`
  const error = (field: string) => errors[`quick_replies.${index}.${field}`]
  return (
    <li>
      <fieldset className="flex flex-col gap-3 rounded-lg border p-3">
        <legend className="sr-only">{t('liveChats.settings.quick.item', { n: index + 1 })}</legend>
        <div className="flex items-end justify-between gap-3">
          <div className="w-full max-w-60">
            <Field id={`${id}-shortcut`} label={t('liveChats.settings.quick.shortcut')} error={error('shortcut')}>
              {(props) => <Input {...props} value={reply.shortcut} maxLength={30} autoComplete="off" onChange={(e) => onChange({ shortcut: e.target.value })} />}
            </Field>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={t('liveChats.settings.quick.remove', { n: index + 1 })} onClick={onRemove}><Trash2Icon /></Button>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <Field id={`${id}-text`} label={t('liveChats.settings.quick.text')} error={error('text')}>
            {(props) => <Textarea {...props} rows={2} maxLength={MAX_MESSAGE_LENGTH} value={reply.text} onChange={(e) => onChange({ text: e.target.value })} />}
          </Field>
          <Field id={`${id}-text-bn`} label={t('liveChats.settings.quick.textBn')} error={error('text_bn')}>
            {(props) => <Textarea {...props} rows={2} lang="bn" maxLength={MAX_MESSAGE_LENGTH} value={reply.text_bn} onChange={(e) => onChange({ text_bn: e.target.value })} />}
          </Field>
        </div>
      </fieldset>
    </li>
  )
}
