import type { SupabaseClient } from '@supabase/supabase-js'
import { useState, type FormEvent } from 'react'
import { signInSteps } from '../data/supabase'

type Mode = 'sign in' | 'create' | 'forgot' | 'reset'
const MIN_PASSWORD = 12
const TITLES: Record<Mode, string> = {
  'sign in': 'Sign in to your plan', create: 'Create your account', forgot: 'Reset your password', reset: 'Choose a new password',
}
const ACTIONS: Record<Mode, string> = { 'sign in': 'Sign in', create: 'Create account', forgot: 'Email me a link', reset: 'Save password' }

interface SignInProps {
  client: SupabaseClient
  /** The person arrived from a password reset email. */
  resetting: boolean
  notice: string
  done: () => void
  showSample: () => void
}

export function SignIn({ client, resetting, notice, done, showSample }: SignInProps) {
  const [mode, setMode] = useState<Mode>(resetting ? 'reset' : 'sign in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState(notice)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const choosing = mode === 'create' || mode === 'reset'

  const change = (next: Mode) => {
    setMode(next)
    setPassword('')
    setProblem('')
    setMessage('')
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    setMessage('')
    const steps = signInSteps(client)
    try {
      if (mode === 'forgot') {
        await steps.sendReset(email)
        setMessage('If that address has an account, a link is on its way.')
      } else if (mode === 'create' && !(await steps.createAccount(email, password))) {
        setMessage('Check your email and open the link to finish. You can close this page.')
      } else {
        if (mode === 'sign in') await steps.signIn(email, password)
        if (mode === 'reset') await steps.setPassword(password)
        done()
      }
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="setup">
      <h1>{TITLES[mode]}</h1>
      <form onSubmit={submit}>
        {mode !== 'reset' && (
          <div className="field">
            <label htmlFor="email">Email</label>
            <div className="box"><input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          </div>
        )}
        {mode !== 'forgot' && (
          <div className="field">
            <label htmlFor="password">Password</label>
            <div className="box">
              <input
                id="password" type="password" required minLength={choosing ? MIN_PASSWORD : undefined}
                autoComplete={choosing ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {choosing && <p className="hint">At least {MIN_PASSWORD} characters, and not one you use anywhere else.</p>}
          </div>
        )}
        {problem && <p className="error" role="alert">{problem}</p>}
        {message && <p role="status">{message}</p>}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>{ACTIONS[mode]}</button>
          {mode === 'sign in' && <button type="button" onClick={() => change('create')}>Create an account</button>}
          {(mode === 'create' || mode === 'forgot') && <button type="button" onClick={() => change('sign in')}>Back to sign in</button>}
        </div>
      </form>
      <p className="aside">
        {mode === 'sign in' && <><button type="button" className="link" onClick={() => change('forgot')}>Forgot your password?</button><br /></>}
        <button type="button" className="link" onClick={showSample}>Look around with a made-up household</button>
      </p>
    </main>
  )
}
