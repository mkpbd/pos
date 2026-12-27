import { useRef } from 'react'
import { PageHeader } from '@/components/common/page-header'
import { PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { useCan } from '@/features/auth/use-auth'
import { SMS_PERMISSIONS, useSmsSettingsQuery, type SmsSettings } from '@/features/sms/api'
import { GatewayCard } from '@/features/sms/components/gateway-card'
import { MessageLogCard } from '@/features/sms/components/message-log-card'
import { TemplatesCard } from '@/features/sms/components/templates-card'
import { TestSmsCard } from '@/features/sms/components/test-sms-card'
import { useT } from '@/i18n/use-i18n'
import { DirtyPartsContext, useDirtyParts } from '@/lib/dirty-parts'

const numberFormat = new Intl.NumberFormat('en-US')

function UsageLine({ usage }: { usage: SmsSettings['usage'] }) {
  const t = useT()
  return (
    <p className="text-sm text-muted-foreground" data-testid="sms-usage">
      {t('sms.usage', { sent: numberFormat.format(usage.month_sent), failed: numberFormat.format(usage.month_failed), parts: numberFormat.format(usage.month_segments) })}
    </p>
  )
}

/** /settings/sms (sms.view): gateway, test message, order message templates and the message log (BD1a). Changes need sms.manage. */
export function SmsPage() {
  const can = useCan()
  const t = useT()
  const canManage = can(SMS_PERMISSIONS.manage)
  const settings = useSmsSettingsQuery()
  // UX-AP-02: one leave guard for the gateway and templates forms, each reporting its own unsaved state.
  const unsaved = useDirtyParts()
  const leavingRef = useRef(false)

  return (
    <DirtyPartsContext.Provider value={unsaved.report}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        <UnsavedGuard when={unsaved.dirty} leavingRef={leavingRef} />
        <PageHeader title={t('sms.title')} description={t('sms.description')} />
        <PagePart id="usage">{settings.isSuccess && <UsageLine usage={settings.data.usage} />}</PagePart>
        {/* It also says that the settings load, or that they could not. */}
        <PagePart id="gateway">
          {settings.isPending ? (
            <LoadingState rows={6} label={t('sms.loading')} />
          ) : settings.error ? (
            <ErrorState error={settings.error} onRetry={() => settings.refetch()} />
          ) : (
            <GatewayCard settings={settings.data} canManage={canManage} />
          )}
        </PagePart>
        <PagePart id="test">{settings.isSuccess && canManage && <TestSmsCard settings={settings.data} />}</PagePart>
        <PagePart id="templates">{settings.isSuccess && <TemplatesCard settings={settings.data} canManage={canManage} />}</PagePart>
        <PagePart id="log"><MessageLogCard /></PagePart>
      </div>
    </DirtyPartsContext.Provider>
  )
}
