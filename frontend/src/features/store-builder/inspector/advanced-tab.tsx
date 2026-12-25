/*
 * Advanced tab of a section or element: devices it shows on, hidden, schedule (edited in the
 * organization's timezone, stored as ISO 8601 with offset), B13 "Who sees this" (audience) and,
 * for sections, the anchor.
 */

import { MonitorIcon, SmartphoneIcon, TabletIcon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useCurrentUserQuery } from '@/features/auth/api'
import { fromZonedInput, toZonedInput } from '@/features/promotions/zoned-time'
import type { AdminMessageKey } from '@/i18n/types'
import { cn } from '@/lib/utils'
import type { Device, Element, Schedule, Section } from '@/storefront/builder/types'
import { FieldError, type Errors } from './fields'
import { isNeeded } from '@/features/app-designs/define-page'
import { appPartOf } from '../app-parts-edit'
import { useAppDesign, useDesignT } from '../app-design-context'
import type { InspectorChangeOptions } from './types'
import { WhoSeesThis } from './who-sees-this'

const DEVICES: { device: Device; label: AdminMessageKey; Icon: typeof MonitorIcon }[] = [
  { device: 'desktop', label: 'builderInspector.device.desktop', Icon: MonitorIcon },
  { device: 'tablet', label: 'builderInspector.device.tablet', Icon: TabletIcon },
  { device: 'mobile', label: 'builderInspector.device.mobile', Icon: SmartphoneIcon },
]

/** Lower case, spaces → dashes, anything else outside `[a-z0-9-]` dropped. */
function toAnchor(text: string): string {
  return text.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
}

export function AdvancedTab<N extends Section | Element>({ node, onChange, errors, takenAnchors }: {
  node: N
  onChange: (next: N, opts?: InspectorChangeOptions) => void
  errors: Errors
  /** Anchors of the other sections (sections only). */
  takenAnchors?: Set<string>
}) {
  const t = useDesignT()
  const me = useCurrentUserQuery()
  const timeZone = me.data?.organization?.timezone
  const schedule = node.schedule
  const noun = t(node.type === 'section' ? 'builderInspector.adv.noun.section' : 'builderInspector.adv.noun.element')

  const setSchedule = (key: 'starts_at' | 'ends_at', local: string) => {
    const next = { starts_at: schedule?.starts_at ?? null, ends_at: schedule?.ends_at ?? null, [key]: fromZonedInput(local, timeZone) }
    const value: Schedule = next.starts_at === null && next.ends_at === null ? null : next
    onChange({ ...node, schedule: value })
  }

  const shownOn = DEVICES.filter((d) => node.visibility[d.device])
  const anchor = node.type === 'section' ? (node as Section).props.anchor : null
  const anchorTaken = anchor !== null && takenAnchors?.has(anchor)

  // U1: a part the page needs is never hidden (what an older design may still say can be undone here).
  const app = useAppDesign()
  const part = appPartOf(node)
  if (part && isNeeded(part.definition) && !node.hidden && schedule === null && shownOn.length === DEVICES.length) {
    return <p className="text-sm text-muted-foreground">{t('appDesigns.form.always')}</p>
  }

  return (
    <div className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">{t('builderInspector.adv.showOn')}</legend>
        <div className="flex gap-2" role="group" aria-label={t('builderInspector.who.devices')}>
          {DEVICES.map(({ device, label: labelKey, Icon }) => {
            const on = node.visibility[device]
            const label = t(labelKey)
            return (
              <button
                key={device}
                type="button"
                aria-pressed={on}
                aria-label={t('builderInspector.adv.showOnDevice', { device: label.toLowerCase() })}
                title={t(on ? 'builderInspector.adv.shownTitle' : 'builderInspector.adv.hiddenTitle', { device: label.toLowerCase() })}
                onClick={() => onChange({ ...node, visibility: { ...node.visibility, [device]: !on } })}
                className={cn(
                  'flex flex-1 flex-col items-center gap-1 rounded-md border px-2 py-2 text-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                  on ? 'border-primary bg-primary/10 text-foreground' : 'text-muted-foreground line-through',
                )}
              >
                <Icon className="size-4" aria-hidden />
                {label}
              </button>
            )
          })}
        </div>
        <p className="text-sm text-muted-foreground">
          {shownOn.length === 3 ? t('builderInspector.adv.everyDevice') : shownOn.length === 0 ? t('builderInspector.adv.noDevice', { noun }) : t('builderInspector.adv.onlyOn', { devices: shownOn.map((d) => t(d.label).toLowerCase()).join(t('builderInspector.adv.and')) })}
        </p>
        <FieldError message={errors.visibility} />
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <Switch id={`hidden-${node.id}`} checked={node.hidden} onCheckedChange={(hidden) => onChange({ ...node, hidden })} />
          <Label htmlFor={`hidden-${node.id}`}>{t('builderInspector.adv.hide')}</Label>
        </div>
        <p className="text-sm text-muted-foreground">{t('builderInspector.adv.hideHint')}</p>
        {app && <p className="text-sm text-muted-foreground">{t('appDesigns.form.looksOnly')}</p>}
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1.5 text-sm font-medium">{t('builderInspector.popup.schedule')}</legend>
        <FormField label={t('builderInspector.adv.from')} error={errors.starts_at} hint={timeZone ? t('builderInspector.adv.optionalTz', { timeZone }) : t('builderInspector.adv.optional')}>
          <Input type="datetime-local" value={toZonedInput(schedule?.starts_at, timeZone)} onChange={(e) => setSchedule('starts_at', e.target.value)} />
        </FormField>
        <FormField label={t('builderInspector.adv.until')} error={errors.ends_at} hint={t('builderInspector.adv.optional')}>
          <Input type="datetime-local" value={toZonedInput(schedule?.ends_at, timeZone)} onChange={(e) => setSchedule('ends_at', e.target.value)} />
        </FormField>
      </fieldset>

      {/* U1: who sees what on an admin page is up to roles and permissions, never to its design. */}
      {!app && (
        <WhoSeesThis
          nodeId={node.id}
          noun={noun}
          audience={node.audience}
          errors={errors}
          onChange={(audience, opts) => {
            const next = { ...node }
            if (audience) next.audience = audience
            else delete next.audience
            onChange(next, opts)
          }}
        />
      )}

      {node.type === 'section' && !app && (
        <FormField
          label={t('builderInspector.adv.anchor')}
          error={errors.anchor ?? (anchorTaken ? t('builderInspector.adv.anchorTaken') : undefined)}
          hint={anchor ? t('builderInspector.adv.anchorHint', { anchor }) : t('builderInspector.adv.anchorEmpty')}
        >
          <Input
            maxLength={60}
            spellCheck={false}
            placeholder="offers"
            value={anchor ?? ''}
            onChange={(e) => {
              const value = toAnchor(e.target.value)
              const section = node as Section
              onChange({ ...section, props: { ...section.props, anchor: value === '' ? null : value } } as N, { coalesceKey: `${node.id}:anchor` })
            }}
          />
        </FormField>
      )}
    </div>
  )
}
