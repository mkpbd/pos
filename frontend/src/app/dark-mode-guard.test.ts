/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * D1: the back office has a dark mode, so a light-only colour class (`bg-white`, `text-black`, a grey
 * `bg|text|border-gray|slate|zinc|neutral|stone-N`) needs a `dark:` partner for the same property in the same
 * class string — or it should be a design token (`bg-card`, `text-foreground`, `border-border`, …).
 * Places that stay light on purpose are listed below with the reason. Translucent white/black (`bg-white/15`)
 * and `print:` classes are not checked. The online store (`src/storefront`) has its own theme tokens.
 */

const SRC = join(process.cwd(), 'src')
const ROOTS = ['features', 'components', 'app']

/** file (relative to src, `/`) → the classes allowed there (omit = every class in the file), and why. */
const ALLOWED: Record<string, { classes?: string[]; reason: string }> = {
  'features/sales/components/receipt.tsx': { reason: 'printed receipt preview: white paper' },
  'features/pos/components/stored-value-slip.tsx': { reason: 'printed slip' },
  'features/gift-cards/components/gift-code-dialog.tsx': { reason: 'printed gift-code slip' },
  'features/labels/components/label-sheets.tsx': { reason: 'printed label sheets' },
  'features/labels/barcode/barcode-svg.tsx': { reason: 'printed barcode, black on white to scan' },
  'features/web-orders/pages/print-page.tsx': { reason: 'print page; forces a white page itself' },
  'features/web-returns/pages/return-print-page.tsx': { reason: 'return slip print page; forces a white page itself' },
  'features/cod-remittances/pages/remittance-print-page.tsx': { reason: 'remittance statement print page; forces a white page itself' },
  'features/store-builder/canvas-frame.tsx': { reason: 'canvas iframe shows the (light) store; phone bezel drawing' },
  'features/store-builder/publishing/read-only-canvas.tsx': { reason: 'canvas iframe shows the (light) store' },
  'features/store-builder/insights/heat-overlay.tsx': { reason: 'drawn over the store canvas' },
  'features/store-builder/collab/comment-pins.tsx': { classes: ['bg-neutral-800'], reason: 'pin over the store canvas: solid chip, white text' },
  'features/store-builder/audience/audience-badge.tsx': { classes: ['bg-neutral-700'], reason: 'badge over the store canvas: solid chip, white text' },
  'features/store-builder/device-hidden.tsx': { classes: ['bg-neutral-700'], reason: 'R15 tag over the store canvas: solid chip, white text (as the audience badge)' },
  'features/store-builder/experiments/arm-switchers.tsx': { classes: ['bg-white'], reason: 'segment of a solid violet pill over the canvas' },
  'features/store-builder/inspector/hotspot-editor.tsx': { classes: ['bg-neutral-900'], reason: 'hotspot dot over a photo' },
  'features/media/components/image-editor-dialog.tsx': { classes: ['bg-white'], reason: 'crop handle over a photo' },
  'features/store-builder/collab/comments-panel.tsx': { classes: ['bg-neutral-600'], reason: 'avatar chip: white initials 7.8:1, fine on both' },
  'features/store-builder/controls/palette-swatches.tsx': { classes: ['bg-white'], reason: '"no colour" swatch on the transparency checkerboard' },
  'features/store-builder/inspector/seo-panel.tsx': { classes: ['bg-white'], reason: "imitates Google's (light) result card" },
  'features/store-builder/building/layout-panel.tsx': { classes: ['bg-white'], reason: 'white text bars on the dark "picture behind" drawing' },
  'features/storefront/theme/logo-colours.tsx': { classes: ['bg-white'], reason: 'logo preview on a white box' },
}

const OFFENDER = /^(?:bg-white|text-black|(bg|text|border)-(?:gray|slate|zinc|neutral|stone)-\d+(?:\/\d+)?)$/
const PROPERTY = /^(bg|text|border)-/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) && !/\.(test|bench)\.|\.d\.ts$/.test(entry.name) ? [path] : []
  })
}

/** Splits `hover:dark:bg-x` into its variants and the utility (ignores `:` inside `[...]`). */
function splitClass(token: string): { variants: string[]; utility: string } {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < token.length; i++) {
    if (token[i] === '[') depth++
    else if (token[i] === ']') depth--
    else if (token[i] === ':' && depth === 0) {
      parts.push(token.slice(start, i))
      start = i + 1
    }
  }
  return { variants: parts, utility: token.slice(start).replace(/^!|!$/g, '') }
}

/** Light-only classes without a `dark:` partner for the same property in the same string literal. */
function findOffenders(source: string): { line: number; className: string }[] {
  const found: { line: number; className: string }[] = []
  source.split('\n').forEach((text, index) => {
    for (const literal of text.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)) {
      const classes = literal[2]!.split(/\s+/).filter(Boolean).map(splitClass)
      const darkProps = new Set(classes.filter((c) => c.variants.includes('dark')).map((c) => PROPERTY.exec(c.utility)?.[1]))
      for (const c of classes) {
        if (c.variants.includes('dark') || c.variants.includes('print') || !OFFENDER.test(c.utility)) continue
        if (!darkProps.has(PROPERTY.exec(c.utility)![1])) found.push({ line: index + 1, className: c.utility.replace(/\/\d+$/, '') })
      }
    }
  })
  return found
}

describe('dark-mode guard (back office)', () => {
  const files = ROOTS.flatMap((root) => sourceFiles(join(SRC, root)))
  const results = files.map((file) => ({ file: relative(SRC, file).replaceAll('\\', '/'), offenders: findOffenders(readFileSync(file, 'utf8')) }))

  it('every light-only colour class has a dark: partner or an allow-list reason', () => {
    const problems = results.flatMap(({ file, offenders }) => {
      const allowed = ALLOWED[file]
      return offenders.filter((o) => !allowed || (allowed.classes && !allowed.classes.includes(o.className))).map((o) => `${file}:${o.line} ${o.className}`)
    })
    expect(problems).toEqual([])
  })

  it('keeps the allow-list honest (every entry still matches something)', () => {
    const stale = Object.entries(ALLOWED).filter(([file, { classes }]) => {
      const offenders = results.find((r) => r.file === file)?.offenders ?? []
      return classes ? !classes.every((c) => offenders.some((o) => o.className === c)) : offenders.length === 0
    })
    expect(stale.map(([file]) => file)).toEqual([])
  })

  it('flags offenders and accepts dark partners', () => {
    expect(findOffenders(`<div className="bg-white p-2" />`)).toEqual([{ line: 1, className: 'bg-white' }])
    expect(findOffenders(`cn('text-gray-600', x)`)).toEqual([{ line: 1, className: 'text-gray-600' }])
    expect(findOffenders(`'border-slate-200 bg-white dark:border-slate-700'`)).toEqual([{ line: 1, className: 'bg-white' }])
    expect(findOffenders(`"bg-white text-black dark:bg-card dark:text-foreground"`)).toEqual([])
    expect(findOffenders(`"hover:bg-gray-100 dark:hover:bg-gray-800"`)).toEqual([])
    expect(findOffenders(`"bg-white/15 print:bg-white text-white bg-card"`)).toEqual([])
  })
})
