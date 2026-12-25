import { useItemWords } from '@/components/common/page-part-context'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { PROMOTION_CHANNELS, type PromotionChannel } from '@/features/promotions/api'
import { CHANNEL_LABELS } from '@/features/promotions/promotions'
import { useT } from '@/i18n/use-i18n'

/**
 * POS1a: "Where it applies" — Online store / Till checkboxes, at least one. Free shipping is online only.
 * MK-01: `tillLocked` (the user cannot act for every branch) keeps the Till box as it is.
 */
export function ChannelsField({ value, onChange, freeShipping, disabled, tillLocked, error }: {
  value: PromotionChannel[]
  onChange: (channels: PromotionChannel[]) => void
  freeShipping: boolean
  disabled?: boolean
  tillLocked?: boolean
  error?: string
}) {
  const t = useT()
  const words = useItemWords()
  const toggle = (channel: PromotionChannel, on: boolean) =>
    onChange(PROMOTION_CHANNELS.filter((c) => (c === channel ? on : value.includes(c))))

  return (
    <fieldset className="flex flex-col gap-3" aria-describedby={error ? 'promotion-channels-error' : undefined}>
      <legend className="sr-only">{words('heading', t('promotions.editor.where'))}</legend>
      {PROMOTION_CHANNELS.map((channel) => {
        const off = channel === 'till' && freeShipping
        const locked = channel === 'till' && !!tillLocked && !off
        const id = `promotion-channel-${channel}`
        return (
          <div key={channel} className="flex items-start gap-2">
            <Checkbox id={id} checked={value.includes(channel) && !off} disabled={disabled || off || locked} onCheckedChange={(checked) => toggle(channel, checked === true)} className="mt-0.5" />
            <div className="flex flex-col gap-0.5">
              <Label htmlFor={id}>{CHANNEL_LABELS[channel]}</Label>
              <p className="text-sm text-muted-foreground">{off ? t('promotions.error.freeShippingOnline') : locked ? t('promotions.channel.till.locked') : t(`promotions.channel.${channel}.hint`)}</p>
            </div>
          </div>
        )
      })}
      {error && <p id="promotion-channels-error" className="text-sm text-destructive">{error}</p>}
    </fieldset>
  )
}
