import type { Assumptions, Housing } from './types'

type Owned = Extract<Housing, { kind: 'own' }>

/** Loan payments made during one year and the balance after it. */
function loanAt(home: Owned, elapsed: number): { paid: number; balance: number } {
  let balance = home.loanBalance
  let paid = 0
  for (let month = 0; month < (elapsed + 1) * 12 && balance > 0; month++) {
    const owed = balance * (1 + home.loanRate / 12)
    const payment = Math.min(owed, home.loanPayment / 12)
    balance = owed - payment
    if (month >= elapsed * 12) paid += payment
  }
  return { paid, balance }
}

/** Months until the loan is gone, or null if the payment never clears it. */
export function monthsToPayOff(home: Owned): number | null {
  let balance = home.loanBalance
  for (let month = 0; month <= 1200; month++) {
    if (balance <= 0.005) return month
    balance = balance * (1 + home.loanRate / 12) - home.loanPayment / 12
  }
  return null
}

/** Housing cost during a year, and home equity at the end of it. */
export function homeAt(housing: Housing, elapsed: number, assumptions: Assumptions): { cost: number; equity: number } {
  const prices = (1 + assumptions.inflation) ** elapsed
  if (housing.kind === 'rent') return { cost: housing.rent * prices, equity: 0 }
  const loan = loanAt(housing, elapsed)
  return {
    cost: loan.paid + housing.upkeep * prices,
    equity: housing.homeValue * (1 + assumptions.homeGrowth) ** (elapsed + 1) - loan.balance,
  }
}
