-- =====================================================================
-- Spotly — Phase 7: Post Likes Table, Indexes, RLS Policies & Grants
-- Safe additive migration: run in Supabase SQL Editor after 01 & 02
-- =====================================================================

-- 1. Post Likes Table (one like per user per post)
create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index if not exists idx_post_likes_user
  on public.post_likes (user_id, created_at desc);

-- 2. Enable Row Level Security
alter table public.post_likes enable row level security;

-- 3. Access Policies
-- Visitors (anon) and signed-in users (authenticated) can read likes on public posts
drop policy if exists "Anyone can view likes on public posts" on public.post_likes;
create policy "Anyone can view likes on public posts"
  on public.post_likes
  for select
  to anon, authenticated
  using (
    auth.uid() = user_id
    or exists (
      select 1
      from public.posts p
      where p.id = post_id
        and ((p.is_public = true and p.is_deleted = false) or p.user_id = auth.uid())
    )
  );

-- Only signed-in users can add their own like on accessible posts
drop policy if exists "Users can add own post likes" on public.post_likes;
create policy "Users can add own post likes"
  on public.post_likes
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.posts p
      where p.id = post_id
        and ((p.is_public = true and p.is_deleted = false) or p.user_id = auth.uid())
    )
  );

-- Only signed-in users can remove their own like
drop policy if exists "Users can remove own post likes" on public.post_likes;
create policy "Users can remove own post likes"
  on public.post_likes
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- 4. Table Privileges
revoke insert, update, delete, truncate on public.post_likes from public, anon;
revoke update, truncate on public.post_likes from public, authenticated;
grant select on public.post_likes to anon, authenticated;
grant insert, delete on public.post_likes to authenticated;

-- Refresh PostgREST schema cache so posts <-> post_likes relation works immediately
notify pgrst, 'reload schema';
