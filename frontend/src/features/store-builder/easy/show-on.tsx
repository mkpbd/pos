import { useId } from 'react'
import { CalendarClockIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useCurrentUserQuery } from '@/features/auth/api'
import { fromZonedInput, toZonedInput } from '@/features/promotions/zoned-time'
import { useI18n } from '@/i18n/use-i18n'
import { useDesignT } from '../app-design-context'
import type { Element, Section } from '@/storefront/builder/types'
import { showOnOf, withShowOn, withShowUntil, type ShowOn } from './show-on-model'

/*
 * B24c: "Show on" (all devices / phones only / computers and tablets) and "Show until…" in the mini
 * toolbar's ⋯ menu — the Advanced tab's device switches and schedule end (`visibility`,
 * `schedule.ends_at`), reachable in Easy mode where that tab is hidden. Device visibility is
 * separate from Easy mode's styles (those apply to every device).
 */

/** The menu part: the three "Show on" choices and "Show until…" (which opens ShowUntilPanel). */
export function ShowOnMenuItems({ node, onChange, onOpenUntil }: { node: Section | Element; onChange: (next: Section | Element) => void; onOpenUntil: () => void }) {
  const { t, dateTime } = useI18n()
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
  const endsAt = node.schedule?.ends_at ?? null
  return (
    <>
      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t('builderInspector.adv.showOn')}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={showOnOf(node.visibility) ?? ''} onValueChange={(value) => onChange(withShowOn(node, value as ShowOn))}>
        <DropdownMenuRadioItem value="all">{t('builderEditor.show.all')}</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="phone">{t('builderEditor.show.phone')}</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="computer">{t('builderEditor.show.computer')}</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuItem onSelect={onOpenUntil}>
        <CalendarClockIcon />
        <span className="flex flex-col">
          {t('builderEditor.show.until')}
          {endsAt && <span className="text-xs text-muted-foreground">{dateTime(endsAt, { dateStyle: 'medium', timeStyle: 'short', timeZone })}</span>}
        </span>
      </DropdownMenuItem>
    </>
  )
}

/** The "Show until" date and time (the organization's timezone, like the Advanced tab). */
export function ShowUntilPanel({ node, onChange, onDone }: { node: Section | Element; onChange: (next: Section | Element, coalesceKey?: string) => void; onDone: () => void }) {
  const t = useDesignT()
  const id = useId()
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
  const endsAt = node.schedule?.ends_at ?? null
  return (
    <div className="flex flex-col gap-2" data-testid="show-until">
      <Label htmlFor={id}>{t('builderInspector.adv.until')}</Label>
      <Input id={id} type="datetime-local" value={toZonedInput(endsAt, timeZone)} onChange={(e) => onChange(withShowUntil(node, fromZonedInput(e.target.value, timeZone)), `${node.id}:until`)} />
      <p className="text-xs text-muted-foreground">{timeZone ? t('builderEditor.show.untilHintTz', { timeZone }) : t('builderEditor.show.untilHint')}</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={endsAt === null} onClick={() => onChange(withShowUntil(node, null))}>
          {t('builderEditor.show.noEnd')}
        </Button>
        <Button type="button" size="sm" onClick={onDone}>
          {t('builderEditor.show.done')}
        </Button>
      </div>
    </div>
  )
}
