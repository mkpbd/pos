import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

/** U7: one of each thing the styles change, made of the admin's own components. A picture: nothing in it can be used. */
export function StylesSample({ className }: { className?: string }) {
  const t = useT()
  return (
    <section aria-label={t('appDesigns.styles.sample')} className={cn('flex min-w-0 flex-col gap-4', className)}>
      <div inert className="flex min-w-0 flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{t('appDesigns.styles.sample')}</CardTitle>
            <CardDescription>{t('appDesigns.styles.sampleText')} <span className="font-medium text-primary">{t('appDesigns.styles.sampleLink')}</span></CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="styles-sample-name">{t('appDesigns.styles.sampleField')}</Label>
              <Input id="styles-sample-name" readOnly value={t('appDesigns.styles.sampleValue')} />
              <Input aria-label={t('appDesigns.styles.sampleField')} readOnly placeholder={t('appDesigns.styles.samplePlaceholder')} />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Label className="flex items-center gap-2 font-normal"><Checkbox checked /> {t('appDesigns.styles.sampleCheck')}</Label>
              <Switch checked aria-label={t('appDesigns.styles.sampleCheck')} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button">{t('appDesigns.styles.sampleMain')}</Button>
              <Button type="button" variant="outline">{t('appDesigns.styles.sampleOther')}</Button>
              <Button type="button" variant="destructive">{t('appDesigns.styles.sampleDelete')}</Button>
            </div>
          </CardContent>
        </Card>
        <Card className="py-0">
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('appDesigns.styles.sampleColumn')}</TableHead>
                  <TableHead>{t('appDesigns.styles.sampleStatus')}</TableHead>
                  <TableHead className="text-right">{t('appDesigns.styles.sampleStock')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(['success', 'warning', 'destructive', 'soft'] as const).map((variant, row) => (
                  <TableRow key={variant}>
                    <TableCell className="font-medium">{t('appDesigns.styles.sampleRow', { number: String(row + 1) })}</TableCell>
                    <TableCell><Badge variant={variant}>{t(`appDesigns.styles.sampleBadge.${variant}`)}</Badge></TableCell>
                    <TableCell className="text-right tabular-nums">{(4 - row) * 12}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
