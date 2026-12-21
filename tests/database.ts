import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'

/** The parts of a Supabase project the migrations rely on, with its older, more open default grants. */
const SUPABASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`

/** An in-memory Postgres with every migration applied. */
export async function openDatabase() {
  const db = new PGlite()
  await db.exec(SUPABASE)
  const folder = new URL('../supabase/migrations/', import.meta.url)
  for (const file of readdirSync(folder).sort()) await db.exec(readFileSync(new URL(file, folder), 'utf8'))
  return {
    db,
    async addUser(email: string) {
      const { rows } = await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [email])
      return rows[0]!.id
    },
    /** Runs one statement as the API would for this person, or for a visitor if null. */
    as<T = Record<string, unknown>>(userId: string | null, sql: string, values: unknown[] = []): Promise<T[]> {
      return db.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ''])
        await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`)
        return (await tx.query<T>(sql, values)).rows
      })
    },
  }
}
