-- =====================================================================
-- Spotly — Phase 15: Place Submission Achievements & Badges
--   1) "شريك Spotly" (1 approved place submission)
--   2) "سفير Spotly" (20 approved place submissions + 2 months free Premium reward notice)
--   3) Automatic server-side awarding when admin approves a place_submission
-- Safe additive migration: run in Supabase SQL Editor after 01..14.
-- =====================================================================

-- 1. Ensure place_submissions tracks authenticated submitter
alter table public.place_submissions
  add column if not exists submitted_by uuid references auth.users (id) on delete set null;

create index if not exists idx_place_submissions_submitted_by_status
  on public.place_submissions (submitted_by, status)
  where submitted_by is not null;

-- 2. Extend badges table with required_approved_places
alter table public.badges
  add column if not exists required_approved_places integer not null default 0;

-- 3. Upsert the two new contribution badges
insert into public.badges (
  id,
  name_ar,
  description_ar,
  icon,
  level_rank,
  required_visits,
  required_areas,
  required_hidden,
  required_xp,
  required_approved_places
)
values
  (
    'spotly_partner',
    'شريك Spotly',
    'مبروك بقى ليك بصمة معانا .. اول مكان من اقتراحك بقى متاح للناس',
    '🤝',
    6,
    0,
    0,
    0,
    0,
    1
  ),
  (
    'spotly_ambassador',
    'سفير Spotly',
    'مبروك بقيت سفير رسمي للمنصة و ليك اشتراك سبوتلي بريميوم اول شهرين مجانا كمكافأة',
    '🏆',
    7,
    0,
    0,
    0,
    0,
    20
  )
on conflict (id) do update set
  name_ar = excluded.name_ar,
  description_ar = excluded.description_ar,
  icon = excluded.icon,
  level_rank = excluded.level_rank,
  required_visits = excluded.required_visits,
  required_areas = excluded.required_areas,
  required_hidden = excluded.required_hidden,
  required_xp = excluded.required_xp,
  required_approved_places = excluded.required_approved_places;

-- 4. Update _sync_user_badges to evaluate approved place_submissions alongside visits/XP/posts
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
  v_posts integer := 0;
  v_approved_places integer := 0;
  v_badge record;
  v_newly_awarded text[] := '{}';
begin
  if p_user_id is null then
    return '{}';
  end if;

  if not exists (select 1 from public.profiles where user_id = p_user_id) then
    return '{}';
  end if;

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

  select count(*)::integer into v_posts
  from public.posts
  where user_id = p_user_id and is_deleted = false;

  select count(*)::integer into v_approved_places
  from public.place_submissions
  where submitted_by = p_user_id
    and status = 'approved';

  for v_badge in
    select *
    from public.badges
    where (
      (id = 'first_post' and v_posts >= 1)
      or (
        id <> 'first_post'
        and v_visits >= required_visits
        and v_areas >= required_areas
        and v_hidden >= required_hidden
        and v_xp >= required_xp
        and v_approved_places >= coalesce(required_approved_places, 0)
      )
    )
    order by level_rank asc, id asc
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

-- 5. Update get_user_passport_summary to expose approved_places_count & ambassador reward flag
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
  v_approved_places integer := 0;
  v_has_ambassador boolean := false;
  v_level text := 'مستكشف جديد';
begin
  if v_target is null then
    return jsonb_build_object(
      'total_xp', 0,
      'visits_count', 0,
      'areas_count', 0,
      'hidden_count', 0,
      'approved_places_count', 0,
      'has_ambassador_reward', false,
      'level_name', 'ضيف'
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
    'approved_places_count', v_approved_places,
    'has_ambassador_reward', v_has_ambassador,
    'level_name', v_level
  );
end;
$$;

revoke all on function public.get_user_passport_summary(uuid) from public;
grant execute on function public.get_user_passport_summary(uuid) to anon, authenticated;

-- 6. Allow 'badge_earned' in user_notifications.type
alter table public.user_notifications
  drop constraint if exists user_notifications_type_check;

alter table public.user_notifications
  add constraint user_notifications_type_check
  check (type in ('comment', 'like', 'comment_like', 'follow', 'place_approved', 'badge_earned'));

-- 7. Trigger: award place submission badges automatically whenever a submission is approved
create or replace function public._award_place_submission_badges()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_badges text[];
  v_place_id text;
begin
  if new.status <> 'approved' or new.submitted_by is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'approved' then
    return new;
  end if;

  if not exists (
    select 1 from public.profiles pr where pr.user_id = new.submitted_by
  ) then
    return new;
  end if;

  v_new_badges := public._sync_user_badges(new.submitted_by);
  v_place_id := coalesce(nullif(btrim(new.published_place_id), ''), 'spotly/' || new.id::text);

  if 'شريك Spotly' = any(v_new_badges) then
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
      'badge_earned',
      v_place_id,
      new.id,
      'مبروك! حصلت على وسام شريك Spotly',
      'مبروك بقى ليك بصمة معانا .. اول مكان من اقتراحك بقى متاح للناس',
      'profile.html?tab=passport'
    );
  end if;

  if 'سفير Spotly' = any(v_new_badges) then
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
      'badge_earned',
      v_place_id,
      new.id,
      'مبروك! حصلت على وسام سفير Spotly',
      'مبروك بقيت سفير رسمي للمنصة و ليك اشتراك سبوتلي بريميوم اول شهرين مجانا كمكافأة (تنويه: باقة بريميوم لسه مش جاهزة حاليًا وسيتم تفعيل مكافأتك فور إطلاقها).',
      'profile.html?tab=passport'
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_award_place_submission_badges on public.place_submissions;
create trigger trg_award_place_submission_badges
  after insert or update of status on public.place_submissions
  for each row
  execute function public._award_place_submission_badges();

-- 8. Backfill existing users with already-approved place submissions
do $$
declare
  v_uid uuid;
begin
  for v_uid in
    select distinct ps.submitted_by
    from public.place_submissions ps
    join public.profiles pr on pr.user_id = ps.submitted_by
    where ps.status = 'approved'
      and ps.submitted_by is not null
  loop
    perform public._sync_user_badges(v_uid);
  end loop;
end $$;

notify pgrst, 'reload schema';
