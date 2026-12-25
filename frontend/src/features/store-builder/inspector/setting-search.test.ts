import { findSettings, goToSetting, settingsIn, type Setting } from './setting-search'

/* U3: what "Find a setting" reads from the panel, and how it ranks it. */

function panel(html: string): HTMLElement {
  document.body.innerHTML = `<div id="root">${html}</div>`
  return document.getElementById('root')!
}

const PANEL = `
  <div data-setting-tab="content">
    <section data-setting-group="Content"><h3><button aria-expanded="true">Content</button></h3>
      <label for="t">Button text</label><input id="t">
      <label><input type="checkbox"> <span>Open in a new tab</span><span>The store stays open behind it, so shoppers can come back.</span></label>
      <div role="radiogroup" aria-label="Look"><label><input type="radio" name="l">Filled</label></div>
      <div data-item-id="i1"><label for="i">Title</label><input id="i"></div>
    </section>
  </div>
  <div data-setting-tab="style">
    <section data-setting-group="Text" data-setting-words="typography font"><h3><button id="text-toggle" aria-expanded="false">Text</button></h3>
      <div><div data-slot="control-label"><label data-setting-label for="s">Text size</label><button>About</button></div><input id="s"><select aria-label="Unit of Text size"></select></div>
      <div><div data-slot="control-label"><span data-setting-label>Colour</span><button>About</button></div><button id="swatch">Pick</button></div>
    </section>
    <section data-setting-group="Hover"><h3><button aria-expanded="true">Hover</button></h3>
      <div><div data-slot="control-label"><span data-setting-label>Colour</span></div><button id="hover-swatch">Pick</button></div>
      <div role="group" aria-label="Outer space"><input aria-label="Top"></div>
    </section>
  </div>`

const names = (settings: Setting[]) => settings.map((s) => `${s.tab}/${s.group ?? ''}/${s.isGroup ? '*' : s.label}`)

describe('setting-search', () => {
  it('reads groups and fields, without list items, options and parts of a control', () => {
    expect(names(settingsIn(panel(PANEL)))).toEqual([
      'content/Content/*',
      'content/Content/Button text',
      'content/Content/Open in a new tab',
      'content/Content/Look',
      'style/Text/*',
      'style/Hover/*',
      'style/Text/Text size',
      'style/Text/Colour',
      'style/Hover/Colour',
      'style/Hover/Outer space',
    ])
  })

  it('finds by label, by the group’s other words, by group and field, in either spelling', () => {
    const settings = settingsIn(panel(PANEL))
    expect(names(findSettings(settings, 'text'))).toEqual(['style/Text/*', 'style/Text/Text size', 'content/Content/Button text', 'style/Text/Colour'].slice(0, 3))
    expect(names(findSettings(settings, 'typo'))).toEqual(['style/Text/*'])
    expect(names(findSettings(settings, 'color'))).toEqual(['style/Text/Colour', 'style/Hover/Colour'])
    expect(names(findSettings(settings, 'hover colour'))).toEqual(['style/Hover/Colour'])
    expect(findSettings(settings, '   ')).toEqual([])
    expect(findSettings(settings, 'nothing')).toEqual([])
    expect(findSettings(settings, 'o', 2)).toHaveLength(2)
  })

  it('goes to the field: opens its group first, then focuses the control, not the help button', () => {
    const root = panel(PANEL)
    const settings = settingsIn(root)
    const colour = settings.find((s) => s.group === 'Text' && s.label === 'Colour')!
    const toggle = document.getElementById('text-toggle')!
    toggle.addEventListener('click', () => toggle.setAttribute('aria-expanded', 'true'))
    expect(goToSetting(root, colour)).toBe('waiting')
    expect(goToSetting(root, colour)).toBe('done')
    expect(document.activeElement?.id).toBe('swatch')
    expect(goToSetting(root, settings.find((s) => s.label === 'Button text')!)).toBe('done')
    expect(document.activeElement?.id).toBe('t')
    expect(goToSetting(root, settings.find((s) => s.isGroup && s.group === 'Text')!)).toBe('done')
    expect(document.activeElement).toBe(toggle)
    expect(goToSetting(root, { ...colour, group: 'Gone' })).toBe('none')
  })
})
