import { toast } from 'sonner'
import { translate } from '@/i18n/use-i18n'

export async function copyText(text: string, done?: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(done ?? translate('marketing.copy.link'))
  } catch {
    toast.error(translate('marketing.copy.failed'))
  }
}
