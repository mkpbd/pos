import { ThemeColorField } from './fields'
import { ToggleField } from './pickers'

/** An element's own accent colour: off (null) = the theme's. `initial` = the colour it starts with when switched on. */
export function OwnAccentField({
  label,
  hint,
  colorLabel,
  value,
  onChange,
  error,
  initial = 'theme:primary',
}: {
  label: string
  hint: string
  colorLabel: string
  value: string | null
  onChange: (value: string | null) => void
  error?: string
  initial?: string
}) {
  return (
    <>
      <ToggleField label={label} hint={hint} checked={value !== null} onChange={(on) => onChange(on ? initial : null)} />
      {value !== null && <ThemeColorField label={colorLabel} value={value} error={error} onChange={onChange} />}
    </>
  )
}
