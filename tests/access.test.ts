import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from './database'

const TABLES = ['households', 'household_members', 'plans', 'plan_versions']
let database: Awaited<ReturnType<typeof openDatabase>>
let ann: string, bob: string, annHome: string, bobHome: string

const open = async (user: string) => (await database.as<{ id: string }>(user, 'select public.open_household() as id'))[0]!.id
const save = (user: string | null, household: string, expected: string[], revision: string, plan: object, checkpoint = false) =>
  database.as(user, 'select public.save_plan($1, $2, $3, $4, $5)', [household, expected, revision, plan, checkpoint])
const versions = (user: string) =>
  database.as<{ data: { n: number } }>(user, 'select data from public.plan_versions order by id').then((rows) => rows.map((r) => r.data.n))

beforeEach(async () => {
  database = await openDatabase()
  ann = await database.addUser('ann@example.com')
  bob = await database.addUser('bob@example.com')
  annHome = await open(ann)
  bobHome = await open(bob)
}, 60_000)

describe('households', () => {
  it('are created once per person and kept apart', async () => {
    expect(await open(ann)).toBe(annHome)
    expect(bobHome).not.toBe(annHome)
  })

  it('cannot read each other', async () => {
    await save(ann, annHome, [], randomUUID(), { n: 1 })
    await save(bob, bobHome, [], randomUUID(), { n: 2 })
    for (const table of TABLES) {
      const key = table === 'households' ? 'id' : 'household_id'
      const rows = await database.as<{ home: string }>(ann, `select ${key} as home from public.${table}`)
      expect(rows, table).toEqual([{ home: annHome }])
      expect(await database.as(ann, `select * from public.${table} where ${key} = $1`, [bobHome]), table).toEqual([])
    }
  })

  it('cannot save to each other', async () => {
    const revision = randomUUID()
    await save(bob, bobHome, [], revision, { n: 2 })
    await expect(save(ann, bobHome, [revision], randomUUID(), { n: 9 })).rejects.toThrow('another household')
    expect(await versions(bob)).toEqual([2])
  })

  it('cannot be changed except by saving a plan', async () => {
    await save(ann, annHome, [], randomUUID(), { n: 1 })
    for (const table of TABLES) {
      await expect(database.as(ann, `delete from public.${table}`), table).rejects.toThrow('permission denied')
      await expect(database.as(ann, `insert into public.${table} default values`), table).rejects.toThrow('permission denied')
    }
    await expect(database.as(ann, `insert into public.household_members (household_id, user_id) values ($1, $2)`, [bobHome, ann])).rejects.toThrow('permission denied')
    await expect(database.as(ann, `update public.plans set data = '{}'`)).rejects.toThrow('permission denied')
    await expect(database.as(ann, `update public.plan_versions set data = '{}'`)).rejects.toThrow('permission denied')
  })

  it('are closed to visitors who have not signed in', async () => {
    for (const table of TABLES) {
      await expect(database.as(null, `select * from public.${table}`), table).rejects.toThrow('permission denied')
    }
    await expect(database.as(null, 'select public.open_household()')).rejects.toThrow('permission denied')
    await expect(save(null, annHome, [], randomUUID(), {})).rejects.toThrow('permission denied')
  })
})

describe('saving a plan', () => {
  it('refuses to overwrite a change made somewhere else', async () => {
    const [first, laptop, phone] = [randomUUID(), randomUUID(), randomUUID()]
    await save(ann, annHome, [], first, { n: 1 })
    await save(ann, annHome, [first], laptop, { n: 2 })
    await expect(save(ann, annHome, [first], phone, { n: 3 })).rejects.toMatchObject({ code: 'PT409' })
    // The phone had not loaded any plan at all.
    await expect(save(ann, annHome, [], phone, { n: 3 })).rejects.toMatchObject({ code: 'PT409' })
    expect(await versions(ann)).toEqual([2])
  })

  it('groups edits close together, and starts a new entry when asked or after ten minutes', async () => {
    const [a, b, c, d] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
    await save(ann, annHome, [], a, { n: 1 })
    await save(ann, annHome, [a], b, { n: 2 })
    expect(await versions(ann)).toEqual([2])
    await save(ann, annHome, [b], c, { n: 3 }, true)
    expect(await versions(ann)).toEqual([2, 3])
    await database.db.exec(`update public.plan_versions set started_at = started_at - interval '11 minutes'`)
    await save(ann, annHome, [c], d, { n: 4 })
    expect(await versions(ann)).toEqual([2, 3, 4])
  })

  it('refuses anything that is not a plan-sized object', async () => {
    await expect(save(ann, annHome, [], randomUUID(), [1])).rejects.toThrow('check constraint')
    await expect(save(ann, annHome, [], randomUUID(), { n: 'x'.repeat(1_000_001) })).rejects.toThrow('check constraint')
  })
})
