-- =====================================================================
-- Spotly — Phase 17: Place Rejection In-App & Push Notifications
--   Sends an in-app notification (with the exact rejection reason written
--   by admin/support) to the submitting user when a place_submission
--   transitions to status = 'rejected'.
-- Safe additive migration: run in Supabase SQL Editor after 01..16.
-- =====================================================================

-- 1. Extend user_notifications.type constraint to allow 'place_rejected'
alter table public.user_notifications
  drop constraint if exists user_notifications_type_check;

alter table public.user_notifications
  add constraint user_notifications_type_check
  check (
    type in (
      'comment',
      'like',
      'comment_like',
      'follow',
      'place_approved',
      'place_rejected',
      'badge_earned'
    )
  );

-- 2. Trigger function: notify submitter with the admin's rejection reason
create or replace function public._notify_on_place_rejected()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_place_name text;
  v_reason text;
  v_link text;
begin
  if old.status = 'rejected' or new.status <> 'rejected' or new.submitted_by is null then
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
      and n.type = 'place_rejected'
      and n.submission_id = new.id
  ) then
    return new;
  end if;

  v_place_name := coalesce(nullif(left(btrim(coalesce(new.name_ar, '')), 60), ''), 'المكان المقترح');
  v_reason := coalesce(
    nullif(left(btrim(coalesce(new.rejection_reason, '')), 400), ''),
    'لم يتم توضيح سبب محدد.'
  );
  v_link := case
    when nullif(btrim(coalesce(new.tracking_code, '')), '') is not null
      then 'track.html?code=' || btrim(new.tracking_code)
    else 'track.html'
  end;

  insert into public.user_notifications (
    user_id,
    actor_id,
    type,
    submission_id,
    title,
    body,
    link_url
  )
  values (
    new.submitted_by,
    null,
    'place_rejected',
    new.id,
    'تم رفض طلب إضافة «' || v_place_name || '»',
    'سبب الرفض: ' || v_reason,
    v_link
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_place_rejected on public.place_submissions;
create trigger trg_notify_place_rejected
  after update of status on public.place_submissions
  for each row
  execute function public._notify_on_place_rejected();

notify pgrst, 'reload schema';
