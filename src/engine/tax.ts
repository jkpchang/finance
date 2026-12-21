import {
  AGE_65_DEDUCTION, BASE_YEAR, BRACKETS, CAPITAL_GAINS_BRACKETS, EARLY_WITHDRAWAL_PENALTY, HIGH_INCOME_THRESHOLD,
  NET_INVESTMENT_INCOME_RATE, PAYROLL, SENIOR_DEDUCTION, SOCIAL_SECURITY_TAX_THRESHOLDS, STANDARD_DEDUCTION,
  type FilingStatus,
} from './taxYear2027'
import type { TaxResult } from './types'

export interface TaxInputs {
  year: number
  inflation: number
  status: FilingStatus
  /** How many people on the return are 65 or older. */
  peopleOver65: number
  /** Gross wages of each worker. */
  wages: number[]
  /** Contributions taken from wages before income tax. */
  pretaxContributions: number
  traditionalWithdrawals: number
  /** The part of those withdrawals taken before the early-withdrawal age. */
  earlyWithdrawals: number
  otherIncome: number
  socialSecurity: number
  /** Long-term gains plus qualified dividends. */
  investmentIncome: number
  stateTaxRate: number
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** Tax on the slice of income between `from` and `to`. */
function taxSlice(brackets: [number, number][], index: number, from: number, to: number): number {
  let tax = 0
  brackets.forEach(([floor, rate], i) => {
    const low = Math.max(from, floor * index)
    const high = Math.min(to, (brackets[i + 1]?.[0] ?? Infinity) * index)
    if (high > low) tax += (high - low) * rate
  })
  return tax
}

/** The part of Social Security that counts as taxable income: none, up to half, or up to 85%. */
export function taxableSocialSecurity(benefit: number, otherIncome: number, status: FilingStatus): number {
  const [first, second] = SOCIAL_SECURITY_TAX_THRESHOLDS[status]
  const combined = otherIncome + benefit / 2
  if (combined <= first) return 0
  if (combined <= second) return Math.min((combined - first) / 2, benefit / 2)
  const lowerTier = Math.min((second - first) / 2, benefit / 2)
  return Math.min(0.85 * benefit, 0.85 * (combined - second) + lowerTier)
}

export function computeTax(input: TaxInputs): TaxResult {
  const { year, status, peopleOver65, socialSecurity, investmentIncome } = input
  const index = Math.max(1, (1 + input.inflation) ** (year - BASE_YEAR))

  const ordinary = Math.max(0, sum(input.wages) - input.pretaxContributions) + input.traditionalWithdrawals + input.otherIncome
  const taxableBenefit = taxableSocialSecurity(socialSecurity, ordinary + investmentIncome, status)
  const adjustedGross = ordinary + investmentIncome + taxableBenefit

  let deduction = (STANDARD_DEDUCTION[status] + AGE_65_DEDUCTION[status] * peopleOver65) * index
  if (year <= SENIOR_DEDUCTION.lastYear) {
    const over = Math.max(0, adjustedGross - SENIOR_DEDUCTION.phaseOutStart[status])
    deduction += peopleOver65 * Math.max(0, SENIOR_DEDUCTION.perPerson - over * SENIOR_DEDUCTION.phaseOutRate)
  }

  // Investment income sits on top of ordinary income and has its own, lower brackets.
  const taxable = Math.max(0, adjustedGross - deduction)
  const taxableOrdinary = Math.max(0, ordinary + taxableBenefit - deduction)
  const highIncome = HIGH_INCOME_THRESHOLD[status]
  const federalIncome =
    taxSlice(BRACKETS[status], index, 0, taxableOrdinary) +
    taxSlice(CAPITAL_GAINS_BRACKETS[status], index, taxableOrdinary, taxable) +
    NET_INVESTMENT_INCOME_RATE * Math.min(investmentIncome, Math.max(0, adjustedGross - highIncome))

  const totalWages = sum(input.wages)
  const payroll =
    sum(input.wages.map((w) => Math.min(w, PAYROLL.wageBase * index) * PAYROLL.socialSecurityRate)) +
    totalWages * PAYROLL.medicareRate +
    Math.max(0, totalWages - highIncome) * PAYROLL.additionalMedicareRate

  const state = (ordinary + investmentIncome) * input.stateTaxRate
  const earlyWithdrawalPenalty = input.earlyWithdrawals * EARLY_WITHDRAWAL_PENALTY
  return { federalIncome, payroll, state, earlyWithdrawalPenalty, total: federalIncome + payroll + state + earlyWithdrawalPenalty }
}
