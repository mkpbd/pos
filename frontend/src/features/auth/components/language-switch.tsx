import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { setAdminLocale } from '@/i18n/runtime'
import { useI18n } from '@/i18n/use-i18n'
import { LOCALES, type Locale } from '@/lib/i18n/locales'

const SHORT: Record<Locale, string> = { en: 'EN', bn: 'বাংলা' }

/**
 * BN1: EN / বাংলা before sign-in. The choice is remembered on this device and sent as X-Locale,
 * so the sign-in and password pages answer in it; after sign-in the user's own language applies.
 */
export function LanguageSwitch() {
  const { t, locale } = useI18n()

  const choose = (next: Locale) => {
    if (next !== locale) void setAdminLocale(next).catch(() => toast.error(t('shell.language.loadFailed')))
  }

  return (
    <div role="group" aria-label={t('shell.language.switchLabel')} className="flex items-center">
      {LOCALES.map((option) => (
        <Button
          key={option}
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={option === locale}
          aria-label={t(`shell.language.${option}`)}
          className={option === locale ? 'font-bold underline underline-offset-4' : 'opacity-80'}
          onClick={() => choose(option)}
        >
          {SHORT[option]}
        </Button>
      ))}
    </div>
  )
}
