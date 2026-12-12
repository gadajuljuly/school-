-- Run this once in the Supabase SQL Editor (safe to re-run).
--
-- עודפים: leftover material from the projects - items a worker has, or
-- that sit in the warehouse, with photos. One shared list per team: the
-- team's owner (team_roles.owner_phone) and everyone on that team see,
-- add, edit, take and delete its items. A user with no team has a list of
-- their own. auth.jwt() ->> 'phone_number' is the signed-in phone, as in
-- enable_rls_custom_auth.sql.

create table if not exists surplus_items (
  id uuid primary key default gen_random_uuid(),
  owner_phone text not null,          -- whose list (the team's owner)
  data jsonb not null default '{}'::jsonb, -- name, qty, unit, location, photos, history...
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text
);
create index if not exists surplus_items_owner on surplus_items (owner_phone);
alter table surplus_items enable row level security;

-- the list's owner, or anyone on the owner's team (any role)
create or replace function is_surplus_member(p_owner text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(auth.jwt() ->> 'phone_number', '') <> ''
    and (p_owner = auth.jwt() ->> 'phone_number'
      or exists (
        select 1 from team_roles t
        where t.owner_phone = p_owner
          and t.phone = auth.jwt() ->> 'phone_number'));
$$;

drop policy if exists "the team manages its surplus" on surplus_items;
create policy "the team manages its surplus"
  on surplus_items for all
  using (is_surplus_member(owner_phone))
  with check (is_surplus_member(owner_phone));

-- the items' photos: project-files/surplus/<owner phone digits>/...
drop policy if exists "the team manages its surplus photos" on storage.objects;
create policy "the team manages its surplus photos"
  on storage.objects for all
  using (
    bucket_id = 'project-files'
    and (storage.foldername(name))[1] = 'surplus'
    and is_surplus_member('+' || (storage.foldername(name))[2])
  )
  with check (
    bucket_id = 'project-files'
    and (storage.foldername(name))[1] = 'surplus'
    and is_surplus_member('+' || (storage.foldername(name))[2])
  );
