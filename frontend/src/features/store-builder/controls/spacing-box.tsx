import { useId, useState, type ReactNode } from 'react'
import { Link2Icon, Unlink2Icon } from 'lucide-react'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { Sides } from '@/storefront/builder/types'
import { HelpTip } from './control-label'
import { FOCUS_RING, parseTypedLength, setSide, sidesLinked, typedLength, type LengthRules, type SIDES } from './model'

export type SpacingBoxName = 'margin' | 'padding'
export type SpacingValue = { margin?: Sides; padding?: Sides }

const BOXES: Record<SpacingBoxName, { rules: LengthRules }> = {
  margin: { rules: { units: ['px', 'rem', '%', 'em'], allowAuto: true, allowNegative: true } },
  padding: { rules: { units: ['px', 'rem', '%', 'em'] } },
}

type Side = (typeof SIDES)[number]

/**
 * B23b: margin and padding as a box model — the margin ring around the padding ring around the
 * content, four boxes each (a bare number is pixels; `2rem`, `auto` and negative margins can be
 * typed). Linked (one value): any side writes all four.
 */
export function SpacingBox({ value, onChange, statusFor, boxes = ['margin', 'padding'], placeholder }: {
  value: SpacingValue
  onChange: (box: SpacingBoxName, sides: Sides | undefined) => void
  statusFor?: (box: SpacingBoxName) => ReactNode
  boxes?: readonly SpacingBoxName[]
  /** Placeholder text of empty fields. */
  placeholder?: string
}) {
  const t = useT()
  const id = useId()
  const [errors, setErrors] = useState<Partial<Record<SpacingBoxName, string>>>({})
  const setError = (box: SpacingBoxName, error: string | null) => setErrors((all) => (all[box] === (error ?? undefined) ? all : { ...all, [box]: error ?? undefined }))
  const rings = boxes.reduceRight<ReactNode>(
    (inner, box) => (
      <Ring key={box} box={box} help={box === boxes[0] ? boxes.map((b) => t(`builderTools.spacing.${b}Help`)).join(' ') : undefined} sides={value[box]} onChange={(sides) => onChange(box, sides)} status={statusFor?.(box)} placeholder={placeholder} errorId={`${id}-${box}-error`} error={errors[box]} onError={(e) => setError(box, e)}>
        {inner}
      </Ring>
    ),
    <div className="flex h-8 min-w-0 items-center justify-center rounded-md border border-dashed bg-muted/40 text-xs text-muted-foreground" aria-hidden>
      {t('builderTools.spacing.content')}
    </div>,
  )
  return (
    <div className="flex flex-col gap-1.5" data-control="spacing">
      {rings}
      {boxes.map((box) => errors[box] && (
        <p key={box} id={`${id}-${box}-error`} className="text-xs text-destructive">{errors[box]}</p>
      ))}
    </div>
  )
}

function Ring({ box, help, sides, onChange, status, placeholder, error, errorId, onError, children }: {
  box: SpacingBoxName
  /** The outer ring explains every box shown (one HelpTip; the inner ring has no room). */
  help?: string
  sides: Sides | undefined
  onChange: (sides: Sides | undefined) => void
  status?: ReactNode
  placeholder?: string
  error?: string
  errorId: string
  onError: (error: string | null) => void
  children: ReactNode
}) {
  const t = useT()
  const label = t(`builderTools.spacing.${box}`)
  const [linked, setLinked] = useState(() => sidesLinked(sides))
  // Linked but the sides differ (e.g. set elsewhere): the boxes say "Mixed" until a value is typed.
  const mixed = linked && !sidesLinked(sides)
  const input = (side: Side) => (
    <SideInput
      label={t(`builderTools.spacing.${box}Side`, { side: t(`builderTools.side.${side}`) })}
      value={linked ? (mixed ? undefined : sides?.top) : sides?.[side]}
      placeholder={mixed ? t('builderTools.control.mixed') : placeholder}
      rules={BOXES[box].rules}
      errorId={error ? errorId : undefined}
      onError={onError}
      onChange={(v) => onChange(setSide(sides, linked ? 'all' : side, v))}
    />
  )
  return (
    <div
      role="group"
      aria-label={label}
      data-testid={`spacing-${box}`}
      className={cn('grid min-w-0 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-1 rounded-lg border p-1', box === 'margin' ? 'border-dashed bg-muted/30' : 'bg-background')}
    >
      <div className="col-span-3 flex h-8 items-center gap-1">
        <span className="flex min-w-0 flex-1 basis-0 items-center gap-1 pl-1">
          <span className="truncate text-xs font-semibold text-muted-foreground uppercase">{t(`builderTools.spacing.${box}Short`)}</span>
          {help && <HelpTip label={label} text={help} />}
        </span>
        {input('top')}
        <span className="flex flex-1 basis-0 items-center justify-end gap-0.5">
          {status}
          <button
            type="button"
            aria-pressed={linked}
            aria-label={t(`builderTools.spacing.${box}Same`)}
            title={t(linked ? 'builderTools.spacing.linked' : 'builderTools.spacing.unlinked')}
            onClick={() => setLinked(!linked)}
            className={cn('flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground [&_svg]:size-3.5', FOCUS_RING)}
          >
            {linked ? <Link2Icon aria-hidden /> : <Unlink2Icon aria-hidden />}
          </button>
        </span>
      </div>
      {input('left')}
      {children}
      {input('right')}
      <span className="col-start-2 flex justify-center">{input('bottom')}</span>
    </div>
  )
}

/** One side's length, typed (a bare number is pixels); written while valid, flagged on leaving when not. */
function SideInput({ label, value, placeholder, rules, errorId, onError, onChange }: {
  label: string
  value: string | undefined
  placeholder?: string
  rules: LengthRules
  errorId?: string
  onError: (error: string | null) => void
  onChange: (value: string | undefined) => void
}) {
  const [text, setText] = useState(typedLength(value))
  const [seen, setSeen] = useState(value)
  const [invalid, setInvalid] = useState(false)
  if (seen !== value) {
    setSeen(value)
    setText(typedLength(value))
    setInvalid(false)
  }
  const write = (next: string, report: boolean) => {
    const result = parseTypedLength(next, rules)
    if ('error' in result) {
      if (report) {
        setInvalid(true)
        onError(result.error)
      }
      return
    }
    setInvalid(false)
    onError(null)
    if (result.value !== value) onChange(result.value)
  }
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={text}
      placeholder={placeholder ?? '—'}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? errorId : undefined}
      onChange={(e) => {
        setText(e.target.value)
        write(e.target.value, false)
      }}
      onBlur={() => write(text, true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') return write(text, true)
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        const parsed = parseTypedLength(text, rules)
        const current = 'value' in parsed ? parsed.value : undefined
        if (current === 'auto') return
        e.preventDefault()
        const unit = current?.replace(/^-?[\d.]+/, '') || 'px'
        const step = (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1)
        const next = Math.round(((parseFloat(current ?? '0') || 0) + step) * 100) / 100
        const typed = typedLength(`${next}${unit}`)
        setText(typed)
        write(typed, true)
      }}
      className="h-8 w-11 min-w-0 shrink-0 justify-self-center rounded-md border border-input bg-background px-1 text-center text-xs tabular-nums shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30"
    />
  )
}
