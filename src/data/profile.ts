import { birthYear, type Account, type AccountType, type Person, type PlanInputs } from '../engine'

/**
 * What a household has told us. `answers` records how each input was filled in, so the app can
 * tell "I don't have any" from "not answered yet", and mark its own assumptions.
 */
export type Answer = 'given' | 'none' | 'assumed'

export interface Profile {
  schemaVersion: 1
  /** Every stored record belongs to one household. */
  householdId: string
  /** Index of the setup step to show next, or null once setup is finished. */
  setupStep: number | null
  /** Two-letter US state, or '' if not answered. */
  state: string
  plan: PlanInputs
  answers: Record<string, Answer>
}

export const ACCOUNT_TYPES: { type: AccountType; label: string; hint: string }[] = [
  { type: 'cash', label: 'Cash', hint: 'Checking, savings, CDs' },
  { type: 'taxable', label: 'Taxable investments', hint: 'Brokerage accounts' },
  { type: 'traditional', label: 'Pre-tax retirement', hint: 'Traditional 401(k), 403(b), IRA' },
  { type: 'roth', label: 'Roth', hint: 'Roth IRA, Roth 401(k)' },
  { type: 'hsa', label: 'Health savings (HSA)', hint: 'Not a flexible spending account' },
]

const NO_INCOME_TAX = ['AK', 'FL', 'NV', 'NH', 'SD', 'TN', 'TX', 'WA', 'WY']
/** A rough effective rate for states that do tax income, until the person enters their own. */
const TYPICAL_STATE_RATE = 0.04
export const assumedStateRate = (state: string) => (NO_INCOME_TAX.includes(state) ? 0 : TYPICAL_STATE_RATE)

export const accountId = (personId: string, type: AccountType) => `${personId}-${type}`

export function newPerson(id: string, name: string): { person: Person; accounts: Account[]; answers: Record<string, Answer> } {
  return {
    person: {
      id, name, birthDate: '', retirementAge: 67, planToAge: 95, salary: 0,
      socialSecurityMonthly: 0, socialSecurityClaimAge: 67,
      healthWorking: 300 * 12, healthBeforeMedicare: 1_100 * 12, healthMedicare: 450 * 12,
    },
    accounts: ACCOUNT_TYPES.map(({ type, label }) => ({
      id: accountId(id, type), name: label, type, ownerId: id, balance: 0, costBasis: 0, contribution: 0, employerMatch: 0,
    })),
    answers: Object.fromEntries(
      ['retirementAge', 'planToAge', 'socialSecurityClaimAge', 'healthWorking', 'healthBeforeMedicare', 'healthMedicare'].map(
        (field) => [`${id}.${field}`, 'assumed' as const],
      ),
    ),
  }
}

const ASSUMED = [
  'survivorSpending', 'inflation', 'healthInflation', 'salaryGrowth', 'homeGrowth', 'returnBeforeRetirement',
  'returnAfterRetirement', 'cashReturn', 'dividendYield', 'stateTaxRate',
]

export function newProfile(householdId: string, today = new Date()): Profile {
  const first = newPerson('p1', 'You')
  return {
    schemaVersion: 1,
    householdId,
    setupStep: 0,
    state: '',
    plan: {
      // Balances are read as of the start of this year; tax figures begin in 2027.
      startYear: Math.max(2027, today.getFullYear()),
      people: [first.person],
      accounts: first.accounts,
      housing: { kind: 'rent', rent: 0 },
      spendingNow: 0,
      spendingRetired: 0,
      survivorSpending: 0.75,
      items: [],
      assumptions: {
        inflation: 0.025, healthInflation: 0.034, salaryGrowth: 0.025, homeGrowth: 0.03,
        returnBeforeRetirement: 0.06, returnAfterRetirement: 0.05, cashReturn: 0.03, dividendYield: 0.015,
        stateTaxRate: TYPICAL_STATE_RATE, saveLeftover: false,
      },
    },
    answers: { ...first.answers, ...Object.fromEntries(ASSUMED.map((key) => [key, 'assumed' as const])) },
  }
}

/** The age a person reaches in the plan's first year. */
export const startAge = (plan: PlanInputs, person: Person) => plan.startYear - birthYear(person)
export const isRetired = (plan: PlanInputs, person: Person) =>
  person.birthDate !== '' && person.retirementAge <= startAge(plan, person)

/** An invented household, to look around the app with. */
export function sampleProfile(): Profile {
  const profile = newProfile('sample', new Date(2027, 0, 1))
  const { plan, answers } = profile
  const [person] = plan.people as [Person]
  Object.assign(person, {
    name: 'Sam', birthDate: '1979-05-14', retirementAge: 64, planToAge: 95, salary: 118_000, socialSecurityMonthly: 3_100,
  })
  const set = (type: AccountType, changes: Partial<Account>) =>
    Object.assign(plan.accounts.find((a) => a.type === type)!, changes)
  set('cash', { balance: 25_000 })
  set('taxable', { balance: 110_000, costBasis: 80_000, contribution: 6_000 })
  set('traditional', { balance: 430_000, contribution: 16_000, employerMatch: 5_500 })
  set('roth', { balance: 65_000, contribution: 4_000 })
  plan.housing = { kind: 'own', homeValue: 420_000, loanBalance: 190_000, loanRate: 0.045, loanPayment: 1_450 * 12, upkeep: 650 * 12 }
  plan.spendingNow = 3_000 * 12
  plan.spendingRetired = 3_600 * 12
  profile.state = 'OH'
  profile.setupStep = null
  for (const key of ['name', 'birthDate', 'work', 'salary', 'socialSecurityMonthly']) answers[`p1.${key}`] = 'given'
  for (const a of plan.accounts) for (const key of ['balance', 'contribution']) answers[`${a.id}.${key}`] = a[key as 'balance'] ? 'given' : 'none'
  for (const key of ['p1-taxable.costBasis', 'p1-traditional.employerMatch', 'household', 'state', 'housing', 'spendingNow', 'spendingRetired', 'homeValue', 'loanBalance', 'loanRate', 'loanPayment', 'upkeep']) answers[key] = 'given'
  return profile
}

/** Checks that stored or pasted data has the shape this version expects. Throws if not. */
export function parseProfile(value: unknown): Profile {
  const template = sampleProfile()
  template.plan.items = [{ id: '', name: '', kind: 'income', amount: 0, startYear: 0, endYear: 0, growsWithInflation: true }]
  const { housing } = template.plan
  const { setupStep, answers, plan, ...rest } = template
  const { housing: _, ...planShape } = plan
  const profile = value as Profile
  assertShape({ ...rest, plan: planShape }, profile, 'plan file')
  const ownHousing = profile.plan.housing?.kind === 'own'
  assertShape(ownHousing ? housing : { kind: 'rent', rent: 0 }, profile.plan.housing, 'housing')
  const people = profile.plan.people
  if (profile.schemaVersion !== 1) throw new Error('This plan was made by a different version of the app.')
  if (people.length < 1 || people.length > 2) throw new Error('A plan needs one or two people.')
  if (profile.setupStep !== null && typeof profile.setupStep !== 'number') throw new Error('The setup step is missing.')
  if (people.some((p) => !/^(\d{4}-\d{2}-\d{2})?$/.test(p.birthDate))) throw new Error('A date of birth is not valid.')
  if (typeof profile.answers !== 'object' || profile.answers === null) throw new Error('The list of answers is missing.')
  return profile
}

function assertShape(template: unknown, value: unknown, path: string): void {
  const fail = () => {
    throw new Error(`The ${path} is missing or not valid.`)
  }
  if (Array.isArray(template)) {
    if (!Array.isArray(value)) return fail()
    value.forEach((entry) => assertShape(template[0], entry, path))
  } else if (typeof template === 'object' && template !== null) {
    if (typeof value !== 'object' || value === null) return fail()
    for (const [key, entry] of Object.entries(template)) assertShape(entry, (value as Record<string, unknown>)[key], key)
  } else if (typeof value !== typeof template || (typeof value === 'number' && !Number.isFinite(value))) {
    fail()
  }
}
