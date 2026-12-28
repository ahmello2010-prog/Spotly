-- =====================================================================
-- Spotly — Phase 3: User Profiles Table, Trigger, RLS & Avatars Storage
-- Safe additive migration: run in Supabase SQL Editor.
-- =====================================================================

-- 1. User Profiles Table (Public display data linked to auth.users)
create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 50),
  username text not null unique check (username ~ '^[a-z0-9_]{3,24}$'),
  avatar_url text,
  bio text check (bio is null or char_length(bio) <= 240),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_profiles_username on public.profiles (username);

alter table public.profiles enable row level security;

-- Public & authenticated users can read public profile info (never exposes email)
drop policy if exists "Public can read profiles" on public.profiles;
create policy "Public can read profiles"
  on public.profiles
  for select
  to anon, authenticated
  using (true);

-- Users can only insert their own profile row
drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Users can only update their own profile row
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2. Auto-create Profile on User Sign-Up (Trigger on auth.users)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_display text;
  v_base text;
  v_username text;
begin
  v_display := left(
    btrim(
      coalesce(
        nullif(new.raw_user_meta_data->>'display_name', ''),
        nullif(new.raw_user_meta_data->>'full_name', ''),
        nullif(new.raw_user_meta_data->>'name', ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        'مستكشف Spotly'
      )
    ),
    50
  );

  v_base := regexp_replace(
    lower(coalesce(nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'user')),
    '[^a-z0-9_]',
    '_',
    'g'
  );
  v_base := trim(both '_' from regexp_replace(v_base, '_+', '_', 'g'));
  if char_length(v_base) < 3 then
    v_base := 'spotly';
  end if;
  v_base := left(v_base, 14);
  v_username := v_base || '_' || substr(replace(new.id::text, '-', ''), 1, 6);

  insert into public.profiles (user_id, display_name, username, avatar_url)
  values (
    new.id,
    v_display,
    v_username,
    nullif(btrim(coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture', '')), '')
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- Backfill profiles for any already-registered users
insert into public.profiles (user_id, display_name, username)
select
  u.id,
  left(coalesce(nullif(u.raw_user_meta_data->>'display_name', ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'مستكشف Spotly'), 50),
  'spotly_' || substr(replace(u.id::text, '-', ''), 1, 8)
from auth.users u
where not exists (
  select 1 from public.profiles p where p.user_id = u.id
)
on conflict do nothing;

-- 3. Storage Bucket for User Avatars (owner-scoped write/delete)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  3145728,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 3145728,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Public can view avatars" on storage.objects;
create policy "Public can view avatars"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'avatars');

drop policy if exists "Users can upload own avatar" on storage.objects;
create policy "Users can upload own avatar"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

drop policy if exists "Users can update own avatar" on storage.objects;
create policy "Users can update own avatar"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can delete own avatar" on storage.objects;
create policy "Users can delete own avatar"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 4. Explicit Table Grants
grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;
