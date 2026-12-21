import { useEffect, useRef, useState } from 'react'
import type { Profile } from '../data/profile'
import { Restore } from './Backup'
import { EditingContext, useEditing } from './fields'
import { STEPS, stepApplies } from './steps'

interface SetupProps {
  replace: (change: (draft: Profile) => void) => void
  restore: (profile: Profile) => void
  showSample: () => void
}

export function Setup({ replace, restore, showSample }: SetupProps) {
  const editing = useEditing()
  const { profile } = editing
  const [showMissing, setShowMissing] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const index = Math.min(profile.setupStep ?? 0, STEPS.length - 1)
  const step = STEPS[index]!
  const steps = STEPS.filter((s) => stepApplies(s, profile))
  const position = steps.indexOf(step)
  const last = position === steps.length - 1
  const missing = step.required(profile).filter((key) => profile.answers[key] === undefined)

  const shown = useRef(index)
  useEffect(() => {
    if (shown.current === index) return
    shown.current = index
    window.scrollTo(0, 0)
    heading.current?.focus()
  }, [index])

  const go = (to: number | null) => {
    setShowMissing(false)
    replace((draft) => {
      if (to === null || to > index) step.finish?.(draft)
      draft.setupStep = to
    })
  }
  const next = () => {
    if (missing.length > 0) {
      setShowMissing(true)
      document.getElementById(missing[0]!)?.focus()
    } else {
      go(last ? null : STEPS.indexOf(steps[position + 1]!))
    }
  }
  return (
    <main className="setup">
      <div className="progress" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={position + 1} aria-label="Setup progress">
        {steps.map((s, i) => <span key={s.title} className={i <= position ? 'done' : ''} />)}
      </div>
      <h1 ref={heading} tabIndex={-1}>{step.title}</h1>
      {step.intro && <p className="intro">{step.intro}</p>}
      <form noValidate onSubmit={(e) => { e.preventDefault(); next() }}>
        <EditingContext.Provider value={{ ...editing, showMissing }}>
          <step.Form key={step.title} />
        </EditingContext.Provider>
        <div className="actions">
          {position > 0 && <button type="button" onClick={() => go(STEPS.indexOf(steps[position - 1]!))}>Back</button>}
          <button type="submit" className="primary">{last ? 'See my plan' : 'Next'}</button>
        </div>
      </form>
      {position === 0 && (
        <>
          <p className="aside">
            {steps.length} short steps. Never enter account numbers or passwords.{' '}
            <button type="button" className="link" onClick={showSample}>Look around with a made-up household first</button>
          </p>
          <details>
            <summary>I have a backup of my plan</summary>
            <div className="section"><Restore restore={restore} /></div>
          </details>
        </>
      )}
    </main>
  )
}
