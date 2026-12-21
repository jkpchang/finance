import type { Account, Person, PlanInputs } from '../src/engine'

export const person = (changes: Partial<Person> = {}): Person => ({
  id: 'p1', name: 'Test', birthDate: '1967-06-15', retirementAge: 60, planToAge: 90, salary: 0,
  socialSecurityMonthly: 0, socialSecurityClaimAge: 67, healthWorking: 0, healthBeforeMedicare: 0, healthMedicare: 0,
  ...changes,
})

export const account = (changes: Partial<Account> = {}): Account => ({
  id: 'a1', name: 'Test account', type: 'roth', ownerId: 'p1', balance: 0, costBasis: 0, contribution: 0, employerMatch: 0,
  ...changes,
})

/** A plan where nothing grows, nothing is taxed and nothing costs anything, to change one thing at a time. */
export const plan = (
  { assumptions, ...changes }: Partial<Omit<PlanInputs, 'assumptions'>> & { assumptions?: Partial<PlanInputs['assumptions']> } = {},
): PlanInputs => ({
  startYear: 2027, people: [person()], accounts: [], housing: { kind: 'rent', rent: 0 },
  spendingNow: 0, spendingRetired: 0, survivorSpending: 1, items: [],
  ...changes,
  assumptions: {
    inflation: 0, healthInflation: 0, salaryGrowth: 0, homeGrowth: 0, returnBeforeRetirement: 0, returnAfterRetirement: 0,
    cashReturn: 0, dividendYield: 0, stateTaxRate: 0, saveLeftover: false,
    ...assumptions,
  },
})
