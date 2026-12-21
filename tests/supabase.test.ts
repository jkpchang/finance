import { createClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'
import { newProfile } from '../src/data/profile'
import { ConflictError } from '../src/data/store'
import { planStore } from '../src/data/supabase'

/** A server that answers saves as told and records what it was sent. */
function server(answers: Response[]) {
  const sent: { expected: string[]; new_revision: string; checkpoint: boolean }[] = []
  const client = createClient('https://example.test', 'key', {
    auth: { persistSession: false },
    global: {
      fetch: async (_url, init) => {
        sent.push(JSON.parse(String(init!.body)))
        return answers.shift()!
      },
    },
  })
  return { store: planStore(client), sent }
}
const saved = () => new Response(null, { status: 204 })
const lost = () => new Response('{"message":"gateway timeout"}', { status: 504 })
const conflict = () => new Response('{"code":"PT409","message":"changed"}', { status: 409 })
const plan = newProfile('h1')

it('replaces the plan it last saved', async () => {
  const { store, sent } = server([saved(), saved()])
  await store.save(plan, false)
  await store.save(plan, true)
  expect(sent.map((s) => s.expected)).toEqual([[], [sent[0]!.new_revision]])
  expect(sent.map((s) => s.checkpoint)).toEqual([false, true])
})

it('does not mistake its own unanswered save for someone else’s change', async () => {
  const { store, sent } = server([saved(), lost(), saved(), saved()])
  await store.save(plan, false)
  await expect(store.save(plan, false)).rejects.toThrow('could not be saved')
  await store.save(plan, false)
  expect(sent[2]!.expected).toEqual([sent[0]!.new_revision, sent[1]!.new_revision])
  await store.save(plan, false)
  expect(sent[3]!.expected).toEqual([sent[2]!.new_revision])
})

it('reports a change made somewhere else', async () => {
  const { store } = server([conflict()])
  await expect(store.save(plan, false)).rejects.toBeInstanceOf(ConflictError)
})
