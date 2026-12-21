/** Everything the projection needs. Money inputs are in today's (start-year) dollars per year. */

export type AccountType = 'cash' | 'taxable' | 'traditional' | 'roth' | 'hsa'

export interface Person {
  id: string
  name: string
  /** YYYY-MM-DD. The projection works in whole years and uses only the year. */
  birthDate: string
  /** Work stops at the start of the year the person reaches this age. */
  retirementAge: number
  /** The person is alive through the end of the year they reach this age. */
  planToAge: number
  salary: number
  /** Monthly Social Security benefit if claimed at full retirement age. */
  socialSecurityMonthly: number
  socialSecurityClaimAge: number
  /** Yearly health premiums and out-of-pocket costs while working, retired before 65, and from 65. */
  healthWorking: number
  healthBeforeMedicare: number
  healthMedicare: number
}

export type Housing =
  | { kind: 'rent'; rent: number }
  | {
      kind: 'own'
      homeValue: number
      loanBalance: number
      loanRate: number
      /** Yearly principal and interest. */
      loanPayment: number
      /** Yearly property tax, insurance, dues and repairs. */
      upkeep: number
    }

export interface Account {
  id: string
  name: string
  type: AccountType
  ownerId: string
  balance: number
  /** Taxable accounts only: what was paid for the holdings. */
  costBasis: number
  /** Paid in by the owner each year until they retire. */
  contribution: number
  /** Traditional accounts only: added by the employer. */
  employerMatch: number
}

/** Any extra money in or out: a pension, a mortgage, a car. Scenarios can add these. */
export interface CashItem {
  id: string
  name: string
  kind: 'income' | 'expense'
  amount: number
  startYear: number
  endYear: number
  growsWithInflation: boolean
}

export interface Assumptions {
  inflation: number
  healthInflation: number
  salaryGrowth: number
  homeGrowth: number
  returnBeforeRetirement: number
  returnAfterRetirement: number
  /** Interest on cash accounts, taxed every year. */
  cashReturn: number
  /** Part of the return on taxable accounts paid out, and taxed, as dividends each year. */
  dividendYield: number
  /** Flat rate on income other than Social Security. */
  stateTaxRate: number
  /** Save income left over after spending, taxes and contributions; otherwise it is spent. */
  saveLeftover: boolean
}

export interface PlanInputs {
  startYear: number
  people: Person[]
  accounts: Account[]
  housing: Housing
  /** Yearly household spending apart from housing and health care. */
  spendingNow: number
  spendingRetired: number
  /** Share of household spending that continues after one partner dies. */
  survivorSpending: number
  items: CashItem[]
  assumptions: Assumptions
}

export type Balances = Record<AccountType, number>

/** One projected year, in that year's own dollars. */
export interface YearRow {
  year: number
  /** Age reached this year, one per person; null once they have died. */
  ages: (number | null)[]
  retired: boolean
  wages: number
  socialSecurity: number
  otherIncome: number
  spending: number
  housing: number
  health: number
  otherExpenses: number
  taxes: TaxResult
  contributions: number
  employerMatch: number
  requiredDistribution: number
  withdrawals: Balances
  /** Leftover cash put into a taxable account. */
  leftoverSaved: number
  /** Leftover cash assumed spent. */
  leftoverSpent: number
  growth: number
  /** Costs this year that no income or savings could cover. */
  shortfall: number
  startBalance: number
  endBalances: Balances
  endBalance: number
  /** Home value less what is owed. Not used to pay for costs. */
  homeEquity: number
}

export interface TaxResult {
  federalIncome: number
  payroll: number
  state: number
  earlyWithdrawalPenalty: number
  total: number
}

export interface Projection {
  startYear: number
  inflation: number
  rows: YearRow[]
  /** First year with costs that could not be covered, or null if the money lasts. */
  firstShortfallYear: number | null
}
