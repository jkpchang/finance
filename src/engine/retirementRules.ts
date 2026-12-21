/** Full retirement age in months. https://www.ssa.gov/OACT/ProgData/nra.html */
export function fullRetirementAgeMonths(birthYear: number): number {
  if (birthYear >= 1960) return 67 * 12
  if (birthYear >= 1955) return 66 * 12 + (birthYear - 1954) * 2
  return 66 * 12
}

/**
 * Share of the full benefit paid when claiming at a given age.
 * https://www.ssa.gov/OACT/quickcalc/early_late.html
 */
export function claimingFactor(birthYear: number, claimAge: number): number {
  const months = Math.min(claimAge, 70) * 12 - fullRetirementAgeMonths(birthYear)
  if (months >= 0) return 1 + (months * 0.08) / 12
  const early = -months
  return 1 - (Math.min(early, 36) * 5) / 900 - (Math.max(0, early - 36) * 5) / 1200
}

/**
 * Uniform Lifetime Table, ages 72 to 120.
 * https://www.ecfr.gov/current/title-26/section-1.401(a)(9)-9
 */
const DISTRIBUTION_PERIODS = [
  27.4, 26.5, 25.5, 24.6, 23.7, 22.9, 22.0, 21.1, 20.2, 19.4, 18.5, 17.7, 16.8, 16.0, 15.2, 14.4, 13.7, 12.9, 12.2,
  11.5, 10.8, 10.1, 9.5, 8.9, 8.4, 7.8, 7.3, 6.8, 6.4, 6.0, 5.6, 5.2, 4.9, 4.6, 4.3, 4.1, 3.9, 3.7, 3.5, 3.4, 3.3,
  3.1, 3.0, 2.9, 2.8, 2.7, 2.5, 2.3, 2.0,
]

/** Required distributions start at 75 for people born in 1960 or later, and at 73 before that. */
export const requiredDistributionAge = (birthYear: number) => (birthYear >= 1960 ? 75 : 73)

/** Share of a traditional balance that must be withdrawn in the year a person reaches `age`. */
export function requiredDistributionShare(birthYear: number, age: number): number {
  if (age < requiredDistributionAge(birthYear)) return 0
  return 1 / DISTRIBUTION_PERIODS[Math.min(age, 120) - 72]!
}

/** Withdrawals from traditional accounts are penalised before 59½; the yearly model uses 60. */
export const PENALTY_FREE_AGE = 60
/** Earliest age for a surviving partner's benefit. */
export const SURVIVOR_BENEFIT_AGE = 60
