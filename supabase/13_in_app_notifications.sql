-- =====================================================================
-- Spotly — Phase 13: In-App Interaction Notifications (Bell Center)
-- Covers:
--   1) Comments on user's posts (published directly or approved by admin)
--   2) Likes on user's posts
--   3) New interested users (user_follows -> اهتم بصفحتك)
--   4) Approval of a place submitted by the user (place_submissions)
--   5) Web Push delivery tracking (push_sent_at) + push_subscriptions.user_id link
-- Safe additive migration: run in Supabase SQL Editor.
-- =====================================================================

-- 1. Track optional authenticated submitter on place_submissions
alter table public.place_submissions
  add column if not exists submitted_by uuid references auth.users (id) on delete set null;

create index if not exists idx_place_submissions_submitted_by
  on public.place_submissions (submitted_by, created_at desc);

-- Update submit_place_request (preserving exact signature) to record auth.uid() when signed in
create or replace function public.submit_place_request(
  p_name_ar text,
  p_name_en text default null,
  p_category text default null,
  p_governorate_id text default null,
  p_governorate_name text default null,
  p_area_id text default null,
  p_area_name text default null,
  p_address text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_phone text default null,
  p_website text default null,
  p_opening_hours text default null,
  p_images text[] default '{}',
  p_client_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_name_ar text := left(btrim(coalesce(p_name_ar, '')), 140);
  v_name_en text := nullif(left(btrim(coalesce(p_name_en, '')), 140), '');
  v_category text := case when btrim(coalesce(p_category, '')) = 'theatre' then 'theater' else btrim(coalesce(p_category, '')) end;
  v_gov_id text := left(btrim(coalesce(p_governorate_id, '')), 60);
  v_gov_name text := left(btrim(coalesce(p_governorate_name, '')), 80);
  v_area_id text := left(btrim(coalesce(p_area_id, '')), 80);
  v_area_name text := left(btrim(coalesce(p_area_name, '')), 100);
  v_address text := left(btrim(coalesce(p_address, '')), 400);
  v_phone text := left(btrim(coalesce(p_phone, '')), 30);
  v_website text := nullif(left(btrim(coalesce(p_website, '')), 300), '');
  v_hours text := nullif(left(btrim(coalesce(p_opening_hours, '')), 200), '');
  v_images text[];
  v_hash text;
  v_tracking text;
  v_id uuid;
  v_created timestamptz;
begin
  if v_name_ar = '' or v_address = '' or v_phone = '' or v_gov_id = '' or v_area_id = '' then
    raise exception 'يرجى استكمال جميع الحقول المطلوبة';
  end if;

  if v_category not in ('restaurant', 'cafe', 'cafe_complex', 'park', 'cinema', 'theater', 'mall', 'entertainment', 'attraction', 'sports') then
    raise exception 'التصنيف غير صالح';
  end if;

  if p_lat is null or p_lng is null or p_lat < -90 or p_lat > 90 or p_lng < -180 or p_lng > 180 then
    raise exception 'إحداثيات الموقع غير صالحة';
  end if;

  if v_website is not null and v_website !~* '^https?://' then
    raise exception 'رابط الموقع الإلكتروني يجب أن يبدأ بـ http:// أو https://';
  end if;

  select coalesce(array_agg(u), '{}')
  into v_images
  from (
    select btrim(img) as u
    from unnest(coalesce(p_images, '{}')) as img
    where btrim(img) ~* '^https?://'
    limit 5
  ) s;

  if coalesce(array_length(v_images, 1), 0) < 2 then
    raise exception 'يجب إرفاق صورتين على الأقل';
  end if;

  v_hash := encode(extensions.digest(coalesce(nullif(btrim(p_client_token), ''), 'anonymous'), 'sha256'), 'hex');

  if not public._check_rate_limit('submission:' || v_hash, 3600, 6) then
    return jsonb_build_object(
      'ok', false,
      'code', 'rate_limited',
      'message', 'تم إرسال عدة طلبات مؤخرًا. حاول مرة أخرى بعد ساعة.'
    );
  end if;

  loop
    v_tracking := public._generate_tracking_code();
    exit when not exists (select 1 from public.place_submissions where tracking_code = v_tracking);
  end loop;

  insert into public.place_submissions (
    tracking_code,
    name_ar,
    name_en,
    category,
    governorate_id,
    governorate_name,
    area_id,
    area_name,
    address,
    lat,
    lng,
    phone,
    website,
    opening_hours,
    images,
    status,
    client_hash,
    submitted_by
  )
  values (
    v_tracking,
    v_name_ar,
    v_name_en,
    v_category,
    v_gov_id,
    coalesce(nullif(v_gov_name, ''), v_gov_id),
    v_area_id,
    coalesce(nullif(v_area_name, ''), v_area_id),
    v_address,
    p_lat,
    p_lng,
    v_phone,
    v_website,
    v_hours,
    v_images,
    'pending',
    v_hash,
    auth.uid()
  )
  returning id, created_at into v_id, v_created;

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'tracking_code', v_tracking,
    'status', 'pending',
    'created_at', v_created
  );
end;
$$;

revoke all on function public.submit_place_request(text, text, text, text, text, text, text, text, double precision, double precision, text, text, text, text[], text) from public;
grant execute on function public.submit_place_request(text, text, text, text, text, text, text, text, double precision, double precision, text, text, text, text[], text) to anon, authenticated;

-- 2. In-App Notifications Table
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  actor_id uuid references public.profiles (user_id) on delete cascade,
  type text not null check (type in ('comment', 'like', 'comment_like', 'follow', 'place_approved')),
  post_id uuid references public.posts (id) on delete cascade,
  comment_id uuid references public.post_comments (id) on delete cascade,
  place_id text,
  submission_id uuid references public.place_submissions (id) on delete cascade,
  title text not null,
  body text,
  link_url text,
  is_read boolean not null default false,
  read_at timestamptz,
  push_sent_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.user_notifications
  add column if not exists push_sent_at timestamptz;

create index if not exists idx_user_notifications_user_created
  on public.user_notifications (user_id, created_at desc);

create index if not exists idx_user_notifications_user_unread
  on public.user_notifications (user_id, is_read, created_at desc);

create index if not exists idx_user_notifications_pending_push
  on public.user_notifications (created_at desc)
  where push_sent_at is null and is_read = false;

-- Ensure push_subscriptions can be linked to authenticated user_id for targeted Web Push
alter table public.push_subscriptions
  add column if not exists user_id uuid references public.profiles (user_id) on delete set null;

create index if not exists idx_push_subs_user_id
  on public.push_subscriptions (user_id)
  where user_id is not null;

create or replace function public.link_push_subscription_user(p_client_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or coalesce(btrim(p_client_token), '') = '' then
    return jsonb_build_object('ok', false);
  end if;

  update public.push_subscriptions
  set user_id = v_uid, updated_at = now()
  where client_token = btrim(p_client_token);

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.link_push_subscription_user(text) from public, anon;
grant execute on function public.link_push_subscription_user(text) to authenticated;

alter table public.user_notifications enable row level security;

drop policy if exists "Users read own notifications" on public.user_notifications;
create policy "Users read own notifications"
  on public.user_notifications
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users update own notifications read state" on public.user_notifications;
create policy "Users update own notifications read state"
  on public.user_notifications
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own notifications" on public.user_notifications;
create policy "Users delete own notifications"
  on public.user_notifications
  for delete
  to authenticated
  using (auth.uid() = user_id);

revoke all on table public.user_notifications from public, anon, authenticated;
grant select, delete on table public.user_notifications to authenticated;
grant update (is_read, read_at) on table public.user_notifications to authenticated;

-- 3. Automatic Notification Triggers (SECURITY DEFINER)

-- 3a. Comment on user's post (when published immediately or approved from pending_review)
create or replace function public._notify_on_post_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post_owner uuid;
  v_actor_name text;
begin
  if new.status <> 'published' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'published' then
    return new;
  end if;

  select p.user_id
  into v_post_owner
  from public.posts p
  where p.id = new.post_id
    and p.is_deleted = false;

  if v_post_owner is null or v_post_owner = new.user_id then
    return new;
  end if;

  if exists (
    select 1
    from public.user_notifications n
    where n.user_id = v_post_owner
      and n.type = 'comment'
      and n.comment_id = new.id
  ) then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.display_name), ''), '@' || pr.username, 'مستكشف Spotly')
  into v_actor_name
  from public.profiles pr
  where pr.user_id = new.user_id;

  v_actor_name := coalesce(v_actor_name, 'مستكشف Spotly');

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
    v_post_owner,
    new.user_id,
    'comment',
    new.post_id,
    new.id,
    left(v_actor_name, 50) || ' علّق على منشورك',
    nullif(left(btrim(coalesce(new.body, '')), 120), ''),
    'post.html?id=' || new.post_id::text
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_post_comment on public.post_comments;
create trigger trg_notify_post_comment
  after insert or update of status on public.post_comments
  for each row
  execute function public._notify_on_post_comment();

-- 3b. Like on user's post (and cleanup unread notification if immediately unliked)
create or replace function public._notify_on_post_like()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post_owner uuid;
  v_excerpt text;
  v_actor_name text;
begin
  if tg_op = 'DELETE' then
    delete from public.user_notifications
    where type = 'like'
      and actor_id = old.user_id
      and post_id = old.post_id
      and is_read = false;
    return old;
  end if;

  select
    p.user_id,
    left(btrim(coalesce(nullif(p.title, ''), p.content, '')), 80)
  into v_post_owner, v_excerpt
  from public.posts p
  where p.id = new.post_id
    and p.is_deleted = false;

  if v_post_owner is null or v_post_owner = new.user_id then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.display_name), ''), '@' || pr.username, 'مستكشف Spotly')
  into v_actor_name
  from public.profiles pr
  where pr.user_id = new.user_id;

  v_actor_name := coalesce(v_actor_name, 'مستكشف Spotly');

  delete from public.user_notifications
  where user_id = v_post_owner
    and actor_id = new.user_id
    and type = 'like'
    and post_id = new.post_id;

  insert into public.user_notifications (
    user_id,
    actor_id,
    type,
    post_id,
    title,
    body,
    link_url
  )
  values (
    v_post_owner,
    new.user_id,
    'like',
    new.post_id,
    left(v_actor_name, 50) || ' أُعجب بكلامك ومنشورك',
    nullif(v_excerpt, ''),
    'post.html?id=' || new.post_id::text
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_post_like on public.post_likes;
create trigger trg_notify_post_like
  after insert or delete on public.post_likes
  for each row
  execute function public._notify_on_post_like();

-- 3c. Joining user's circle / following them (and cleanup unread notification if unfollowed)
create or replace function public._notify_on_user_follow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_name text;
begin
  if tg_op = 'DELETE' then
    delete from public.user_notifications
    where user_id = old.following_id
      and actor_id = old.follower_id
      and type = 'follow'
      and is_read = false;
    return old;
  end if;

  if new.following_id is null or new.follower_id is null or new.following_id = new.follower_id then
    return new;
  end if;

  select coalesce(nullif(btrim(pr.display_name), ''), '@' || pr.username, 'مستكشف Spotly')
  into v_actor_name
  from public.profiles pr
  where pr.user_id = new.follower_id;

  v_actor_name := coalesce(v_actor_name, 'مستكشف Spotly');

  delete from public.user_notifications
  where user_id = new.following_id
    and actor_id = new.follower_id
    and type = 'follow';

  insert into public.user_notifications (
    user_id,
    actor_id,
    type,
    title,
    body,
    link_url
  )
  values (
    new.following_id,
    new.follower_id,
    'follow',
    left(v_actor_name, 50) || ' اهتم بصفحتك',
    'اضغط لعرض صفحته ومشاهدة خروجاته على Spotly.',
    'profile.html?user=' || new.follower_id::text
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_user_follow on public.user_follows;
create trigger trg_notify_user_follow
  after insert or delete on public.user_follows
  for each row
  execute function public._notify_on_user_follow();

-- 3d. Place submission approved by admin
create or replace function public._notify_on_place_approved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_place_id text;
begin
  if old.status = 'approved' or new.status <> 'approved' or new.submitted_by is null then
    return new;
  end if;

  if not exists (
    select 1 from public.profiles pr where pr.user_id = new.submitted_by
  ) then
    return new;
  end if;

  if exists (
    select 1
    from public.user_notifications n
    where n.user_id = new.submitted_by
      and n.type = 'place_approved'
      and n.submission_id = new.id
  ) then
    return new;
  end if;

  v_place_id := coalesce(nullif(btrim(new.published_place_id), ''), 'spotly/' || new.id::text);

  insert into public.user_notifications (
    user_id,
    actor_id,
    type,
    place_id,
    submission_id,
    title,
    body,
    link_url
  )
  values (
    new.submitted_by,
    null,
    'place_approved',
    v_place_id,
    new.id,
    'تمت الموافقة على المكان اللي أضفته!',
    'تم نشر «' || left(btrim(coalesce(new.name_ar, 'المكان الجديد')), 80) || '» وأصبح ظاهرًا للجميع على Spotly.',
    'pages/place.html?id=' || v_place_id
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_place_approved on public.place_submissions;
create trigger trg_notify_place_approved
  after update of status on public.place_submissions
  for each row
  execute function public._notify_on_place_approved();

-- 4. RPC to mark one or all notifications as read
create or replace function public.mark_my_notifications_read(
  p_notification_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_unread integer := 0;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated');
  end if;

  if p_notification_id is not null then
    update public.user_notifications
    set is_read = true,
        read_at = coalesce(read_at, now())
    where id = p_notification_id
      and user_id = v_uid
      and is_read = false;
  else
    update public.user_notifications
    set is_read = true,
        read_at = coalesce(read_at, now())
    where user_id = v_uid
      and is_read = false;
  end if;

  select count(*)::integer
  into v_unread
  from public.user_notifications
  where user_id = v_uid
    and is_read = false;

  return jsonb_build_object('ok', true, 'unread_count', v_unread);
end;
$$;

revoke all on function public.mark_my_notifications_read(uuid) from public, anon;
grant execute on function public.mark_my_notifications_read(uuid) to authenticated;

-- 5. Enable Realtime updates for user_notifications (safe if already added or unavailable)
do $$
begin
  alter publication supabase_realtime add table public.user_notifications;
exception when others then
  null;
end $$;

notify pgrst, 'reload schema';
