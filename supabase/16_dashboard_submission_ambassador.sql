-- =====================================================================
-- Spotly — Phase 16: Dashboard Submitter Approved Counter (0 -> 20)
--                    & Automated Ambassador Support Chat Message
-- Safe additive migration: run in Supabase SQL Editor after 01..15.
-- =====================================================================

-- 1. Ensure tracking columns exist
alter table public.place_submissions
  add column if not exists submitted_by uuid references auth.users (id) on delete set null;

alter table public.profiles
  add column if not exists ambassador_support_sent_at timestamptz;

create index if not exists idx_place_submissions_submitted_by_status
  on public.place_submissions (submitted_by, status)
  where submitted_by is not null;

-- 2. Admin RPC: List place submissions enriched with submitter info & approved count
create or replace function public.admin_list_place_submissions()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized' using errcode = '42501';
  end if;

  with approved_counts as (
    select
      ps.submitted_by as user_id,
      count(*)::integer as approved_count
    from public.place_submissions ps
    where ps.submitted_by is not null
      and ps.status = 'approved'
    group by ps.submitted_by
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'tracking_code', s.tracking_code,
        'name_ar', s.name_ar,
        'name_en', s.name_en,
        'category', s.category,
        'governorate_id', s.governorate_id,
        'governorate_name', s.governorate_name,
        'area_id', s.area_id,
        'area_name', s.area_name,
        'address', s.address,
        'lat', s.lat,
        'lng', s.lng,
        'phone', s.phone,
        'website', s.website,
        'opening_hours', s.opening_hours,
        'images', s.images,
        'status', s.status,
        'admin_note', s.admin_note,
        'rejection_reason', s.rejection_reason,
        'published_place_id', s.published_place_id,
        'created_at', s.created_at,
        'reviewed_at', s.reviewed_at,
        'submitted_by', s.submitted_by,
        'submitter_display_name', nullif(btrim(coalesce(p.display_name, '')), ''),
        'submitter_username', nullif(btrim(coalesce(p.username, '')), ''),
        'submitter_avatar_url', nullif(btrim(coalesce(p.avatar_url, '')), ''),
        'submitter_approved_count', case when s.submitted_by is null then 0 else coalesce(ac.approved_count, 0) end,
        'ambassador_message_sent', (p.ambassador_support_sent_at is not null),
        'ambassador_support_sent_at', p.ambassador_support_sent_at
      )
      order by s.created_at desc, s.id desc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.place_submissions s
  left join public.profiles p on p.user_id = s.submitted_by
  left join approved_counts ac on ac.user_id = s.submitted_by;

  return v_items;
end;
$$;

revoke all on function public.admin_list_place_submissions() from public;
grant execute on function public.admin_list_place_submissions() to authenticated;

-- 3. Admin RPC: Send automated Spotly Ambassador Premium message into user's Support Chat
create or replace function public.admin_send_ambassador_support_message(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_approved_count integer := 0;
  v_admin_name text;
  v_admin_username text;
  v_ticket_id uuid;
  v_body constant text := 'مبروك بقيت سفير سبوتلي .. استنى خلال 24 ساعة و يتفعل ليك Spotly بريميوم';
begin
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'message', 'غير مصرح لك بهذا الإجراء.');
  end if;

  if p_user_id is null then
    return jsonb_build_object('ok', false, 'message', 'هذا الطلب غير مرتبط بحساب مستخدم.');
  end if;

  select *
  into v_profile
  from public.profiles
  where user_id = p_user_id
  for update;

  if v_profile.user_id is null then
    return jsonb_build_object('ok', false, 'message', 'لم يتم العثور على حساب المستخدم.');
  end if;

  if v_profile.ambassador_support_sent_at is not null then
    return jsonb_build_object(
      'ok', true,
      'already_sent', true,
      'sent_at', v_profile.ambassador_support_sent_at,
      'message', 'تم إرسال رسالة سفير Spotly لهذا المستخدم مسبقًا.'
    );
  end if;

  select count(*)::integer
  into v_approved_count
  from public.place_submissions
  where submitted_by = p_user_id
    and status = 'approved';

  if v_approved_count < 20 then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_eligible',
      'approved_count', v_approved_count,
      'message', 'لم يكمل هذا المستخدم 20 مكانًا مقبولًا بعد.'
    );
  end if;

  select
    coalesce(nullif(p.display_name, ''), a.admin_username, 'دعم Spotly'),
    coalesce(a.admin_username, p.username, 'spotlyadmin')
  into v_admin_name, v_admin_username
  from public.admin_users a
  left join public.profiles p on p.user_id = a.user_id
  where a.user_id = v_uid;

  insert into public.support_tickets (
    user_id,
    sender_name,
    issue_category,
    status,
    last_message_at,
    updated_at
  )
  values (
    p_user_id,
    coalesce(nullif(btrim(coalesce(v_profile.display_name, '')), ''), 'مستخدم Spotly'),
    'مكافأة سفير Spotly',
    'answered',
    now(),
    now()
  )
  returning id into v_ticket_id;

  insert into public.support_messages (
    ticket_id,
    sender_role,
    sender_user_id,
    sender_name,
    sender_username,
    body
  )
  values (
    v_ticket_id,
    'support',
    v_uid,
    coalesce(v_admin_name, 'دعم Spotly'),
    coalesce(v_admin_username, 'spotlyadmin'),
    v_body
  );

  update public.profiles
  set ambassador_support_sent_at = now(),
      updated_at = now()
  where user_id = p_user_id;

  return jsonb_build_object(
    'ok', true,
    'ticket_id', v_ticket_id,
    'approved_count', v_approved_count,
    'message', 'تم إرسال رسالة سفير Spotly إلى الدعم الفني للمستخدم بنجاح.'
  );
end;
$$;

revoke all on function public.admin_send_ambassador_support_message(uuid) from public;
grant execute on function public.admin_send_ambassador_support_message(uuid) to authenticated;

notify pgrst, 'reload schema';
