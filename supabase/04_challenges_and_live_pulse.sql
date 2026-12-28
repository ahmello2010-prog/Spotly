-- =====================================================================
-- Spotly — Phase 4C: Blind Date with a Place & Spotly Plus (Live Pulse)
-- Safe additive migration: run in Supabase SQL Editor after 03_memories_passport_badges.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Blind Date with a Place (Discovery Challenges)
-- ---------------------------------------------------------------------
create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  mystery_description text not null,
  hints text[] not null default '{}',
  category text not null,
  area_name text not null,
  governorate_name text not null default 'القاهرة',
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  xp_reward integer not null default 100 check (xp_reward between 50 and 500),
  is_hidden_spot boolean not null default true,
  revealed_place_id text not null,
  revealed_place_name text not null,
  revealed_address text,
  revealed_lat double precision,
  revealed_lng double precision,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.challenges enable row level security;

-- Only admins select raw table directly (so guests don't read revealed_place_name before completing);
-- Everyone reads mystery challenges safely via get_blind_date_challenges() RPC.
drop policy if exists "Only admins manage challenges directly" on public.challenges;
create policy "Only admins manage challenges directly"
  on public.challenges
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

insert into public.challenges (
  id, title, mystery_description, hints, category, area_name, governorate_name,
  difficulty, xp_reward, is_hidden_spot, revealed_place_id, revealed_place_name, revealed_address, revealed_lat, revealed_lng
)
values
  (
    '11111111-1111-4111-8111-111111111101',
    'جلسة شاي بين الأشجار وسط الزمالك',
    'مكان هادئ بطابع كلاسيكي دافئ، مثالي للقراءة أو قعدة هادية مع صديق بعيدًا عن زحمة الكورنيش.',
    array['في قلب جزيرة الزمالك', 'قريب من شارع 26 يوليو', 'يشتهر بأجوائه الهادئة والديكور الخشبي'],
    'cafe',
    'الزمالك',
    'القاهرة',
    'easy',
    100,
    true,
    'curated/zamalek-hidden-garden-cafe',
    'حديقة وجلسة الزمالك الهادئة',
    'الزمالك، القاهرة',
    30.0609,
    31.2197
  ),
  (
    '11111111-1111-4111-8111-111111111102',
    'إطلالة غروب على النيل من زاوية غير متوقعة',
    'نقطة مفتوحة على النهر تمنحك مشهد الغروب مع نسيم المساء وأجواء تصوير رائعة بدون تكلفة دخول عالية.',
    array['يطل مباشرة على النيل', 'يناسب خروجة وقت المغرب', 'يقع بين وسط البلد والمنيل'],
    'attraction',
    'جاردن سيتي',
    'القاهرة',
    'medium',
    120,
    true,
    'curated/nile-sunset-promenade',
    'ممشى غروب النيل — جاردن سيتي',
    'كورنيش النيل، جاردن سيتي، القاهرة',
    30.0365,
    31.2305
  ),
  (
    '11111111-1111-4111-8111-111111111103',
    'ملاذ أخضر داخل المعادي',
    'مساحة خضراء هادئة للمشي والتصوير وسط الشجر، مناسبة جدًا لخروجة عائلية أو بداية يوم نشيط.',
    array['في حي المعادي', 'شوارع هادئة وأشجار قديمة', 'مثالي للمشي الصباحي'],
    'park',
    'المعادي',
    'القاهرة',
    'easy',
    100,
    true,
    'curated/maadi-green-walk',
    'ممشى دجلة الأخضر — المعادي',
    'دجلة، المعادي، القاهرة',
    29.9602,
    31.2733
  ),
  (
    '11111111-1111-4111-8111-111111111104',
    'قهوة على صوت الموج في إسكندرية',
    'زاوية لطيفة أمام البحر للاستمتاع بقهوة الصباح أو قعدة الغروب مع نسمة إسكندرية المنعشة.',
    array['على طريق الكورنيش', 'إطلالة بحرية مفتوحة', 'قريب من محطة الرمل'],
    'cafe',
    'محطة الرمل',
    'الإسكندرية',
    'medium',
    120,
    true,
    'curated/alex-seafront-spot',
    'ركن قهوة الكورنيش — محطة الرمل',
    'طريق الجيش، محطة الرمل، الإسكندرية',
    31.2001,
    29.9022
  )
on conflict (id) do nothing;

create table if not exists public.challenge_completions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  status text not null default 'accepted' check (status in ('accepted', 'completed')),
  completion_note text check (completion_note is null or char_length(completion_note) <= 500),
  accepted_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (challenge_id, user_id)
);

alter table public.challenge_completions enable row level security;

drop policy if exists "Users can read own challenge progress" on public.challenge_completions;
create policy "Users can read own challenge progress"
  on public.challenge_completions
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Public mystery list + reveal ONLY for accepted/completed challenges of the current user
create or replace function public.get_blind_date_challenges()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'title', c.title,
        'mystery_description', c.mystery_description,
        'hints', c.hints,
        'category', c.category,
        'area_name', c.area_name,
        'governorate_name', c.governorate_name,
        'difficulty', c.difficulty,
        'xp_reward', c.xp_reward,
        'user_status', cc.status,
        'accepted_at', cc.accepted_at,
        'completed_at', cc.completed_at,
        'revealed', case
          when cc.status in ('accepted', 'completed') then jsonb_build_object(
            'place_id', c.revealed_place_id,
            'place_name', c.revealed_place_name,
            'address', c.revealed_address,
            'lat', c.revealed_lat,
            'lng', c.revealed_lng
          )
          else null
        end
      )
      order by c.created_at asc
    ),
    '[]'::jsonb
  )
  from public.challenges c
  left join public.challenge_completions cc
    on cc.challenge_id = c.id and cc.user_id = auth.uid()
  where c.is_active = true;
$$;

revoke all on function public.get_blind_date_challenges() from public;
grant execute on function public.get_blind_date_challenges() to anon, authenticated;

create or replace function public.accept_challenge(p_challenge_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_challenge public.challenges%rowtype;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'سجّل دخولك لقبول التحدي واكتشاف المكان الغامض.');
  end if;

  select * into v_challenge from public.challenges where id = p_challenge_id and is_active = true;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'التحدي غير موجود.');
  end if;

  insert into public.challenge_completions (challenge_id, user_id, status)
  values (p_challenge_id, v_uid, 'accepted')
  on conflict (challenge_id, user_id) do nothing;

  return jsonb_build_object(
    'ok', true,
    'message', 'تم قبول التحدي! ظهر لك اسم المكان الآن — زُره ثم أكمل التحدي للحصول على +' || v_challenge.xp_reward || ' XP.',
    'revealed', jsonb_build_object(
      'place_id', v_challenge.revealed_place_id,
      'place_name', v_challenge.revealed_place_name,
      'address', v_challenge.revealed_address,
      'lat', v_challenge.revealed_lat,
      'lng', v_challenge.revealed_lng
    )
  );
end;
$$;

revoke all on function public.accept_challenge(uuid) from public, anon;
grant execute on function public.accept_challenge(uuid) to authenticated;

create or replace function public.complete_challenge(
  p_challenge_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_challenge public.challenges%rowtype;
  v_comp public.challenge_completions%rowtype;
  v_new_badges text[];
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'يجب تسجيل الدخول لإكمال التحدي.');
  end if;

  select * into v_challenge from public.challenges where id = p_challenge_id and is_active = true;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'التحدي غير موجود.');
  end if;

  select * into v_comp
  from public.challenge_completions
  where challenge_id = p_challenge_id and user_id = v_uid
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'يجب قبول التحدي أولًا قبل إكماله.');
  end if;

  if v_comp.status = 'completed' then
    return jsonb_build_object('ok', false, 'code', 'already_completed', 'message', 'تم إكمال هذا التحدي واحتساب نقاطه مسبقًا.');
  end if;

  update public.challenge_completions
  set status = 'completed',
      completion_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''),
      completed_at = now()
  where id = v_comp.id;

  -- Record hidden-spot visit & XP idempotently
  insert into public.passport_visits (
    user_id, place_id, place_name, place_category, area_name, governorate_name,
    lat, lng, is_hidden_spot, xp_awarded
  )
  values (
    v_uid,
    v_challenge.revealed_place_id,
    v_challenge.revealed_place_name,
    v_challenge.category,
    v_challenge.area_name,
    v_challenge.governorate_name,
    v_challenge.revealed_lat,
    v_challenge.revealed_lng,
    v_challenge.is_hidden_spot,
    v_challenge.xp_reward
  )
  on conflict (user_id, place_id) do update
  set is_hidden_spot = true;

  insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
  values (
    v_uid,
    'challenge',
    v_challenge.id::text,
    v_challenge.xp_reward,
    'إكمال تحدي: ' || v_challenge.title
  )
  on conflict (user_id, source_type, source_ref) do nothing;

  v_new_badges := public._sync_user_badges(v_uid);

  return jsonb_build_object(
    'ok', true,
    'xp_awarded', v_challenge.xp_reward,
    'new_badges', v_new_badges,
    'message', 'مبروك! أكملت التحدي وحصلت على +' || v_challenge.xp_reward || ' XP.'
  );
end;
$$;

revoke all on function public.complete_challenge(uuid, text) from public, anon;
grant execute on function public.complete_challenge(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Spotly Plus — Live Pulse (DB Foundation with Freshness / Expiry)
-- ---------------------------------------------------------------------
create table if not exists public.live_reports (
  id uuid primary key default gen_random_uuid(),
  place_id text not null,
  place_name text not null,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  crowd_level text not null check (crowd_level in ('هادئ', 'متوسط', 'مزدحم')),
  vibe text check (vibe is null or char_length(vibe) <= 80),
  event_note text check (event_note is null or char_length(event_note) <= 240),
  reported_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '3 hours')
);

create index if not exists idx_live_reports_place_expires on public.live_reports (place_id, expires_at desc);

alter table public.live_reports enable row level security;

-- Only active (non-expired) live reports can be read as live!
drop policy if exists "Anyone can read non-expired live reports" on public.live_reports;
create policy "Anyone can read non-expired live reports"
  on public.live_reports
  for select
  to anon, authenticated
  using (expires_at > now() or auth.uid() = user_id or public.is_admin());

drop policy if exists "Authenticated users can submit live report" on public.live_reports;
create policy "Authenticated users can submit live report"
  on public.live_reports
  for insert
  to authenticated
  with check (auth.uid() = user_id and expires_at > reported_at);

-- ---------------------------------------------------------------------
-- 3. Grants
-- ---------------------------------------------------------------------
grant select on public.challenge_completions to authenticated;
grant select, insert on public.live_reports to authenticated;
grant select on public.live_reports to anon;
