import { project } from './project'
import type { PlanInputs } from './types'

/** The most that can be spent per retired year, in today's dollars, without running short. Null if even zero fails. */
export function sustainableSpending(plan: PlanInputs): number | null {
  const lasts = (spendingRetired: number) => project({ ...plan, spendingRetired }).firstShortfallYear === null
  if (!lasts(0)) return null
  let low = 0
  let high = 50_000
  while (lasts(high)) {
    low = high
    high *= 2
    if (high > 1e9) return low
  }
  while (high - low > 50) {
    const middle = (low + high) / 2
    if (lasts(middle)) low = middle
    else high = middle
  }
  return Math.floor(low / 100) * 100
}
