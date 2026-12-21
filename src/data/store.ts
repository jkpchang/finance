import { parseProfile, type Profile } from './profile'
import { openSupabaseSession, supabase } from './supabase'

/**
 * Where profiles are kept. Every read and write names a household, so a server-backed store
 * for many customers can replace these without changes elsewhere.
 */
export interface ProfileStore {
  /** Shown to the person, to say where their data lives. */
  place: string
  load(householdId: string): Promise<Profile | null>
  /** `checkpoint` keeps the plan being replaced as its own entry, in stores that have a history. */
  save(profile: Profile, checkpoint: boolean): Promise<void>
  history?: {
    /** Newest first. */
    list(householdId: string): Promise<Version[]>
    load(householdId: string, id: number): Promise<Profile>
  }
}

export interface Version {
  id: number
  savedAt: Date
}

/** The stored plan was changed somewhere else since this one was opened, so it was not replaced. */
export class ConflictError extends Error {}

export interface Session {
  householdId: string
  store: ProfileStore
  /** Present when the person signed in to this app. */
  account?: { email: string; signOut(): Promise<void> }
}

/** The parts of the claude.ai page API used here. */
interface Snapshot {
  exists: boolean
  data(): unknown
  metadata?: { fromCache?: boolean }
}
interface HostDatabase {
  doc(path: string): { get(): Promise<Snapshot>; set(value: object): Promise<unknown> }
}
interface Host {
  use(name: 'db'): Promise<HostDatabase | null>
  use(name: 'user'): Promise<{ id(): Promise<string | null> } | null>
}
declare global {
  interface Window {
    claude?: Partial<Host>
  }
}

const browserStore: ProfileStore = {
  place: 'in this browser only',
  async load(householdId) {
    const text = localStorage.getItem(browserKey(householdId))
    return text === null ? null : parseProfile(JSON.parse(text))
  },
  async save(profile) {
    localStorage.setItem(browserKey(profile.householdId), JSON.stringify(profile))
  },
}
const browserKey = (householdId: string) => `retirement-planner/households/${householdId}/profile`

/** Private per-person storage when the app is opened as a claude.ai page. */
const hostedStore = (db: HostDatabase): ProfileStore => {
  // `data/users/<id>/` can be read only by that person, not even by the page's owner.
  const doc = (householdId: string) => db.doc(`data/users/${householdId}/profile`)
  return {
    place: 'privately in your Claude account',
    async load(householdId) {
      const snapshot = await doc(householdId).get()
      if (snapshot.exists) return parseProfile(snapshot.data())
      // An empty cached answer does not prove that nothing is stored.
      if (snapshot.metadata?.fromCache) throw new Error('Your saved plan could not be reached.')
      return null
    },
    async save(profile) {
      await doc(profile.householdId).set(profile)
    },
  }
}

/** Null means the person has to sign in first. */
export async function openSession(): Promise<Session | null> {
  const host = window.claude
  if (host?.use) {
    const [db, user] = await Promise.all([(host as Host).use('db'), (host as Host).use('user')])
    const id = await user?.id()
    if (!db || !id) throw new Error('Your saved plan could not be reached.')
    return { householdId: id, store: hostedStore(db) }
  }
  if (supabase) return openSupabaseSession(supabase)
  return { householdId: 'local', store: browserStore }
}

export function withTimeout<T>(promise: Promise<T>, milliseconds: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), milliseconds)
    promise.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}
