import { useState } from 'react'
import { AlignCenterIcon, AlignLeftIcon, AlignRightIcon, BaselineIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import type { BuilderNode, ResponsiveStyle } from '@/storefront/builder/types'
import { ColorEditor, resolveColor, type PaletteColor } from './controls'
import { BREAKPOINT, DEVICE_LABEL, resolveStyleValue, type StylePath, type View } from './inspector/style-model'
import { ALIGN_PATH, COLOR_PATH, type QuickAlign } from './quick-style'

/*
 * B10 quick bar (contract §1): for text elements the canvas mini toolbar offers alignment (left,
 * centre, right) and the text colour (theme colours, the store palette or any colour). Both write
 * to the device being edited — sparse per-device styles, like the Style tab.
 */

const ALIGNS: { value: QuickAlign; label: AdminMessageKey; icon: typeof AlignLeftIcon }[] = [
  { value: 'left', label: 'builderEditor.quick.align.left', icon: AlignLeftIcon },
  { value: 'center', label: 'builderEditor.quick.align.center', icon: AlignCenterIcon },
  { value: 'right', label: 'builderEditor.quick.align.right', icon: AlignRightIcon },
]

/** B23b: one trigger on the mini toolbar (it must fit a phone-width canvas); the popover holds alignment and colour. */
const triggerClass = 'flex size-7 shrink-0 items-center justify-center rounded-md text-builder-accent-foreground outline-none hover:bg-builder-accent-foreground/15 focus-visible:ring-3 focus-visible:ring-builder-accent-foreground/60 aria-expanded:bg-builder-accent-foreground/25 [&_svg]:size-3.5'

export type QuickTheme = { colors: Record<string, string>; palette: readonly PaletteColor[] }

export function QuickBar({ node, device, theme, onApply }: {
  node: BuilderNode & { style?: ResponsiveStyle }
  device: View
  theme?: QuickTheme
  onApply: (path: StylePath, value: unknown) => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const breakpoint = BREAKPOINT[device]
  const style = node.style ?? {}
  const align = resolveStyleValue<string>(style, breakpoint, ALIGN_PATH)
  const color = resolveStyleValue<string>(style, breakpoint, COLOR_PATH)
  const device_ = DEVICE_LABEL[device].toLowerCase()
  const shown = resolveColor(color.value ?? null, theme?.colors)

  const textOn = t('builderEditor.quick.textOn', { device: device_ })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={textOn} title={textOn} className={triggerClass} data-testid="quick-bar">
          <span className="relative flex flex-col items-center">
            <BaselineIcon aria-hidden />
            <span className="mt-px h-1 w-3.5 rounded-sm border border-builder-accent-foreground/70" style={{ background: shown ?? 'transparent' }} aria-hidden />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-72 flex-col gap-3" aria-label={textOn}>
        <div role="group" aria-label={textOn} className="flex w-fit items-center gap-0.5 rounded-lg border p-0.5">
          {ALIGNS.map(({ value, label, icon: Icon }) => (
            <Button
              key={value}
              type="button"
              variant={align.value === value ? 'secondary' : 'ghost'}
              size="icon"
              aria-label={t('builderEditor.quick.withDevice', { label: t(label), device: device_ })}
              title={t('builderEditor.quick.onDevice', { label: t(label), device: device_ })}
              aria-pressed={align.value === value}
              onClick={() => onApply(ALIGN_PATH, align.value === value && align.origin.kind === 'here' ? undefined : value)}
            >
              <Icon aria-hidden />
            </Button>
          ))}
        </div>
        <ColorEditor
          label={t('builderEditor.quick.colour')}
          value={color.value ?? null}
          onChange={(next) => onApply(COLOR_PATH, next ?? undefined)}
          themeColors={theme?.colors}
          allowTokens
          palette={theme?.palette ?? []}
        />
        {color.origin.kind === 'here' && (
          <Button type="button" variant="outline" size="sm" onClick={() => onApply(COLOR_PATH, undefined)}>
            {breakpoint === 'base' ? t('builderEditor.quick.themeColour') : t('builderEditor.quick.wider')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
