import { ThemeColorField } from './fields'
import { ToggleField } from './pickers'

/** An element's own accent colour: off (null) = the theme's. */
export function OwnAccentField({
  label,
  hint,
  colorLabel,
  value,
  onChange,
  error,
}: {
  label: string
  hint: string
  colorLabel: string
  value: string | null
  onChange: (value: string | null) => void
  error?: string
}) {
  return (
    <>
      <ToggleField label={label} hint={hint} checked={value !== null} onChange={(on) => onChange(on ? 'theme:primary' : null)} />
      {value !== null && <ThemeColorField label={colorLabel} value={value} error={error} onChange={onChange} />}
    </>
  )
}
