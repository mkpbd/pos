/*
 * B8b: the Popup settings panel (the inspector when nothing is selected in a popup document):
 * on / off, how it looks (layout, size, corner, dimmed page), when it shows (trigger), how often
 * (frequency), where (pages, devices, who), its schedule, priority and a name for screen readers.
 * Plain words; every choice is a native control with a visible label. Settings live in
 * `content.popup` (versioned with the draft); the on / off switch is the document's.
 */

import { useId, type ReactNode } from 'react'
import { InfoIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { PopupLayout, PopupSettings } from '@/storefront/builder/types'
import { B8B_LIMITS, B8B_TEXT_LIMITS } from '@/storefront/builder/validate'
import type { PopupStatus } from '../api'
import { hasOverlay, hasWidth, isBar, popupProblems, popupStatus, withLayout, withPagesKind } from '../popup-model'
import { PopupSketch } from '../popup-visuals'
import { FieldError, NodeBangla } from './fields'
import { NumberField } from './form-kit'
import { ChoiceField, TextField, ToggleField, ZonedDateTimeField } from './pickers'
import type { InspectorCommand, InspectorDocument, Problem } from './types'

const POPUP_LAYOUT_LABELS: Record<PopupLayout, { label: AdminMessageKey; hint: AdminMessageKey }> = {
  modal: { label: 'builderInspector.popup.layout.modal', hint: 'builderInspector.popup.layout.modalHint' },
  slide_in: { label: 'builderInspector.popup.layout.slideIn', hint: 'builderInspector.popup.layout.slideInHint' },
  bar_top: { label: 'builderInspector.popup.layout.barTop', hint: 'builderInspector.popup.layout.barTopHint' },
  bar_bottom: { label: 'builderInspector.popup.layout.barBottom', hint: 'builderInspector.popup.layout.barBottomHint' },
  fullscreen: { label: 'builderInspector.popup.layout.fullscreen', hint: 'builderInspector.popup.layout.fullscreenHint' },
}

const LAYOUTS: PopupLayout[] = ['modal', 'slide_in', 'bar_top', 'bar_bottom', 'fullscreen']

const STATUS_TEXT: Record<PopupStatus, { label: AdminMessageKey; variant: 'success' | 'info' | 'soft'; text: AdminMessageKey }> = {
  live: { label: 'builderInspector.popup.status.live', variant: 'success', text: 'builderInspector.popup.status.liveText' },
  scheduled: { label: 'builderInspector.popup.status.scheduled', variant: 'info', text: 'builderInspector.popup.status.scheduledText' },
  off: { label: 'builderInspector.popup.status.off', variant: 'soft', text: 'builderInspector.popup.status.offText' },
  expired: { label: 'builderInspector.popup.status.expired', variant: 'soft', text: 'builderInspector.popup.status.expiredText' },
  draft: { label: 'builderInspector.popup.status.draft', variant: 'soft', text: 'builderInspector.popup.status.draftText' },
}

/** Problem paths that have a field in this panel. */
const FIELD_KEY = /^popup\.(trigger\.(delay_seconds|scroll_percent)|frequency\.days|priority|label|starts_at|ends_at|pages\.paths(\.\d+)?|translations\.bn\.label)$/

function shownField(p: PopupSettings, path: string): boolean {
  if (path === 'popup.trigger.scroll_percent') return p.trigger.kind === 'on_scroll'
  if (path === 'popup.trigger.delay_seconds') return p.trigger.kind !== 'on_scroll'
  if (path === 'popup.frequency.days') return p.frequency.kind === 'once_every_days'
  if (path.startsWith('popup.pages.paths')) return p.pages.kind === 'paths'
  if (path === 'popup.translations.bn.label') return p.label !== ''
  return true
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t pt-4">
      <h3 id={id} className="text-sm font-semibold">
        {title}
      </h3>
      {children}
    </section>
  )
}

function LayoutPicker({ value, position, onChange }: { value: PopupLayout; position: PopupSettings['position']; onChange: (layout: PopupLayout) => void }) {
  const t = useT()
  const name = useId()
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium">{t('builderInspector.popup.kind')}</legend>
      <div className="grid grid-cols-2 gap-2" data-testid="popup-layouts">
        {LAYOUTS.map((layout) => (
          <label
            key={layout}
            className={cn(
              'flex cursor-pointer flex-col gap-1.5 rounded-md border p-1.5 text-xs transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
              value === layout ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-muted/50',
            )}
            title={t(POPUP_LAYOUT_LABELS[layout].hint)}
          >
            <input type="radio" name={name} value={layout} checked={value === layout} onChange={() => onChange(layout)} className="sr-only" />
            <PopupSketch layout={layout} position={position} />
            {t(POPUP_LAYOUT_LABELS[layout].label)}
          </label>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{t(POPUP_LAYOUT_LABELS[value].hint)}</p>
    </fieldset>
  )
}

/** "Show on" addresses (`pages.paths`): one box each, lower case, at most 20. */
function PathsField({ paths, errors, onChange }: { paths: string[]; errors: Record<string, string>; onChange: (paths: string[], typing?: string) => void }) {
  const t = useT()
  const id = useId()
  const max = B8B_LIMITS.popupPaths.max
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={`${id}-hint`}>
      <legend className="mb-1 text-sm font-medium">{t('builderInspector.popup.paths')}</legend>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {t('builderInspector.popup.pathsHintBefore')} <span className="font-mono">/p/eid-sale</span>{t('builderInspector.popup.pathsHintOr')} <span className="font-mono">/category/sweets</span>{t('builderInspector.popup.pathsHintAfter')}
      </p>
      <ol className="flex flex-col gap-2">
        {paths.map((path, i) => {
          const error = errors[`popup.pages.paths.${i}`]
          return (
            <li key={i} className="flex flex-col gap-1">
              <div className="flex items-center gap-1">
                <Input
                  aria-label={t('builderInspector.popup.path', { n: String(i + 1) })}
                  value={path}
                  spellCheck={false}
                  placeholder="/p/eid-sale"
                  maxLength={121}
                  aria-invalid={error ? true : undefined}
                  className="font-mono"
                  onChange={(e) => onChange(paths.map((p, j) => (j === i ? e.target.value.toLowerCase().replace(/\s+/g, '') : p)), `path-${i}`)}
                />
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('builderInspector.popup.removePath', { n: String(i + 1) })} onClick={() => onChange(paths.filter((_, j) => j !== i))}>
                  <Trash2Icon />
                </Button>
              </div>
              <FieldError message={error} />
            </li>
          )
        })}
      </ol>
      <FieldError message={errors['popup.pages.paths']} />
      <Button type="button" variant="outline" size="sm" className="self-start" disabled={paths.length >= max} onClick={() => onChange([...paths, '/'])}>
        <PlusIcon data-icon="inline-start" /> {t('builderInspector.popup.addPath')}
      </Button>
    </fieldset>
  )
}

export function PopupSettingsPanel({ settings, document, problems, bangla, onCommand }: {
  settings: PopupSettings
  document: InspectorDocument
  /** Server problems of the document (`popup.…` paths are this panel's). */
  problems: Problem[]
  bangla: boolean
  onCommand: (command: InspectorCommand) => void
}) {
  const t = useT()
  const p = settings
  const set = (next: PopupSettings, coalesceKey?: string) => onCommand({ type: 'set-popup', settings: next, ...(coalesceKey ? { coalesceKey: `popup:${coalesceKey}` } : {}) })
  const server = Object.fromEntries(problems.filter((x) => FIELD_KEY.test(x.path)).map((x) => [x.path, x.message]))
  const errors: Record<string, string> = { ...server, ...popupProblems(p) }
  const status = popupStatus({ published: document.published, active: document.active, popup: { layout: p.layout, trigger: p.trigger.kind, starts_at: p.starts_at, ends_at: p.ends_at } })
  const statusInfo = STATUS_TEXT[status]
  const canSwitch = document.canPublish === true && !document.activePending && (document.active === true || document.published !== null)
  const switchHint = t(document.canPublish !== true ? 'builderInspector.popup.switchNotAllowed' : document.published === null && !document.active ? 'builderInspector.popup.publishFirst' : statusInfo.text)
  // Problems without a field here (or of a field the current choices hide) are listed on top.
  const other = problems.filter((x) => !FIELD_KEY.test(x.path) || !shownField(p, x.path))

  return (
    <div className="flex flex-col gap-4 p-4" data-testid="popup-settings">
      <div>
        <h2 className="text-base font-semibold">{t('builderInspector.popup.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('builderInspector.popup.intro', { title: document.title })}</p>
      </div>

      {other.length > 0 && (
        <ul role="alert" className="list-disc rounded-md border border-destructive/50 bg-destructive/5 p-3 pl-7 text-sm">
          {other.map((x, i) => <li key={`${x.path}-${i}`}>{x.message}</li>)}
        </ul>
      )}

      <div className="flex flex-col gap-2 rounded-md border p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">{t('builderInspector.popup.onShop')}</span>
          <Badge variant={statusInfo.variant} data-testid="popup-panel-status">{t(statusInfo.label)}</Badge>
        </div>
        <ToggleField label={t('builderInspector.popup.showOnShop')} checked={document.active === true} disabled={!canSwitch} hint={switchHint} onChange={(active) => onCommand({ type: 'set-popup-active', active })} />
        <p className="text-xs text-muted-foreground">{t('builderInspector.popup.switchNote')}</p>
      </div>

      <Group title={t('builderInspector.popup.looks')}>
        <LayoutPicker value={p.layout} position={p.position} onChange={(layout) => set(withLayout(p, layout))} />
        {hasWidth(p.layout) && (
          <ChoiceField
            label={t('builderInspector.group.size')}
            value={p.width}
            options={[{ value: 'sm', label: t('builderInspector.form.small') }, { value: 'md', label: t('builderInspector.form.medium') }, { value: 'lg', label: t('builderInspector.form.large') }, { value: 'full', label: t('builderInspector.form.fullWidth') }]}
            onChange={(width) => set({ ...p, width })}
          />
        )}
        {p.layout === 'slide_in' && (
          <ChoiceField label={t('builderInspector.popup.corner')} value={p.position} options={[{ value: 'bottom_left', label: t('builderInspector.popup.bottomLeft') }, { value: 'bottom_right', label: t('builderInspector.popup.bottomRight') }]} onChange={(position) => set({ ...p, position })} />
        )}
        {hasOverlay(p.layout) && (
          <>
            <ToggleField label={t('builderInspector.popup.dim')} checked={p.overlay} onChange={(overlay) => set({ ...p, overlay })} />
            <ToggleField label={t('builderInspector.popup.closeOutside')} checked={p.close_on_overlay} onChange={(close_on_overlay) => set({ ...p, close_on_overlay })} />
          </>
        )}
        <p className="flex gap-2 text-sm text-muted-foreground">
          <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {isBar(p.layout)
            ? t('builderInspector.popup.barNote')
            : t('builderInspector.popup.closeNote')}
        </p>
      </Group>

      <Group title={t('builderInspector.popup.when')}>
        <ChoiceField
          label={t('builderInspector.who.showWhen')}
          value={p.trigger.kind}
          options={[
            { value: 'on_load', label: t('builderInspector.popup.onLoad') },
            { value: 'on_scroll', label: t('builderInspector.popup.onScroll') },
            { value: 'on_exit', label: t('builderInspector.popup.onExit') },
          ]}
          onChange={(kind) => set({ ...p, trigger: { ...p.trigger, kind, ...(kind === 'on_exit' && p.trigger.kind !== 'on_exit' && p.trigger.delay_seconds < 10 ? { delay_seconds: 20 } : {}) } })}
        />
        {p.trigger.kind === 'on_load' && (
          <NumberField
            label={t('builderInspector.popup.wait')}
            value={p.trigger.delay_seconds}
            min={B8B_LIMITS.popupDelay.min}
            max={B8B_LIMITS.popupDelay.max}
            hint={t('builderInspector.popup.waitHint')}
            error={errors['popup.trigger.delay_seconds']}
            onChange={(delay_seconds) => set({ ...p, trigger: { ...p.trigger, delay_seconds } }, 'delay')}
          />
        )}
        {p.trigger.kind === 'on_scroll' && (
          <NumberField
            label={t('builderInspector.popup.scroll')}
            value={p.trigger.scroll_percent}
            min={B8B_LIMITS.popupScroll.min}
            max={B8B_LIMITS.popupScroll.max}
            hint={t('builderInspector.popup.scrollHint')}
            error={errors['popup.trigger.scroll_percent']}
            onChange={(scroll_percent) => set({ ...p, trigger: { ...p.trigger, scroll_percent } }, 'scroll')}
          />
        )}
        {p.trigger.kind === 'on_exit' && (
          <NumberField
            label={t('builderInspector.popup.exitPhones')}
            value={p.trigger.delay_seconds}
            min={B8B_LIMITS.popupDelay.min}
            max={B8B_LIMITS.popupDelay.max}
            hint={t('builderInspector.popup.exitHint')}
            error={errors['popup.trigger.delay_seconds']}
            onChange={(delay_seconds) => set({ ...p, trigger: { ...p.trigger, delay_seconds } }, 'delay')}
          />
        )}
      </Group>

      <Group title={t('builderInspector.popup.often')}>
        <ChoiceField
          label={t('builderInspector.popup.oftenLabel')}
          value={p.frequency.kind}
          options={[
            { value: 'every_page_view', label: t('builderInspector.popup.everyView') },
            { value: 'once_per_session', label: t('builderInspector.popup.oncePerVisit') },
            { value: 'once_every_days', label: t('builderInspector.popup.onceDays') },
            { value: 'once_forever', label: t('builderInspector.popup.onlyOnce') },
          ]}
          onChange={(kind) => set({ ...p, frequency: { ...p.frequency, kind } })}
        />
        {p.frequency.kind === 'once_every_days' && (
          <NumberField
            label={t('builderInspector.popup.days')}
            value={p.frequency.days}
            min={B8B_LIMITS.popupDays.min}
            max={B8B_LIMITS.popupDays.max}
            hint={t('builderInspector.popup.daysHint')}
            error={errors['popup.frequency.days']}
            onChange={(days) => set({ ...p, frequency: { ...p.frequency, days } }, 'days')}
          />
        )}
        <ToggleField
          label={t('builderInspector.popup.stop')}
          hint={t('builderInspector.popup.stopHint')}
          checked={p.stop_after_action}
          onChange={(stop_after_action) => set({ ...p, stop_after_action })}
        />
      </Group>

      <Group title={t('builderInspector.popup.where')}>
        <ChoiceField
          label={t('builderInspector.popup.pages')}
          value={p.pages.kind}
          options={[
            { value: 'all', label: t('builderInspector.popup.pages.all') },
            { value: 'home', label: t('builderInspector.popup.pages.home') },
            { value: 'shop', label: t('builderInspector.popup.pages.shop') },
            { value: 'paths', label: t('builderInspector.popup.pages.paths') },
          ]}
          onChange={(kind) => set(withPagesKind(p, kind))}
        />
        {p.pages.kind === 'paths' && <PathsField paths={p.pages.paths} errors={errors} onChange={(paths, typing) => set({ ...p, pages: { ...p.pages, paths } }, typing)} />}
        <p className="text-sm text-muted-foreground">{t('builderInspector.popup.never')}</p>
        <ChoiceField
          label={t('builderInspector.popup.devices')}
          value={p.devices}
          options={[
            { value: 'all', label: t('builderInspector.popup.devices.all') },
            { value: 'desktop', label: t('builderInspector.popup.devices.desktop') },
            { value: 'mobile', label: t('builderInspector.popup.devices.mobile') },
          ]}
          onChange={(devices) => set({ ...p, devices })}
        />
        <ChoiceField
          label={t('builderInspector.popup.audience')}
          value={p.audience}
          options={[
            { value: 'all', label: t('builderInspector.popup.audience.all') },
            { value: 'guests', label: t('builderInspector.popup.audience.guests') },
            { value: 'signed_in', label: t('builderInspector.popup.audience.signedIn') },
          ]}
          onChange={(audience) => set({ ...p, audience })}
        />
      </Group>

      <Group title={t('builderInspector.popup.schedule')}>
        <ZonedDateTimeField label={t('builderInspector.popup.starts')} value={p.starts_at} error={errors['popup.starts_at']} hint={t('builderInspector.popup.startsHint')} onChange={(starts_at) => set({ ...p, starts_at })} />
        <ZonedDateTimeField label={t('builderInspector.popup.ends')} value={p.ends_at} error={errors['popup.ends_at']} hint={t('builderInspector.popup.endsHint')} onChange={(ends_at) => set({ ...p, ends_at })} />
      </Group>

      <Group title={t('builderInspector.popup.more')}>
        <NumberField
          label={t('builderInspector.popup.priority')}
          value={p.priority}
          min={B8B_LIMITS.popupPriority.min}
          max={B8B_LIMITS.popupPriority.max}
          hint={t('builderInspector.popup.priorityHint')}
          error={errors['popup.priority']}
          onChange={(priority) => set({ ...p, priority }, 'priority')}
        />
        <TextField
          label={t('builderInspector.popup.label')}
          hint={t('builderInspector.popup.labelHint')}
          value={p.label}
          max={B8B_TEXT_LIMITS.popup.label}
          error={errors['popup.label']}
          onChange={(label) => set({ ...p, label }, 'label')}
        />
        {bangla && p.label !== '' && (
          <NodeBangla
            fields={[{ name: 'label', label: t('builderInspector.popup.label'), base: p.label, max: B8B_TEXT_LIMITS.popup.label }]}
            translations={(p.translations ?? {}) as Record<string, Record<string, string>>}
            errors={Object.fromEntries(Object.entries(errors).filter(([k]) => k.startsWith('popup.translations.')).map(([k, v]) => [k.slice('popup.'.length), v]))}
            onChange={(translations) => set({ ...p, translations: translations as PopupSettings['translations'] }, 'label-bn')}
          />
        )}
      </Group>
    </div>
  )
}
