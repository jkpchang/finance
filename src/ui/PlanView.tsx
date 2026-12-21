import { useDeferredValue, useMemo, useState } from 'react'
import { parseProfile, type Profile } from '../data/profile'
import { balanceInTodaysDollars, checkPlan, flowInTodaysDollars, project, sustainableSpending, type Assumptions, type CashItem, type PlanInputs, type YearRow } from '../engine'
import { Chart } from './Chart'
import { EditingContext, NumberField, TextField, useEditing } from './fields'
import { money } from './format'
import { STEPS, stepApplies } from './steps'
import { YearTable } from './YearTable'

export function PlanView({ restore, startOver }: { restore: (profile: Profile) => void; startOver: () => void }) {
  const editing = useEditing()
  const { profile } = editing
  const [today, setToday] = useState(true)
  const unanswered = STEPS.filter((s) => stepApplies(s, profile) && s.required(profile).some((key) => profile.answers[key] === undefined))
  // Without every date of birth there is no timeline to project.
  const ready = profile.plan.people.every((p) => p.birthDate !== '')
  return (
    <EditingContext.Provider value={{ ...editing, showMissing: true }}>
      <div className="layout">
        {ready ? <Results plan={profile.plan} today={today} setToday={setToday} /> : (
          <section className="results"><h1>One more date needed</h1><p>Enter {profile.plan.people.at(-1)!.name}’s date of birth under “About you” to see the plan.</p></section>
        )}
        <aside className="editor" aria-label="Your answers">
          <h2>Your answers</h2>
          {unanswered.length > 0 && <p className="hint">Still missing something: {unanswered.map((s) => s.title.toLowerCase()).join(', ')}. Blank amounts count as zero.</p>}
          {STEPS.filter((s) => stepApplies(s, profile)).map((step) => (
            <details key={step.title} open={unanswered.includes(step) || undefined}>
              <summary>{step.title}</summary>
              <div className="section"><step.Form /></div>
            </details>
          ))}
          <details><summary>Other income and costs</summary><div className="section"><Items /></div></details>
          <details><summary>Assumptions</summary><div className="section"><AssumptionFields /></div></details>
          <details><summary>Back up or start over</summary><div className="section"><Backup profile={profile} restore={restore} startOver={startOver} /></div></details>
        </aside>
        {ready && <YearSection plan={profile.plan} today={today} />}
        <Method />
      </div>
    </EditingContext.Provider>
  )
}

function useProjection(plan: PlanInputs, today: boolean) {
  const projection = useMemo(() => project(plan), [plan])
  const convert = (row: YearRow, amount: number) => (today ? balanceInTodaysDollars(projection, row, amount) : amount)
  return { projection, convert, names: plan.people.map((p) => p.name || 'You') }
}

function Results({ plan: latest, today, setToday }: { plan: PlanInputs; today: boolean; setToday: (today: boolean) => void }) {
  const plan = useDeferredValue(latest)
  const { projection, convert, names } = useProjection(plan, today)
  const affordable = useMemo(() => sustainableSpending(plan), [plan])
  const warnings = checkPlan(plan)
  const { rows, firstShortfallYear } = projection
  const last = rows.at(-1)!
  const short = rows.find((r) => r.year === firstShortfallYear)
  const agesAt = (r: YearRow) => r.ages.flatMap((age, i) => (age === null ? [] : names.length > 1 ? [`${names[i]} is ${age}`] : [`you are ${age}`])).join(' and ')
  const retiring = rows.findIndex((r) => r.retired)
  const beforeRetiring = rows[retiring - 1]
  const taxes = rows.reduce((s, r) => s + (today ? flowInTodaysDollars(projection, r, r.taxes.total) : r.taxes.total), 0)
  return (
    <section className="results" aria-live="polite">
      <h1>{short ? `Your money runs out in ${short.year}, when ${agesAt(short)}` : `Your money lasts through ${last.year}, when ${agesAt(last)}`}</h1>
      <div className="toggle" role="group" aria-label="Show amounts in">
        <button type="button" aria-pressed={today} onClick={() => setToday(true)}>Today’s dollars</button>
        <button type="button" aria-pressed={!today} onClick={() => setToday(false)}>Future dollars</button>
      </div>
      <dl className="figures">
        {beforeRetiring && <div><dt>Savings when work ends</dt><dd>{money(convert(beforeRetiring, beforeRetiring.endBalance))}</dd></div>}
        <div>
          <dt>Most you could spend a month once retired</dt>
          <dd>{affordable === null ? 'Nothing' : money(affordable / 12)}</dd>
          <p>{affordable === null ? 'Savings run short even with no everyday spending.' : `Your plan has ${money(plan.spendingRetired / 12)}, apart from housing and health. In today’s dollars.`}</p>
        </div>
        <div><dt>Left at the end</dt><dd>{money(convert(last, last.endBalance))}</dd>{last.homeEquity > 0 && <p>Plus {money(convert(last, last.homeEquity))} in your home.</p>}</div>
        <div><dt>Taxes over the plan</dt><dd>{money(taxes)}</dd></div>
      </dl>
      {warnings.map((w) => <p key={w} className="warning">Check: {w}</p>)}
      <Chart projection={projection} names={names} convert={convert} />
      <p className={short ? 'verdict short' : 'verdict'} aria-hidden="true">
        {short ? `Runs out in ${short.year}` : `Lasts through ${last.year}, ${money(convert(last, last.endBalance))} left`}
      </p>
    </section>
  )
}

function YearSection({ plan: latest, today }: { plan: PlanInputs; today: boolean }) {
  const plan = useDeferredValue(latest)
  const { projection, convert, names } = useProjection(plan, today)
  return (
    <section className="years">
      <h2>Year by year</h2>
      <p>In {today ? 'today’s' : 'future'} dollars. Savings and home equity are at the end of each year.</p>
      <YearTable projection={projection} names={names} today={today} convert={convert} />
    </section>
  )
}

function Items() {
  const { profile, edit } = useEditing()
  const { items, startYear } = profile.plan
  const add = (kind: CashItem['kind'], name: string) => {
    const id = `item-${crypto.randomUUID()}`
    edit(id, (d) => {
      d.plan.items.push({ id, name, kind, amount: 0, startYear, endYear: startYear, growsWithInflation: kind === 'expense' })
      for (const key of ['name', 'startYear', 'endYear']) d.answers[`${id}.${key}`] = 'given'
    })
  }
  return (
    <>
      <p className="hint">Pensions, rent you receive, a car, college, other debts. Income here is taxed as ordinary income.</p>
      {items.map((item) => {
        const find = (d: Profile) => d.plan.items.find((i) => i.id === item.id)!
        return (
          <section key={item.id} className="person">
            <TextField id={`${item.id}.name`} label={item.kind === 'income' ? 'Income' : 'Cost'} value={item.name} set={(d, v) => (find(d).name = v)} />
            <NumberField id={`${item.id}.amount`} label="Amount a year" value={item.amount} set={(d, v) => (find(d).amount = v)} />
            <div className="pair">
              <NumberField id={`${item.id}.startYear`} label="First year" kind="whole" min={startYear} max={2200} value={item.startYear}
                set={(d, v) => { const i = find(d); i.startYear = Math.round(v); i.endYear = Math.max(i.endYear, i.startYear) }} />
              <NumberField id={`${item.id}.endYear`} label="Last year" kind="whole" min={item.startYear} max={2200} value={item.endYear} set={(d, v) => (find(d).endYear = Math.round(v))} />
            </div>
            <label className="check">
              <input type="checkbox" checked={item.growsWithInflation} onChange={(e) => edit(`${item.id}.grows`, (d) => (find(d).growsWithInflation = e.target.checked))} />
              Rises with inflation
            </label>
            <button
              type="button" className="quiet"
              onClick={() => edit(item.id, (d) => {
                d.plan.items = d.plan.items.filter((i) => i.id !== item.id)
                for (const key of Object.keys(d.answers)) if (key.startsWith(item.id)) delete d.answers[key]
              }, null)}
            >
              Remove
            </button>
          </section>
        )
      })}
      <div className="actions">
        <button type="button" onClick={() => add('income', 'Pension')}>Add income</button>
        <button type="button" onClick={() => add('expense', 'New car')}>Add a cost</button>
      </div>
    </>
  )
}

const ASSUMPTIONS: [Exclude<keyof Assumptions, 'saveLeftover'>, string, string?][] = [
  ['returnBeforeRetirement', 'Investment return while working'],
  ['returnAfterRetirement', 'Investment return once retired', 'Every year earns the same return here. Real markets vary, and a bad start to retirement can shorten a plan.'],
  ['cashReturn', 'Interest on cash'],
  ['inflation', 'Inflation'],
  ['healthInflation', 'Rise in health costs'],
  ['salaryGrowth', 'Pay rises'],
  ['homeGrowth', 'Rise in home value'],
  ['dividendYield', 'Dividends from taxable investments', 'Part of the return, taxed each year.'],
  ['stateTaxRate', 'State income tax', 'One flat rate on all income except Social Security.'],
]

function AssumptionFields() {
  const { profile, edit } = useEditing()
  const { assumptions } = profile.plan
  return (
    <>
      {ASSUMPTIONS.map(([key, label, hint]) => (
        <NumberField key={key} id={key} label={label} hint={hint} kind="percent" min={key.startsWith('return') ? -10 : 0} max={20} value={assumptions[key]} set={(d, v) => (d.plan.assumptions[key] = v)} />
      ))}
      <label className="check">
        <input type="checkbox" checked={assumptions.saveLeftover} onChange={(e) => edit('saveLeftover', (d) => (d.plan.assumptions.saveLeftover = e.target.checked))} />
        Save any income left over each year
      </label>
      <p className="hint">When this is off, leftover income counts as spent. The table shows how much that is.</p>
    </>
  )
}

function Backup({ profile, restore, startOver }: { profile: Profile; restore: (profile: Profile) => void; startOver: () => void }) {
  const [text, setText] = useState('')
  const [message, setMessage] = useState('')
  const [sure, setSure] = useState(false)
  const copy = async () => {
    const backup = JSON.stringify(profile)
    try {
      await navigator.clipboard.writeText(backup)
      setMessage('Copied. Paste it into a file you keep somewhere private.')
    } catch {
      setText(backup)
      setMessage('Copying was blocked, so the backup is in the box below. Select it and copy it.')
    }
  }
  const load = () => {
    try {
      restore(parseProfile(JSON.parse(text)))
      setText('')
      setMessage('Plan restored. Undo brings back the one before it.')
    } catch (error) {
      setMessage(error instanceof SyntaxError ? 'That is not a complete backup. Paste the whole text.' : (error as Error).message)
    }
  }
  return (
    <>
      <button type="button" onClick={copy}>Copy a backup</button>
      <div className="field">
        <label htmlFor="backup">Paste a backup to restore it</label>
        <textarea id="backup" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <button type="button" disabled={!text.trim()} onClick={load}>Restore</button>
      {message && <p role="status" className="hint">{message}</p>}
      <div className="actions">
        {sure
          ? <><button type="button" onClick={startOver}>Yes, clear my answers</button><button type="button" onClick={() => setSure(false)}>Keep them</button></>
          : <button type="button" onClick={() => setSure(true)}>Start over</button>}
      </div>
    </>
  )
}

function Method() {
  return (
    <section className="method">
      <h2>How this is worked out</h2>
      <p>This is an estimate, not financial or tax advice. It uses 2027 federal brackets, deductions and capital gains rates, raised by your inflation rate in later years, and works in whole years.</p>
      <ul>
        <li>Costs are paid from income first, then cash, taxable investments, pre-tax accounts, Roth and HSA, in that order. Withdrawals happen at the start of the year.</li>
        <li>Required withdrawals begin at 73, or 75 for people born in 1960 or later. Taking pre-tax money before 60 adds the 10% penalty.</li>
        <li>Roth and HSA withdrawals are treated as tax-free, even in cases where the rules would tax them.</li>
        <li>Social Security rises with inflation and is paid in full. After a death the survivor keeps the larger benefit. Benefits based on a living spouse’s record are not included.</li>
        <li>Not included yet: Medicare surcharges for high incomes, itemized deductions, head of household filing, unmarried couples, selling a home, long-term care and market ups and downs.</li>
      </ul>
    </section>
  )
}
