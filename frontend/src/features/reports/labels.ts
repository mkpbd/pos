import type { ReportColumn, ReportDefinition } from '@/features/reports/api'
import { en } from '@/i18n/en'
import type { AdminMessageKey } from '@/i18n/types'
import type { I18n } from '@/i18n/use-i18n'

/**
 * BN3a: the report registry comes from the server in English. In Bangla its texts are looked up
 * by key — report key, param key, option value, column key — in the `reports` namespace, a
 * report's own key first (`reports.report.<report>.col.<column>`), then the shared one
 * (`reports.col.<column>`); unknown keys keep the server's English. English shows the server's
 * texts exactly as sent.
 */

type Lang = Pick<I18n, 't' | 'locale'>

function pick({ t }: Lang, keys: string[], fallback: string): string {
  const key = keys.find((k) => Object.hasOwn(en, k))
  return key === undefined ? fallback : t(key as AdminMessageKey)
}

/** Column labels in the current language; the `group` column is named after the chosen `group_by`. */
export function localizeColumns(lang: Lang, reportKey: string, columns: ReportColumn[], groupBy?: string): ReportColumn[] {
  if (lang.locale === 'en') return columns
  const r = `reports.report.${reportKey}`
  return columns.map((c) => {
    const grouped = c.key === 'group' && groupBy ? [`${r}.option.group_by.${groupBy}`, `reports.option.group_by.${groupBy}`] : []
    return { ...c, label: pick(lang, [...grouped, `${r}.col.${c.key}`, `reports.col.${c.key}`], c.label) }
  })
}

/** A registry definition with its title, description, params, options and columns in the current language. */
export function localizeDefinition(lang: Lang, def: ReportDefinition): ReportDefinition {
  if (lang.locale === 'en') return def
  const r = `reports.report.${def.key}`
  return {
    ...def,
    title: pick(lang, [`${r}.title`], def.title),
    description: def.description === null ? null : pick(lang, [`${r}.description`], def.description),
    params: def.params.map((p) => ({
      ...p,
      label: pick(lang, [`${r}.param.${p.key}`, `reports.param.${p.key}`], p.label),
      options: p.options.map((o) => ({ ...o, label: pick(lang, [`${r}.option.${p.key}.${o.value}`, `reports.option.${p.key}.${o.value}`], o.label) })),
    })),
    columns: localizeColumns(lang, def.key, def.columns),
  }
}

/** A statement line (P&L, balance sheet, ledger P&L) by its server key: `reports.line.<key>`; other lines (accounts, categories) as sent. */
export function statementLineLabel(lang: Lang, key: string, label: string): string {
  if (lang.locale === 'en') return label
  return pick(lang, [`reports.line.${key}`], label)
}
