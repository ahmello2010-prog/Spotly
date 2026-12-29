-- =====================================================================
-- Spotly — Phase 14: Comment Likes & Comment-Like Notifications
-- Covers:
--   1) comment_likes table (one like per user per comment) + RLS & grants
--   2) Extend user_notifications.type to include 'comment_like'
--   3) Automatic trigger _notify_on_comment_like (in-app bell + Web Push)
-- Safe additive migration: run in Supabase SQL Editor after 01, 02, 13.
-- =====================================================================

-- 1. Comment Likes Table (one like per user per comment)
create table if not exists public.comment_likes (
  comment_id uuid not null references public.post_comments (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create index if not exists idx_comment_likes_user
  on public.comment_likes (user_id, created_at desc);

-- 2. Enable Row Level Security
alter table public.comment_likes enable row level security;

-- Visitors (anon) and signed-in users can read likes on published comments (or own comments/likes)
drop policy if exists "Anyone can view likes on published comments" on public.comment_likes;
create policy "Anyone can view likes on published comments"
  on public.comment_likes
  for select
  to anon, authenticated
  using (
    auth.uid() = user_id
    or exists (
      select 1
      from public.post_comments c
      join public.posts p on p.id = c.post_id
      where c.id = comment_id
        and p.is_deleted = false
        and (
          (c.status = 'published' and (p.is_public = true or p.user_id = auth.uid()))
          or c.user_id = auth.uid()
          or public.is_admin()
        )
    )
  );

-- Only signed-in users can like published comments on accessible posts
drop policy if exists "Users can add own comment likes" on public.comment_likes;
create policy "Users can add own comment likes"
  on public.comment_likes
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and exists (
      select 1
      from public.post_comments c
      join public.posts p on p.id = c.post_id
      where c.id = comment_id
        and c.status = 'published'
        and p.is_deleted = false
        and (p.is_public = true or p.user_id = auth.uid())
    )
  );

-- Only signed-in users can remove their own comment like
drop policy if exists "Users can remove own comment likes" on public.comment_likes;
create policy "Users can remove own comment likes"
  on public.comment_likes
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- 3. Table Privileges
revoke insert, update, delete, truncate on public.comment_likes from public, anon;
revoke update, truncate on public.comment_likes from public, authenticated;
grant select on public.comment_likes to anon, authenticated;
grant insert, delete on public.comment_likes to authenticated;

-- 4. Allow 'comment_like' in user_notifications.type
alter table public.user_notifications
  drop constraint if exists user_notifications_type_check;

alter table public.user_notifications
  add constraint user_notifications_type_check
  check (type in ('comment', 'like', 'comment_like', 'follow', 'place_approved'));

-- 5. Automatic Notification Trigger on Comment Likes (SECURITY DEFINER)
create or replace function public._notify_on_comment_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_comment_owner uuid;
  v_post_id uuid;
  v_comment_status text;
  v_excerpt text;
  v_actor_name text;
begin
  if tg_op = 'DELETE' then
    delete from public.user_notifications
    where type = 'comment_like'
      and actor_id = old.user_id
      and comment_id = old.comment_id
      and is_read = false;
    return old;
  end if;

  select
    c.user_id,
    c.post_id,
    c.status,
    left(btrim(coalesce(c.body, '')), 100)
  into v_comment_owner, v_post_id, v_comment_status, v_excerpt
  from public.post_comments c
  join public.posts p on p.id = c.post_id
  where c.id = new.comment_id
    and p.is_deleted = false;

  if v_comment_owner is null or v_comment_status <> 'published' or v_comment_owner = new.user_id then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.display_name), ''), '@' || pr.username, 'مستكشف Spotly')
  into v_actor_name
  from public.profiles pr
  where pr.user_id = new.user_id;

  v_actor_name := coalesce(v_actor_name, 'مستكشف Spotly');

  delete from public.user_notifications
  where user_id = v_comment_owner
    and actor_id = new.user_id
    and type = 'comment_like'
    and comment_id = new.comment_id;

  insert into public.user_notifications (
    user_id,
    actor_id,
    type,
    post_id,
    comment_id,
    title,
    body,
    link_url
  )
  values (
    v_comment_owner,
    new.user_id,
    'comment_like',
    v_post_id,
    new.comment_id,
    left(v_actor_name, 50) || ' أُعجب بتعليقك',
    nullif(v_excerpt, ''),
    'post.html?id=' || v_post_id::text || '&comment=' || new.comment_id::text
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_comment_like on public.comment_likes;
create trigger trg_notify_comment_like
  after insert or delete on public.comment_likes
  for each row
  execute function public._notify_on_comment_like();

notify pgrst, 'reload schema';
