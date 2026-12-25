/*
 * PP1: Content tab forms of the blog post page's and the "page not found" page's own parts — what
 * each shows and its own words. The post itself — its title, text, cover and category — stays the
 * post's, as the blog holds it. Rules: ./page-parts-model.ts.
 */

import { useT } from '@/i18n/use-i18n'
import { PAGE_PART_TEXT_LIMITS, type NotFoundLinksProps, type NotFoundTextProps, type PagePartType, type PostHeaderProps, type PostNavigationProps, type PostRelatedProps } from '@/storefront/builder/templates/page-parts'
import type { Element } from '@/storefront/builder/types'
import { Bangla, Note, type BanglaField } from './form-kit'
import { patch, type AnyElement, type ElementFormProps } from './form-model'
import { FormGroup, FormGroups } from './inspector-group'
import { ManageLink, TextField, ToggleField } from './pickers'

type AllProps = Partial<PostHeaderProps & PostNavigationProps & PostRelatedProps & NotFoundTextProps & NotFoundLinksProps>
type PartNode = AnyElement & { props: AllProps & Record<string, unknown> }
type PartFormProps = ElementFormProps<PartNode>
type Flag = 'show_breadcrumbs' | 'show_category' | 'show_title' | 'show_meta' | 'show_filed' | 'show_adjacent' | 'show_code' | 'show_shop' | 'show_home'
type Word = 'title' | 'heading' | 'text' | 'shop_label' | 'home_label'

/** The switches and the own words of each part, in the order the form shows them (a word after the switch it belongs to). */
const FIELDS: Record<PagePartType, readonly (Flag | Word)[]> = {
  post_header: ['show_breadcrumbs', 'show_category', 'show_title', 'show_meta'],
  post_cover: [],
  post_content: [],
  post_share: [],
  post_navigation: ['show_filed', 'show_adjacent'],
  post_related: ['title'],
  not_found_text: ['show_code', 'heading', 'text'],
  not_found_search: [],
  not_found_links: ['show_shop', 'shop_label', 'show_home', 'home_label'],
}
/** A word shown only while its switch is on. */
const NEEDS: Partial<Record<Word, Flag>> = { shop_label: 'show_shop', home_label: 'show_home' }
const isFlag = (name: Flag | Word): name is Flag => name.startsWith('show_')

export function PagePartForm(given: ElementFormProps<Element>) {
  const t = useT()
  const props = given as unknown as PartFormProps
  const { node, onChange, errors } = props
  const type = node.type as PagePartType
  const p = node.props
  const L = PAGE_PART_TEXT_LIMITS[type]
  const set = (values: Partial<AllProps>, key?: string) => patch(node, onChange, values as PartNode['props'], key)
  const words = FIELDS[type].filter((name): name is Word => !isFlag(name))
  const bangla: BanglaField[] = words.map((name) => ({ name, label: t(`builderForms.pp.${name}`), base: p[name] ?? '', ...(name === 'text' ? { kind: 'textarea' as const } : {}) }))
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={[...FIELDS[type]]}>
        <Note>{t(`builderForms.pp.note.${type}`)}</Note>
        {FIELDS[type].map((name) => {
          if (isFlag(name)) return <ToggleField key={name} label={t(`builderForms.pp.${name}`)} checked={p[name] ?? true} onChange={(on) => set({ [name]: on })} />
          const needs = NEEDS[name]
          if (needs && p[needs] === false) return null
          return (
            <TextField key={name} label={t(`builderForms.pp.${name}`)} hint={t(`builderForms.pp.${name}Hint`)} multiline={name === 'text'} value={p[name] ?? ''} max={L[name]!} error={errors[name]} onChange={(value) => set({ [name]: value }, name)} />
          )
        })}
        {type.startsWith('post_') && <ManageLink to="/content/blog">{t('builderForms.b14.blog.manage')}</ManageLink>}
      </FormGroup>
      {bangla.length > 0 && <Bangla {...props} fields={bangla} />}
    </FormGroups>
  )
}
