import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { parseProfile, type Profile } from './profile'
import { ConflictError, type ProfileStore, type Session } from './store'

const TOO_MANY_EMAILS = 'over_email_send_rate_limit'
/** Raised by `save_plan` when the stored plan is not the one being replaced. */
const CONFLICT = 'PT409'
const HISTORY_LENGTH = 50

/** Links in Supabase's emails come back with their outcome after the `#`. Read before the client clears it. */
const arrival = new URLSearchParams(typeof location === 'undefined' ? '' : location.hash.slice(1))

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key } = import.meta.env
/** Null when the app was built without a Supabase project. */
export const supabase = url && key ? createClient(url, key) : null

/** What a person arriving from an email link needs to know. */
export const arrivedToResetPassword = arrival.get('type') === 'recovery'
export const arrivalProblem = arrival.has('error') ? 'That link has expired or was already used. Ask for a new one.' : ''

export function planStore(client: SupabaseClient): ProfileStore {
  // Revisions the stored plan may be at: the last one known, plus saves whose answer never came.
  let expected: string[] = []
  return {
    place: 'to your account',
    async load(householdId) {
      const { data, error } = await client.from('plans').select('revision, data').eq('household_id', householdId).maybeSingle()
      if (error) throw new Error('Your saved plan could not be reached.')
      expected = data ? [data.revision] : []
      return data && own(parseProfile(data.data), householdId)
    },
    async save(profile, checkpoint) {
      const revision = crypto.randomUUID()
      const { error } = await client.rpc('save_plan', {
        household: profile.householdId, expected, new_revision: revision, plan: profile, checkpoint,
      })
      if (error?.code === CONFLICT) throw new ConflictError()
      if (error) {
        expected.push(revision)
        throw new Error('Your plan could not be saved.')
      }
      expected = [revision]
    },
    history: {
      async list(householdId) {
        const { data, error } = await client
          .from('plan_versions').select('id, saved_at').eq('household_id', householdId)
          .order('id', { ascending: false }).limit(HISTORY_LENGTH)
        if (error) throw new Error('Earlier versions could not be reached.')
        return data.map((row) => ({ id: row.id, savedAt: new Date(row.saved_at) }))
      },
      async load(householdId, id) {
        const { data, error } = await client
          .from('plan_versions').select('data').eq('household_id', householdId).eq('id', id).single()
        if (error) throw new Error('That version could not be reached.')
        return own(parseProfile(data.data), householdId)
      },
    },
  }
}

const own = (profile: Profile, householdId: string): Profile => ({ ...profile, householdId })

/** The signed-in person's session, or null if they need to sign in. */
export async function openSupabaseSession(client: SupabaseClient): Promise<Session | null> {
  const { data: { session } } = await client.auth.getSession()
  if (!session) return null
  const { data: householdId, error } = await client.rpc('open_household')
  if (error) throw new Error('Your account could not be reached.')
  return {
    householdId,
    store: planStore(client),
    account: {
      email: session.user.email ?? '',
      async signOut() {
        // Signing out here leaves other devices signed in.
        await client.auth.signOut({ scope: 'local' })
      },
    },
  }
}

/** Sign-in steps. Each one throws an Error with a message to show. */
export const signInSteps = (client: SupabaseClient) => {
  const here = () => location.origin + location.pathname
  const check = (error: { code?: string; message: string } | null) => {
    if (!error) return
    if (error.code === 'invalid_credentials') throw new Error('That email and password do not match an account.')
    if (error.code === 'email_not_confirmed') throw new Error('Open the link in the email we sent you first, then sign in.')
    if (error.code === 'signup_disabled') throw new Error('New accounts are turned off for this app.')
    if (error.code === TOO_MANY_EMAILS) throw new Error('Too many emails were sent. Wait an hour and try again.')
    throw new Error(error.message)
  }
  return {
    async signIn(email: string, password: string) {
      check((await client.auth.signInWithPassword({ email, password })).error)
    },
    /** True if the account is ready, false if an emailed link has to be opened first. */
    async createAccount(email: string, password: string) {
      const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: here() } })
      check(error)
      return data.session !== null
    },
    async sendReset(email: string) {
      check((await client.auth.resetPasswordForEmail(email, { redirectTo: here() })).error)
    },
    async setPassword(password: string) {
      check((await client.auth.updateUser({ password })).error)
    },
  }
}
