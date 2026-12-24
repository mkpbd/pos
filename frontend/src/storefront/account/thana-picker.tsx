import { useState, type ReactNode, type SelectHTMLAttributes, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { useLocale } from '../i18n/locale'
import type { GeoThana } from '../types'
import { fieldNameClass, inputClass, useFieldNamesInside } from './form-controls'

const OTHER = '__other'

type ThanaPickerProps = {
  id: string
  thanas: GeoThana[]
  /** The area as text: a listed thana's name, or what the shopper typed. */
  value: string
  onChange: (area: string) => void
  /** Translated error of the area; shown under the list unless the area is being typed. */
  error?: string
  /** Extra props for the list (a form library's name, ref and onBlur); left off while typing. */
  selectProps?: SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }
  /** The field to type an area that is not listed, shown after "Other". */
  typed: ReactNode
  /** CF2: the list's name when the store has its own (default "Upazila / Thana"). */
  label?: string
}

/**
 * TH1: the district's upazilas and thanas as a list; "Other" opens a field to type an area not
 * listed. Key it by the district so "Other" resets with the district.
 */
export function ThanaPicker({ id, thanas, value, onChange, error, selectProps, typed, label }: ThanaPickerProps) {
  const { t } = useLocale()
  const [other, setOther] = useState(false)
  const listed = thanas.some((thana) => thana.name === value)
  const pick = listed ? value : other || value.trim() !== '' ? OTHER : ''
  const showError = error !== undefined && error !== '' && pick !== OTHER
  const name = label ?? t('checkout.address.thana')
  // CF3: a checkout with the names inside the boxes names the list in its empty choice.
  const inside = useFieldNamesInside()

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className={fieldNameClass(inside)}>
          {name}
        </label>
        <select
          id={id}
          className={cn(inputClass, 'appearance-auto')}
          aria-invalid={showError ? true : undefined}
          aria-describedby={showError ? `${id}-error` : undefined}
          {...(pick === OTHER ? {} : selectProps)}
          value={pick}
          onChange={(event) => {
            const next = event.target.value
            setOther(next === OTHER)
            onChange(next === OTHER ? '' : next)
          }}
        >
          <option value="">{inside ? name : t('checkout.address.chooseThana')}</option>
          {thanas.map((thana) => (
            <option key={String(thana.id)} value={thana.name}>
              {thana.name}
              {/* In Bangla the API's name already is the Bangla one. */}
              {thana.name_bn && thana.name_bn !== thana.name ? ` (${thana.name_bn})` : ''}
            </option>
          ))}
          <option value={OTHER}>{t('checkout.address.otherArea')}</option>
        </select>
        {showError && (
          <p id={`${id}-error`} className="text-sm text-sf-sale">
            {error}
          </p>
        )}
      </div>
      {pick === OTHER && typed}
    </>
  )
}
