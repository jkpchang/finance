import { flowInTodaysDollars, type Projection, type YearRow } from '../engine'
import { money } from './format'

interface Props {
  projection: Projection
  names: string[]
  today: boolean
  convert(row: YearRow, amount: number): number
}

const total = (values: object) => Object.values(values).reduce((a: number, b: number) => a + b, 0)

const FLOWS: [string, (r: YearRow) => number][] = [
  ['Pay', (r) => r.wages],
  ['Social Security', (r) => r.socialSecurity],
  ['Other income', (r) => r.otherIncome],
  ['From savings', (r) => total(r.withdrawals)],
  ['Living costs', (r) => r.spending + r.otherExpenses],
  ['Housing', (r) => r.housing],
  ['Health', (r) => r.health],
  ['Taxes', (r) => r.taxes.total],
  ['Into savings', (r) => r.contributions + r.leftoverSaved],
  ['Left over, spent', (r) => r.leftoverSpent],
  ['Not covered', (r) => r.shortfall],
]
const BALANCES: [string, (r: YearRow) => number][] = [
  ['Savings', (r) => r.endBalance],
  ['Home equity', (r) => r.homeEquity],
]

export function YearTable({ projection, names, today, convert }: Props) {
  const { rows } = projection
  const flow = (r: YearRow, amount: number) => (today ? flowInTodaysDollars(projection, r, amount) : amount)
  const flows = FLOWS.filter(([, read]) => rows.some((r) => read(r) > 0.5))
  const balances = BALANCES.filter(([label, read]) => label === 'Savings' || rows.some((r) => read(r) !== 0))
  return (
    <div className="scroll" tabIndex={0} role="region" aria-label="Year by year table">
      <table>
        <thead>
          <tr>
            <th scope="col">Year</th>
            {names.map((name, i) => <th key={i} scope="col">{names.length > 1 ? name : 'Age'}</th>)}
            {[...flows, ...balances].map(([label]) => <th key={label} scope="col">{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.year} className={r.shortfall > 0.01 ? 'short' : ''}>
              <th scope="row">{r.year}</th>
              {r.ages.map((age, i) => <td key={i}>{age ?? ''}</td>)}
              {flows.map(([label, read]) => <td key={label}>{read(r) > 0.5 ? money(flow(r, read(r))) : <span className="zero">0</span>}</td>)}
              {balances.map(([label, read]) => <td key={label}>{money(convert(r, read(r)))}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
