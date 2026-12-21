import { homeAt } from './housing'
import { claimingFactor, PENALTY_FREE_AGE, requiredDistributionShare, SURVIVOR_BENEFIT_AGE } from './retirementRules'
import { computeTax } from './tax'
import type { Account, AccountType, Balances, Person, PlanInputs, Projection, YearRow } from './types'

/** Savings are spent in this order, leaving tax-free growth for last. */
const WITHDRAWAL_ORDER: AccountType[] = ['cash', 'taxable', 'traditional', 'roth', 'hsa']
const isPretax = (a: Account) => a.type === 'traditional' || a.type === 'hsa'
export const birthYear = (p: Person) => Number(p.birthDate.slice(0, 4))
/** Differences below this are rounding, not missing money. */
const CENT = 0.01

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const byType = (accounts: Account[], amount: (a: Account, i: number) => number): Balances => {
  const totals: Balances = { cash: 0, taxable: 0, traditional: 0, roth: 0, hsa: 0 }
  accounts.forEach((a, i) => (totals[a.type] += amount(a, i)))
  return totals
}

/**
 * Projects a plan one year at a time until the last person's planning age.
 *
 * Within a year: money needed from savings is withdrawn at the start, what remains earns the
 * year's return, and contributions are added at the end. Pure: the plan is not changed.
 */
export function project(plan: PlanInputs): Projection {
  const accounts = plan.accounts.map((a) => ({ ...a }))
  const lastYear = Math.max(...plan.people.map((p) => birthYear(p) + p.planToAge))
  const rows: YearRow[] = []
  for (let year = plan.startYear; year <= lastYear; year++) rows.push(projectYear(plan, accounts, year))
  return {
    startYear: plan.startYear,
    inflation: plan.assumptions.inflation,
    rows,
    firstShortfallYear: rows.find((r) => r.shortfall > CENT)?.year ?? null,
  }
}

/** Projects one year and moves `accounts` to their end-of-year state. */
function projectYear(plan: PlanInputs, accounts: Account[], year: number): YearRow {
  const { assumptions } = plan
  const elapsed = year - plan.startYear
  const prices = (1 + assumptions.inflation) ** elapsed
  const age = (p: Person) => year - birthYear(p)
  const isAlive = (p: Person) => age(p) <= p.planToAge
  const isWorking = (p: Person) => isAlive(p) && age(p) < p.retirementAge

  const living = plan.people.filter(isAlive)
  // Partners file jointly through the year of a death, which is the last year both count as living.
  const status = living.length > 1 ? 'joint' : 'single'
  const retired = !living.some(isWorking)

  // A partner's accounts pass to the survivor.
  for (const a of accounts) if (!living.some((p) => p.id === a.ownerId)) a.ownerId = living[0]!.id
  const owner = (a: Account) => living.find((p) => p.id === a.ownerId)!

  const wages = living.map((p) => (isWorking(p) ? p.salary * (1 + assumptions.salaryGrowth) ** elapsed : 0))
  const socialSecurity = sum(living.map((p) => benefit(p, plan.people, year))) * prices
  const items = (kind: 'income' | 'expense') =>
    sum(
      plan.items
        .filter((i) => i.kind === kind && year >= i.startYear && year <= i.endYear)
        .map((i) => i.amount * (i.growsWithInflation ? prices : 1)),
    )
  const otherIncome = items('income')
  const otherExpenses = items('expense')
  const survivorShare = living.length < plan.people.length ? plan.survivorSpending : 1
  const spending = (retired ? plan.spendingRetired : plan.spendingNow) * survivorShare * prices

  const home = homeAt(plan.housing, elapsed, assumptions)
  const health =
    sum(living.map((p) => (age(p) >= 65 ? p.healthMedicare : isWorking(p) ? p.healthWorking : p.healthBeforeMedicare))) *
    (1 + assumptions.healthInflation) ** elapsed

  const contributions = accounts.map((a) => (isWorking(owner(a)) ? a.contribution * prices : 0))
  const matches = accounts.map((a) => (a.type === 'traditional' && isWorking(owner(a)) ? a.employerMatch * prices : 0))
  const contributed = sum(contributions)

  const start = accounts.map((a) => a.balance)
  const required = accounts.map((a, i) =>
    a.type === 'traditional' ? start[i]! * requiredDistributionShare(birthYear(owner(a)), age(owner(a))) : 0,
  )
  const drawOrder = WITHDRAWAL_ORDER.flatMap((type) =>
    accounts
      .map((account, i) => ({ account, i }))
      .filter(({ account }) => account.type === type)
      // Between two partners' accounts, use the one without an early-withdrawal penalty first.
      .sort((x, y) => penalised(x.account) - penalised(y.account))
      .map(({ i }) => i),
  )
  function penalised(a: Account) {
    return a.type === 'traditional' && age(owner(a)) < PENALTY_FREE_AGE ? 1 : 0
  }

  /** The year's money if `extra` is withdrawn on top of required distributions. */
  const settle = (extra: number) => {
    const withdrawn = [...required]
    let left = extra
    for (const i of drawOrder) {
      const take = Math.min(left, start[i]! - withdrawn[i]!)
      withdrawn[i]! += take
      left -= take
    }
    let gains = 0
    let interest = 0
    let early = 0
    accounts.forEach((a, i) => {
      if (a.type === 'taxable' && a.balance > 0) {
        gains += withdrawn[i]! * Math.max(0, 1 - a.costBasis / a.balance)
        gains += (a.balance - withdrawn[i]!) * assumptions.dividendYield
      }
      if (a.type === 'cash') interest += (a.balance - withdrawn[i]!) * assumptions.cashReturn
      if (penalised(a)) early += withdrawn[i]!
    })
    const taxes = computeTax({
      year,
      inflation: assumptions.inflation,
      status,
      peopleOver65: living.filter((p) => age(p) >= 65).length,
      wages,
      pretaxContributions: sum(accounts.map((a, i) => (isPretax(a) ? contributions[i]! : 0))),
      traditionalWithdrawals: byType(accounts, (_, i) => withdrawn[i]!).traditional,
      earlyWithdrawals: early,
      otherIncome: otherIncome + interest,
      socialSecurity,
      investmentIncome: gains,
      stateTaxRate: assumptions.stateTaxRate,
    })
    const cashLeft =
      sum(wages) + socialSecurity + otherIncome + sum(withdrawn) -
      spending - home.cost - health - otherExpenses - contributed - taxes.total
    return { withdrawn, taxes, cashLeft }
  }

  // Withdrawals can add tax, which needs further withdrawals. Each extra dollar withdrawn always
  // leaves some cash after tax, so halving the range finds the amount that just covers the year.
  const available = Math.max(0, sum(start) - sum(required))
  let result = settle(0)
  if (result.cashLeft < 0) {
    result = settle(available)
    if (result.cashLeft > 0) {
      let low = 0
      let high = available
      for (let i = 0; i < 60 && high - low > CENT / 1000; i++) {
        const middle = (low + high) / 2
        if (settle(middle).cashLeft < 0) low = middle
        else high = middle
      }
      result = settle(high)
    }
  }
  const { withdrawn, taxes, cashLeft } = result
  const leftover = Math.max(0, cashLeft)
  // Required distributions that are not needed are always reinvested.
  const leftoverSaved = assumptions.saveLeftover ? leftover : Math.min(leftover, sum(required))

  const marketReturn = retired ? assumptions.returnAfterRetirement : assumptions.returnBeforeRetirement
  const returns = accounts.map((a) => (a.type === 'cash' ? assumptions.cashReturn : marketReturn))
  const invested = accounts.map((_, i) => start[i]! - withdrawn[i]!)
  accounts.forEach((a, i) => {
    if (a.type === 'taxable' && a.balance > 0) {
      a.costBasis = a.costBasis * (invested[i]! / a.balance) + invested[i]! * assumptions.dividendYield + contributions[i]!
    } else if (a.type === 'taxable') {
      a.costBasis = contributions[i]!
    }
    a.balance = invested[i]! * (1 + returns[i]!) + contributions[i]! + matches[i]!
  })
  if (leftoverSaved > 0) {
    let target = accounts.find((a) => a.type === 'taxable')
    if (!target) {
      target = {
        id: 'leftover', name: 'Reinvested savings', type: 'taxable', ownerId: living[0]!.id,
        balance: 0, costBasis: 0, contribution: 0, employerMatch: 0,
      }
      accounts.push(target)
    }
    target.balance += leftoverSaved
    target.costBasis += leftoverSaved
  }

  return {
    year,
    ages: plan.people.map((p) => (isAlive(p) ? age(p) : null)),
    retired,
    wages: sum(wages),
    socialSecurity,
    otherIncome,
    spending,
    housing: home.cost,
    health,
    otherExpenses,
    taxes,
    contributions: contributed,
    employerMatch: sum(matches),
    requiredDistribution: sum(required),
    withdrawals: byType(accounts, (_, i) => withdrawn[i] ?? 0),
    leftoverSaved,
    leftoverSpent: leftover - leftoverSaved,
    growth: sum(invested.map((amount, i) => amount * returns[i]!)),
    shortfall: Math.max(0, -cashLeft),
    startBalance: sum(start),
    endBalances: byType(accounts, (a) => a.balance),
    endBalance: sum(accounts.map((a) => a.balance)),
    homeEquity: home.equity,
  }
}

/** A living person's yearly benefit in start-year dollars: their own, or a late partner's if larger. */
function benefit(person: Person, people: Person[], year: number): number {
  const age = year - birthYear(person)
  const own = age >= person.socialSecurityClaimAge ? yearlyBenefit(person, person.socialSecurityClaimAge) : 0
  if (age < SURVIVOR_BENEFIT_AGE) return own
  const inherited = people
    .filter((p) => p !== person && year - birthYear(p) > p.planToAge)
    // Someone who died before claiming leaves their full benefit.
    .map((p) => (p.planToAge >= p.socialSecurityClaimAge ? yearlyBenefit(p, p.socialSecurityClaimAge) : p.socialSecurityMonthly * 12))
  return Math.max(own, ...inherited)
}

const yearlyBenefit = (p: Person, claimAge: number) => p.socialSecurityMonthly * 12 * claimingFactor(birthYear(p), claimAge)

/** Converts a year's flows to start-year dollars. */
export const flowInTodaysDollars = (p: Projection, row: YearRow, amount: number) =>
  amount / (1 + p.inflation) ** (row.year - p.startYear)

/** Converts an end-of-year balance to start-year dollars. */
export const balanceInTodaysDollars = (p: Projection, row: YearRow, amount: number) =>
  amount / (1 + p.inflation) ** (row.year - p.startYear + 1)
