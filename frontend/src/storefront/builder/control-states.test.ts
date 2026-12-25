import { compileStyles } from './compile-styles'
import { controlStates } from './control-states'
import type { Section, Style } from './types'
import { normalizeStyle } from './validate'

/* U3: the pressed look of buttons and the disabled look of buttons and fields. */

const doc = (type: string, style: Record<string, Style>) =>
  [{ id: 's_one', type: 'section', props: { layout: 'boxed', anchor: null }, style: {}, columns: [{ id: 'c_one', type: 'column', width: { base: 100 }, style: {}, elements: [{ id: 'e_one', type, props: {}, style }] }] }] as unknown as Section[]

const pressed = { color: '#ffffff', background_color: 'theme:accent', transform: 'down' } as const
const disabled = { color: '#777777', background_color: '#eeeeee', opacity: 0.5 }

describe('pressed and disabled style', () => {
  it('a button: pressed wins over hover (a more specific selector), and has no disabled look', () => {
    const css = compileStyles(doc('button', { base: { effects: { hover: { color: '#000000' }, pressed, disabled } }, mobile: { effects: { pressed: { transform: 'shrink' } } } }))
    expect(css).toContain('[data-b="e_one"]:is(a,button):active{color:#ffffff;background-color:var(--sf-accent);transform:translateY(1px)}')
    expect(css).toContain('@media (max-width: 639px){\n  [data-b="e_one"]:is(a,button):active{transform:scale(0.97)}\n}')
    expect(css).toContain('[data-b="e_one"]:is(a,button):active{transform:none}')
    expect(css).toContain('transition:color 0.2s ease')
    expect(css).not.toContain('[disabled]')
  })

  it('a form: the buttons in it, and what can’t be used', () => {
    const css = compileStyles(doc('form', { base: { effects: { pressed, disabled } } }))
    expect(css).toContain('[data-b="e_one"] :is(button,a.sf-button,[role="button"],[data-slot="button"]):active:not([disabled]){color:#ffffff;background-color:var(--sf-accent);transform:translateY(1px)}')
    expect(css).toContain('[data-b="e_one"] :is(a,button,input,select,textarea,[role="button"],[role="combobox"]):is([disabled],[aria-disabled="true"]){color:#777777;background-color:#eeeeee;opacity:0.5}')
    // The form itself does not move.
    expect(css).not.toContain('transition:color')
  })

  it('anything else draws neither', () => {
    expect(controlStates('heading')).toBeNull()
    const css = compileStyles(doc('heading', { base: { effects: { pressed, disabled } } }))
    expect(css).not.toContain(':active')
    expect(css).not.toContain('[disabled]')
  })

  it('keeps valid values only', () => {
    expect(normalizeStyle({ base: { effects: { pressed: { transform: 'spin', color: 'red;}' }, disabled: { opacity: 2, color: '#777777' } } } })).toEqual({ base: { effects: { disabled: { color: '#777777' } } } })
    expect(normalizeStyle({ tablet: { effects: { pressed, disabled } } })).toEqual({ tablet: { effects: { pressed, disabled } } })
  })
})
