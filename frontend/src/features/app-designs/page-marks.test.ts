import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bn } from '@/i18n/bn'
import { en } from '@/i18n/en'
import { appPage, PARTS } from './registry'

/*
 * U4: a page's definition (`<page>.design.ts`) and its marks (`PagePart`, `PageItem`, `column`) name
 * the same things. An id only the definition has would be a setting that does nothing; one only the
 * page has could never be changed. Read from the source: the page's file and the components it uses.
 */

const SRC = resolve(process.cwd(), 'src')
const definitions = import.meta.glob<Record<string, unknown>>('/src/features/**/*.design.ts', { eager: true })

/** The file of the page that has these parts: it stands beside its definition. */
function pageFile(id: string): string {
  const found = Object.entries(definitions).find(([, exported]) => Object.values(exported).includes(PARTS[id]))
  return resolve(process.cwd(), found![0].slice(1).replace(/\.design\.ts$/, '.tsx'))
}

const all = (code: string, pattern: RegExp) => [...code.matchAll(pattern)].map((match) => match[1]!)

function importsOf(file: string, code: string): string[] {
  return all(code, /from '((?:@\/|\.\.?\/)[^']+)'/g).flatMap((from) => {
    const base = from.startsWith('@/') ? resolve(SRC, from.slice(2)) : resolve(dirname(file), from)
    return [`${base}.tsx`, `${base}.ts`].find((path) => existsSync(path)) ?? []
  })
}

/** `computed`: the file marks what a list says (`<PageItem id={card.id}>`); `words`: every text such a list, here or beside the file, could hold. */
type Marks = { parts: string[]; items: string[]; heads: string[]; cells: string[]; computed: boolean; words: string[]; uses: string[] }
const known = new Map<string, Marks>()

function marksIn(file: string): Marks {
  let marks = known.get(file)
  if (!marks) {
    const code = readFileSync(file, 'utf8')
    const imports = importsOf(file, code)
    const data = imports.filter((path) => path.endsWith('.ts')).map((path) => readFileSync(path, 'utf8'))
    marks = {
      parts: all(code, /<PagePart id="([^"]+)"/g),
      items: all(code, /<PageItem(?: key=\{[^}]*\})? id="([^"]+)"/g),
      heads: all(code, /<TableHead\b[^>]*? column="([^"]+)"/g),
      cells: all(code, /<Table(?:Cell|Head scope="row")\b[^>]*? column="([^"]+)"/g),
      computed: /<PageItem[^>]* id=\{|<Table(?:Head|Cell)[^>]* column=\{/.test(code),
      words: [code, ...data].flatMap((text) => all(text, /'([a-z][a-z0-9_]*)'/g)),
      uses: imports.filter((path) => /[\\/](?:components|pages)[\\/](?!ui[\\/]).*\.tsx$/.test(path)),
    }
    known.set(file, marks)
  }
  return marks
}

/** The page's file and the components it is made of. */
function filesOf(id: string): string[] {
  const files = new Set<string>()
  const visit = (file: string) => {
    if (files.has(file)) return
    files.add(file)
    marksIn(file).uses.forEach(visit)
  }
  visit(pageFile(id))
  return [...files]
}

const fieldsOf = (id: string) => Object.values(PARTS[id]!).flatMap((part) => Object.keys(part.fields ?? {}))
const ids = Object.keys(PARTS)

describe('what a page marks and what its definition names (U4)', () => {
  it.each(ids)('%s marks every part, column, input and button of its definition', (id) => {
    const marks = filesOf(id).map(marksIn)
    const parts = new Set(marks.flatMap((file) => file.parts))
    const fields = new Set(marks.flatMap((file) => [...file.items, ...file.heads]))
    // The list may be the page's own, handed to the component that marks it.
    if (marks.some((file) => file.computed)) for (const file of [marks[0]!, ...marks.filter((other) => other.computed)]) file.words.forEach((word) => fields.add(word))
    expect(Object.keys(PARTS[id]!).filter((part) => !parts.has(part))).toEqual([])
    expect(fieldsOf(id).filter((field) => !fields.has(field))).toEqual([])
  })

  it('nothing is marked that no definition names', () => {
    const named = new Map<string, { parts: Set<string>; fields: Set<string> }>()
    for (const id of ids) {
      for (const file of filesOf(id)) {
        const names = named.get(file) ?? { parts: new Set(), fields: new Set() }
        Object.keys(PARTS[id]!).forEach((part) => names.parts.add(part))
        fieldsOf(id).forEach((field) => names.fields.add(field))
        named.set(file, names)
      }
    }
    const strangers = [...named].flatMap(([file, names]) => {
      const { parts, items, heads, cells } = marksIn(file)
      return [...parts.filter((part) => !names.parts.has(part)), ...[...items, ...heads, ...cells].filter((field) => !names.fields.has(field))].map((id) => `${file.slice(SRC.length)}: ${id}`)
    })
    expect(strangers).toEqual([])
  })

  it('a column is marked on its heading and on its cells', () => {
    const files = new Set(ids.flatMap(filesOf))
    const uneven = [...files].flatMap((file) => {
      const { heads, cells } = marksIn(file)
      return [...heads.filter((id) => !cells.includes(id)), ...cells.filter((id) => !heads.includes(id))].map((id) => `${file.slice(SRC.length)}: ${id}`)
    })
    expect(uneven).toEqual([])
  })

  it('the editor has a name for each, its own within the part, in both languages', () => {
    for (const texts of [en, bn] as Record<string, unknown>[]) {
      for (const id of ids) {
        for (const [part, { label, fields = {} }] of Object.entries(appPage(id)!.parts)) {
          const names = Object.values(fields).map((field) => texts[field.label])
          for (const name of [texts[label], ...names]) {
            expect(name, `${id}:${part}`).toEqual(expect.any(String))
            expect(name, `${id}:${part}`).not.toMatch(/[{}]/)
          }
          expect(names.filter((name, i) => names.indexOf(name) !== i), `${id}:${part}`).toEqual([])
        }
      }
    }
  })
})
