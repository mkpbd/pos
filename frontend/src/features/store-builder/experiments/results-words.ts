import { translate } from '@/i18n/use-i18n'
import { formatCount, formatPercent } from '../insights/insights-model'
import { ENOUGH_GOALS, ENOUGH_VISITORS, type Confidence, type ExperimentResults } from './experiments-api'
import { goalWords, type ExperimentGoal } from './experiments-model'

/*
 * B13: A/B test results in plain words for a shop owner — and honest: no "sure" sentence without
 * enough data, never "100 % sure", and a close race is called a close race.
 */

/** "12 orders" / "1 order" (the goal's words). */
const goalCount = (n: number, one: string, many: string) => translate('builderPanels.ab.goalCount', { count: formatCount(n), noun: n === 1 ? one : many })

/** "96 %", "more than 99 %", "less than 1 %". */
export function sureText(percent: number): string {
  if (percent > 99) return translate('builderPanels.ab.sure.high')
  if (percent < 1) return translate('builderPanels.ab.sure.low')
  return translate('builderPanels.ab.sure.value', { percent: String(Math.round(percent)) })
}

export function liftText(lift: number): string {
  return formatPercent(Math.abs(lift))
}

/** The one-sentence answer at the top of a test's results. */
export function resultHeadline(results: ExperimentResults, goal: ExperimentGoal): string {
  const words = goalWords(goal)
  const { A, B } = results.arms
  if (A.visitors === 0 && B.visitors === 0) return translate('builderPanels.ab.result.noVisitors')
  const p = results.probability_b_beats_a
  const lift = results.lift
  const noun = words.noun
  if (!results.enough_data) {
    if (A.goal_count === 0 && B.goal_count === 0) return translate('builderPanels.ab.result.earlyNone', { noun })
    if (lift === null) return translate('builderPanels.ab.result.earlyOnly', { arm: A.goal_count > 0 ? 'A' : 'B', noun })
    if (Math.abs(lift) < 0.05) return translate('builderPanels.ab.result.earlySame', { noun })
    return translate(lift > 0 ? 'builderPanels.ab.result.earlyMore' : 'builderPanels.ab.result.earlyFewer', { lift: liftText(lift), noun })
  }
  if (lift === null || p === null || Math.abs(lift) < 0.05) return translate('builderPanels.ab.result.same', { noun })
  const better = lift > 0
  const sure = better ? p : 100 - p
  const vars = { lift: liftText(lift), noun, sure: sureText(sure), arm: better ? 'B' : 'A' }
  if (results.confidence === 'low' || sure < 75) return translate(better ? 'builderPanels.ab.result.closeMore' : 'builderPanels.ab.result.closeFewer', vars)
  return translate(better ? 'builderPanels.ab.result.sureMore' : 'builderPanels.ab.result.sureFewer', vars)
}

export const CONFIDENCE_WORDS: Record<Confidence, string> = {
  get low() {
    return translate('builderPanels.ab.confidence.low')
  },
  get medium() {
    return translate('builderPanels.ab.confidence.medium')
  },
  get high() {
    return translate('builderPanels.ab.confidence.high')
  },
}

export function recommendationText(results: ExperimentResults): string {
  if (!results.enough_data) return translate('builderPanels.ab.advice.wait')
  switch (results.recommendation) {
    case 'keep_b':
      return translate('builderPanels.ab.advice.keepB')
    case 'keep_a':
      return translate('builderPanels.ab.advice.keepA')
    default:
      return translate('builderPanels.ab.advice.close')
  }
}

/** 0–1: how far the test is towards enough data (the version furthest behind counts). */
export function dataProgress(results: ExperimentResults): number {
  const of = (arm: { visitors: number; goal_count: number }) => Math.min(1, arm.visitors / ENOUGH_VISITORS, arm.goal_count / ENOUGH_GOALS)
  return results.enough_data ? 1 : Math.max(0, Math.min(of(results.arms.A), of(results.arms.B), 0.99))
}

export function progressText(results: ExperimentResults, goal: ExperimentGoal): string {
  const words = goalWords(goal)
  if (results.enough_data) return translate('builderPanels.ab.progress.enough')
  const arm = (key: 'A' | 'B') =>
    translate('builderPanels.ab.progress.arm', {
      arm: key,
      visitors: translate('builderPanels.ab.visitors', { count: results.arms[key].visitors }),
      goals: goalCount(results.arms[key].goal_count, words.one, words.noun),
    })
  return translate('builderPanels.ab.progress.needs', { visitors: String(ENOUGH_VISITORS), goals: String(ENOUGH_GOALS), noun: words.noun, a: arm('A'), b: arm('B') })
}

/** The rate a version reached ("3.1 % of visitors ordered"). */
export function rateText(rate: number | null, goal: ExperimentGoal): string {
  return rate === null ? translate('builderPanels.ab.noVisitorsYet') : translate('builderPanels.ab.rate', { percent: formatPercent(rate), words: goalWords(goal).rateWords })
}

/** Each day: the share of the version's visitors so far who reached the goal (running totals; 0–100). */
export function cumulativeRates(daily: ExperimentResults['daily']): { day: string; A: number | null; B: number | null }[] {
  const sum = { A: { v: 0, g: 0 }, B: { v: 0, g: 0 } }
  return daily.map((d) => {
    for (const key of ['A', 'B'] as const) {
      sum[key].v += d[key].visitors
      sum[key].g += d[key].goal_count
    }
    return { day: d.day, A: sum.A.v > 0 ? (sum.A.g / sum.A.v) * 100 : null, B: sum.B.v > 0 ? (sum.B.g / sum.B.v) * 100 : null }
  })
}
