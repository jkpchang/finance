-- Households, who belongs to them, their plan, and the plan's history.
--
-- People can only read these tables, and only their own household's rows. Every write goes
-- through the two functions at the end, so history cannot be rewritten from a browser.

create table public.households (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index on public.household_members (user_id);

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  -- One plan each for now. Drop `unique` when scenarios are stored.
  household_id uuid not null unique references public.households on delete cascade,
  -- Changes with every save, so a save from an out-of-date screen can be refused.
  revision uuid not null,
  -- The whole plan, in the shape of `Profile` in src/data/profile.ts.
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 1000000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null
);
create index on public.plans (updated_by);

create table public.plan_versions (
  id bigint generated always as identity primary key,
  plan_id uuid not null references public.plans on delete cascade,
  household_id uuid not null references public.households on delete cascade,
  data jsonb not null,
  started_at timestamptz not null default now(),
  saved_at timestamptz not null default now(),
  saved_by uuid references auth.users on delete set null
);
create index on public.plan_versions (plan_id, id desc);
create index on public.plan_versions (household_id, id desc);
create index on public.plan_versions (saved_by);

-- Not exposed through the API.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Looks up membership without the access rules, which would otherwise call themselves.
create function private.my_households() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select household_id from public.household_members where user_id = (select auth.uid()) $$;
revoke all on function private.my_households() from public;
grant execute on function private.my_households() to authenticated;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.plans enable row level security;
alter table public.plan_versions enable row level security;

create policy "Members read their household" on public.households
  for select to authenticated using (id in (select private.my_households()));
create policy "Members read who is in their household" on public.household_members
  for select to authenticated using (household_id in (select private.my_households()));
create policy "Members read their plan" on public.plans
  for select to authenticated using (household_id in (select private.my_households()));
create policy "Members read their plan's history" on public.plan_versions
  for select to authenticated using (household_id in (select private.my_households()));

-- Some projects grant everything on new tables, so start from nothing.
revoke all on public.households, public.household_members, public.plans, public.plan_versions
  from public, anon, authenticated;
grant select on public.households, public.household_members, public.plans, public.plan_versions
  to authenticated;

-- The signed-in person's household, created the first time they ask.
create function public.open_household() returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  found_id uuid;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  -- Two tabs opening at once must not create two households.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  select household_id into found_id from public.household_members
    where user_id = me order by joined_at, household_id limit 1;
  if found_id is null then
    insert into public.households default values returning id into found_id;
    insert into public.household_members (household_id, user_id) values (found_id, me);
  end if;
  return found_id;
end $$;

-- Saves the plan and its history.
--
-- `expected` lists the revisions the caller may be replacing: the one it last loaded or saved,
-- plus any save it never heard back from. If the stored plan is none of these, someone else has
-- changed it, and the save is refused with PT409 (HTTP 409).
--
-- Edits close together share one history entry. A new entry starts after ten minutes, when
-- another person saves, or when `checkpoint` is set, as it is before replacing a whole plan.
create function public.save_plan(household uuid, expected uuid[], new_revision uuid, plan jsonb, checkpoint boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  stored public.plans;
  latest public.plan_versions;
begin
  if me is null or not exists (
    select from public.household_members m where m.household_id = household and m.user_id = me
  ) then
    raise exception 'This plan belongs to another household.' using errcode = '42501';
  end if;
  perform from public.households h where h.id = household for update;

  select * into stored from public.plans p where p.household_id = household;
  if stored.id is null then
    insert into public.plans (household_id, revision, data, updated_by)
      values (household, new_revision, plan, me) returning * into stored;
  elsif stored.revision = any (expected) then
    update public.plans p set revision = new_revision, data = plan, updated_at = now(), updated_by = me
      where p.id = stored.id;
  else
    raise exception 'The plan was changed somewhere else.' using errcode = 'PT409';
  end if;

  select * into latest from public.plan_versions v where v.plan_id = stored.id order by v.id desc limit 1;
  if latest.id is null or checkpoint or latest.saved_by is distinct from me
    or latest.started_at < now() - interval '10 minutes' then
    insert into public.plan_versions (plan_id, household_id, data, saved_by) values (stored.id, household, plan, me);
  else
    update public.plan_versions v set data = plan, saved_at = now() where v.id = latest.id;
  end if;
end $$;

revoke all on function public.open_household() from public, anon, authenticated;
revoke all on function public.save_plan(uuid, uuid[], uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.open_household() to authenticated;
grant execute on function public.save_plan(uuid, uuid[], uuid, jsonb, boolean) to authenticated;
