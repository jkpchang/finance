import { BENEFIT_BEND_POINTS, PAYROLL } from './taxYear2027'

/** Age at which the estimate assumes a career began. */
const CAREER_START = 22

/**
 * A rough monthly benefit at full retirement age, for someone without their statement to hand.
 * Assumes today's salary, in today's dollars, for a whole career from age 22; the real formula
 * averages the best 35 years on record.
 */
export function estimateSocialSecurity(salary: number, retirementAge: number): number {
  const years = Math.max(0, Math.min(35, retirementAge - CAREER_START))
  // Ten years of work are needed to qualify.
  if (years < 10) return 0
  const monthly = (Math.min(salary, PAYROLL.wageBase) / 12) * (years / 35)
  const [first, second] = BENEFIT_BEND_POINTS
  return (
    0.9 * Math.min(monthly, first) +
    0.32 * Math.max(0, Math.min(monthly, second) - first) +
    0.15 * Math.max(0, monthly - second)
  )
}
