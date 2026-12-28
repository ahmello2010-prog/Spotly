-- =====================================================================
-- Spotly — Phase 10: Verified Place Post Rewards & Idempotent XP Ledger
-- Safe additive migration: run in Supabase SQL Editor after 01..09
-- =====================================================================

-- 1. Track awarded XP per post and link passport visits back to posts
alter table public.posts
  add column if not exists xp_awarded integer not null default 0 check (xp_awarded >= 0);

alter table public.passport_visits
  add column if not exists post_id uuid references public.posts (id) on delete set null;

create index if not exists idx_passport_visits_post_id
  on public.passport_visits (post_id)
  where post_id is not null;

-- 2. Allow authenticated users to sync earned badges safely even on 0-XP posts
create or replace function public.sync_my_badges()
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return '{}';
  end if;
  return public._sync_user_badges(v_uid);
end;
$$;

revoke all on function public.sync_my_badges() from public, anon;
grant execute on function public.sync_my_badges() to authenticated;

-- 3. Replace claim_post_visit_reward with strict verified-place & one-time post XP rules:
--    - Publishing a post WITHOUT a real verified place = 0 XP
--    - Publishing a post WITH a real verified place (non-custom id + valid lat/lng + present on post.places) = +50 XP once per post
--    - Mystery Challenge post with uploaded media = +100 XP once per post
--    - Duplicate/repeated reward calls for the same p_post_id never grant XP twice
drop function if exists public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean);
drop function if exists public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean, uuid, uuid);
drop function if exists public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean, uuid, uuid, double precision, double precision);

create or replace function public.claim_post_visit_reward(
  p_post_id uuid,
  p_place_id text default null,
  p_place_name text default null,
  p_place_category text default null,
  p_area_name text default null,
  p_governorate_name text default null,
  p_is_hidden_spot boolean default false,
  p_challenge_id uuid default null,
  p_batch_id uuid default null,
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
  v_post public.posts%rowtype;
  v_place_id text := left(btrim(coalesce(p_place_id, '')), 140);
  v_place_name text := left(btrim(coalesce(p_place_name, '')), 180);
  v_challenge public.challenges%rowtype;
  v_batch public.user_challenge_batches%rowtype;
  v_media_count integer := 0;
  v_xp_added integer := 0;
  v_new_badges text[] := '{}';
  v_source_ref text;
  v_already_rewarded boolean := false;
  v_has_verified_place boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'يجب تسجيل الدخول أولًا.');
  end if;

  if p_post_id is null then
    return jsonb_build_object('ok', false, 'code', 'invalid_post', 'message', 'معرّف المنشور غير صالح.');
  end if;

  -- Serialize concurrent reward claims for the same post
  perform pg_advisory_xact_lock(hashtext('post_reward:' || p_post_id::text));

  select * into v_post
  from public.posts
  where id = p_post_id
    and user_id = v_uid
    and is_deleted = false
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'invalid_post', 'message', 'لم يتم التحقق من ملكية المنشور.');
  end if;

  v_source_ref := 'post:' || p_post_id::text;

  select (
    coalesce(v_post.xp_awarded, 0) > 0
    or exists (
      select 1 from public.xp_transactions xt
      where xt.user_id = v_uid
        and xt.source_ref = v_source_ref
    )
  ) into v_already_rewarded;

  if v_already_rewarded then
    v_new_badges := public._sync_user_badges(v_uid);
    return jsonb_build_object(
      'ok', true,
      'xp_awarded', 0,
      'already_rewarded', true,
      'is_hidden_spot', coalesce(v_post.is_hidden_spot, false),
      'new_badges', v_new_badges,
      'message', 'تم احتساب مكافأة هذا المنشور مسبقًا.'
    );
  end if;

  -- Case A: Mystery Challenge Outing Post (+100 XP, requires uploaded media!)
  if p_challenge_id is not null then
    select count(*)::integer into v_media_count
    from public.post_images
    where post_id = p_post_id and user_id = v_uid;

    if v_media_count < 1 then
      return jsonb_build_object(
        'ok', false,
        'code', 'photo_required',
        'message', 'لاحتساب +100 نقطة للتحدي السري يجب رفع صورة واحدة على الأقل للمكان داخل البوست.'
      );
    end if;

    select * into v_challenge from public.challenges where id = p_challenge_id and is_active = true;
    if not found then
      return jsonb_build_object('ok', false, 'message', 'التحدي غير موجود.');
    end if;

    if p_batch_id is not null then
      select * into v_batch
      from public.user_challenge_batches
      where id = p_batch_id and user_id = v_uid and chosen_challenge_id = p_challenge_id
      for update;

      if not found then
        return jsonb_build_object('ok', false, 'message', 'يجب اختيار هذا المكان من التحدي أولًا.');
      end if;

      if v_batch.status = 'completed' then
        return jsonb_build_object('ok', true, 'xp_awarded', 0, 'new_badges', public._sync_user_badges(v_uid), 'message', 'تم نشر المنشور!');
      end if;

      update public.user_challenge_batches
      set status = 'completed',
          completion_post_id = p_post_id,
          completed_at = now()
      where id = v_batch.id;
    end if;

    insert into public.challenge_completions (challenge_id, user_id, status, completed_at)
    values (p_challenge_id, v_uid, 'completed', now())
    on conflict (challenge_id, user_id) do update
    set status = 'completed', completed_at = now();

    insert into public.passport_visits (
      user_id, place_id, place_name, place_category, area_name, governorate_name,
      lat, lng, post_id, is_hidden_spot, xp_awarded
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
      p_post_id,
      true,
      100
    )
    on conflict (user_id, place_id) do update
    set is_hidden_spot = true,
        post_id = coalesce(public.passport_visits.post_id, excluded.post_id),
        xp_awarded = greatest(public.passport_visits.xp_awarded, 100);

    insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
    values (
      v_uid,
      'challenge',
      v_source_ref,
      100,
      'إتمام تحدي مكان غامض بالصور: ' || v_challenge.revealed_place_name
    )
    on conflict (user_id, source_type, source_ref) do nothing;

    if found then
      v_xp_added := 100;
    end if;

    update public.posts
    set is_hidden_spot = true,
        xp_awarded = greatest(xp_awarded, v_xp_added),
        updated_at = now()
    where id = p_post_id and user_id = v_uid;

    v_new_badges := public._sync_user_badges(v_uid);
    return jsonb_build_object(
      'ok', true,
      'xp_awarded', v_xp_added,
      'is_hidden_spot', true,
      'new_badges', v_new_badges,
      'message', 'مبروك! أتممت تحدي المكان الغامض بنشر الصور وحصلت على +100 XP!'
    );
  end if;

  -- Case B: Regular Outing Post
  -- Strict verification: ONLY award +50 XP when a real, non-custom place with valid coordinates
  -- is attached to the post itself (posts.places). No automatic XP for place-less or manual posts.
  if v_place_id <> ''
     and lower(v_place_id) not like 'custom:%'
     and v_place_name <> ''
     and p_lat is not null
     and p_lng is not null
     and p_lat = p_lat and p_lng = p_lng -- reject NaN
     and p_lat between -90 and 90
     and p_lng between -180 and 180
  then
    select exists (
      select 1
      from jsonb_array_elements(coalesce(v_post.places, '[]'::jsonb)) as el
      where btrim(coalesce(el->>'id', '')) = v_place_id
        and lower(btrim(coalesce(el->>'id', ''))) not like 'custom:%'
        and btrim(coalesce(el->>'name', '')) <> ''
        and (el->>'lat') ~ '^-?[0-9]+(\.[0-9]+)?$'
        and (el->>'lng') ~ '^-?[0-9]+(\.[0-9]+)?$'
        and (el->>'lat')::double precision between -90 and 90
        and (el->>'lng')::double precision between -180 and 180
    ) into v_has_verified_place;
  end if;

  if not v_has_verified_place then
    v_new_badges := public._sync_user_badges(v_uid);
    return jsonb_build_object(
      'ok', true,
      'xp_awarded', 0,
      'is_hidden_spot', false,
      'new_badges', v_new_badges,
      'message', 'تم نشر خروجتك بنجاح (0 XP لعدم اختيار مكان حقيقي من نتائج البحث).'
    );
  end if;

  insert into public.passport_visits (
    user_id, place_id, place_name, place_category, area_name, governorate_name,
    lat, lng, post_id, is_hidden_spot, xp_awarded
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
    p_post_id,
    false,
    50
  )
  on conflict (user_id, place_id) do update
  set lat = coalesce(public.passport_visits.lat, excluded.lat),
      lng = coalesce(public.passport_visits.lng, excluded.lng),
      area_name = coalesce(nullif(public.passport_visits.area_name, ''), excluded.area_name),
      governorate_name = coalesce(nullif(public.passport_visits.governorate_name, ''), excluded.governorate_name),
      post_id = coalesce(public.passport_visits.post_id, excluded.post_id);

  insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
  values (
    v_uid,
    'place_visit',
    v_source_ref,
    50,
    'نشر خروجة في مكان موثق: ' || v_place_name
  )
  on conflict (user_id, source_type, source_ref) do nothing;

  if found then
    v_xp_added := 50;
  end if;

  update public.posts
  set xp_awarded = greatest(xp_awarded, v_xp_added),
      updated_at = now()
  where id = p_post_id and user_id = v_uid;

  v_new_badges := public._sync_user_badges(v_uid);

  return jsonb_build_object(
    'ok', true,
    'xp_awarded', v_xp_added,
    'is_hidden_spot', false,
    'new_badges', v_new_badges,
    'message',
      case
        when v_xp_added > 0 then 'تم نشر خروجتك وإضافة +' || v_xp_added || ' XP!'
        else 'تم نشر خروجتك بنجاح!'
      end
  );
end;
$$;

revoke all on function public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean, uuid, uuid, double precision, double precision) from public, anon;
grant execute on function public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean, uuid, uuid, double precision, double precision) to authenticated;
