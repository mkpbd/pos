import { ArrowDownIcon, ArrowUpIcon, CornerDownRightIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { MediaField } from '@/features/media/components/media-picker'
import type { LinkTargetBlogCategory, LinkTargetBlogPost, LinkTargetPage, LinkTargetTerm } from '@/features/storefront/api'
import { addNode, BLOG_INDEX, chooseTarget, decodeTarget, encodeTarget, errorKey, hasTarget, MAX_MENU_DEPTH, MENU_LABEL_MAX, moveNode, removeNode, updateNode, type EditorNode, type NodePath } from '@/features/storefront/menu-tree'
import { BanglaInput } from '@/features/translations/components/bangla-translations'
import { translate, useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

type Props = {
  nodes: EditorNode[]
  onChange: (nodes: EditorNode[]) => void
  /** Main navigation only: top-level items may open a mega menu. */
  allowsMega: boolean
  /** Keyed like the API ("items.0.children.1.url"). */
  errors: Record<string, string>
  readOnly: boolean
  /** Content pages an item can link to. */
  pages: LinkTargetPage[]
  /** Categories and brands an item can link to. */
  categories?: LinkTargetTerm[]
  brands?: LinkTargetTerm[]
  /** Blog categories and posts an item can link to (E11); the blog index needs no target. */
  blogCategories?: LinkTargetBlogCategory[]
  blogPosts?: LinkTargetBlogPost[]
}

const CUSTOM = 'custom'
const offStore = (term: LinkTargetTerm) => (term.url ? '' : translate('storeAdmin.menuTree.notOnStore'))
const flag = (state: 'draft' | 'scheduled') => translate('storeAdmin.menuTree.flag', { state: translate(`storeAdmin.menuTree.state.${state}`) })
const postFlag = (p: LinkTargetBlogPost) => {
  const state = p.state ?? p.status
  return state === 'published' ? '' : flag(state)
}

function selectValue(node: EditorNode): string {
  if (node.type === 'custom') return CUSTOM
  if (node.type === 'blog') return BLOG_INDEX
  return hasTarget(node.type) && node.target_id ? encodeTarget(node.type, node.target_id) : ''
}

const itemName = (path: NodePath) => translate('storeAdmin.menuTree.item', { n: path.map((i) => i + 1).join('.') })

function NodeEditor({ node, path, siblings, ...props }: Props & { node: EditorNode; path: NodePath; siblings: number }) {
  const { nodes, onChange, allowsMega, errors, readOnly, pages, categories = [], brands = [], blogCategories = [], blogPosts = [] } = props
  const t = useT()
  const linkError = errors[`${errorKey(path)}.url`] ?? errors[`${errorKey(path)}.target_id`]
  const name = itemName(path)
  const key = errorKey(path)
  const index = path[path.length - 1]
  const patch = (p: Parameters<typeof updateNode>[2]) => onChange(updateNode(nodes, path, p))
  const megaAllowedHere = allowsMega && path.length === 1

  return (
    <li className={cn('flex flex-col gap-2', path.length > 1 && 'border-l pl-4')}>
      <div className="flex flex-col gap-3 rounded-md border bg-card p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Input aria-label={t('storeAdmin.menuTree.label', { name })} placeholder={t('storeAdmin.menuTree.labelPlaceholder')} value={node.label} maxLength={MENU_LABEL_MAX} disabled={readOnly} aria-invalid={errors[`${key}.label`] ? true : undefined} onChange={(e) => patch({ label: e.target.value })} />
            {errors[`${key}.label`] && <p className="text-sm text-destructive">{errors[`${key}.label`]}</p>}
            <BanglaInput
              label={t('storeAdmin.menuTree.banglaLabel', { name })}
              base={node.label}
              value={node.bn_label}
              max={MENU_LABEL_MAX}
              disabled={readOnly}
              error={errors[`${key}.translations.bn.label`]}
              onChange={(bn_label) => patch({ bn_label })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex gap-2">
              <Select
                value={selectValue(node)}
                onValueChange={(v) => {
                  if (v === BLOG_INDEX) return patch({ type: 'blog', target_id: null })
                  const target = decodeTarget(v)
                  patch(target ? { type: target.type, target_id: target.id } : { type: 'custom' })
                }}
                disabled={readOnly}
              >
                <SelectTrigger aria-label={t('storeAdmin.menuTree.linkType', { name })} className={cn(node.type !== 'custom' ? 'w-full' : 'w-36 shrink-0')}>
                  <SelectValue placeholder={hasTarget(node.type) ? chooseTarget(node.type) : t('storeAdmin.menuTree.chooseLink')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={CUSTOM}>{t('storeAdmin.menuTree.custom')}</SelectItem>
                  {pages.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t('storeAdmin.menuTree.pages')}</SelectLabel>
                      {pages.map((p) => (
                        <SelectItem key={p.id} value={encodeTarget('page', p.id)}>
                          {t('storeAdmin.menuTree.page', { title: p.title })}{p.status === 'draft' ? flag('draft') : ''}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  {categories.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t('storeAdmin.menuTree.categories')}</SelectLabel>
                      {categories.map((c) => <SelectItem key={c.id} value={encodeTarget('category', c.id)}>{t('storeAdmin.menuTree.category', { name: c.name })}{offStore(c)}</SelectItem>)}
                    </SelectGroup>
                  )}
                  {brands.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t('storeAdmin.menuTree.brands')}</SelectLabel>
                      {brands.map((b) => <SelectItem key={b.id} value={encodeTarget('brand', b.id)}>{t('storeAdmin.menuTree.brand', { name: b.name })}{offStore(b)}</SelectItem>)}
                    </SelectGroup>
                  )}
                  <SelectGroup>
                    <SelectLabel>{t('storeAdmin.menuTree.blog')}</SelectLabel>
                    <SelectItem value={BLOG_INDEX}>{t('storeAdmin.menuTree.blogIndex')}</SelectItem>
                    {blogCategories.map((c) => <SelectItem key={c.id} value={encodeTarget('blog_category', c.id)}>{t('storeAdmin.menuTree.blogCategory', { name: c.name })}</SelectItem>)}
                    {blogPosts.map((p) => <SelectItem key={p.id} value={encodeTarget('blog_post', p.id)}>{t('storeAdmin.menuTree.blogPost', { title: p.title })}{postFlag(p)}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {node.type === 'custom' && (
                <Input aria-label={t('storeAdmin.menuTree.link', { name })} placeholder={t('storeAdmin.menuTree.linkPlaceholder')} value={node.url} disabled={readOnly} spellCheck={false} aria-invalid={linkError ? true : undefined} onChange={(e) => patch({ url: e.target.value })} />
              )}
            </div>
            {linkError && <p className="text-sm text-destructive">{linkError}</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Checkbox id={`${node.key}-tab`} checked={node.open_in_new_tab} disabled={readOnly} onCheckedChange={(v) => patch({ open_in_new_tab: v === true })} />
            <Label htmlFor={`${node.key}-tab`}>{t('storeAdmin.menuTree.newTab')}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id={`${node.key}-visible`} checked={node.is_visible} disabled={readOnly} onCheckedChange={(v) => patch({ is_visible: v === true })} />
            <Label htmlFor={`${node.key}-visible`}>{t('storeAdmin.menuTree.visible')}</Label>
          </div>
          {megaAllowedHere && (
            <div className="flex items-center gap-2">
              <Switch id={`${node.key}-mega`} checked={node.is_mega} disabled={readOnly} onCheckedChange={(v) => patch({ is_mega: v, mega_columns: v ? (node.mega_columns ?? 4) : null })} />
              <Label htmlFor={`${node.key}-mega`}>{t('storeAdmin.menuTree.mega')}</Label>
            </div>
          )}
          {errors[`${key}.is_mega`] && <p className="w-full text-sm text-destructive">{errors[`${key}.is_mega`]}</p>}

          {!readOnly && (
            <div className="ml-auto flex items-center">
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveUp', { name })} disabled={index === 0} onClick={() => onChange(moveNode(nodes, path, -1))}><ArrowUpIcon /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveDown', { name })} disabled={index === siblings - 1} onClick={() => onChange(moveNode(nodes, path, 1))}><ArrowDownIcon /></Button>
              {path.length < MAX_MENU_DEPTH && (
                <Button type="button" variant="ghost" size="sm" aria-label={t('storeAdmin.menuTree.addChild', { name })} onClick={() => onChange(addNode(nodes, path))}>
                  <CornerDownRightIcon data-icon="inline-start" /> {t('storeAdmin.menuTree.child')}
                </Button>
              )}
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.remove', { name })} onClick={() => onChange(removeNode(nodes, path))}><Trash2Icon /></Button>
            </div>
          )}
        </div>

        {megaAllowedHere && node.is_mega && (
          <div className="flex flex-wrap items-end gap-4 rounded-md bg-muted/50 p-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${node.key}-cols`}>{t('storeAdmin.menuTree.columns')}</Label>
              <Select value={String(node.mega_columns ?? 4)} onValueChange={(v) => patch({ mega_columns: Number(v) })} disabled={readOnly}>
                <SelectTrigger id={`${node.key}-cols`} className="w-24"><SelectValue /></SelectTrigger>
                <SelectContent>{[2, 3, 4].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>{t('storeAdmin.menuTree.promoImage')}</Label>
              <MediaField value={node.image_media_id} onChange={(id) => patch({ image_media_id: id })} title={t('storeAdmin.menuTree.megaImage')} disabled={readOnly} />
            </div>
          </div>
        )}
      </div>

      {node.children.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('storeAdmin.menuTree.children', { name })}>
          {node.children.map((child, i) => <NodeEditor key={child.key} {...props} node={child} path={[...path, i]} siblings={node.children.length} />)}
        </ul>
      )}
    </li>
  )
}

export function MenuTreeEditor(props: Props) {
  const { nodes, onChange, readOnly } = props
  const t = useT()

  return (
    <div className="flex flex-col gap-3">
      {nodes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('storeAdmin.menuTree.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label={t('storeAdmin.menuTree.items')}>
          {nodes.map((node, i) => <NodeEditor key={node.key} {...props} node={node} path={[i]} siblings={nodes.length} />)}
        </ul>
      )}
      {!readOnly && (
        <Button type="button" variant="outline" className="self-start" onClick={() => onChange(addNode(nodes, []))}>
          <PlusIcon data-icon="inline-start" /> {t('storeAdmin.menuTree.addItem')}
        </Button>
      )}
    </div>
  )
}
