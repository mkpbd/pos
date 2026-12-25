import { useLocale } from '../../i18n/locale-context'
import { usePage } from '../render-context'
import { useStorePage } from '../templates/runtime'
import type { SampleNames } from '../templates/sample'

/** The editor canvas draws the document under the key `canvas` (it fetches nothing). */
export function useIsCanvas(): boolean {
  const { page } = usePage()
  const runtime = useStorePage()
  return page.document?.key === 'canvas' || runtime?.canvas === true
}

/** The words of the canvas's made-up cart and checkout. */
export function useSampleNames(): SampleNames {
  const { t } = useLocale()
  return {
    items: [t('content.builder.template.sampleItem1'), t('content.builder.template.sampleItem2'), t('content.builder.template.sampleItem3')],
    insideDhaka: t('content.builder.template.sampleInsideDhaka'),
    outsideDhaka: t('content.builder.template.sampleOutsideDhaka'),
    cod: t('content.builder.template.sampleCod'),
    bankTransfer: t('content.builder.template.sampleBank'),
  }
}
