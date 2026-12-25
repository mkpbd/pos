/*
 * LP1 editor model (pure): friendly messages for the problems of a listing page's own parts. The
 * prop rules are the storefront's (`listingPartPropProblems` in prop-problems.ts).
 */

import { translate } from '@/i18n/use-i18n'
import { listingPartPropProblems } from '@/storefront/builder/prop-problems'
import { LISTING_PART_TYPES } from '@/storefront/builder/templates/listing-parts'

export const LISTING_TYPES: ReadonlySet<string> = new Set(LISTING_PART_TYPES)

/** Every problem of a listing part: `{path: 'props.<field>', message}`. */
export const listingPartProblems = (type: string, props: unknown): { path: string; message: string }[] =>
  listingPartPropProblems(type, props).map((problem) => ({ path: `props.${problem.path}`, message: translate('builderInspector.v.chooseOption') }))
