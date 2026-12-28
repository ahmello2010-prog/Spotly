-- =====================================================================
-- Spotly — Phase 5: Post-Triggered Visits & Hidden Spot XP Rewards (+50 / +100 XP)
-- Safe additive migration: run in Supabase SQL Editor after 01..04
-- =====================================================================

-- 1. Enforce case-insensitive uniqueness on @username (display_name stays flexible)
create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username));

-- 2. Optional hidden-spot flag on community posts
alter table public.posts
  add column if not exists is_hidden_spot boolean not null default false;

-- 3. Server-side RPC: record visit & award XP when user publishes a post with a place
--    - Normal visit via post: +50 XP
--    - Hidden spot/photo announcement via post: +100 XP
create or replace function public.claim_post_visit_reward(
  p_post_id uuid,
  p_place_id text,
  p_place_name text,
  p_place_category text default null,
  p_area_name text default null,
  p_governorate_name text default null,
  p_is_hidden_spot boolean default false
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
  v_existing record;
  v_xp_added integer := 0;
  v_new_badges text[] := '{}';
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthenticated', 'message', 'يجب تسجيل الدخول أولًا.');
  end if;

  if p_post_id is null or not exists (
    select 1 from public.posts
    where id = p_post_id and user_id = v_uid and is_deleted = false
  ) then
    return jsonb_build_object('ok', false, 'code', 'invalid_post', 'message', 'لم يتم التحقق من ملكية المنشور.');
  end if;

  if p_is_hidden_spot then
    update public.posts
    set is_hidden_spot = true, updated_at = now()
    where id = p_post_id and user_id = v_uid;
  end if;

  if v_place_name = '' then
    return jsonb_build_object('ok', true, 'xp_awarded', 0, 'new_badges', '{}', 'message', 'تم نشر المنشور بنجاح.');
  end if;

  if v_place_id = '' then
    v_place_id := 'custom:' || left(lower(v_place_name), 120);
  end if;

  select * into v_existing
  from public.passport_visits
  where user_id = v_uid and place_id = v_place_id;

  if not found then
    v_xp_added := case when p_is_hidden_spot then 100 else 50 end;

    insert into public.passport_visits (
      user_id, place_id, place_name, place_category, area_name, governorate_name, is_hidden_spot, xp_awarded
    )
    values (
      v_uid,
      v_place_id,
      v_place_name,
      nullif(left(btrim(coalesce(p_place_category, '')), 60), ''),
      nullif(left(btrim(coalesce(p_area_name, '')), 100), ''),
      nullif(left(btrim(coalesce(p_governorate_name, '')), 80), ''),
      coalesce(p_is_hidden_spot, false),
      v_xp_added
    );

    if p_is_hidden_spot then
      insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
      values (v_uid, 'hidden_spot', v_place_id, 100, 'اكتشاف مكان/صورة خفية في منشور: ' || v_place_name)
      on conflict (user_id, source_type, source_ref) do nothing;
    else
      insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
      values (v_uid, 'place_visit', v_place_id, 50, 'زيارة مكان عبر منشور: ' || v_place_name)
      on conflict (user_id, source_type, source_ref) do nothing;
    end if;

  elsif p_is_hidden_spot and not v_existing.is_hidden_spot then
    -- Upgrade an existing regular visit once to hidden spot (+50 bonus => 100 total)
    insert into public.xp_transactions (user_id, source_type, source_ref, xp_amount, description)
    values (v_uid, 'hidden_spot', v_place_id, 50, 'توثيق مكان خفي في منشور: ' || v_place_name)
    on conflict (user_id, source_type, source_ref) do nothing;

    if found then
      v_xp_added := 50;
      update public.passport_visits
      set is_hidden_spot = true,
          xp_awarded = greatest(xp_awarded, 100)
      where id = v_existing.id;
    end if;
  end if;

  v_new_badges := public._sync_user_badges(v_uid);

  return jsonb_build_object(
    'ok', true,
    'xp_awarded', v_xp_added,
    'is_hidden_spot', coalesce(p_is_hidden_spot, false),
    'new_badges', v_new_badges,
    'message',
      case
        when v_xp_added > 0 then 'تم نشر المنشور وتسجيل الزيارة (+' || v_xp_added || ' XP)!'
        else 'تم نشر المنشور بنجاح!'
      end
  );
end;
$$;

revoke all on function public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.claim_post_visit_reward(uuid, text, text, text, text, text, boolean) to authenticated;
