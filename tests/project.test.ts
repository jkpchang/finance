import { describe, expect, it } from 'vitest'
import { checkPlan, monthsToPayOff, project, sustainableSpending, type PlanInputs } from '../src/engine'
import { account, person, plan } from './fixtures'

// `person()` turns 60 and is retired in 2027, the first year.
describe('spending down savings', () => {
  it('runs out in the right year, with the right shortfall', () => {
    const result = project(plan({ spendingRetired: 30_000, accounts: [account({ balance: 100_000 })] }))
    expect(result.rows.slice(0, 5).map((r) => Math.round(r.endBalance * 100) / 100)).toEqual([70_000, 40_000, 10_000, 0, 0])
    expect(result.firstShortfallYear).toBe(2030)
    expect(result.rows[3]!.shortfall).toBeCloseTo(20_000, 2)
    expect(result.rows).toHaveLength(31)
    expect(result.rows.at(-1)!.ages).toEqual([90])
  })

  it('grows what is left after the year’s withdrawal', () => {
    const result = project(
      plan({ spendingRetired: 10_000, accounts: [account({ balance: 100_000 })], assumptions: { returnAfterRetirement: 0.05 } }),
    )
    // (100,000 - 10,000) x 1.05, then (94,500 - 10,000) x 1.05
    expect(result.rows[0]!.endBalance).toBeCloseTo(94_500, 2)
    expect(result.rows[1]!.endBalance).toBeCloseTo(88_725, 2)
  })

  it('withdraws enough from a traditional account to cover its own tax', () => {
    const people = [person({ birthDate: '1965-01-01' })]
    const [row] = project(plan({ people, spendingRetired: 40_000, accounts: [account({ type: 'traditional', balance: 500_000 })] })).rows
    // 42,900 - 16,600 = 26,300 taxable: 1,280 + 12% of 13,500 = 2,900. 42,900 - 2,900 = 40,000
    expect(row!.withdrawals.traditional).toBeCloseTo(42_900, 1)
    expect(row!.taxes.total).toBeCloseTo(2_900, 1)
  })

  it('adds the early-withdrawal penalty before 60', () => {
    const people = [person({ birthDate: '1972-01-01', retirementAge: 55 })]
    const [row] = project(plan({ people, spendingRetired: 40_000, accounts: [account({ type: 'traditional', balance: 500_000 })] })).rows
    // 48,400: income tax 1,280 + 12% of 19,000 = 3,560, penalty 4,840
    expect(row!.withdrawals.traditional).toBeCloseTo(48_400, 1)
    expect(row!.taxes.earlyWithdrawalPenalty).toBeCloseTo(4_840, 1)
  })

  it('uses cash, then taxable, then traditional, then Roth, then HSA', () => {
    const accounts = (['hsa', 'roth', 'traditional', 'taxable', 'cash'] as const).map((type) =>
      account({ id: type, type, balance: 10_000, costBasis: 10_000 }),
    )
    const rows = project(plan({ spendingRetired: 10_000, accounts })).rows
    const used = rows.slice(0, 5).map((r) => Object.entries(r.withdrawals).find(([, amount]) => amount > 1)![0])
    expect(used).toEqual(['cash', 'taxable', 'traditional', 'roth', 'hsa'])
  })
})

describe('required distributions', () => {
  it('forces them out, taxes them and reinvests what is not needed', () => {
    const people = [person({ birthDate: '1952-01-01', planToAge: 76 })]
    const [row] = project(plan({ people, accounts: [account({ type: 'traditional', balance: 1_000_000 })] })).rows
    // Age 75: 1,000,000 / 24.6 = 40,650.41. Deductions 16,600 + 2,100 + 6,000 = 24,700.
    // Taxable 15,950.41: 1,280 + 12% of 3,150.41 = 1,658.05
    expect(row!.requiredDistribution).toBeCloseTo(40_650.41, 2)
    expect(row!.taxes.total).toBeCloseTo(1_658.05, 2)
    expect(row!.endBalances.taxable).toBeCloseTo(38_992.36, 2)
    expect(row!.shortfall).toBe(0)
  })
})

describe('taxable accounts', () => {
  it('taxes only the gain, and tracks what was paid', () => {
    const accounts = [account({ type: 'taxable', balance: 400_000, costBasis: 100_000 })]
    const rows = project(plan({ spendingRetired: 40_000, accounts })).rows
    // 75% of 40,000 is gain, all within the 0% band.
    expect(rows[0]!.taxes.total).toBe(0)
    expect(rows[1]!.endBalance).toBeCloseTo(320_000, 2)
  })

  it('counts reinvested dividends as income once', () => {
    const accounts = [account({ type: 'taxable', balance: 100_000, costBasis: 100_000 })]
    const people = [person({ planToAge: 61 })]
    const assumptions = { returnAfterRetirement: 0.02, dividendYield: 0.02, stateTaxRate: 0.1 }
    const rows = project(plan({ people, accounts, assumptions })).rows
    // 10% state tax on about 2,000 of dividends; selling later shows no gain because basis rose too.
    expect(rows[0]!.taxes.state).toBeCloseTo(200, 0)
    expect(rows[1]!.taxes.state).toBeCloseTo(203.6, 0)
  })
})

describe('working years', () => {
  it('adds contributions and the match, and stops both at retirement', () => {
    const people = [person({ birthDate: '1969-01-01', salary: 100_000 })]
    const accounts = [account({ type: 'traditional', contribution: 10_000, employerMatch: 5_000 })]
    const rows = project(plan({ people, accounts })).rows
    expect(rows.slice(0, 4).map((r) => r.endBalance)).toEqual([15_000, 30_000, 30_000, 30_000])
    expect(rows.slice(0, 3).map((r) => r.wages)).toEqual([100_000, 100_000, 0])
  })

  it('saves leftover pay only when asked to', () => {
    const people = [person({ birthDate: '1969-01-01', salary: 100_000 })]
    const leftover = 100_000 - 12_889.5 - 7_650 - 50_000
    const spent = project(plan({ people, spendingNow: 50_000 })).rows[0]!
    expect(spent.leftoverSpent).toBeCloseTo(leftover, 2)
    expect(spent.endBalance).toBe(0)
    const saved = project(plan({ people, spendingNow: 50_000, assumptions: { saveLeftover: true } })).rows[0]!
    expect(saved.endBalances.taxable).toBeCloseTo(leftover, 2)
  })
})

describe('housing and health', () => {
  it('stops mortgage payments when the loan is paid off', () => {
    const housing = { kind: 'own' as const, homeValue: 300_000, loanBalance: 18_000, loanRate: 0, loanPayment: 12_000, upkeep: 1_000 }
    const rows = project(plan({ housing, accounts: [account({ balance: 50_000 })] })).rows
    expect(rows.slice(0, 3).map((r) => r.housing)).toEqual([13_000, 7_000, 1_000])
    expect(rows.slice(0, 2).map((r) => r.homeEquity)).toEqual([294_000, 300_000])
  })

  it('amortises interest', () => {
    // A 200,000 loan at 6% over 30 years has a payment of 1,199.10 a month.
    const home = { kind: 'own' as const, homeValue: 0, loanBalance: 200_000, loanRate: 0.06, loanPayment: 1_199.11 * 12, upkeep: 0 }
    expect(monthsToPayOff(home)).toBe(360)
    expect(monthsToPayOff({ ...home, loanPayment: 11_000 })).toBeNull()
  })

  it('switches health costs at retirement and at 65', () => {
    const people = [person({ birthDate: '1964-01-01', retirementAge: 64, healthWorking: 1, healthBeforeMedicare: 2, healthMedicare: 3 })]
    expect(project(plan({ people })).rows.slice(0, 4).map((r) => r.health)).toEqual([1, 2, 3, 3])
  })
})

describe('couples', () => {
  const couple = [
    person({ birthDate: '1957-01-01', planToAge: 71, socialSecurityMonthly: 3_000, socialSecurityClaimAge: 70 }),
    person({ id: 'p2', birthDate: '1957-01-01', planToAge: 73, socialSecurityMonthly: 1_000, socialSecurityClaimAge: 67 }),
  ]
  const accounts = [account({ type: 'traditional', balance: 900_000 })]

  it('gives the survivor the larger benefit, the accounts and single filing', () => {
    const rows = project(plan({ people: couple, accounts, spendingRetired: 60_000, survivorSpending: 0.75 })).rows
    // Full retirement age is 66 and 6 months: claiming at 70 adds 28%, at 67 adds 4%.
    expect(rows[0]!.socialSecurity).toBeCloseTo(12 * (3_000 * 1.28 + 1_000 * 1.04), 6)
    expect(rows[1]!.ages).toEqual([71, 71])
    expect(rows[2]!.ages).toEqual([null, 72])
    expect(rows[2]!.socialSecurity).toBeCloseTo(12 * 3_000 * 1.28, 6)
    expect(rows[2]!.spending).toBe(45_000)
    expect(rows).toHaveLength(4)
    // Required distributions follow the survivor, who turns 73 in 2030.
    expect(rows[2]!.requiredDistribution).toBe(0)
    expect(rows[3]!.requiredDistribution).toBeCloseTo(rows[3]!.startBalance / 26.5, 6)
  })
})

describe('any plan', () => {
  const busy: PlanInputs = plan({
    people: [
      person({ birthDate: '1980-03-01', retirementAge: 62, salary: 150_000, socialSecurityMonthly: 3_200, healthWorking: 3_000, healthBeforeMedicare: 12_000, healthMedicare: 6_000 }),
      person({ id: 'p2', birthDate: '1975-03-01', retirementAge: 60, planToAge: 85, salary: 60_000, socialSecurityMonthly: 1_500, socialSecurityClaimAge: 62 }),
    ],
    accounts: [
      account({ id: 'c', type: 'cash', balance: 30_000 }),
      account({ id: 't', type: 'taxable', balance: 200_000, costBasis: 120_000, contribution: 5_000 }),
      account({ id: 'k', type: 'traditional', balance: 600_000, contribution: 20_000, employerMatch: 6_000 }),
      account({ id: 'k2', type: 'traditional', ownerId: 'p2', balance: 250_000, contribution: 6_000 }),
      account({ id: 'r', type: 'roth', ownerId: 'p2', balance: 80_000, contribution: 4_000 }),
      account({ id: 'h', type: 'hsa', balance: 20_000, contribution: 3_000 }),
    ],
    housing: { kind: 'own', homeValue: 500_000, loanBalance: 250_000, loanRate: 0.05, loanPayment: 24_000, upkeep: 9_000 },
    spendingNow: 70_000, spendingRetired: 110_000, survivorSpending: 0.8,
    items: [
      { id: 'i1', name: 'Pension', kind: 'income', amount: 8_000, startYear: 2040, endYear: 2070, growsWithInflation: false },
      { id: 'i2', name: 'Car', kind: 'expense', amount: 35_000, startYear: 2032, endYear: 2032, growsWithInflation: true },
    ],
    assumptions: {
      inflation: 0.025, healthInflation: 0.034, salaryGrowth: 0.03, homeGrowth: 0.03, returnBeforeRetirement: 0.06,
      returnAfterRetirement: 0.05, cashReturn: 0.03, dividendYield: 0.015, stateTaxRate: 0.04,
    },
  })

  it('accounts for every dollar, every year', () => {
    for (const saveLeftover of [true, false]) {
      const { rows } = project({ ...busy, assumptions: { ...busy.assumptions, saveLeftover } })
      rows.forEach((r, i) => {
        const withdrawn = Object.values(r.withdrawals).reduce((a, b) => a + b, 0)
        const moneyIn = r.wages + r.socialSecurity + r.otherIncome + withdrawn + r.shortfall
        const moneyOut =
          r.spending + r.housing + r.health + r.otherExpenses + r.taxes.total + r.contributions + r.leftoverSaved + r.leftoverSpent
        expect(moneyIn).toBeCloseTo(moneyOut, 2)
        expect(r.endBalance).toBeCloseTo(
          r.startBalance - withdrawn + r.growth + r.contributions + r.employerMatch + r.leftoverSaved, 2)
        if (i > 0) expect(r.startBalance).toBeCloseTo(rows[i - 1]!.endBalance, 6)
        for (const balance of Object.values(r.endBalances)) expect(balance).toBeGreaterThanOrEqual(-0.01)
      })
    }
  })

  it('does not change its inputs', () => {
    const before = structuredClone(busy)
    project(busy)
    expect(busy).toEqual(before)
  })

  it('finds a spending level that lasts, just below one that does not', () => {
    const amount = sustainableSpending(busy)!
    expect(project({ ...busy, spendingRetired: amount }).firstShortfallYear).toBeNull()
    expect(project({ ...busy, spendingRetired: amount + 200 }).firstShortfallYear).not.toBeNull()
  })
})

describe('checks', () => {
  it('flags contributions over the 2027 limits', () => {
    const people = [person({ birthDate: '1987-01-01', salary: 200_000 })]
    // Under 50: 25,500 + 7,500 = 33,000
    expect(checkPlan(plan({ people, accounts: [account({ contribution: 33_000 })] }))).toHaveLength(0)
    expect(checkPlan(plan({ people, accounts: [account({ contribution: 33_001 })] }))).toHaveLength(1)
  })
})
