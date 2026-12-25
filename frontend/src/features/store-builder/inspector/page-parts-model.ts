/*
 * PP1 editor model (pure): friendly messages for the problems of the blog post page's and the
 * "page not found" page's own parts. The prop rules are the storefront's (`pagePartPropProblems`
 * in prop-problems.ts).
 */

import { translate } from '@/i18n/use-i18n'
import { pagePartPropProblems, type PropProblem } from '@/storefront/builder/prop-problems'
import { PAGE_PART_TEXT_LIMITS, PAGE_PART_TYPES, type PagePartType } from '@/storefront/builder/templates/page-parts'

export const PAGE_PART_TYPE_SET: ReadonlySet<string> = new Set(PAGE_PART_TYPES)

function pagePartMessage(type: string, problem: PropProblem): string {
  const max = PAGE_PART_TEXT_LIMITS[type as PagePartType]?.[problem.path]
  if (problem.code === 'too_long') return max ? translate('builderInspector.v.atMost', { max: String(max) }) : translate('builderInspector.v.tooLong')
  return translate('builderInspector.v.chooseOption')
}

/** Every problem of such a part: `{path: 'props.<field>', message}`. */
export const pagePartProblems = (type: string, props: unknown): { path: string; message: string }[] =>
  pagePartPropProblems(type, props).map((problem) => ({ path: `props.${problem.path}`, message: pagePartMessage(type, problem) }))
