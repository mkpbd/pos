import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ArrowLeftIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { LIVE_CHAT_PERMISSION, useLiveChatSettingsQuery, useSaveLiveChatSettingsMutation, type LiveChatSettings } from '@/features/live-chat/api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

const MAX_GREETING = 200

/** /live-chats/settings (storefront.manage): live chat on or off, and its first words. */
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
  const [form, setForm] = useState({ enabled: saved.enabled, greeting: saved.greeting ?? '', greeting_bn: saved.greeting_bn ?? '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const dirty = form.enabled !== saved.enabled || form.greeting.trim() !== (saved.greeting ?? '') || form.greeting_bn.trim() !== (saved.greeting_bn ?? '')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setErrors({})
    save.mutate({ enabled: form.enabled, greeting: form.greeting.trim() || null, greeting_bn: form.greeting_bn.trim() || null }, {
      onSuccess: (now) => toast.success(t(now.enabled ? 'liveChats.settings.savedOn' : 'liveChats.settings.savedOff')),
      onError: (err) => {
        const fields = fieldErrorMap(err)
        setErrors(Object.keys(fields).length > 0 ? fields : { form: errorMessage(err) })
      },
    })
  }
  const greeting = (key: 'greeting' | 'greeting_bn', label: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`live-chat-${key}`}>{label}</Label>
      <Textarea
        id={`live-chat-${key}`}
        rows={3}
        maxLength={MAX_GREETING}
        lang={key === 'greeting_bn' ? 'bn' : undefined}
        value={form[key]}
        placeholder={key === 'greeting' ? t('liveChats.settings.greeting.default') : 'নমস্কার! কীভাবে সাহায্য করতে পারি?'}
        aria-invalid={errors[key] ? true : undefined}
        aria-describedby={errors[key] ? `live-chat-${key}-error` : undefined}
        onChange={(e) => setForm((now) => ({ ...now, [key]: e.target.value }))}
      />
      {errors[key] && <p id={`live-chat-${key}-error`} className="text-sm text-destructive">{errors[key]}</p>}
    </div>
  )

  return (
    <Card className="max-w-3xl">
      <CardContent>
        <form onSubmit={submit} noValidate aria-label={t('liveChats.settings.title')} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Switch id="live-chat-enabled" checked={form.enabled} aria-describedby="live-chat-enabled-help" onCheckedChange={(enabled) => setForm((now) => ({ ...now, enabled }))} />
              <Label htmlFor="live-chat-enabled">{t('liveChats.settings.enabled')}</Label>
            </div>
            <p id="live-chat-enabled-help" className="text-sm text-muted-foreground">{t('liveChats.settings.enabled.help')}</p>
            {errors.enabled && <p className="text-sm text-destructive">{errors.enabled}</p>}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {greeting('greeting', t('liveChats.settings.greeting'))}
            {greeting('greeting_bn', t('liveChats.settings.greetingBn'))}
          </div>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <Button type="submit" className="self-start" disabled={save.isPending || !dirty}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('liveChats.settings.save')}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
