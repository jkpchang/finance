import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { newProfile, sampleProfile, type Profile } from '../data/profile'
import { ConflictError, openSession, withTimeout, type Session } from '../data/store'
import { arrivalProblem, arrivedToResetPassword, supabase } from '../data/supabase'
import { EditingContext } from './fields'
import { PlanView } from './PlanView'
import { Setup } from './Setup'
import { SignIn } from './SignIn'

type Saving = 'saved' | 'saving' | 'failed' | 'conflict'
const LOAD_TIMEOUT = 15_000
const SAVE_DELAY = 500
const UNDO_STEPS = 100

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loaded, setLoaded] = useState<Profile | null>(null)
  const [problem, setProblem] = useState('')
  const [sample, setSample] = useState(false)
  const [signingIn, setSigningIn] = useState(supabase !== null && arrivedToResetPassword)

  useEffect(() => {
    if (signingIn) return
    let current = true
    const open = async () => {
      const opened = await openSession()
      if (!opened) return null
      return { opened, profile: (await opened.store.load(opened.householdId)) ?? newProfile(opened.householdId) }
    }
    withTimeout(open(), LOAD_TIMEOUT, 'Your saved plan is taking too long to open.').then(
      (result) => {
        if (!current) return
        if (!result) return setSigningIn(true)
        setSession(result.opened)
        setLoaded(result.profile)
      },
      (error: Error) => current && setProblem(error.message),
    )
    return () => { current = false }
  }, [signingIn])

  if (sample) return <Workspace key="sample" initial={sampleProfile()} session={null} leaveSample={() => setSample(false)} />
  if (problem) {
    return (
      <main className="setup">
        <h1>Your plan did not open</h1>
        <p>{problem} Nothing has been changed or lost. Reload the page to try again.</p>
        <button type="button" onClick={() => setSample(true)}>Look at a made-up household</button>
      </main>
    )
  }
  if (signingIn && supabase) {
    return (
      <SignIn
        client={supabase} resetting={arrivedToResetPassword} notice={arrivalProblem}
        done={() => setSigningIn(false)} showSample={() => setSample(true)}
      />
    )
  }
  if (!session || !loaded) return <main className="setup"><p role="status">Opening your plan…</p></main>
  return <Workspace key="own" initial={loaded} session={session} showSample={() => setSample(true)} />
}

interface WorkspaceProps {
  initial: Profile
  /** Null for the sample household, which is never saved. */
  session: Session | null
  showSample?: () => void
  leaveSample?: () => void
}

function Workspace({ initial, session, showSample, leaveSample }: WorkspaceProps) {
  const [profile, setProfile] = useState(initial)
  const [past, setPast] = useState<Profile[]>([])
  const lastEdit = useRef({ key: '', at: 0 })
  /** Set when a whole plan is about to be replaced, so the history keeps the one before it. */
  const checkpoint = useRef(false)
  const saving = useSaving(profile, initial, session, checkpoint)

  const replace = useCallback((change: (draft: Profile) => void, key = '') => {
    const now = Date.now()
    // Typing in one field undoes as one change.
    const continues = key !== '' && lastEdit.current.key === key && now - lastEdit.current.at < 1500
    lastEdit.current = { key, at: now }
    if (!continues) setPast((p) => [...p.slice(1 - UNDO_STEPS), profile])
    const draft = structuredClone(profile)
    change(draft)
    setProfile(draft)
  }, [profile])

  const undo = () => {
    lastEdit.current = { key: '', at: 0 }
    setProfile(past.at(-1)!)
    setPast(past.slice(0, -1))
  }

  const restore = (restored: Profile) => {
    checkpoint.current = true
    replace((draft) => Object.assign(draft, restored, { householdId: profile.householdId }))
  }

  const editing = {
    profile,
    showMissing: false,
    edit: (key: string, change: (draft: Profile) => void, answer: 'given' | 'none' | 'assumed' | null = 'given') =>
      replace((draft) => {
        change(draft)
        if (answer === null) delete draft.answers[key]
        else draft.answers[key] = answer
      }, key),
  }
  return (
    <EditingContext.Provider value={editing}>
      <header className={saving === 'failed' || saving === 'conflict' ? 'bar unsaved' : 'bar'}>
        <span className="brand">Retirement planner</span>
        <span className="status" role="status">
          {!session ? 'Made-up household. Nothing here is saved.'
            : saving === 'conflict' ? 'Not saved. This plan was changed in another window or device.'
            : saving === 'failed' ? 'Not saved. We will try again with your next change.'
            : saving === 'saving' ? 'Saving…'
            : `Saved ${session.store.place}`}
        </span>
        {profile.setupStep === null && <button type="button" disabled={past.length === 0} onClick={undo}>Undo</button>}
        {saving === 'conflict' && <button type="button" className="primary" onClick={() => location.reload()}>Load the newer plan</button>}
        {session?.account && (
          <button type="button" title={session.account.email} disabled={saving === 'saving'} onClick={() => session.account!.signOut().finally(() => location.reload())}>
            {saving === 'saved' || saving === 'saving' ? 'Sign out' : 'Sign out without saving'}
          </button>
        )}
        {leaveSample && <button type="button" className="primary" onClick={leaveSample}>Make my own plan</button>}
      </header>
      {profile.setupStep === null ? (
        <PlanView
          session={session}
          restore={restore}
          startOver={() => restore(newProfile(profile.householdId))}
        />
      ) : (
        <Setup replace={replace} restore={restore} showSample={showSample ?? (() => {})} />
      )}
    </EditingContext.Provider>
  )
}

/** Saves the newest profile shortly after each change, one write at a time. */
function useSaving(profile: Profile, initial: Profile, session: Session | null, checkpoint: RefObject<boolean>): Saving {
  const [state, setState] = useState<Saving>('saved')
  const latest = useRef(initial)
  const written = useRef(initial)
  const busy = useRef(false)
  const conflicted = useRef(false)

  const flush = useCallback(async () => {
    if (!session || busy.current || conflicted.current) return
    busy.current = true
    try {
      while (written.current !== latest.current) {
        const next = latest.current
        const replacing = checkpoint.current
        await session.store.save(next, replacing)
        if (replacing) checkpoint.current = false
        written.current = next
      }
      setState('saved')
    } catch (error) {
      conflicted.current = error instanceof ConflictError
      setState(conflicted.current ? 'conflict' : 'failed')
    } finally {
      busy.current = false
    }
  }, [session, checkpoint])

  useEffect(() => {
    latest.current = profile
    if (!session || profile === written.current || conflicted.current) return
    setState('saving')
    const timer = setTimeout(flush, SAVE_DELAY)
    return () => clearTimeout(timer)
  }, [profile, session, flush])

  useEffect(() => {
    const leave = () => { if (document.visibilityState === 'hidden') void flush() }
    document.addEventListener('visibilitychange', leave)
    return () => document.removeEventListener('visibilitychange', leave)
  }, [flush])
  return state
}
