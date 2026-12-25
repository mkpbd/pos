import { resolve } from 'node:path'
import type { ComponentType, ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { FormField } from '@/components/common/form-field'
import { InDesignOrder, PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { marksOf } from './page-marks'

/*
 * U5: the reader itself. The editor moves only what stands directly in a row (`itemProp`,
 * features/app-designs/part-view.tsx); the reader has to see the same, or a page would offer a
 * change of order that does nothing.
 */

const Around = ({ children }: { children: ReactNode }) => <div>{children}</div>
const Drawn = () => <PageItem id="drawn">x</PageItem>
const Controller = ({ render }: { render: () => ReactNode }) => render()

function Sample({ some, rows }: { some: boolean; rows: string[] }) {
  const kept = <PageItem id="kept">x</PageItem>
  return (
    <PagePart id="one">
      <PageFields className="grid">
        <FormField name="first" label="First"><input /></FormField>
        {some && <FormField name="second" label="Second" hint={`${rows.length} rows`}><input /></FormField>}
        <>
          <PageItem id="third">{(words, help) => <label>{words('Third')} {help('Help')}</label>}</PageItem>
        </>
        <PageFields className="grid sm:grid-cols-2">
          <FormField name="inner" label="Inner" required><input /></FormField>
        </PageFields>
        {kept}
        <Around><PageItem id="around">x</PageItem></Around>
        <div><PageItem id="element">x</PageItem></div>
        <Controller render={() => <FormField name="controlled" label="Controlled"><input /></FormField>} />
        <Drawn />
      </PageFields>
      <InDesignOrder>
        {rows.map((row) => <PageItem key={row} id={row}>{(words) => words(row)}</PageItem>)}
      </InDesignOrder>
    </PagePart>
  )
}

const read = (component: string) => marksOf(resolve(process.cwd(), 'src/test/page-marks.test.tsx'), component)

describe('what the reader of the marks sees', () => {
  const marks = read('Sample').get('one')!
  const of = (test: (mark: (typeof marks)[number]) => boolean) => marks.filter(test).map((mark) => mark.id)

  it('is drawn by a real component', () => {
    expect(Sample satisfies ComponentType<{ some: boolean; rows: string[] }>).toBeTypeOf('function')
  })

  it('takes in everything that is marked, through conditions, variables, components and render functions', () => {
    expect(marks.map((mark) => mark.id)).toEqual(['first', 'second', 'third', 'inner', 'kept', 'around', 'element', 'controlled', 'drawn', null])
  })

  it('moves only what stands directly in a row', () => {
    const row = marks.find((mark) => mark.id === 'first')!.row
    expect(of((mark) => mark.row === row)).toEqual(['first', 'second', 'third', 'inner', 'kept'])
    expect(of((mark) => mark.row === null)).toEqual(['around', 'element', 'controlled', 'drawn'])
    // Widths go with the row of inputs, not with one of buttons.
    expect(of((mark) => mark.sized)).toEqual(['first', 'second', 'third', 'inner', 'kept'])
  })

  it('knows which have words and a help text of the design, and which the page needs', () => {
    expect(of((mark) => mark.words)).toEqual(['first', 'second', 'third', 'inner', 'controlled', null])
    expect(marks.map((mark) => mark.help)).toEqual([true, 'live', true, true, false, false, false, true, false, false])
    expect(of((mark) => mark.required)).toEqual(['inner'])
  })
})
