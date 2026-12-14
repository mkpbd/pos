import { mergeAttributes, Node, type JSONContent } from '@tiptap/core'

/*
 * CE2: design blocks for the rich text editor. Each one is plain HTML with classes from the server's
 * whitelist (PurifierHtmlSanitizer::CLASSES), styled by the storefront (.sf-rich-text) and the
 * admin editor (.rich-text):
 *   button     <p class="cms-buttons"><a class="cms-btn [cms-btn-outline]" href>label</a></p>
 *   info box   <div class="cms-box cms-box-info|success|warning">blocks</div>
 *   columns    <div class="cms-cols"><div class="cms-col">blocks</div> ×2</div>
 *   FAQ item   <details class="cms-faq"><summary>question</summary>blocks</details>
 * The nodes are always registered, so any editor keeps blocks it loads; only editors with `blocks`
 * offer to add them.
 */

export const BOX_TONES = ['info', 'success', 'warning'] as const
export type BoxTone = (typeof BOX_TONES)[number]
export type ButtonStyle = 'solid' | 'outline'

const toneOf = (el: HTMLElement): BoxTone => BOX_TONES.find((tone) => el.classList.contains(`cms-box-${tone}`)) ?? 'info'

export const CmsButton = Node.create({
  name: 'cmsButton',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      href: { default: '/shop', parseHTML: () => null, renderHTML: () => ({}) },
      label: { default: '', parseHTML: () => null, renderHTML: () => ({}) },
      variant: { default: 'solid' as ButtonStyle, parseHTML: () => null, renderHTML: () => ({}) },
    }
  },
  parseHTML() {
    return [
      {
        tag: 'p.cms-buttons',
        // Before the plain paragraph.
        priority: 60,
        getAttrs: (el) => {
          const a = (el as HTMLElement).querySelector('a.cms-btn')
          if (!a) return false
          return { href: a.getAttribute('href') ?? '', label: a.textContent ?? '', variant: a.classList.contains('cms-btn-outline') ? 'outline' : 'solid' }
        },
      },
    ]
  },
  renderHTML({ node }) {
    const attrs = node.attrs as { href: string; label: string; variant: ButtonStyle }
    const link: Record<string, string> = { class: attrs.variant === 'outline' ? 'cms-btn cms-btn-outline' : 'cms-btn' }
    if (attrs.href) link.href = attrs.href
    return ['p', { class: 'cms-buttons' }, ['a', link, attrs.label || ' ']]
  },
})

export const CmsBox = Node.create({
  name: 'cmsBox',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return { tone: { default: 'info' as BoxTone, parseHTML: (el) => toneOf(el), renderHTML: () => ({}) } }
  },
  parseHTML() {
    return [{ tag: 'div.cms-box' }]
  },
  renderHTML({ node, HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { class: `cms-box cms-box-${(node.attrs as { tone: BoxTone }).tone}` }), 0]
  },
})

export const CmsColumns = Node.create({
  name: 'cmsColumns',
  group: 'block',
  content: 'cmsColumn{2}',
  isolating: true,
  parseHTML() {
    return [{ tag: 'div.cms-cols' }]
  },
  renderHTML() {
    return ['div', { class: 'cms-cols' }, 0]
  },
})

export const CmsColumn = Node.create({
  name: 'cmsColumn',
  content: 'block+',
  isolating: true,
  parseHTML() {
    return [{ tag: 'div.cms-col' }]
  },
  renderHTML() {
    return ['div', { class: 'cms-col' }, 0]
  },
})

/** In the editor a FAQ item is drawn open (a <details> would fold up while typing); it is saved as <details>. */
export const CmsFaq = Node.create({
  name: 'cmsFaq',
  group: 'block',
  content: 'cmsFaqQuestion block+',
  defining: true,
  parseHTML() {
    return [{ tag: 'details' }]
  },
  renderHTML() {
    return ['details', { class: 'cms-faq' }, 0]
  },
  addNodeView() {
    return () => {
      const dom = document.createElement('div')
      dom.className = 'cms-faq'
      dom.dataset.faq = ''
      return { dom, contentDOM: dom }
    }
  },
})

export const CmsFaqQuestion = Node.create({
  name: 'cmsFaqQuestion',
  content: 'inline*',
  defining: true,
  parseHTML() {
    return [{ tag: 'summary' }]
  },
  renderHTML() {
    return ['summary', 0]
  },
  addNodeView() {
    return () => {
      const dom = document.createElement('div')
      dom.className = 'cms-faq-q'
      return { dom, contentDOM: dom }
    }
  },
})

export const RICH_BLOCKS = [CmsButton, CmsBox, CmsColumns, CmsColumn, CmsFaq, CmsFaqQuestion]

/** The blocks a "Delete block" removes, innermost first. */
export const BLOCK_TYPES = ['cmsButton', 'cmsFaq', 'cmsBox', 'cmsColumns'] as const

const paragraph = (text: string): JSONContent => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })
const heading = (text: string): JSONContent => ({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text }] })

export const blockContent = {
  button: (label: string, href: string, variant: ButtonStyle): JSONContent => ({ type: 'cmsButton', attrs: { label, href, variant } }),
  box: (tone: BoxTone, text: string): JSONContent => ({ type: 'cmsBox', attrs: { tone }, content: [paragraph(text)] }),
  columns: (left: [string, string], right: [string, string]): JSONContent => ({
    type: 'cmsColumns',
    content: [
      { type: 'cmsColumn', content: [heading(left[0]), paragraph(left[1])] },
      { type: 'cmsColumn', content: [heading(right[0]), paragraph(right[1])] },
    ],
  }),
  pictureWithText: (src: string, alt: string, title: string, text: string): JSONContent => ({
    type: 'cmsColumns',
    content: [
      { type: 'cmsColumn', content: [{ type: 'image', attrs: { src, alt } }] },
      { type: 'cmsColumn', content: [heading(title), paragraph(text)] },
    ],
  }),
  faq: (question: string, answer: string): JSONContent => ({
    type: 'cmsFaq',
    content: [{ type: 'cmsFaqQuestion', content: [{ type: 'text', text: question }] }, paragraph(answer)],
  }),
}
