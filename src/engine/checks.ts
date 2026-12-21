import { CONTRIBUTION_LIMITS as LIMITS } from './taxYear2027'
import { birthYear } from './project'
import { monthsToPayOff } from './housing'
import type { PlanInputs } from './types'

const dollars = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

/** Things in the inputs that look wrong or that the projection cannot model well. */
export function checkPlan(plan: PlanInputs): string[] {
  const warnings: string[] = []
  for (const person of plan.people) {
    const age = plan.startYear - birthYear(person)
    if (age >= person.retirementAge) continue
    const owned = plan.accounts.filter((a) => a.ownerId === person.id)
    const total = (kinds: string[]) => owned.filter((a) => kinds.includes(a.type)).reduce((s, a) => s + a.contribution, 0)
    const retirement = total(['traditional', 'roth'])
    const catchUp = age >= 60 && age <= 63 ? LIMITS.workplaceCatchUp60to63 : age >= 50 ? LIMITS.workplaceCatchUp50 : 0
    const limit = LIMITS.workplacePlan + catchUp + LIMITS.ira + (age >= 50 ? LIMITS.iraCatchUp50 : 0)
    if (retirement > limit) {
      warnings.push(
        `${person.name} pays ${dollars(retirement)} a year into retirement accounts. The 2027 limit for a workplace plan plus an IRA at age ${age} is ${dollars(limit)}.`,
      )
    }
    if (retirement + total(['cash', 'taxable', 'hsa']) > person.salary) {
      warnings.push(`${person.name}'s contributions are larger than their salary, so the plan draws on savings to fund them.`)
    }
  }
  const { housing } = plan
  if (housing.kind === 'own' && housing.loanBalance > 0 && monthsToPayOff(housing) === null) {
    warnings.push('The mortgage payment does not cover the interest, so the loan never gets paid off.')
  }
  return warnings
}
