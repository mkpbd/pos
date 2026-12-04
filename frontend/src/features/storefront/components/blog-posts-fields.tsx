import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useLinkTargetsQuery } from '@/features/storefront/api'
import { BLOG_POSTS_LIMIT, blogPostsSummary, type BlogPostsConfig } from '@/features/storefront/blog-posts-section'
import { useT } from '@/i18n/use-i18n'

const ALL = 'all'
const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i)

/** Config of the `blog_posts` homepage section; categories come from the menu link targets. */
export function BlogPostsFields({ config, onChange, errors }: { config: BlogPostsConfig; onChange: (config: BlogPostsConfig) => void; errors: Record<string, string> }) {
  const t = useT()
  const targets = useLinkTargetsQuery()
  const categories = targets.data?.blog_categories ?? []
  const current = config.category_id
  const missing = current !== null && !targets.isPending && !categories.some((c) => c.id === current)

  let hint = t('storeAdmin.blogPosts.hint')
  if (targets.error) hint = t('storeAdmin.blogPosts.loadFailed')
  else if (!targets.isPending && categories.length === 0) hint = t('storeAdmin.blogPosts.noCategories')

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField label={t('storeAdmin.blogPosts.category')} error={errors['config.category_id']} hint={hint} className="sm:col-span-2">
        <Select value={current ?? ALL} onValueChange={(v) => onChange({ ...config, category_id: v === ALL ? null : v })}>
          <SelectTrigger className="w-full sm:w-96" aria-label={t('storeAdmin.blogPosts.category')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('storeAdmin.blogPosts.allCategories')}</SelectItem>
            {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            {missing && current && <SelectItem value={current}>{t('storeAdmin.blogPosts.deleted')}</SelectItem>}
          </SelectContent>
        </Select>
      </FormField>
      <FormField label={t('storeAdmin.blogPosts.number')} error={errors['config.limit']}>
        <Select value={String(config.limit)} onValueChange={(v) => onChange({ ...config, limit: Number(v) })}>
          <SelectTrigger className="w-full" aria-label={t('storeAdmin.blogPosts.number')}><SelectValue /></SelectTrigger>
          <SelectContent>{range(BLOG_POSTS_LIMIT.min, BLOG_POSTS_LIMIT.max).map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
        </Select>
      </FormField>
      <FormField label={t('storeAdmin.catalog.viewAll')} error={errors['config.view_all_url']} hint={t('storeAdmin.blogPosts.viewAllHint')}>
        <Input spellCheck={false} maxLength={255} placeholder="/blog" value={config.view_all_url ?? ''} onChange={(e) => onChange({ ...config, view_all_url: e.target.value || null })} />
      </FormField>
    </div>
  )
}

/** Category and post count of a `blog_posts` section, for the homepage section list. */
export function BlogPostsSummary({ config }: { config: Partial<BlogPostsConfig> }) {
  useT() // re-render in place when the language changes
  const targets = useLinkTargetsQuery()
  const byId = new Map((targets.data?.blog_categories ?? []).map((c) => [c.id, c.name]))
  return <>{blogPostsSummary(config, (id) => byId.get(id))}</>
}
