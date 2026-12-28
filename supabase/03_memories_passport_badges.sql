-- =====================================================================
-- Spotly — Phase 4B: Private Memories, Passport Visits, XP, Levels & Badges
-- Safe additive migration: run in Supabase SQL Editor after 01_profiles_and_auth.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Private Personal Memories
-- ---------------------------------------------------------------------
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  place_id text not null,
  place_name text not null check (char_length(btrim(place_name)) between 1 and 180),
  place_category text,
  place_address text,
  lat double precision,
  lng double precision,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text check (description is null or char_length(description) <= 2000),
  images text[] not null default '{}',
  visited_on date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_memories_user_created on public.memories (user_id, visited_on desc, created_at desc);

alter table public.memories enable row level security;

-- Strictly private to the owner only!
drop policy if exists "Users can read own memories only" on public.memories;
create policy "Users can read own memories only"
  on public.memories
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own memories" on public.memories;
create policy "Users can insert own memories"
  on public.memories
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own memories" on public.memories;
create policy "Users can update own memories"
  on public.memories
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own memories" on public.memories;
create policy "Users can delete own memories"
  on public.memories
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------
-- 2. Spotly Passport Visits & XP Ledger
-- ---------------------------------------------------------------------
create table if not exists public.passport_visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  place_id text not null,
  place_name text not null check (char_length(btrim(place_name)) between 1 and 180),
  place_category text,
  area_name text,
  governorate_name text,
  lat double precision,
  lng double precision,
  is_hidden_spot boolean not null default false,
  xp_awarded integer not null default 50 check (xp_awarded >= 0),
  visited_at timestamptz not null default now(),
  unique (user_id, place_id)
);

create index if not exists idx_passport_visits_user on public.passport_visits (user_id, visited_at desc);

alter table public.passport_visits enable row level security;

drop policy if exists "Users can read own passport visits" on public.passport_visits;
create policy "Users can read own passport visits"
  on public.passport_visits
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Note: No direct client INSERT/UPDATE/DELETE on passport_visits; must go through record_passport_visit() RPC.

create table if not exists public.xp_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  source_type text not null check (source_type in ('place_visit', 'hidden_spot', 'challenge', 'badge_bonus', 'admin_adjustment')),
  source_ref text not null,
  xp_amount integer not null check (xp_amount > 0),
  description text not null,
  created_at timestamptz not null default now(),
  unique (user_id, source_type, source_ref)
);

create index if not exists idx_xp_transactions_user on public.xp_transactions (user_id, created_at desc);

alter table public.xp_transactions enable row level security;

drop policy if exists "Users can read own xp transactions" on public.xp_transactions;
create policy "Users can read own xp transactions"
  on public.xp_transactions
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Note: No direct client INSERT/UPDATE/DELETE on xp_transactions; XP can ONLY be awarded on the server.

-- ---------------------------------------------------------------------
-- 3. Badges & User Badges
-- ---------------------------------------------------------------------
create table if not exists public.badges (
  id text primary key,
  name_ar text not null,
  description_ar text not null,
  icon text not null,
  level_rank integer not null default 1,
  required_visits integer not null default 0,
  required_areas integer not null default 0,
  required_hidden integer not null default 0,
  required_xp integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.badges enable row level security;

drop policy if exists "Anyone can read badge definitions" on public.badges;
create policy "Anyone can read badge definitions"
  on public.badges
  for select
  to anon, authenticated
  using (true);

insert into public.badges (id, name_ar, description_ar, icon, level_rank, required_visits, required_areas, required_hidden, required_xp)
values
  ('first_step', 'أول خطوة', 'سجّلت أول مكان لك في جواز الاستكشاف.', '📍', 1, 1, 0, 0, 0),
  ('beginner_explorer', 'مستكشف مبتدئ', 'زرت أول 5 أماكن وسجلتها في جوازك.', '🧭', 2, 5, 0, 0, 0),
  ('city_explorer', 'مستكشف المدينة', 'اكتشفت 20 مكانًا في مناطق مختلفة.', '🗺️', 3, 20, 3, 0, 0),
  ('hidden_hunter', 'صائد الأماكن المخفية', 'اكتشفت 10 أماكن مخفية أو تحديات غامضة.', '🗝️', 4, 0, 0, 10, 0),
  ('exploration_legend', 'أسطورة الاستكشاف', 'إنجازات استكشاف متقدمة وتخطي 2000 XP.', '👑', 5, 30, 5, 5, 2000)
on conflict (id) do update set
  name_ar = excluded.name_ar,
  description_ar = excluded.description_ar,
  icon = excluded.icon,
  level_rank = excluded.level_rank,
  required_visits = excluded.required_visits,
  required_areas = excluded.required_areas,
  required_hidden = excluded.required_hidden,
  required_xp = excluded.required_xp;

create table if not exists public.user_badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  badge_id text not null references public.badges (id) on delete cascade,
  earned_at timestamptz not null default now(),
  unique (user_id, badge_id)
);

create index if not exists idx_user_badges_user on public.user_badges (user_id, earned_at desc);

alter table public.user_badges enable row level security;

drop policy if exists "Public can read earned badges" on public.user_badges;
create policy "Public can read earned badges"
  on public.user_badges
  for select
  to anon, authenticated
  using (true);

-- Note: No direct client INSERT/UPDATE/DELETE on user_badges; awarded automatically by server functions.

-- ---------------------------------------------------------------------
-- 4. Server-Side Badge Evaluator, Visit Recorder & Passport Summary RPCs
-- ---------------------------------------------------------------------
create or replace function public._sync_user_badges(p_user_id uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_visits integer := 0;
  v_areas integer := 0;
  v_hidden integer := 0;
  v_xp integer := 0;
  v_badge record;
  v_newly_awarded text[] := '{}';
begin
  select
    count(*)::integer,
    count(distinct nullif(btrim(coalesce(area_name, governorate_name, '')), ''))::integer,
    count(*) filter (where is_hidden_spot = true)::integer
  into v_visits, v_areas, v_hidden
  from public.passport_visits
  where user_id = p_user_id;

  select coalesce(sum(xp_amount), 0)::integer into v_xp
  from public.xp_transactions
  where user_id = p_user_id;

  for v_badge in
    select * from public.badges
    where v_visits >= required_visits
      and v_areas >= required_areas
      and v_hidden >= required_hidden
      and v_xp >= required_xp
  loop
    insert into public.user_badges (user_id, badge_id)
    values (p_user_id, v_badge.id)
    on conflict (user_id, badge_id) do nothing;

    if found then
      v_newly_awarded := array_append(v_newly_awarded, v_badge.name_ar);
    end if;
  end loop;

  return v_newly_awarded;
end;
$$;

revoke all on function public._sync_user_badges(uuid) from public, anon, authenticated;

create or replace function public.record_passport_visit(
  p_place_id text,
  p_place_name text,
  p_place_category text default null,
  p_area_name text default null,
  p_governorate_name text default null,
  p_lat double precision default null,
  p_lng double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_place_id text := left(btrim(coalesce(p_place_id, '')), 140);
  v_place_name text := left(btrim(coalesce(p_place_name, '')), 180);
  v_xp integer := 50;
  v_new_badges text[];
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'أنشئ حسابًا لتسجيل زياراتك في جواز الاستكشاف وجمع نقاط XP.');
  end if;

  if v_place_id = '' or v_place_name = '' then
    return jsonb_build_object('ok', false, 'message', 'بيانات المكان غير مكتملة.');
  end if;

  if exists (
    select 1 from public.passport_visits
    where user_id = v_uid and place_id = v_place_id
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'already_visited',
      'message', 'هذا المكان مسجّل بالفعل في جواز استكشافك.'
    );
  end if;

  insert into public.passport_visits (
    user_id, place_id, place_name, place_category, area_name, governorate_name, lat, lng, is_hidden_spot, xp_awarded
  )
  values (
    v_uid,
    v_place_id,
    v_place_name,
    nullif(left(btrim(coalesce(p_place_category, '')), 60), ''),
    nullif(left(btrim(coalesce(p_area_name, '')), 100), ''),
    nullif(left(btrim(coalesce(p_governorate_name, '')), 80), ''),
    p_lat,
    p_lng,
    false,
    v_xp
  );

  insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
  values (v_uid, 'place_visit', v_place_id, v_xp, 'زيارة مكان جديد: ' || v_place_name)
  on conflict (user_id, source_type, source_ref) do nothing;

  v_new_badges := public._sync_user_badges(v_uid);

  return jsonb_build_object(
    'ok', true,
    'xp_awarded', v_xp,
    'new_badges', v_new_badges,
    'message', 'تم تسجيل زيارتك في الجواز وإضافة +' || v_xp || ' XP!'
  );
end;
$$;

revoke all on function public.record_passport_visit(text, text, text, text, text, double precision, double precision) from public, anon;
grant execute on function public.record_passport_visit(text, text, text, text, text, double precision, double precision) to authenticated;

create or replace function public.get_user_passport_summary(p_user_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_visits integer := 0;
  v_areas integer := 0;
  v_hidden integer := 0;
  v_xp integer := 0;
  v_level text := 'مستكشف جديد';
begin
  if v_target is null then
    return jsonb_build_object('total_xp', 0, 'visits_count', 0, 'areas_count', 0, 'hidden_count', 0, 'level_name', 'ضيف');
  end if;

  select
    count(*)::integer,
    count(distinct nullif(btrim(coalesce(area_name, governorate_name, '')), ''))::integer,
    count(*) filter (where is_hidden_spot = true)::integer
  into v_visits, v_areas, v_hidden
  from public.passport_visits
  where user_id = v_target;

  select coalesce(sum(xp_amount), 0)::integer into v_xp
  from public.xp_transactions
  where user_id = v_target;

  if v_xp >= 2000 or (v_visits >= 30 and v_areas >= 5) then
    v_level := 'أسطورة الاستكشاف';
  elsif v_hidden >= 10 then
    v_level := 'صائد الأماكن المخفية';
  elsif v_visits >= 20 and v_areas >= 3 then
    v_level := 'مستكشف المدينة';
  elsif v_visits >= 5 then
    v_level := 'مستكشف مبتدئ';
  elsif v_visits >= 1 then
    v_level := 'بداية الرحلة';
  end if;

  return jsonb_build_object(
    'user_id', v_target,
    'total_xp', v_xp,
    'visits_count', v_visits,
    'areas_count', v_areas,
    'hidden_count', v_hidden,
    'level_name', v_level
  );
end;
$$;

revoke all on function public.get_user_passport_summary(uuid) from public;
grant execute on function public.get_user_passport_summary(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Storage Bucket for Private Memories (memories-images)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'memories-images',
  'memories-images',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Users can view own memory images" on storage.objects;
create policy "Users can view own memory images"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'memories-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "Users can upload own memory images" on storage.objects;
create policy "Users can upload own memory images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'memories-images'
    and (storage.foldername(name))[1] = auth.uid()::text
    and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp')
  );

drop policy if exists "Users can delete own memory images" on storage.objects;
create policy "Users can delete own memory images"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'memories-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete on public.memories to authenticated;
grant select on public.passport_visits to authenticated;
grant select on public.xp_transactions to authenticated;
grant select on public.badges to anon, authenticated;
grant select on public.user_badges to anon, authenticated;
