import { createContext, useContext, useState, type ReactNode } from 'react'
import type { Profile } from '../data/profile'

interface Editing {
  profile: Profile
  /** Changes a copy of the profile and marks `key` as answered. */
  edit(key: string, change: (draft: Profile) => void, answer?: 'given' | 'none' | 'assumed' | null): void
  /** Show which required answers are missing. */
  showMissing: boolean
}
export const EditingContext = createContext<Editing | null>(null)
export const useEditing = () => useContext(EditingContext)!

type Setter<T> = (draft: Profile, value: T) => void

function Frame({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string | false; children: ReactNode }) {
  const { profile } = useEditing()
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {profile.answers[id] === 'assumed' && <span className="assumed">Our guess</span>}
      </label>
      {children}
      {error ? <p className="error" role="alert">{error}</p> : hint && <p className="hint">{hint}</p>}
    </div>
  )
}

interface NumberProps {
  id: string
  label: string
  hint?: ReactNode
  value: number
  set: Setter<number>
  kind?: 'money' | 'percent' | 'whole'
  /** Stored per year, asked per month. */
  monthly?: boolean
  min?: number
  max?: number
  allowNone?: boolean
  optional?: boolean
}

export function NumberField({ id, label, hint, value, set, kind = 'money', monthly, min = 0, max = 1e9, allowNone, optional }: NumberProps) {
  const { profile, edit, showMissing } = useEditing()
  const [draft, setDraft] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const answer = profile.answers[id]
  const scale = monthly ? 12 : kind === 'percent' ? 0.01 : 1
  const shown = value / scale
  const text =
    answer === undefined || answer === 'none' ? ''
    : kind === 'money' ? Math.round(shown).toLocaleString('en-US')
    : String(Number(shown.toFixed(3)))

  const type = (next: string) => {
    setDraft(next)
    const clean = next.replace(/[$,%\s]/g, '')
    if (clean === '') {
      setProblem('')
      return edit(id, (d) => set(d, 0), null)
    }
    const number = Number(clean)
    if (!Number.isFinite(number)) return setProblem('Enter a number.')
    if (number < min || number > max) return setProblem(`Enter a number from ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}.`)
    setProblem('')
    edit(id, (d) => set(d, number * scale))
  }
  const missing = showMissing && !optional && answer === undefined
  return (
    <Frame id={id} label={label} hint={hint} error={problem || (missing && (allowNone ? 'Enter an amount, or choose None.' : 'This one is needed.'))}>
      <div className="entry">
        <span className="box">
          {kind === 'money' && <span aria-hidden="true">$</span>}
          <input
            id={id} inputMode="decimal" autoComplete="off" value={draft ?? text} aria-invalid={Boolean(problem || missing)}
            onFocus={(e) => e.target.select()}
            onChange={(e) => type(e.target.value)}
            onBlur={() => { setDraft(null); setProblem('') }}
          />
          {kind === 'percent' && <span aria-hidden="true">%</span>}
          {kind === 'money' && <span className="unit">{monthly ? 'a month' : ''}</span>}
        </span>
        {allowNone && (
          <button
            type="button" className="none" aria-pressed={answer === 'none'} aria-label={`${label}: none`}
            onClick={() => edit(id, (d) => set(d, 0), answer === 'none' ? null : 'none')}
          >
            None
          </button>
        )}
      </div>
    </Frame>
  )
}

export function TextField({ id, label, hint, value, set }: { id: string; label: string; hint?: string; value: string; set: Setter<string> }) {
  const { edit } = useEditing()
  return (
    <Frame id={id} label={label} hint={hint}>
      <span className="box"><input id={id} value={value} maxLength={60} autoComplete="off" onChange={(e) => edit(id, (d) => set(d, e.target.value))} /></span>
    </Frame>
  )
}

export function DateField({ id, label, hint, value, set, minYear, maxYear }: { id: string; label: string; hint?: string; value: string; set: Setter<string>; minYear: number; maxYear: number }) {
  const { edit, showMissing } = useEditing()
  const [draft, setDraft] = useState<string | null>(null)
  const inRange = (date: string) => Number(date.slice(0, 4)) >= minYear && Number(date.slice(0, 4)) <= maxYear
  const outside = Boolean(draft) && !inRange(draft!)
  const missing = showMissing && value === ''
  return (
    <Frame id={id} label={label} hint={hint} error={outside && !/^0/.test(draft!) ? `Enter a year from ${minYear} to ${maxYear}.` : missing && 'This one is needed.'}>
      <span className="box">
        <input
          id={id} type="date" value={draft ?? value} min={`${minYear}-01-01`} max={`${maxYear}-12-31`} aria-invalid={outside || missing}
          onChange={(e) => {
            setDraft(e.target.value)
            if (e.target.value && inRange(e.target.value)) edit(id, (d) => set(d, e.target.value))
          }}
          onBlur={() => setDraft(null)}
        />
      </span>
    </Frame>
  )
}

export function SelectField({ id, label, hint, value, options, set }: { id: string; label: string; hint?: string; value: string; options: [string, string][]; set: Setter<string> }) {
  const { edit, showMissing } = useEditing()
  const missing = showMissing && value === ''
  return (
    <Frame id={id} label={label} hint={hint} error={missing && 'This one is needed.'}>
      <span className="box">
        <select id={id} value={value} aria-invalid={missing} onChange={(e) => edit(id, (d) => set(d, e.target.value))}>
          {value === '' && <option value="">Choose</option>}
          {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </span>
    </Frame>
  )
}

export function Choice<T extends string>({ id, label, value, options, choose }: { id: string; label: string; value: T | undefined; options: [T, string][]; choose: (value: T) => void }) {
  const { showMissing } = useEditing()
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="choice">
        {options.map(([key, name]) => (
          <label key={key}>
            <input type="radio" name={id} checked={value === key} onChange={() => choose(key)} />
            <span>{name}</span>
          </label>
        ))}
      </div>
      {showMissing && value === undefined && <p className="error" role="alert">Choose one.</p>}
    </fieldset>
  )
}
