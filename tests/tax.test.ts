import { describe, expect, it } from 'vitest'
import { claimingFactor, fullRetirementAgeMonths, requiredDistributionShare } from '../src/engine/retirementRules'
import { estimateSocialSecurity } from '../src/engine/socialSecurityEstimate'
import { computeTax, taxableSocialSecurity, type TaxInputs } from '../src/engine/tax'

const tax = (changes: Partial<TaxInputs>) =>
  computeTax({
    year: 2027, inflation: 0, status: 'single', peopleOver65: 0, wages: [], pretaxContributions: 0,
    traditionalWithdrawals: 0, earlyWithdrawals: 0, otherIncome: 0, socialSecurity: 0, investmentIncome: 0, stateTaxRate: 0,
    ...changes,
  })

// Each expected value is worked by hand in the comment beside it.
describe('federal income tax, 2027', () => {
  it('applies brackets to a single filer', () => {
    // 100,000 - 16,600 = 83,400. 10% of 12,800 + 12% of 39,225 + 22% of 31,375 = 1,280 + 4,707 + 6,902.50
    expect(tax({ traditionalWithdrawals: 100_000 }).federalIncome).toBeCloseTo(12_889.5, 2)
  })

  it('charges nothing below the standard deduction', () => {
    expect(tax({ otherIncome: 16_600 }).total).toBe(0)
  })

  it('stacks long-term gains on top of ordinary income', () => {
    // Ordinary 40,000 - 16,600 = 23,400: 1,280 + 12% of 10,600 = 2,552.
    // Gains fill 23,400 to 63,400: 0% to 51,050, then 15% of 12,350 = 1,852.50
    expect(tax({ otherIncome: 40_000, investmentIncome: 40_000 }).federalIncome).toBeCloseTo(4_404.5, 2)
  })

  it('lets unused deduction shelter gains', () => {
    // 67,650 - 16,600 = 51,050, exactly the top of the 0% band.
    expect(tax({ investmentIncome: 67_650 }).federalIncome).toBe(0)
    expect(tax({ investmentIncome: 68_650 }).federalIncome).toBeCloseTo(150, 2)
  })

  it('handles a retired couple with Social Security', () => {
    // Combined income 60,000 + 25,000 = 85,000. Taxable benefit 85% of 41,000 + 6,000 = 40,850. AGI 100,850.
    // Deductions 33,200 + 2 x 1,700 + 2 x 6,000 = 48,600. Taxable 52,250: 2,560 + 12% of 26,650 = 5,758
    const result = tax({ status: 'joint', peopleOver65: 2, traditionalWithdrawals: 60_000, socialSecurity: 50_000 })
    expect(result.federalIncome).toBeCloseTo(5_758, 2)
  })

  it('phases out the senior deduction, and drops it after 2028', () => {
    // 25,000 over the threshold x 6% = 1,500 lost. 100,000 - 16,600 - 2,100 - 4,500 = 76,800: 5,987 + 22% of 24,775
    expect(tax({ peopleOver65: 1, otherIncome: 100_000 }).federalIncome).toBeCloseTo(11_437.5, 2)
    // 81,300 taxable: 5,987 + 22% of 29,275
    expect(tax({ year: 2029, peopleOver65: 1, otherIncome: 100_000 }).federalIncome).toBeCloseTo(12_427.5, 2)
  })

  it('indexes brackets and the deduction with inflation', () => {
    // Doubling prices and income doubles the tax.
    expect(tax({ year: 2028, inflation: 1, otherIncome: 200_000 }).federalIncome).toBeCloseTo(25_779, 2)
  })

  it('adds the 3.8% tax on investment income above 200,000', () => {
    // Taxable 283,400 of gains: 15% of 232,350 = 34,852.50, plus 3.8% of 100,000
    expect(tax({ investmentIncome: 300_000 }).federalIncome).toBeCloseTo(38_652.5, 2)
  })
})

describe('other taxes', () => {
  it('caps Social Security tax per worker', () => {
    // 6.2% of 192,300 + 1.45% of 200,000 = 11,922.60 + 2,900
    expect(tax({ wages: [200_000] }).payroll).toBeCloseTo(14_822.6, 2)
    // Two workers at 100,000: 7.65% of 200,000
    expect(tax({ status: 'joint', wages: [100_000, 100_000] }).payroll).toBeCloseTo(15_300, 2)
  })

  it('takes pre-tax contributions off income tax but not payroll tax', () => {
    const result = tax({ wages: [100_000], pretaxContributions: 20_000 })
    // 63,400 taxable: 5,987 + 22% of 11,375
    expect(result.federalIncome).toBeCloseTo(8_489.5, 2)
    expect(result.payroll).toBeCloseTo(7_650, 2)
  })

  it('charges state tax on everything but Social Security', () => {
    expect(tax({ otherIncome: 10_000, socialSecurity: 20_000, stateTaxRate: 0.05 }).state).toBeCloseTo(500, 2)
  })
})

describe('taxable Social Security', () => {
  it('has a free band, a 50% band and an 85% band', () => {
    expect(taxableSocialSecurity(20_000, 15_000, 'single')).toBe(0)
    // Combined 30,000: half of the 5,000 above 25,000
    expect(taxableSocialSecurity(20_000, 20_000, 'single')).toBe(2_500)
    // Combined 40,000: 85% of 6,000 + 4,500
    expect(taxableSocialSecurity(20_000, 30_000, 'single')).toBeCloseTo(9_600, 6)
    expect(taxableSocialSecurity(20_000, 500_000, 'single')).toBe(17_000)
  })
})

describe('retirement rules', () => {
  it('adjusts Social Security for claiming age', () => {
    expect(claimingFactor(1960, 62)).toBeCloseTo(0.7, 10)
    expect(claimingFactor(1960, 64)).toBeCloseTo(0.8, 10)
    expect(claimingFactor(1960, 67)).toBe(1)
    expect(claimingFactor(1960, 70)).toBeCloseTo(1.24, 10)
    expect(claimingFactor(1960, 75)).toBeCloseTo(1.24, 10)
    expect(fullRetirementAgeMonths(1957)).toBe(66 * 12 + 6)
  })

  it('starts required distributions at 73 or 75 by birth year', () => {
    expect(requiredDistributionShare(1955, 72)).toBe(0)
    expect(requiredDistributionShare(1955, 73)).toBeCloseTo(1 / 26.5, 10)
    expect(requiredDistributionShare(1960, 74)).toBe(0)
    expect(1_000_000 * requiredDistributionShare(1960, 75)).toBeCloseTo(40_650.41, 2)
    expect(requiredDistributionShare(1960, 90)).toBeCloseTo(1 / 12.2, 10)
    expect(requiredDistributionShare(1960, 120)).toBe(0.5)
    expect(requiredDistributionShare(1960, 125)).toBe(0.5)
  })

  it('estimates a benefit from pay', () => {
    // 5,000 a month for 35 years: 90% of 1,340 + 32% of 3,660
    expect(estimateSocialSecurity(60_000, 67)).toBeCloseTo(2_377.2, 2)
    // 120,000 a year: 1,206 + 32% of 6,737 + 15% of 1,923
    expect(estimateSocialSecurity(120_000, 67)).toBeCloseTo(3_650.29, 2)
    expect(estimateSocialSecurity(60_000, 30)).toBe(0)
  })
})
