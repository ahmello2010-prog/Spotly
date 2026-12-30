-- ===== Spotly 12-Level Progression System (0 -> 10,000 Cumulative XP) & Public Post Author Levels =====

create or replace function public.get_user_passport_summary(p_user_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_visits integer := 0;
  v_areas integer := 0;
  v_hidden integer := 0;
  v_xp integer := 0;
  v_approved_places integer := 0;
  v_has_ambassador boolean := false;
  v_level text := 'مبتدئ';
  v_level_rank integer := 1;
begin
  if v_target is null then
    return jsonb_build_object(
      'total_xp', 0,
      'visits_count', 0,
      'areas_count', 0,
      'hidden_count', 0,
      'approved_places_count', 0,
      'has_ambassador_reward', false,
      'level_rank', 1,
      'level_name', 'مبتدئ'
    );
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

  select count(*)::integer into v_approved_places
  from public.place_submissions
  where submitted_by = v_target
    and status = 'approved';

  select (
    v_approved_places >= 20
    or exists (
      select 1
      from public.user_badges
      where user_id = v_target
        and badge_id = 'spotly_ambassador'
    )
  ) into v_has_ambassador;

  if v_xp >= 10000 then
    v_level_rank := 12;
    v_level := 'أيقونة Spotly';
  elsif v_xp >= 8300 then
    v_level_rank := 11;
    v_level := 'مستكشف أول';
  elsif v_xp >= 6800 then
    v_level_rank := 10;
    v_level := 'قائد المجتمع';
  elsif v_xp >= 5450 then
    v_level_rank := 9;
    v_level := 'ملهم الخروجات';
  elsif v_xp >= 4250 then
    v_level_rank := 8;
    v_level := 'نجم Spotly';
  elsif v_xp >= 3200 then
    v_level_rank := 7;
    v_level := 'مكتشف المدينة';
  elsif v_xp >= 2300 then
    v_level_rank := 6;
    v_level := 'خبير أماكن';
  elsif v_xp >= 1550 then
    v_level_rank := 5;
    v_level := 'صانع ذكريات';
  elsif v_xp >= 950 then
    v_level_rank := 4;
    v_level := 'اجتماعي';
  elsif v_xp >= 500 then
    v_level_rank := 3;
    v_level := 'هاوي خروجات';
  elsif v_xp >= 200 then
    v_level_rank := 2;
    v_level := 'مستكشف';
  else
    v_level_rank := 1;
    v_level := 'مبتدئ';
  end if;

  return jsonb_build_object(
    'user_id', v_target,
    'total_xp', v_xp,
    'visits_count', v_visits,
    'areas_count', v_areas,
    'hidden_count', v_hidden,
    'approved_places_count', v_approved_places,
    'has_ambassador_reward', v_has_ambassador,
    'level_rank', v_level_rank,
    'level_name', v_level
  );
end;
$$;

revoke all on function public.get_user_passport_summary(uuid) from public;
grant execute on function public.get_user_passport_summary(uuid) to anon, authenticated;

-- Batch public level lookup for community feed & post authors (excludes admins)
create or replace function public.get_users_public_levels(p_user_ids uuid[])
returns table (
  user_id uuid,
  total_xp integer,
  is_admin boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with req as (
    select distinct unnest(coalesce(p_user_ids, array[]::uuid[])) as uid
  )
  select
    r.uid as user_id,
    coalesce((
      select sum(x.xp_amount)::integer
      from public.xp_transactions x
      where x.user_id = r.uid
    ), 0) as total_xp,
    exists (
      select 1
      from public.admin_users a
      where a.user_id = r.uid
    ) as is_admin
  from req r
  where r.uid is not null;
$$;

revoke all on function public.get_users_public_levels(uuid[]) from public;
grant execute on function public.get_users_public_levels(uuid[]) to anon, authenticated;

notify pgrst, 'reload schema';
