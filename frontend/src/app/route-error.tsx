import { isRouteErrorResponse, Link, useRouteError } from 'react-router'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/use-i18n'

export function RouteError() {
  const error = useRouteError()
  const notFound = isRouteErrorResponse(error) && error.status === 404
  const t = useT()

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="font-heading text-2xl font-semibold">{notFound ? t('shell.error.notFound.title') : t('shell.error.crash.title')}</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        {notFound ? t('shell.error.notFound.text') : t('shell.error.crash.text')}
      </p>
      <Button asChild>
        <Link to="/">{t('shell.error.backToStart')}</Link>
      </Button>
    </div>
  )
}

export function NotFoundPage() {
  const t = useT()
  return (
    <div className="flex flex-col items-center gap-4 py-16 text-center">
      <h1 className="font-heading text-2xl font-semibold">{t('shell.error.notFound.title')}</h1>
      <p className="text-sm text-muted-foreground">{t('shell.error.notFound.text')}</p>
      <Button asChild variant="outline">
        <Link to="/">{t('shell.error.backToStart')}</Link>
      </Button>
    </div>
  )
}
