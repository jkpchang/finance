import type { ReactNode } from 'react'
import { ACCOUNT_TYPES, accountId, assumedStateRate, isRetired, newPerson, startAge, type Profile } from '../data/profile'
import { estimateSocialSecurity, monthsToPayOff, type Account, type Person } from '../engine'
import { Choice, DateField, NumberField, SelectField, TextField, useEditing } from './fields'
import { STATES } from './states'

/** One screen of setup, and one section of the plan editor. */
export interface Step {
  title: string
  intro?: string
  /** Answers needed before moving on. */
  required(profile: Profile): string[]
  /** Fills in what was skipped with a visible guess. */
  finish?(draft: Profile): void
  Form(): ReactNode
}

const people = (p: Profile) => p.plan.people
const workers = (p: Profile) => people(p).filter((person) => !isRetired(p.plan, person))
const couple = (p: Profile) => people(p).length > 1
const personIn = (draft: Profile, id: string) => draft.plan.people.find((p) => p.id === id)!
const accountIn = (draft: Profile, id: string) => draft.plan.accounts.find((a) => a.id === id)!
const each = (list: Person[], fields: string[]) => list.flatMap((p) => fields.map((f) => `${p.id}.${f}`))

function PerPerson({ list, children }: { list: Person[]; children: (person: Person) => ReactNode }) {
  const { profile } = useEditing()
  return list.map((person) => (
    <section key={person.id} className="person">
      {couple(profile) && <h3>{person.name}</h3>}
      {children(person)}
    </section>
  ))
}

function BirthDate({ person }: { person: Person }) {
  const { profile } = useEditing()
  const { startYear } = profile.plan
  return (
    <DateField
      id={`${person.id}.birthDate`} label="Date of birth" value={person.birthDate} minYear={startYear - 100} maxYear={startYear - 18}
      set={(d, v) => {
        const p = personIn(d, person.id)
        const wasRetired = isRetired(d.plan, p)
        p.birthDate = v
        // Someone already retired stays retired when their birth date is corrected.
        if (wasRetired) p.retirementAge = startAge(d.plan, p)
        p.planToAge = Math.max(p.planToAge, startAge(d.plan, p))
      }}
    />
  )
}

const about: Step = {
  title: 'About you',
  intro: 'Your date of birth sets when Social Security, Medicare and required withdrawals begin.',
  required: (p) => ['household', 'state', ...each(people(p), ['birthDate'])],
  Form() {
    const { profile, edit } = useEditing()
    const [you, partner] = people(profile) as [Person, Person?]
    const name = (p: Person, label: string) => (
      <TextField id={`${p.id}.name`} label={label} value={p.name} set={(d, v) => (personIn(d, p.id).name = v)} />
    )
    return (
      <>
        {name(you, 'What should we call you?')}
        <BirthDate person={you} />
        <Choice
          id="household" label="Who is this plan for?"
          value={profile.answers['household'] ? (partner ? 'couple' : 'one') : undefined}
          options={[['one', 'Just me'], ['couple', 'Me and my spouse']]}
          choose={(value) =>
            edit('household', (d) => {
              if (value === 'couple' && !couple(d)) {
                const added = newPerson('p2', 'Spouse')
                d.plan.people.push(added.person)
                d.plan.accounts.push(...added.accounts)
                Object.assign(d.answers, added.answers)
              } else if (value === 'one') {
                d.plan.people.length = 1
                d.plan.accounts = d.plan.accounts.filter((a) => a.ownerId === 'p1')
                for (const key of Object.keys(d.answers)) if (key.startsWith('p2')) delete d.answers[key]
              }
            })
          }
        />
        {partner && (
          <>
            {name(partner, 'Your spouse’s name')}
            <BirthDate person={partner} />
          </>
        )}
        <SelectField
          id="state" label="Where do you live?" options={STATES} value={profile.state}
          hint={`Taxes are worked out for ${partner ? 'a married couple filing jointly' : 'a single filer'}.`}
          set={(d, v) => {
            d.state = v
            if (d.answers['stateTaxRate'] === 'assumed') d.plan.assumptions.stateTaxRate = assumedStateRate(v)
          }}
        />
      </>
    )
  },
}

const work: Step = {
  title: 'Work and retirement',
  required: (p) => [...each(people(p), ['work']), ...each(workers(p), ['salary'])],
  Form() {
    const { profile, edit } = useEditing()
    return (
      <PerPerson list={people(profile)}>
        {(person) => {
          const age = startAge(profile.plan, person)
          const retired = isRetired(profile.plan, person)
          const key = `${person.id}.work`
          return (
            <>
              <Choice
                id={key} label={couple(profile) ? `Is ${person.name} working?` : 'Are you working?'} value={profile.answers[key] ? (retired ? 'no' : 'yes') : undefined}
                options={[['yes', 'Working'], ['no', 'Already retired']]}
                choose={(value) =>
                  edit(key, (d) => {
                    const p = personIn(d, person.id)
                    if (value === 'no') {
                      p.retirementAge = age
                      p.salary = 0
                      for (const a of d.plan.accounts) if (a.ownerId === p.id) a.contribution = a.employerMatch = 0
                    } else if (isRetired(d.plan, p)) {
                      p.retirementAge = Math.max(67, age + 1)
                      d.answers[`${p.id}.retirementAge`] = 'assumed'
                      delete d.answers[`${p.id}.salary`]
                    }
                  })
                }
              />
              {!retired && profile.answers[key] && (
                <>
                  <NumberField
                    id={`${person.id}.salary`} label="Pay before tax" hint="Per year, including regular bonuses." value={person.salary}
                    set={(d, v) => (personIn(d, person.id).salary = v)}
                  />
                  <NumberField
                    id={`${person.id}.retirementAge`} label="Stop working at age" hint="Work ends at the start of the year you reach this age."
                    kind="whole" min={age + 1} max={90} value={person.retirementAge} set={(d, v) => (personIn(d, person.id).retirementAge = Math.round(v))}
                  />
                </>
              )}
              <NumberField
                id={`${person.id}.planToAge`} label="Plan until age" hint="Planning for a long life is the safer choice." kind="whole"
                min={Math.max(age, 60)} max={110} value={person.planToAge} set={(d, v) => (personIn(d, person.id).planToAge = Math.round(v))}
              />
            </>
          )
        }}
      </PerPerson>
    )
  },
}

function RestAreNone({ keys }: { keys: string[] }) {
  const { profile, edit } = useEditing()
  const blank = keys.filter((k) => profile.answers[k] === undefined)
  if (blank.length === 0) return null
  return (
    <button type="button" className="quiet" onClick={() => edit(blank[0]!, (d) => blank.forEach((k) => (d.answers[k] = 'none')), 'none')}>
      Mark the {blank.length} blank {blank.length === 1 ? 'answer' : 'answers'} as none
    </button>
  )
}

const balanceKeys = (p: Profile) => p.plan.accounts.map((a) => `${a.id}.balance`)
const savings: Step = {
  title: 'Savings today',
  intro: 'Add up what you hold of each kind. Estimates are fine, and you can change them at any time.',
  required: balanceKeys,
  finish(draft) {
    for (const a of draft.plan.accounts) {
      if (a.type === 'taxable' && draft.answers[`${a.id}.costBasis`] === undefined && a.balance > 0) {
        a.costBasis = a.balance * 0.7
        draft.answers[`${a.id}.costBasis`] = 'assumed'
      }
    }
  },
  Form() {
    const { profile } = useEditing()
    return (
      <>
        <PerPerson list={people(profile)}>
          {(person) =>
            ACCOUNT_TYPES.map(({ type, label, hint }) => {
              const id = accountId(person.id, type)
              const account = accountIn(profile, id)
              return (
                <div key={type}>
                  <NumberField id={`${id}.balance`} label={label} hint={hint} allowNone value={account.balance} set={(d, v) => (accountIn(d, id).balance = v)} />
                  {type === 'taxable' && account.balance > 0 && (
                    <NumberField
                      id={`${id}.costBasis`} label="What you paid for those investments" optional
                      hint="Your brokerage calls this cost basis. If you leave it blank we use 70% of the balance."
                      value={account.costBasis} set={(d, v) => (accountIn(d, id).costBasis = v)}
                    />
                  )}
                </div>
              )
            })
          }
        </PerPerson>
        <RestAreNone keys={balanceKeys(profile)} />
      </>
    )
  },
}

const contributionKeys = (p: Profile) =>
  workers(p).flatMap((person) => [
    ...ACCOUNT_TYPES.map(({ type }) => `${accountId(person.id, type)}.contribution`),
    `${accountId(person.id, 'traditional')}.employerMatch`,
  ])
const contributions: Step = {
  title: 'What you add each year',
  intro: 'Yearly amounts until you stop working. They rise with inflation.',
  required: contributionKeys,
  Form() {
    const { profile } = useEditing()
    if (workers(profile).length === 0) return <p>Nothing to add here, because nobody in this plan is working.</p>
    const amount = (account: Account, field: 'contribution' | 'employerMatch', label: string) => (
      <NumberField
        key={field + account.id} id={`${account.id}.${field}`} label={label} allowNone value={account[field]}
        set={(d, v) => (accountIn(d, account.id)[field] = v)}
      />
    )
    return (
      <>
        <PerPerson list={workers(profile)}>
          {(person) =>
            ACCOUNT_TYPES.flatMap(({ type, label }) => {
              const account = accountIn(profile, accountId(person.id, type))
              const fields = [amount(account, 'contribution', label)]
              if (type === 'traditional') fields.push(amount(account, 'employerMatch', 'Added by the employer'))
              return fields
            })
          }
        </PerPerson>
        <RestAreNone keys={contributionKeys(profile)} />
      </>
    )
  },
}

const home: Step = {
  title: 'Your home',
  required: (p) => ['housing', ...(p.plan.housing.kind === 'own' ? ['homeValue', 'loanBalance', ...(p.plan.housing.loanBalance > 0 ? ['loanRate', 'loanPayment'] : []), 'upkeep'] : p.answers['housing'] ? ['rent'] : [])],
  Form() {
    const { profile, edit } = useEditing()
    const { housing } = profile.plan
    const own = (d: Profile) => d.plan.housing as Extract<typeof housing, { kind: 'own' }>
    const months = housing.kind === 'own' && housing.loanBalance > 0 && housing.loanPayment > 0 ? monthsToPayOff(housing) : undefined
    return (
      <>
        <Choice
          id="housing" label="Do you own or rent?" value={profile.answers['housing'] && housing.kind} options={[['own', 'Own'], ['rent', 'Rent']]}
          choose={(kind) => {
            if (profile.answers['housing'] && kind === housing.kind) return
            edit('housing', (d) => {
              for (const key of ['rent', 'homeValue', 'loanBalance', 'loanRate', 'loanPayment', 'upkeep']) delete d.answers[key]
              d.plan.housing = kind === 'rent' ? { kind, rent: 0 } : { kind, homeValue: 0, loanBalance: 0, loanRate: 0, loanPayment: 0, upkeep: 0 }
            })
          }}
        />
        {housing.kind === 'rent' && profile.answers['housing'] && (
          <NumberField id="rent" label="Rent" monthly allowNone value={housing.rent} set={(d, v) => ((d.plan.housing as { rent: number }).rent = v)} />
        )}
        {housing.kind === 'own' && (
          <>
            <NumberField id="homeValue" label="What the home is worth" value={housing.homeValue} set={(d, v) => (own(d).homeValue = v)} />
            <NumberField id="loanBalance" label="Left to pay on the mortgage" allowNone value={housing.loanBalance} set={(d, v) => (own(d).loanBalance = v)} />
            {housing.loanBalance > 0 && (
              <>
                <NumberField id="loanRate" label="Mortgage rate" kind="percent" max={25} value={housing.loanRate} set={(d, v) => (own(d).loanRate = v)} />
                <NumberField
                  id="loanPayment" label="Mortgage payment" monthly value={housing.loanPayment} set={(d, v) => (own(d).loanPayment = v)}
                  hint={
                    months === null ? 'This payment is too small to ever pay off the loan.'
                    : months ? `Loan and interest only. Paid off in ${profile.plan.startYear + Math.floor((months - 1) / 12)}.`
                    : 'Loan and interest only, without tax or insurance.'
                  }
                />
              </>
            )}
            <NumberField id="upkeep" label="Property tax, insurance, dues and repairs" monthly allowNone value={housing.upkeep} set={(d, v) => (own(d).upkeep = v)} />
          </>
        )}
      </>
    )
  },
}

const spending: Step = {
  title: 'Spending',
  intro: 'In today’s prices. We add inflation for later years.',
  required: () => ['spendingNow'],
  finish(draft) {
    if (draft.answers['spendingRetired'] === undefined) {
      draft.plan.spendingRetired = draft.plan.spendingNow
      draft.answers['spendingRetired'] = 'assumed'
    }
  },
  Form() {
    const { profile } = useEditing()
    const { plan } = profile
    const working = workers(profile).length > 0
    return (
      <>
        <NumberField
          id="spendingNow" label="Household spending now" monthly hint="Leave out housing and health care, which are counted separately, and taxes and savings."
          value={plan.spendingNow}
          set={(d, v) => {
            d.plan.spendingNow = v
            if (d.answers['spendingRetired'] === 'assumed') d.plan.spendingRetired = v
          }}
        />
        <NumberField
          id="spendingRetired" label={working ? 'Household spending once retired' : 'Household spending from here on'} monthly optional
          hint="If you leave this blank we use the same amount as now." value={plan.spendingRetired} set={(d, v) => (d.plan.spendingRetired = v)}
        />
        {couple(profile) && (
          <NumberField
            id="survivorSpending" label="Spending when one of you is left" kind="percent" max={100} hint="As a share of spending together."
            value={plan.survivorSpending} set={(d, v) => (d.plan.survivorSpending = v)}
          />
        )}
        <PerPerson list={people(profile)}>
          {(person) => {
            const age = startAge(plan, person)
            const field = (key: 'healthWorking' | 'healthBeforeMedicare' | 'healthMedicare', label: string) => (
              <NumberField id={`${person.id}.${key}`} label={label} monthly allowNone value={person[key]} set={(d, v) => (personIn(d, person.id)[key] = v)} />
            )
            return (
              <>
                <h4>Health care, premiums and out of pocket</h4>
                {!isRetired(plan, person) && age < 65 && field('healthWorking', 'While working')}
                {age < 65 && person.retirementAge < 65 && field('healthBeforeMedicare', 'Retired, before Medicare at 65')}
                {field('healthMedicare', 'From 65, on Medicare')}
              </>
            )
          }}
        </PerPerson>
      </>
    )
  },
}

const socialSecurity: Step = {
  title: 'Social Security',
  intro: 'Your statement at ssa.gov/myaccount shows the monthly benefit at full retirement age.',
  required: (p) => each(people(p), ['socialSecurityMonthly']),
  Form() {
    const { profile, edit } = useEditing()
    return (
      <PerPerson list={people(profile)}>
        {(person) => {
          const id = `${person.id}.socialSecurityMonthly`
          return (
            <>
              <NumberField
                id={id} label="Monthly benefit at full retirement age" allowNone hint="In today’s dollars. Choose None if you don’t expect any."
                value={person.socialSecurityMonthly} set={(d, v) => (personIn(d, person.id).socialSecurityMonthly = v)}
              />
              {person.salary > 0 && (
                <button
                  type="button" className="quiet"
                  onClick={() => edit(id, (d) => (personIn(d, person.id).socialSecurityMonthly = Math.round(estimateSocialSecurity(person.salary, person.retirementAge))), 'assumed')}
                >
                  Estimate it from my pay
                </button>
              )}
              {profile.answers[id] !== 'none' && (
                <SelectField
                  id={`${person.id}.socialSecurityClaimAge`} label="Start benefits at age" value={String(person.socialSecurityClaimAge)}
                  hint="Starting earlier lowers the monthly amount for life. Waiting until 70 raises it."
                  options={[62, 63, 64, 65, 66, 67, 68, 69, 70].map((age) => [String(age), String(age)])}
                  set={(d, v) => (personIn(d, person.id).socialSecurityClaimAge = Number(v))}
                />
              )}
            </>
          )
        }}
      </PerPerson>
    )
  },
}

export const STEPS: Step[] = [about, work, savings, contributions, home, spending, socialSecurity]

/** Setup skips screens that have nothing to ask. */
export const stepApplies = (step: Step, profile: Profile) => step !== contributions || workers(profile).length > 0
