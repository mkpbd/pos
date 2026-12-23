import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { authKeys } from '@/features/auth/api'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import type { Element, Section } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { createTestQueryClient } from '@/test/utils'
import { EditorStoreContext, type EditorStore } from '../store'
import { Inspector, type BuilderContent, type BuilderNode, type ElementsMetadata, type InspectorDocument } from './index'
import { preloadInspectorForms } from './lazy-forms'

beforeAll(() => preloadInspectorForms())

/*
 * PB2: Bangla first in the inspector. While the editor edits Bangla, the heading's main field
 * shows and writes the Bangla text; the folded "English" box edits the base text. Editing in
 * English is unchanged (main = English, the বাংলা box = Bangla).
 */

const registry: ElementsMetadata = { types: [...ELEMENT_REGISTRY], limits: {}, enums: {} }
const common = { style: {}, visibility: { desktop: true, tablet: true, mobile: true }, hidden: false, schedule: null }
const heading = { id: 'e_head01', type: 'heading', props: { text: 'Eid offer', level: 2, link: null }, ...common, translations: { bn: { text: 'ঈদ অফার' } } } as unknown as Element
const section = { id: 's_sec001', type: 'section', props: { layout: 'boxed', anchor: null }, ...common, translations: {}, columns: [{ id: 'c_col001', type: 'column', width: { base: 100 }, style: {}, elements: [heading] }] } as unknown as Section
const content: BuilderContent = { schema_version: 1, sections: [section] }
const page: InspectorDocument = { id: 'd-1', kind: 'page', key: 'landing:eid', title: 'Eid offer', path: '/p/eid', published: null }

/** Just enough of the editor store for the inspector: the edit language. */
const storeIn = (editLocale: 'en' | 'bn') => ({ subscribe: () => () => undefined, getState: () => ({ editLocale, content }) }) as unknown as EditorStore

function setup(editLocale: 'en' | 'bn') {
  const client = createTestQueryClient()
  client.setQueryData(authKeys.me, makeCurrentUser())
  const seen: BuilderNode[] = []
  function Single() {
    const [node, setNode] = useState<BuilderNode>(heading)
    return (
      <Inspector
        content={content}
        node={node}
        document={page}
        registry={registry}
        locales={['en', 'bn']}
        errors={[]}
        onChange={(next) => {
          seen.push(next)
          setNode(next)
        }}
        onCommand={() => undefined}
      />
    )
  }
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <EditorStoreContext value={storeIn(editLocale)}>
          <Single />
        </EditorStoreContext>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { user: userEvent.setup(), last: () => seen.at(-1) as Element }
}

describe('PB2: Bangla first in the inspector', () => {
  it('edits Bangla in the main field and English in the folded English box', async () => {
    const { user, last } = setup('bn')
    const main = await screen.findByLabelText('Heading text')
    expect(main).toHaveValue('ঈদ অফার')

    await user.clear(main)
    await user.type(main, 'ঈদ সেল')
    expect(last().props).toMatchObject({ text: 'Eid offer' })
    expect(last().translations).toEqual({ bn: { text: 'ঈদ সেল' } })

    const box = screen.getByRole('button', { name: /^English/ })
    expect(box).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/বাংলা/, { selector: 'span[lang="bn"]' })).toBeNull()
    await user.click(box)
    const english = screen.getByLabelText('Heading text in English')
    expect(english).toHaveValue('Eid offer')
    expect(english).toHaveAttribute('lang', 'en')
    await user.clear(english)
    await user.type(english, 'Eid sale')
    expect(last().props).toMatchObject({ text: 'Eid sale' })
    expect(last().translations).toEqual({ bn: { text: 'ঈদ সেল' } })
  })

  it('editing in English keeps English in the main field and the বাংলা box', async () => {
    const { user, last } = setup('en')
    const main = await screen.findByLabelText('Heading text')
    expect(main).toHaveValue('Eid offer')
    await user.type(main, '!')
    expect(last().props).toMatchObject({ text: 'Eid offer!' })
    expect(last().translations).toEqual({ bn: { text: 'ঈদ অফার' } })
    expect(screen.getByRole('button', { name: /বাংলা/ })).toBeInTheDocument()
  })
})
