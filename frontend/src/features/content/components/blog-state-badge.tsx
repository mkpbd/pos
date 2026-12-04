import { Badge } from '@/components/ui/badge'
import type { BlogPostState } from '@/features/content/api'
import { BLOG_STATE_LABELS } from '@/features/content/blog'
import { useT } from '@/i18n/use-i18n'

const VARIANTS: Record<BlogPostState, 'success' | 'info' | 'soft'> = { published: 'success', scheduled: 'info', draft: 'soft' }

export function BlogStateBadge({ state }: { state: BlogPostState }) {
  const t = useT()
  return <Badge variant={VARIANTS[state]}>{t(BLOG_STATE_LABELS[state])}</Badge>
}
