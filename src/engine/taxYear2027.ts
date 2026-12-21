/**
 * Published US figures for tax year 2027. Later years are indexed by the plan's inflation rate.
 * Brackets, deductions, capital gains: IRS Rev. Proc. 2026-35.
 *   https://www.irs.gov/pub/irs-drop/rp-26-35.pdf
 * Contribution limits: IRS Notice 2026-66, as reported by
 *   https://www.merceradvisors.com/retirement/2027-retirement-plan-contribution-limits-and-catch-up-rules/
 * Social Security wage base: https://www.ssa.gov/oact/cola/cbb.html
 */
export const BASE_YEAR = 2027

export type FilingStatus = 'single' | 'joint'

/** [taxable income above which the rate applies, rate] */
export const BRACKETS: Record<FilingStatus, [number, number][]> = {
  single: [[0, 0.1], [12_800, 0.12], [52_025, 0.22], [109_125, 0.24], [208_325, 0.32], [264_550, 0.35], [661_375, 0.37]],
  joint: [[0, 0.1], [25_600, 0.12], [104_050, 0.22], [218_250, 0.24], [416_650, 0.32], [529_100, 0.35], [793_650, 0.37]],
}

export const CAPITAL_GAINS_BRACKETS: Record<FilingStatus, [number, number][]> = {
  single: [[0, 0], [51_050, 0.15], [563_200, 0.2]],
  joint: [[0, 0], [102_100, 0.15], [633_600, 0.2]],
}

export const STANDARD_DEDUCTION: Record<FilingStatus, number> = { single: 16_600, joint: 33_200 }
/** Extra standard deduction for each person 65 or older. */
export const AGE_65_DEDUCTION: Record<FilingStatus, number> = { single: 2_100, joint: 1_700 }

/** Temporary deduction for people 65+, tax years 2025 to 2028. Not indexed. */
export const SENIOR_DEDUCTION = {
  lastYear: 2028,
  perPerson: 6_000,
  phaseOutRate: 0.06,
  phaseOutStart: { single: 75_000, joint: 150_000 } satisfies Record<FilingStatus, number>,
}

/** Combined-income thresholds for taxing Social Security. Set in law and not indexed. */
export const SOCIAL_SECURITY_TAX_THRESHOLDS: Record<FilingStatus, [number, number]> = {
  single: [25_000, 34_000],
  joint: [32_000, 44_000],
}

export const PAYROLL = {
  socialSecurityRate: 0.062,
  wageBase: 192_300,
  medicareRate: 0.0145,
  additionalMedicareRate: 0.009,
}
/** Threshold for both the additional Medicare tax and the net investment income tax. Not indexed. */
export const HIGH_INCOME_THRESHOLD: Record<FilingStatus, number> = { single: 200_000, joint: 250_000 }
export const NET_INVESTMENT_INCOME_RATE = 0.038

export const EARLY_WITHDRAWAL_PENALTY = 0.1

/**
 * Monthly earnings levels where the Social Security formula changes rate, 90% / 32% / 15%.
 * https://www.ssa.gov/oact/cola/piaformula.html
 */
export const BENEFIT_BEND_POINTS: [number, number] = [1_340, 8_077]

export const CONTRIBUTION_LIMITS = {
  workplacePlan: 25_500,
  workplaceCatchUp50: 8_500,
  workplaceCatchUp60to63: 11_750,
  ira: 7_500,
  iraCatchUp50: 1_100,
}
