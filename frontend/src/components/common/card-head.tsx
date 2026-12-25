import type { ComponentProps } from 'react'
import { CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PageItem } from './page-part'

/** U5: the heading of a card and the text below it, as items of the part (`heading`, `intro`): a page design can give them other words or leave them out. */
export function CardHead({ title, description = '', ...props }: Omit<ComponentProps<'div'>, 'title' | 'children'> & { title: string; description?: string }) {
  return (
    <CardHeader {...props}>
      <PageItem id="heading">{(words) => <CardTitle>{words(title)}</CardTitle>}</PageItem>
      <PageItem id="intro">{(words) => words(description) && <CardDescription>{words(description)}</CardDescription>}</PageItem>
    </CardHeader>
  )
}
