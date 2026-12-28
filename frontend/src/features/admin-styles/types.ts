/*
 * U7: the admin styles of an organization, as the server keeps them (backend: AppStyleSchema). Null
 * and each group's first choice are the look the admin was built with.
 */

export const STYLE_MODES = ['light', 'dark'] as const
export type StyleMode = (typeof STYLE_MODES)[number]

export const STYLE_COLORS = ['primary', 'topbar', 'menu', 'canvas', 'surface', 'heading', 'text', 'border'] as const
export type StyleColor = (typeof STYLE_COLORS)[number]

export const STYLE_RADII = [0, 2, 6, 8, 12, 16] as const
export const STYLE_FONTS = ['poppins', 'jost', 'hind-siliguri', 'noto-sans-bengali', 'anek-bangla', 'system'] as const

export const STYLE_LOOKS = {
  button: { look: ['solid', 'soft', 'outline'], shape: ['corners', 'square', 'pill'] },
  field: { look: ['outline', 'filled', 'line'] },
  card: { look: ['shadow', 'border', 'flat'], title: ['caps', 'plain'] },
  table: { rows: ['lines', 'striped', 'grid'], density: ['standard', 'compact', 'roomy'], head: ['tinted', 'plain'] },
} as const

type Looks = { [Group in keyof typeof STYLE_LOOKS]: { [Key in keyof (typeof STYLE_LOOKS)[Group]]: (typeof STYLE_LOOKS)[Group][Key] extends readonly (infer Option)[] ? Option : never } }

export type AdminStyles = Record<StyleMode, Record<StyleColor, string | null>> & {
  radius: (typeof STYLE_RADII)[number] | null
  font: (typeof STYLE_FONTS)[number] | null
} & Looks

const noColors = (): Record<StyleColor, string | null> => ({ primary: null, topbar: null, menu: null, canvas: null, surface: null, heading: null, text: null, border: null })

/** The look the admin was built with. */
export const BUILT_STYLES: AdminStyles = {
  light: noColors(),
  dark: noColors(),
  radius: null,
  font: null,
  button: { look: 'solid', shape: 'corners' },
  field: { look: 'outline' },
  card: { look: 'shadow', title: 'caps' },
  table: { rows: 'lines', density: 'standard', head: 'tinted' },
}

export const sameStyles = (a: AdminStyles, b: AdminStyles): boolean =>
  STYLE_MODES.every((mode) => STYLE_COLORS.every((color) => a[mode][color] === b[mode][color])) &&
  a.radius === b.radius &&
  a.font === b.font &&
  (['button', 'field', 'card', 'table'] as const).every((group) => Object.entries(a[group]).every(([key, value]) => (b[group] as Record<string, unknown>)[key] === value))
